import mongoose from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { istDayRange } from "../../lib/dates.js";
import { round2 } from "../../lib/money.js";
import { CustomerLedger } from "../../models/CustomerLedger.js";
import { Expense } from "../../models/Expense.js";
import { Invoice } from "../../models/Invoice.js";

// Month closing: sales and money collected, less expenses, for one month (IST).
export async function monthlyClosing(storeId: string, month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(422, "Use the month format YYYY-MM, with a month from 01 to 12.");
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(last).padStart(2, "0")}`;
  const range = istDayRange(from, to);
  const sid = new mongoose.Types.ObjectId(storeId);

  const invoices = await Invoice.find({ storeId: sid, createdAt: range }).lean();
  const active = invoices.filter((i) => i.status === "active");
  const billed = (mode: string) => round2(active.filter((i) => i.paymentMode === mode).reduce((t, i) => t + i.grandTotal, 0));
  const creditPaidNow = round2(active.filter((i) => i.paymentMode === "credit").reduce((t, i) => t + i.paidAmount, 0));

  const payments = await CustomerLedger.find({ storeId: sid, type: "payment", createdAt: range }).lean();
  const received = (mode: string) => round2(payments.filter((p) => p.paymentMode === mode).reduce((t, p) => t - p.amount, 0));

  const expenses = await Expense.find({ storeId: sid, date: { $gte: from, $lte: to } }).lean();
  const byCategory: Record<string, number> = {};
  for (const e of expenses) byCategory[e.category] = round2((byCategory[e.category] ?? 0) + e.amount);
  const expenseTotal = round2(expenses.reduce((t, e) => t + e.amount, 0));
  const cashExpenses = round2(expenses.filter((e) => e.paymentMode === "cash").reduce((t, e) => t + e.amount, 0));

  const collected = round2(billed("cash") + billed("upi") + billed("card") + creditPaidNow + received("cash") + received("upi") + received("card"));

  return {
    month,
    from,
    to,
    sales: {
      cash: billed("cash"),
      upi: billed("upi"),
      card: billed("card"),
      credit: billed("credit"),
      creditPaidNow,
      bills: active.length,
      cancelledBills: invoices.length - active.length,
    },
    payments: { cash: received("cash"), upi: received("upi"), card: received("card") },
    collected,
    expenses: { total: expenseTotal, cash: cashExpenses, byCategory },
    netAfterExpenses: round2(collected - expenseTotal),
    cashInDrawerForMonth: round2(billed("cash") + received("cash") - cashExpenses),
  };
}
