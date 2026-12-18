import { Router } from "express";
import { z } from "zod";
import { parse } from "../../lib/validate.js";
import { requireAuth, requirePermission, resolveStoreId } from "../../middleware/auth.js";
import * as service from "./day-closing.service.js";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD");

const query = z.object({ storeId: z.string().optional(), date: dateSchema });
const closeSchema = z.object({
  storeId: z.string().optional(),
  date: dateSchema,
  countedCash: z.coerce.number({ error: "Enter the cash you counted" }).min(0).max(10_000_000),
  note: z.string().trim().max(500).default(""),
});

export const dayClosingRouter = Router();
dayClosingRouter.use(requireAuth, requirePermission("day-closing:manage"));

// Totals for one day, plus the closing if it was already done.
dayClosingRouter.get("/", async (req, res) => {
  const q = parse(query, req.query);
  const storeId = resolveStoreId(req.auth!, q.storeId);
  res.json({
    summary: await service.daySummary(storeId, q.date),
    closing: await service.getClosing(storeId, q.date),
  });
});

dayClosingRouter.get("/history", async (req, res) => {
  const storeId = resolveStoreId(req.auth!, typeof req.query.storeId === "string" ? req.query.storeId : undefined);
  res.json({ closings: await service.listClosings(storeId) });
});

dayClosingRouter.post("/", async (req, res) => {
  const input = parse(closeSchema, req.body);
  const storeId = resolveStoreId(req.auth!, input.storeId);
  res.status(201).json({ closing: await service.closeDay(req.auth!, storeId, input.date, input.countedCash, input.note) });
});
