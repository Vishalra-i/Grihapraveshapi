import { Router } from "express";
import { parse } from "../../lib/validate.js";
import { requireAuth, requirePermission, requireSuperadmin, resolveStoreId } from "../../middleware/auth.js";
import { adjustSchema, ledgerQuery, lowStockSchema, openingSchema, stockQuery } from "./stock.schemas.js";
import * as service from "./stock.service.js";

export const stockRouter = Router();
stockRouter.use(requireAuth);

// Stock for a store. Store staff see their own store; the superadmin names the store.
stockRouter.get("/", requirePermission("stock:view"), async (req, res) => {
  const query = parse(stockQuery, req.query);
  const storeId = resolveStoreId(req.auth!, query.storeId);
  const rows = await service.listStock(req.auth!, storeId, {
    search: query.search,
    lowOnly: query.lowOnly === "true",
  });
  res.json({ storeId, items: rows });
});

// Manual correction (count, damage, return). Cannot take stock below zero.
stockRouter.post("/adjust", requirePermission("stock:adjust"), async (req, res) => {
  const input = parse(adjustSchema, req.body);
  const storeId = resolveStoreId(req.auth!, input.storeId);
  res.json(await service.adjustStock(req.auth!, storeId, input.itemId, input.change, input.reason));
});

// Opening stock: superadmin only, and only before the item has any movements in that store.
stockRouter.put("/opening", requireSuperadmin, async (req, res) => {
  const input = parse(openingSchema, req.body);
  res.json(await service.setOpeningStock(req.auth!, input));
});

stockRouter.patch("/:itemId/low-level", requirePermission("stock:adjust"), async (req, res) => {
  const input = parse(lowStockSchema, req.body);
  const storeId = resolveStoreId(req.auth!, input.storeId);
  res.json(await service.setLowStockLevel(req.auth!, storeId, req.params.itemId, input.lowStockLevel));
});

stockRouter.get("/ledger", requirePermission("stock:view"), async (req, res) => {
  const query = parse(ledgerQuery, req.query);
  const storeId = resolveStoreId(req.auth!, query.storeId);
  res.json({ entries: await service.listLedger(storeId, query.itemId) });
});
