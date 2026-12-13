import { Router } from "express";
import { parse } from "../../lib/validate.js";
import { requireAuth, requireSuperadmin, resolveStoreId } from "../../middleware/auth.js";
import { createStoreSchema, updateStoreSchema } from "./stores.schemas.js";
import { createStore, getStore, listStoreDirectory, listStores, updateStore } from "./stores.service.js";

export const storesRouter = Router();

storesRouter.use(requireAuth);

// Superadmin: all stores.
storesRouter.get("/", requireSuperadmin, async (_req, res) => {
  res.json({ stores: await listStores() });
});

storesRouter.post("/", requireSuperadmin, async (req, res) => {
  const input = parse(createStoreSchema, req.body);
  res.status(201).json({ store: await createStore(req.auth!, input) });
});

// Active store names for any signed-in user. Must be declared before "/:id".
storesRouter.get("/directory", async (_req, res) => {
  res.json({ stores: await listStoreDirectory() });
});

// Store staff: their own store only. Superadmin: any store.
storesRouter.get("/:id", async (req, res) => {
  const storeId = resolveStoreId(req.auth!, req.params.id);
  res.json({ store: await getStore(storeId) });
});

storesRouter.patch("/:id", requireSuperadmin, async (req, res) => {
  const changes = parse(updateStoreSchema, req.body);
  res.json({ store: await updateStore(req.auth!, req.params.id, changes) });
});
