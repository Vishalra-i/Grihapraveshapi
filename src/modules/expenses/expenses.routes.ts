import { Router } from "express";
import { z } from "zod";
import { parse } from "../../lib/validate.js";
import { requireAuth, requirePermission, resolveStoreId } from "../../middleware/auth.js";
import { EXPENSE_CATEGORIES } from "../../models/Expense.js";
import * as service from "./expenses.service.js";

const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD");

const listQuery = z.object({ storeId: z.string().optional(), from: dateText.optional(), to: dateText.optional() });
const addSchema = z.object({
  storeId: z.string().optional(),
  date: dateText,
  category: z.enum(EXPENSE_CATEGORIES, { error: "Choose a category" }),
  amount: z.coerce.number({ error: "Enter the amount" }).min(0.01, "Amount must be more than zero").max(10_000_000),
  paidTo: z.string().trim().max(120).default(""),
  description: z.string().trim().max(300).default(""),
  paymentMode: z.enum(["cash", "upi", "card"], { error: "Choose how it was paid" }),
});

export const expensesRouter = Router();
expensesRouter.use(requireAuth, requirePermission("expenses:manage"));

expensesRouter.get("/", async (req, res) => {
  const q = parse(listQuery, req.query);
  const storeId = resolveStoreId(req.auth!, q.storeId);
  res.json({ expenses: await service.listExpenses(storeId, q.from, q.to) });
});

expensesRouter.post("/", async (req, res) => {
  const input = parse(addSchema, req.body);
  const storeId = resolveStoreId(req.auth!, input.storeId);
  res.status(201).json({ expense: await service.addExpense(req.auth!, storeId, input) });
});

// Only managers and the superadmin can delete an expense, and every deletion is logged.
expensesRouter.delete("/:id", requirePermission("day-closing:manage"), async (req, res) => {
  const storeId = resolveStoreId(req.auth!, typeof req.query.storeId === "string" ? req.query.storeId : undefined);
  res.json(await service.deleteExpense(req.auth!, storeId, req.params.id));
});
