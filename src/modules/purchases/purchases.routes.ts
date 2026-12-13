import { Router } from "express";
import { z } from "zod";
import { parse } from "../../lib/validate.js";
import { requireAuth, requirePermission, resolveStoreId } from "../../middleware/auth.js";
import * as service from "./purchases.service.js";

const storeQuery = z.object({ storeId: z.string().optional() });

const purchaseSchema = z.object({
  storeId: z.string().optional(),
  supplierName: z.string().trim().min(2, "Enter the supplier's name").max(120),
  supplierInvoiceNo: z.string().trim().max(60).default(""),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD"),
  lines: z
    .array(z.object({
      itemId: z.string().min(1, "Choose an item"),
      quantity: z.coerce.number().positive("Quantity must be more than zero").max(1_000_000),
      unitCost: z.coerce.number().min(0, "Cost cannot be negative").max(10_000_000),
    }))
    .min(1, "Add at least one item")
    .max(100),
});

const requestSchema = z.object({
  storeId: z.string().optional(),
  note: z.string().trim().max(500).default(""),
  lines: z.array(z.object({
    itemId: z.string().min(1, "Choose an item"),
    quantity: z.coerce.number().positive("Quantity must be more than zero").max(1_000_000),
  })).min(1, "Add at least one item").max(100),
});

export const purchasesRouter = Router();
purchasesRouter.use(requireAuth, requirePermission("purchases:create"));

purchasesRouter.get("/", async (req, res) => {
  const query = parse(storeQuery, req.query);
  res.json({ purchases: await service.listPurchases(resolveStoreId(req.auth!, query.storeId)) });
});

purchasesRouter.post("/", async (req, res) => {
  const input = parse(purchaseSchema, req.body);
  const storeId = resolveStoreId(req.auth!, input.storeId);
  res.status(201).json({ purchase: await service.createPurchase(req.auth!, storeId, input) });
});

purchasesRouter.get("/:id", async (req, res) => {
  const query = parse(storeQuery, req.query);
  res.json({ purchase: await service.getPurchase(resolveStoreId(req.auth!, query.storeId), req.params.id) });
});

export const purchaseRequestsRouter = Router();
purchaseRequestsRouter.use(requireAuth, requirePermission("purchase-requests:manage"));

purchaseRequestsRouter.get("/", async (req, res) => {
  const query = parse(storeQuery, req.query);
  res.json({ requests: await service.listPurchaseRequests(resolveStoreId(req.auth!, query.storeId)) });
});

purchaseRequestsRouter.post("/", async (req, res) => {
  const input = parse(requestSchema, req.body);
  const storeId = resolveStoreId(req.auth!, input.storeId);
  res.status(201).json({ request: await service.createPurchaseRequest(req.auth!, storeId, input) });
});

purchaseRequestsRouter.post("/:id/close", async (req, res) => {
  const query = parse(storeQuery, req.query);
  const storeId = resolveStoreId(req.auth!, query.storeId ?? (typeof req.body?.storeId === "string" ? req.body.storeId : undefined));
  res.json({ request: await service.closePurchaseRequest(req.auth!, storeId, req.params.id) });
});
