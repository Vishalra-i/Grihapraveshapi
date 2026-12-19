import mongoose from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { writeAudit } from "../../lib/audit.js";
import { round2 } from "../../lib/money.js";
import type { AuthUser } from "../../middleware/auth.js";
import { EXPENSE_CATEGORIES, Expense } from "../../models/Expense.js";

export function expenseView(e: {
  _id: unknown; date: string; category: string; amount: number; paidTo: string; description: string;
  paymentMode: string; addedByEmail: string; createdAt?: Date;
}) {
  return {
    id: String(e._id), date: e.date, category: e.category, amount: e.amount, paidTo: e.paidTo,
    description: e.description, paymentMode: e.paymentMode, addedByEmail: e.addedByEmail, createdAt: e.createdAt,
  };
}

export async function listExpenses(storeId: string, from?: string, to?: string) {
  const query: Record<string, unknown> = { storeId: new mongoose.Types.ObjectId(storeId) };
  if (from || to) {
    const range: Record<string, string> = {};
    if (from) range.$gte = from;
    if (to) range.$lte = to;
    query.date = range;
  }
  const rows = await Expense.find(query).sort({ date: -1, createdAt: -1 }).limit(500).lean();
  return rows.map(expenseView);
}

export async function addExpense(actor: AuthUser, storeId: string, input: {
  date: string; category: (typeof EXPENSE_CATEGORIES)[number]; amount: number; paidTo: string; description: string; paymentMode: "cash" | "upi" | "card";
}) {
  const expense = await Expense.create({ ...input, storeId, amount: round2(input.amount), addedByEmail: actor.email });
  await writeAudit({ actor, action: "expense_added", target: input.category, details: `₹${round2(input.amount)} ${input.paymentMode} ${input.paidTo}`, storeId });
  return expenseView(expense.toObject());
}

export async function deleteExpense(actor: AuthUser, storeId: string, id: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Expense not found.");
  const removed = await Expense.findOneAndDelete({ _id: id, storeId }).lean();
  if (!removed) throw new HttpError(404, "Expense not found.");
  await writeAudit({ actor, action: "expense_deleted", target: removed.category, details: `₹${removed.amount}`, storeId });
  return { deleted: true };
}

// Expenses for a day, totals by source, and cash expenses (which come out of the drawer).
export async function dayExpenseTotals(storeId: string, date: string) {
  const rows = await Expense.find({ storeId: new mongoose.Types.ObjectId(storeId), date }).lean();
  const total = (mode?: string) => round2(rows.filter((r) => !mode || r.paymentMode === mode).reduce((t, r) => t + r.amount, 0));
  return { total: total(), cash: total("cash"), upi: total("upi"), card: total("card"), count: rows.length };
}
