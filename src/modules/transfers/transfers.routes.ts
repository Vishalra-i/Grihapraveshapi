import { Router } from "express";
import { parse } from "../../lib/validate.js";
import { requireAuth, requirePermission, requireSuperadmin } from "../../middleware/auth.js";
import { createTransferSchema, listTransfersQuery, reviewSchema } from "./transfers.schemas.js";
import * as service from "./transfers.service.js";

export const transfersRouter = Router();
transfersRouter.use(requireAuth);

transfersRouter.get("/", requirePermission("stock:view"), async (req, res) => {
  const query = parse(listTransfersQuery, req.query);
  res.json({ transfers: await service.listTransfers(req.auth!, query) });
});

transfersRouter.get("/:id", requirePermission("stock:view"), async (req, res) => {
  res.json({ transfer: await service.getTransfer(req.auth!, req.params.id) });
});

// Store managers request transfers out of their store. The superadmin can request for any store.
transfersRouter.post("/", requirePermission("transfers:request"), async (req, res) => {
  const input = parse(createTransferSchema, req.body);
  res.status(201).json({ transfer: await service.createTransfer(req.auth!, input) });
});

transfersRouter.post("/:id/cancel", requirePermission("transfers:request"), async (req, res) => {
  res.json({ transfer: await service.cancelTransfer(req.auth!, req.params.id) });
});

// Only the superadmin reviews transfers. Stock moves only when a transfer is approved.
transfersRouter.post("/:id/approve", requireSuperadmin, async (req, res) => {
  const input = parse(reviewSchema, req.body ?? {});
  res.json({ transfer: await service.approveTransfer(req.auth!, req.params.id, input.note) });
});

transfersRouter.post("/:id/reject", requireSuperadmin, async (req, res) => {
  const input = parse(reviewSchema, req.body ?? {});
  res.json({ transfer: await service.rejectTransfer(req.auth!, req.params.id, input.note) });
});
