import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { storesRouter } from "./modules/stores/stores.routes.js";
import { storeUsersRouter } from "./modules/store-users/store-users.routes.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";
import { categoriesRouter, itemsRouter } from "./modules/catalogue/catalogue.routes.js";
import { stockRouter } from "./modules/stock/stock.routes.js";
import { transfersRouter } from "./modules/transfers/transfers.routes.js";
import { invoicesRouter, saleApprovalsRouter } from "./modules/invoices/invoices.routes.js";
import { customersRouter } from "./modules/customers/customers.routes.js";
import { purchaseRequestsRouter, purchasesRouter } from "./modules/purchases/purchases.routes.js";
import { dashboardRouter } from "./modules/dashboard/dashboard.routes.js";
import { reportsRouter } from "./modules/reports/reports.routes.js";


import helmetImport from "helmet";

const helmet = helmetImport as unknown as () => express.RequestHandler;

export type AppOptions = { loginLimit?: number };

export function createApp(options: AppOptions = {}) {
  const app = express();

  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(helmet());// important to use helmet before cors, otherwise cors will not work properly
  app.use(
    cors({
      origin(origin, callback) {
        // Requests without an Origin header (mobile apps, server tools) are allowed. Browsers must match the list.
        callback(null, !origin || env.corsOrigins.includes(origin));
      },
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  app.get("/", (_req, res) => {
    res.json({ status: "ok", service: "griha-api", time: new Date().toISOString() });
  });

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "griha-api", time: new Date().toISOString() });
  });

  app.use("/api/auth", authRouter(options.loginLimit));
  app.use("/api/stores", storesRouter);
  app.use("/api/store-users", storeUsersRouter);
  app.use("/api/categories", categoriesRouter);
  app.use("/api/items", itemsRouter);
  app.use("/api/stock", stockRouter);
  app.use("/api/transfers", transfersRouter);
  app.use("/api/invoices", invoicesRouter);
  app.use("/api/sale-approvals", saleApprovalsRouter);
  app.use("/api/customers", customersRouter);
  app.use("/api/purchases", purchasesRouter);
  app.use("/api/purchase-requests", purchaseRequestsRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/reports", reportsRouter);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
