import { Router } from "express";
import { requireAuth, requirePermission, requireSuperadmin, resolveStoreId } from "../../middleware/auth.js";
import { allStoresDashboard, storeDashboard } from "./dashboard.service.js";

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

dashboardRouter.get("/store", requirePermission("dashboard:store"), async (req, res) => {
  const storeId = resolveStoreId(req.auth!, typeof req.query.storeId === "string" ? req.query.storeId : undefined);
  res.json(await storeDashboard(storeId));
});

dashboardRouter.get("/all", requireSuperadmin, async (_req, res) => {
  res.json(await allStoresDashboard());
});
