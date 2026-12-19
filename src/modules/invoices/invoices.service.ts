import mongoose, { type ClientSession } from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { writeAudit } from "../../lib/audit.js";
import { financialYear, priceLine, round2 } from "../../lib/money.js";
import { nextSequence } from "../../lib/sequence.js";
import { roundQty } from "../../lib/number.js";
import type { AuthUser } from "../../middleware/auth.js";
import { Customer } from "../../models/Customer.js";
import { CustomerLedger } from "../../models/CustomerLedger.js";
import { Invoice } from "../../models/Invoice.js";
import { Item } from "../../models/Item.js";
import { Stock } from "../../models/Stock.js";
import { Store } from "../../models/Store.js";
import { applyMovement } from "../stock/stock.core.js";

export type InvoiceLineInput = {
  itemId: string;
  quantity: number;
  discountType: "percent" | "amount";
  discountValue: number;
};

export type InvoiceInput = {
  storeId?: string;
  customerId?: string;
  newCustomer?: { name: string; phone: string; address?: string; creditLimit: number };
  customerName: string;
  deliveryAddress?: string;
  roundOffMode: "none" | "auto" | "manual";
  roundOffAmount: number;
  paymentMode: "cash" | "upi" | "card" | "credit";
  paidAmount?: number;
  placeOfSupplyState: string;
  note: string;
  lines: InvoiceLineInput[];
};

// Old clients send discountPercent. Normalise it to the new fields.
export function normaliseLines(lines: (Partial<InvoiceLineInput> & { itemId: string; quantity: number; discountPercent?: number })[]): InvoiceLineInput[] {
  return lines.map((l) => ({
    itemId: l.itemId,
    quantity: l.quantity,
    discountType: l.discountType ?? "percent",
    discountValue: l.discountValue ?? l.discountPercent ?? 0,
  }));
}

type LeanCustomer = { _id: mongoose.Types.ObjectId; name: string; phone: string; gstin: string; stateCode: string; creditLimit: number };

export type Shortage = { itemId: string; name: string; unit: string; available: number; needed: number };

// Accepts a Mongoose document or a lean object. Both are read the same way.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function invoiceView(inv: any) {
  return {
    id: String(inv._id),
    storeId: String(inv.storeId),
    invoiceNo: inv.invoiceNo,
    financialYear: inv.financialYear,
    customerId: inv.customerId ? String(inv.customerId) : null,
    customerName: inv.customerName,
    customerPhone: inv.customerPhone,
    customerGstin: inv.customerGstin,
    deliveryAddress: inv.deliveryAddress ?? "",
    placeOfSupplyState: inv.placeOfSupplyState,
    gstEnabled: inv.gstEnabled,
    isInterState: inv.isInterState,
    lines: inv.lines.map((l: any) => ({
      itemId: String(l.itemId), sku: l.sku, name: l.name, unit: l.unit, hsnCode: l.hsnCode, quantity: l.quantity,
      unitPrice: l.unitPrice, discountPercent: l.discountPercent, discountType: l.discountType ?? "percent", discountValue: l.discountValue ?? 0,
      categoryName: l.categoryName ?? "", gstRate: l.gstRate, discountAmount: l.discountAmount,
      taxableValue: l.taxableValue, cgst: l.cgst, sgst: l.sgst, igst: l.igst, taxAmount: l.taxAmount, lineTotal: l.lineTotal,
    })),
    subtotal: inv.subtotal,
    roundOff: inv.roundOff ?? 0,
    roundOffMode: inv.roundOffMode ?? "none",
    discountTotal: inv.discountTotal,
    taxTotal: inv.taxTotal,
    cgstTotal: inv.cgstTotal,
    sgstTotal: inv.sgstTotal,
    igstTotal: inv.igstTotal,
    grandTotal: inv.grandTotal,
    paymentMode: inv.paymentMode,
    paidAmount: inv.paidAmount,
    dueAmount: inv.dueAmount,
    approvedOversell: inv.approvedOversell,
    status: inv.status,
    cancelledAt: inv.cancelledAt ?? null,
    cancelReason: inv.cancelReason,
    createdByEmail: inv.createdByEmail,
    note: inv.note,
    createdAt: inv.createdAt,
  };
}

// Finds every line that needs more stock than the store has, so the user sees them all at once.
export async function findShortages(storeId: string, lines: { itemId: string; quantity: number }[], items: Map<string, { name: string; unit: string }>): Promise<Shortage[]> {
  const stocks = await Stock.find({ storeId, itemId: { $in: lines.map((l) => new mongoose.Types.ObjectId(l.itemId)) } }).lean();
  const available = new Map(stocks.map((s) => [String(s.itemId), s.quantity]));
  const shortages: Shortage[] = [];
  for (const line of lines) {
    const have = available.get(line.itemId) ?? 0;
    if (have < line.quantity) {
      const item = items.get(line.itemId)!;
      shortages.push({ itemId: line.itemId, name: item.name, unit: item.unit, available: have, needed: line.quantity });
    }
  }
  return shortages;
}

export function shortageMessage(shortages: Shortage[]): string {
  return `Not enough stock: ${shortages.map((s) => `${s.name} (available ${s.available} ${s.unit}, needed ${s.needed} ${s.unit})`).join("; ")}.`;
}

// Creates an invoice inside the given transaction. Used directly for normal sales and after admin approval.
export async function createInvoiceInTx(
  session: ClientSession,
  actor: AuthUser,
  storeId: string,
  input: InvoiceInput,
  options: { allowNegative: boolean; approvedOversell: boolean },
) {
  const store = await Store.findById(storeId).session(session).lean();
  if (!store) throw new HttpError(404, "Store not found.");
  if (store.status !== "active") throw new HttpError(403, "This store is inactive.");

  // Customer: a saved customer, a new customer created now, or a walk-in name.
  if (input.customerId && input.newCustomer) throw new HttpError(422, "Choose an existing customer or add a new one, not both.");
  let customer: LeanCustomer | null = null;
  if (input.customerId) {
    if (!mongoose.isValidObjectId(input.customerId)) throw new HttpError(422, "Choose a valid customer.");
    customer = (await Customer.findOne({ _id: input.customerId, storeId }).session(session).lean()) as LeanCustomer | null;
    if (!customer) throw new HttpError(422, "Choose a customer of this store.");
  } else if (input.newCustomer) {
    const phone = input.newCustomer.phone;
    if (phone && (await Customer.exists({ storeId, phone }).session(session))) {
      throw new HttpError(409, "A customer with this phone number already exists. Choose them from the list.");
    }
    const [created] = await Customer.create(
      [{ storeId, name: input.newCustomer.name, phone, address: input.newCustomer.address ?? "", creditLimit: input.newCustomer.creditLimit }],
      { session },
    );
    customer = created!.toObject() as unknown as LeanCustomer;
  }
  if (input.paymentMode === "credit" && !customer) {
    throw new HttpError(422, "Credit sales need a saved customer. Add the customer first.");
  }

  // Items: each item appears once, with one discount.
  const seen = new Set<string>();
  for (const line of input.lines) {
    if (!mongoose.isValidObjectId(line.itemId)) throw new HttpError(422, "Choose valid items.");
    if (seen.has(line.itemId)) throw new HttpError(422, "An item appears twice on this sale. Combine the lines into one.");
    seen.add(line.itemId);
  }
  const merged = new Map<string, InvoiceLineInput>(input.lines.map((l) => [l.itemId, { ...l, quantity: roundQty(l.quantity) }]));
  const itemDocs = await Item.find({ _id: { $in: [...merged.keys()] } }).populate("categoryId").session(session).lean();
  if (itemDocs.length !== merged.size) throw new HttpError(404, "One of the items was not found.");
  const itemsById = new Map(itemDocs.map((i) => [String(i._id), i]));
  const itemInfo = new Map(itemDocs.map((i) => [String(i._id), { name: i.name, unit: i.unit }]));

  // Discount rules. A fixed amount is checked as the equivalent percentage of the line.
  for (const [itemId, line] of merged) {
    const item = itemsById.get(itemId)!;
    if (!item.isActive) throw new HttpError(422, `${item.name} is inactive and cannot be sold.`);
    // Amount discounts are per box. The check is against one box price.
    if (line.discountType === "amount" && line.discountValue > item.salePrice) {
      throw new HttpError(422, `Discount on ${item.name} (₹${line.discountValue} per box) is more than the box price (₹${item.salePrice}).`);
    }
    const percentEquivalent = line.discountType === "percent" ? line.discountValue : item.salePrice > 0 ? (line.discountValue / item.salePrice) * 100 : 0;
    const cap = item.maxDiscountPercent ?? store.maxDiscountPercent;
    if (percentEquivalent > cap + 1e-9) {
      throw new HttpError(422, `Discount on ${item.name} is above the ${cap}% allowed for this store.`);
    }
  }

  // Stock: all shortages are reported together, and nothing moves unless approved.
  if (!options.allowNegative) {
    const shortages = await findShortages(storeId, [...merged.values()].map((l) => ({ itemId: l.itemId, quantity: l.quantity })), itemInfo);
    if (shortages.length > 0) {
      throw new HttpError(409, shortageMessage(shortages), { shortages, approvalAvailable: true, code: "INSUFFICIENT_STOCK" });
    }
  }

  // Prices and tax.
  const gstEnabled = store.gstEnabled;
  const storeState = store.stateCode;
  const placeOfSupply = input.placeOfSupplyState || customer?.stateCode || storeState;
  const isInterState = gstEnabled && !!placeOfSupply && !!storeState && placeOfSupply !== storeState;

  const lines = [...merged.values()].map((l) => {
    const item = itemsById.get(l.itemId)!;
    const category = item.categoryId as unknown as { name?: string } | null;
    const amounts = priceLine({
      quantity: l.quantity,
      unitPrice: item.salePrice,
      discountPercent: l.discountType === "percent" ? l.discountValue : 0,
      discountAmount: l.discountType === "amount" ? round2(l.discountValue * l.quantity) : undefined,
      gstRate: item.gstRate,
      gstEnabled,
      priceIncludesGst: store.priceIncludesGst,
      intraState: !isInterState,
    });
    const gross = amounts.grossAmount;
    return {
      itemId: item._id,
      sku: item.sku,
      name: item.name,
      unit: item.unit,
      hsnCode: item.hsnCode,
      quantity: l.quantity,
      unitPrice: item.salePrice,
      discountType: l.discountType,
      discountValue: l.discountValue,
      discountPercent: gross > 0 ? round2((amounts.discountAmount / gross) * 100) : 0,
      gstRate: gstEnabled ? item.gstRate : 0,
      categoryName: category?.name ?? "",
      ...amounts,
    };
  });

  const sum = (key: "grossAmount" | "discountAmount" | "taxableValue" | "taxAmount" | "cgst" | "sgst" | "igst" | "lineTotal") =>
    round2(lines.reduce((total, line) => total + line[key], 0));

  // Round-off: none, to the nearest rupee, or a manual adjustment of up to 10 rupees.
  const linesTotal = sum("lineTotal");
  let roundOff = 0;
  if (input.roundOffMode === "auto") roundOff = round2(Math.round(linesTotal) - linesTotal);
  if (input.roundOffMode === "manual") roundOff = round2(input.roundOffAmount);
  const grandTotal = round2(linesTotal + roundOff);
  if (grandTotal < 0) throw new HttpError(422, "The total cannot be negative.");

  const paidAmount = input.paymentMode === "credit" ? round2(input.paidAmount ?? 0) : grandTotal;
  if (input.paymentMode !== "credit" && input.paidAmount !== undefined && round2(input.paidAmount) !== grandTotal) {
    throw new HttpError(422, `Cash, UPI and card sales are paid in full (₹${grandTotal}).`);
  }
  if (paidAmount > grandTotal) throw new HttpError(422, "Paid amount cannot be more than the total.");
  const dueAmount = round2(grandTotal - paidAmount);

  // Credit limit: what the customer already owes plus this sale must stay within the limit.
  if (dueAmount > 0 && customer) {
    const [last] = await CustomerLedger.find({ customerId: customer._id }).sort({ createdAt: -1, _id: -1 }).limit(1).session(session).lean();
    const currentBalance = last?.balanceAfter ?? 0;
    if (customer.creditLimit > 0 && round2(currentBalance + dueAmount) > customer.creditLimit) {
      throw new HttpError(409, `This sale would take ${customer.name} over their credit limit of ₹${customer.creditLimit}. Current balance ₹${round2(currentBalance)}.`);
    }
  }

  // Number the invoice: prefix/financial year/sequence.
  const fy = financialYear(new Date());
  const seq = await nextSequence(`invoice:${storeId}:${fy}`, session);
  const prefix = store.invoicePrefix || store.code;
  const invoiceNo = `${prefix}/${fy}/${String(seq).padStart(5, "0")}`;

  // Move stock: one sale movement per line, in the same transaction.
  for (const line of lines) {
    await applyMovement(
      {
        storeId, itemId: String(line.itemId), itemName: line.name, unit: line.unit, type: "sale", change: -line.quantity,
        reference: invoiceNo, reason: options.approvedOversell ? "Sale approved beyond stock" : "Sale", actor, allowNegative: options.allowNegative,
      },
      session,
    );
  }

  const [invoice] = await Invoice.create(
    [
      {
        storeId,
        invoiceNo,
        financialYear: fy,
        customerId: customer?._id ?? null,
        customerName: customer?.name ?? (input.customerName || "Walk-in customer"),
        customerPhone: customer?.phone ?? "",
        customerGstin: customer?.gstin ?? "",
        deliveryAddress: input.deliveryAddress ?? "",
        placeOfSupplyState: placeOfSupply,
        gstEnabled,
        isInterState,
        lines,
        subtotal: sum("taxableValue"),
        discountTotal: sum("discountAmount"),
        taxTotal: sum("taxAmount"),
        cgstTotal: sum("cgst"),
        sgstTotal: sum("sgst"),
        igstTotal: sum("igst"),
        roundOff,
        roundOffMode: input.roundOffMode,
        grandTotal,
        paymentMode: input.paymentMode,
        paidAmount,
        dueAmount,
        approvedOversell: options.approvedOversell,
        status: "active",
        createdById: new mongoose.Types.ObjectId(actor.id),
        createdByEmail: actor.email,
        note: input.note,
      },
    ],
    { session },
  );

  if (customer && dueAmount > 0) {
    const [last] = await CustomerLedger.find({ customerId: customer._id }).sort({ createdAt: -1, _id: -1 }).limit(1).session(session).lean();
    const balanceAfter = round2((last?.balanceAfter ?? 0) + dueAmount);
    await CustomerLedger.create(
      [{ storeId: new mongoose.Types.ObjectId(storeId), customerId: customer._id, type: "sale", amount: dueAmount, balanceAfter, reference: invoiceNo, actorEmail: actor.email }],
      { session },
    );
  }

  return invoice!;
}

export async function createInvoice(actor: AuthUser, input: InvoiceInput) {
  const storeId = resolveSalesStore(actor, input.storeId);
  const session = await mongoose.startSession();
  try {
    const holder: { invoice?: InstanceType<typeof Invoice> } = {};
    await session.withTransaction(async () => {
      holder.invoice = await createInvoiceInTx(session, actor, storeId, input, { allowNegative: false, approvedOversell: false });
    });
    const invoice = holder.invoice;
    if (!invoice) throw new HttpError(500, "Sale did not complete.");
    await writeAudit({ actor, action: "invoice_created", target: invoice.invoiceNo, details: `₹${invoice.grandTotal} ${invoice.paymentMode}`, storeId });
    return invoiceView(invoice.toObject());
  } finally {
    await session.endSession();
  }
}

export function resolveSalesStore(actor: AuthUser, requested?: string): string {
  if (actor.role === "superadmin") {
    if (!requested || !mongoose.isValidObjectId(requested)) throw new HttpError(400, "A store must be specified.");
    return requested;
  }
  if (!actor.storeId) throw new HttpError(403, "Your account is not linked to a store.");
  if (requested && requested !== actor.storeId) throw new HttpError(403, "You can only sell from your own store.");
  return actor.storeId;
}

export async function listInvoices(actor: AuthUser, filter: { storeId?: string; status?: string; customerId?: string; from?: string; to?: string }) {
  const storeId = actor.role === "superadmin" ? filter.storeId : actor.storeId;
  const query: Record<string, unknown> = {};
  if (storeId) query.storeId = new mongoose.Types.ObjectId(storeId);
  if (filter.status) query.status = filter.status;
  if (filter.customerId && mongoose.isValidObjectId(filter.customerId)) query.customerId = new mongoose.Types.ObjectId(filter.customerId);
  if (filter.from || filter.to) {
    const range: Record<string, Date> = {};
    if (filter.from) range.$gte = new Date(`${filter.from}T00:00:00.000+05:30`);
    if (filter.to) range.$lte = new Date(`${filter.to}T23:59:59.999+05:30`);
    query.createdAt = range;
  }
  const rows = await Invoice.find(query).sort({ createdAt: -1 }).limit(200).lean();
  return rows.map((r) => invoiceView(r));
}

export async function getInvoice(actor: AuthUser, id: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Invoice not found.");
  const invoice = await Invoice.findById(id).lean();
  if (!invoice || (actor.role !== "superadmin" && String(invoice.storeId) !== actor.storeId)) {
    throw new HttpError(404, "Invoice not found.");
  }
  return invoiceView(invoice);
}

export async function cancelInvoice(actor: AuthUser, id: string, reason: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Invoice not found.");
  const session = await mongoose.startSession();
  try {
    const holder: { invoice?: InstanceType<typeof Invoice> } = {};
    await session.withTransaction(async () => {
      const invoice = await Invoice.findById(id).session(session);
      if (!invoice || (actor.role !== "superadmin" && String(invoice.storeId) !== actor.storeId)) {
        throw new HttpError(404, "Invoice not found.");
      }
      if (invoice.status !== "active") throw new HttpError(409, "This invoice is already cancelled.");

      for (const line of invoice.lines) {
        await applyMovement(
          {
            storeId: String(invoice.storeId), itemId: String(line.itemId), itemName: line.name, unit: line.unit,
            type: "sale_reversal", change: line.quantity, reference: invoice.invoiceNo, reason: `Cancelled: ${reason}`, actor,
          },
          session,
        );
      }
      if (invoice.customerId && invoice.dueAmount > 0) {
        const [last] = await CustomerLedger.find({ customerId: invoice.customerId }).sort({ createdAt: -1, _id: -1 }).limit(1).session(session).lean();
        await CustomerLedger.create(
          [{
            storeId: invoice.storeId, customerId: invoice.customerId, type: "adjustment" as const, amount: -invoice.dueAmount,
            balanceAfter: round2((last?.balanceAfter ?? 0) - invoice.dueAmount), reference: invoice.invoiceNo,
            note: `Invoice cancelled: ${reason}`, actorEmail: actor.email,
          }],
          { session },
        );
      }

      invoice.status = "cancelled";
      invoice.cancelledAt = new Date();
      invoice.cancelReason = reason;
      await invoice.save({ session });
      holder.invoice = invoice;
    });
    const cancelled = holder.invoice;
    if (!cancelled) throw new HttpError(500, "Cancellation did not complete.");
    await writeAudit({ actor, action: "invoice_cancelled", target: cancelled.invoiceNo, details: reason, storeId: String(cancelled.storeId) });
    return invoiceView(cancelled.toObject());
  } finally {
    await session.endSession();
  }
}
