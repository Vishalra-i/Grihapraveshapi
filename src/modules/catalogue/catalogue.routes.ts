import { Router } from "express";
import { parse } from "../../lib/validate.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { categorySchema, categoryUpdateSchema, itemSchema, itemUpdateSchema } from "./catalogue.schemas.js";
import * as service from "./catalogue.service.js";

// Categories: everyone signed in can read; only the superadmin changes them.
export const categoriesRouter = Router();
categoriesRouter.use(requireAuth);

categoriesRouter.get("/", async (_req, res) => {
  res.json({ categories: await service.listCategories() });
});

categoriesRouter.post("/", requirePermission("catalogue:manage"), async (req, res) => {
  const input = parse(categorySchema, req.body);
  res.status(201).json({ category: await service.createCategory(req.auth!, input) });
});

categoriesRouter.patch("/:id", requirePermission("catalogue:manage"), async (req, res) => {
  const changes = parse(categoryUpdateSchema, req.body);
  res.json({ category: await service.updateCategory(req.auth!, req.params.id, changes) });
});

// Items: the catalogue is managed by the superadmin only. Store staff see stock through /api/stock.
export const itemsRouter = Router();
itemsRouter.use(requireAuth, requirePermission("catalogue:manage"));

itemsRouter.get("/", async (req, res) => {
  const search = typeof req.query.search === "string" ? req.query.search.slice(0, 100) : undefined;
  const includeInactive = req.query.includeInactive === "true";
  res.json({ items: await service.listItems(search, includeInactive) });
});

itemsRouter.post("/", async (req, res) => {
  const input = parse(itemSchema, req.body);
  res.status(201).json({ item: await service.createItem(req.auth!, input) });
});

itemsRouter.patch("/:id", async (req, res) => {
  const changes = parse(itemUpdateSchema, req.body);
  res.json({ item: await service.updateItem(req.auth!, req.params.id, changes) });
});
