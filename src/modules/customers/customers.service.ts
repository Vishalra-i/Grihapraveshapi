import mongoose from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { writeAudit } from "../../lib/audit.js";
import { nextSequence } from "../../lib/sequence.js";
import { round2 } from "../../lib/money.js";
import type { AuthUser } from "../../middleware/auth.js";
import { Customer } from "../../models/Customer.js";
import { CustomerLedger } from "../../models/CustomerLedger.js";
import { Invoice } from "../../models/Invoice.js";
import { invoiceView } from "../invoices/invoices.service.js";
import { istDayRange } from "../../lib/dates.js";

export function customerView(c: {
  _id: unknown; name: string; phone: string; email: string; address: string; gstin: string; stateCode: string; creditLimit: number; isActive: boolean;
}, balance = 0) {
  return {
    id: String(c._id),
    name: c.name,
    phone: c.phone,
    email: c.email,
    address: c.address,
    gstin: c.gstin,
    stateCode: c.stateCode,
    creditLimit: c.creditLimit,
    isActive: c.isActive,
    balance,
  };
}

export async function currentBalance(customerId: unknown): Promise<number> {
  const [last] = await CustomerLedger.find({ customerId: customerId as mongoose.Types.ObjectId }).sort({ createdAt: -1, _id: -1 }).limit(1).lean();
  return round2(last?.balanceAfter ?? 0);
}

export async function listCustomers(storeId: string, search?: string) {
  const filter: Record<string, unknown> = { storeId: new mongoose.Types.ObjectId(storeId) };
  if (search) {
    const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: pattern }, { phone: pattern }];
  }
  const customers = await Customer.find(filter).sort({ name: 1 }).limit(300).lean();
  const balances = await CustomerLedger.aggregate<{ _id: mongoose.Types.ObjectId; balance: number }>([
    { $match: { storeId: new mongoose.Types.ObjectId(storeId) } },
    { $sort: { createdAt: 1, _id: 1 } },
    { $group: { _id: "$customerId", balance: { $last: "$balanceAfter" } } },
  ]);
  const byCustomer = new Map(balances.map((b) => [String(b._id), b.balance]));
  return customers.map((c) => customerView(c, byCustomer.get(String(c._id)) ?? 0));
}

export async function createCustomer(actor: AuthUser, storeId: string, input: {
  name: string; phone: string; email: string; address: string; gstin: string; stateCode: string; creditLimit: number;
}) {
  if (input.phone && (await Customer.exists({ storeId, phone: input.phone }))) {
    throw new HttpError(409, "A customer with this phone number already exists in this store.");
  }
  const customer = await Customer.create({ ...input, storeId });
  await writeAudit({ actor, action: "customer_created", target: input.name, storeId });
  return customerView(customer.toObject());
}

export async function updateCustomer(actor: AuthUser, storeId: string, id: string, changes: Record<string, unknown>) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Customer not found.");
  const customer = await Customer.findOne({ _id: id, storeId });
  if (!customer) throw new HttpError(404, "Customer not found.");
  if (typeof changes.phone === "string" && changes.phone && changes.phone !== customer.phone) {
    if (await Customer.exists({ storeId, phone: changes.phone, _id: { $ne: id } })) {
      throw new HttpError(409, "Another customer in this store already uses this phone number.");
    }
  }
  Object.assign(customer, changes);
  await customer.save();
  await writeAudit({ actor, action: "customer_updated", target: customer.name, storeId });
  return customerView(customer.toObject(), await currentBalance(customer._id));
}

export async function customerDetail(actor: AuthUser, storeId: string, id: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Customer not found.");
  const customer = await Customer.findOne({ _id: id, storeId }).lean();
  if (!customer) throw new HttpError(404, "Customer not found.");
  const [invoices, ledger] = await Promise.all([
    Invoice.find({ customerId: customer._id, storeId }).sort({ createdAt: -1 }).limit(50).lean(),
    CustomerLedger.find({ customerId: customer._id, storeId }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  const cashTotal = round2(invoices.filter((i) => i.paymentMode !== "credit" && i.status === "active").reduce((t, i) => t + i.grandTotal, 0));
  const creditTotal = round2(invoices.filter((i) => i.paymentMode === "credit" && i.status === "active").reduce((t, i) => t + i.grandTotal, 0));
  return {
    customer: customerView(customer, await currentBalance(customer._id)),
    cashPurchases: cashTotal,
    creditPurchases: creditTotal,
    invoices: invoices.map((i) => invoiceView(i)),
    ledger: ledger.map((l) => ({
      id: String(l._id), type: l.type, amount: l.amount, balanceAfter: l.balanceAfter, reference: l.reference, note: l.note, actorEmail: l.actorEmail, createdAt: l.createdAt,
    })),
  };
}

// Records money received from a customer against their credit balance.
export async function recordPayment(actor: AuthUser, storeId: string, id: string, amount: number, mode: string, note: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Customer not found.");
  const customer = await Customer.findOne({ _id: id, storeId }).lean();
  if (!customer) throw new HttpError(404, "Customer not found.");

  const balance = await currentBalance(customer._id);
  if (amount > balance) throw new HttpError(422, `The customer owes ₹${balance}. Payment cannot be more than this.`);

  const seq = await nextSequence(`payment:${storeId}`);
  const reference = `RCPT-${String(seq).padStart(5, "0")}`;
  await CustomerLedger.create({
    storeId, customerId: customer._id, type: "payment", amount: -round2(amount), balanceAfter: round2(balance - amount),
    reference, note: note || `Received by ${mode}`, paymentMode: mode as "cash" | "upi" | "card", actorEmail: actor.email,
  });
  await writeAudit({ actor, action: "customer_payment", target: customer.name, details: `₹${round2(amount)} ${mode} ${reference}`, storeId });
  return { reference, balance: round2(balance - amount) };
}

export type LedgerRow = {
  date: Date;
  type: "sale" | "received" | "payment" | "cancelled";
  reference: string;
  description: string;
  paymentMode: string;
  invoiceId: string | null;
  debit: number;   // amount billed to the customer
  credit: number;  // amount received or reversed
  balance: number; // what the customer owes after this row
};

// Every bill, payment and cancellation for one customer, in date order, with a running balance.
// Cash, UPI and card bills are shown too, so the ledger gives the full picture, not only credit.
export async function customerLedger(storeId: string, customerId: string, from?: string, to?: string) {
  if (!mongoose.isValidObjectId(customerId)) throw new HttpError(404, "Customer not found.");
  const customer = await Customer.findOne({ _id: customerId, storeId }).lean();
  if (!customer) throw new HttpError(404, "Customer not found.");

  const invoices = await Invoice.find({ customerId: customer._id, storeId }).lean();
  const payments = await CustomerLedger.find({ customerId: customer._id, storeId, type: "payment" }).lean();

  type Event = Omit<LedgerRow, "balance"> & { order: number };
  const events: Event[] = [];
  for (const inv of invoices) {
    const description = inv.lines.map((l) => `${l.name} × ${l.quantity} ${l.unit}`).join(", ");
    events.push({
      date: inv.createdAt, type: "sale", reference: inv.invoiceNo, description, paymentMode: inv.paymentMode,
      invoiceId: String(inv._id), debit: inv.grandTotal, credit: 0, order: 0,
    });
    if (inv.paidAmount > 0) {
      events.push({
        date: inv.createdAt, type: "received", reference: inv.invoiceNo, description: `Received at sale (${inv.paymentMode.toUpperCase()})`,
        paymentMode: inv.paymentMode, invoiceId: String(inv._id), debit: 0, credit: inv.paidAmount, order: 1,
      });
    }
    if (inv.status === "cancelled") {
      // Only the part still owed is reversed here. The amount paid at the sale is not refunded by this step.
      events.push({
        date: inv.cancelledAt ?? inv.updatedAt ?? inv.createdAt, type: "cancelled", reference: inv.invoiceNo,
        description: `Cancelled: ${inv.cancelReason}`, paymentMode: inv.paymentMode, invoiceId: String(inv._id),
        debit: 0, credit: inv.dueAmount, order: 2,
      });
    }
  }
  for (const p of payments) {
    events.push({
      date: p.createdAt, type: "payment", reference: p.reference, description: p.note || "Payment received",
      paymentMode: "", invoiceId: null, debit: 0, credit: round2(-p.amount), order: 3,
    });
  }
  events.sort((a, b) => a.date.getTime() - b.date.getTime() || a.order - b.order);

  const range = istDayRange(from, to);
  let balance = 0;
  const rows: LedgerRow[] = [];
  let openingBalance = 0;
  for (const e of events) {
    balance = round2(balance + e.debit - e.credit);
    if (range.$gte && e.date < range.$gte) {
      openingBalance = balance;
      continue;
    }
    if (range.$lte && e.date > range.$lte) continue;
    const { order: _order, ...row } = e;
    rows.push({ ...row, balance });
  }
  // When the period starts after the last event before it, the opening balance is the running balance at that point.
  if (range.$gte && events.length === 0) openingBalance = 0;

  const totals = rows.reduce(
    (t, r) => ({ debit: round2(t.debit + r.debit), credit: round2(t.credit + r.credit) }),
    { debit: 0, credit: 0 },
  );

  return {
    customer: { id: String(customer._id), name: customer.name, phone: customer.phone, address: customer.address, creditLimit: customer.creditLimit },
    period: { from: from ?? null, to: to ?? null },
    openingBalance,
    rows,
    totals,
    closingBalance: round2(rows.length ? rows[rows.length - 1]!.balance : openingBalance),
  };
}
