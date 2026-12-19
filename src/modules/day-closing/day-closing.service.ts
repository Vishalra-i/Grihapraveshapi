import mongoose from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { writeAudit } from "../../lib/audit.js";
import { round2 } from "../../lib/money.js";
import { istDayRange } from "../../lib/dates.js";
import type { AuthUser } from "../../middleware/auth.js";
import { CustomerLedger } from "../../models/CustomerLedger.js";
import { DayClosing } from "../../models/DayClosing.js";
import { Invoice } from "../../models/Invoice.js";
import { dayExpenseTotals } from "../expenses/expenses.service.js";

export type Summary = {
  date: string;
  cashSales: number;
  upiSales: number;
  cardSales: number;
  creditSales: number;
  creditPaidNow: number;
  paymentsCash: number;
  paymentsUpi: number;
  paymentsCard: number;
  totalCollected: number;
  expectedCash: number;
  invoiceCount: number;
  cancelledCount: number;
  expenses: number;
  cashExpenses: number;
};

// Totals for one IST day. Only active invoices count. Cancelled ones are shown as a count.
export async function daySummary(storeId: string, date: string): Promise<Summary> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(422, "Use the date format YYYY-MM-DD.");
  const range = istDayRange(date, date);
  const sid = new mongoose.Types.ObjectId(storeId);

  const invoices = await Invoice.find({ storeId: sid, createdAt: range }).lean();
  const active = invoices.filter((i) => i.status === "active");
  const sum = (list: typeof active, pick: (i: (typeof active)[number]) => number) =>
    round2(list.reduce((t, i) => t + pick(i), 0));

  const cash = active.filter((i) => i.paymentMode === "cash");
  const upi = active.filter((i) => i.paymentMode === "upi");
  const card = active.filter((i) => i.paymentMode === "card");
  const credit = active.filter((i) => i.paymentMode === "credit");

  const payments = await CustomerLedger.find({ storeId: sid, type: "payment", createdAt: range }).lean();
  const paid = (mode: string) => round2(payments.filter((p) => p.paymentMode === mode).reduce((t, p) => t - p.amount, 0));

  const cashSales = sum(cash, (i) => i.grandTotal);
  const upiSales = sum(upi, (i) => i.grandTotal);
  const cardSales = sum(card, (i) => i.grandTotal);
  const creditSales = sum(credit, (i) => i.grandTotal);
  const creditPaidNow = sum(credit, (i) => i.paidAmount);
  const paymentsCash = paid("cash");
  const paymentsUpi = paid("upi");
  const paymentsCard = paid("card");
  const exp = await dayExpenseTotals(storeId, date);

  return {
    date,
    cashSales,
    upiSales,
    cardSales,
    creditSales,
    creditPaidNow,
    paymentsCash,
    paymentsUpi,
    paymentsCard,
    totalCollected: round2(cashSales + upiSales + cardSales + creditPaidNow + paymentsCash + paymentsUpi + paymentsCard),
    // Cash expenses come out of the drawer, so they reduce the expected cash.
    expectedCash: round2(cashSales + paymentsCash - exp.cash),
    invoiceCount: active.length,
    cancelledCount: invoices.length - active.length,
    expenses: exp.total,
    cashExpenses: exp.cash,
  };
}

export function closingView(c: {
  _id: unknown; date: string; expectedCash: number; countedCash: number; difference: number; note: string;
  closedByEmail: string; closedAt: Date; cashSales: number; upiSales: number; cardSales: number; creditSales: number;
  creditPaidNow: number; paymentsCash: number; paymentsUpi: number; paymentsCard: number; invoiceCount: number;
}) {
  return {
    id: String(c._id), date: c.date, expectedCash: c.expectedCash, countedCash: c.countedCash, difference: c.difference,
    note: c.note, closedByEmail: c.closedByEmail, closedAt: c.closedAt, cashSales: c.cashSales, upiSales: c.upiSales,
    cardSales: c.cardSales, creditSales: c.creditSales, creditPaidNow: c.creditPaidNow, paymentsCash: c.paymentsCash,
    paymentsUpi: c.paymentsUpi, paymentsCard: c.paymentsCard, invoiceCount: c.invoiceCount,
  };
}

export async function getClosing(storeId: string, date: string) {
  const closing = await DayClosing.findOne({ storeId, date }).lean();
  return closing ? closingView(closing) : null;
}

export async function closeDay(actor: AuthUser, storeId: string, date: string, countedCash: number, note: string) {
  if (countedCash < 0) throw new HttpError(422, "Counted cash cannot be negative.");
  if (await DayClosing.exists({ storeId, date })) throw new HttpError(409, `The day ${date} is already closed.`);

  const s = await daySummary(storeId, date);
  const difference = round2(countedCash - s.expectedCash);
  const closing = await DayClosing.create({
    storeId,
    date,
    expectedCash: s.expectedCash,
    countedCash: round2(countedCash),
    difference,
    cashSales: s.cashSales,
    upiSales: s.upiSales,
    cardSales: s.cardSales,
    creditSales: s.creditSales,
    creditPaidNow: s.creditPaidNow,
    paymentsCash: s.paymentsCash,
    paymentsUpi: s.paymentsUpi,
    paymentsCard: s.paymentsCard,
    invoiceCount: s.invoiceCount,
    note,
    closedByEmail: actor.email,
    closedAt: new Date(),
  });
  await writeAudit({ actor, action: "day_closed", target: date, details: `expected ${s.expectedCash}, counted ${countedCash}, difference ${difference}`, storeId });
  return closingView(closing.toObject());
}

export async function listClosings(storeId: string) {
  const rows = await DayClosing.find({ storeId }).sort({ date: -1 }).limit(60).lean();
  return rows.map(closingView);
}
