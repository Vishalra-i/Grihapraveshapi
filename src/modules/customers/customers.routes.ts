import { Router } from "express";
import { parse } from "../../lib/validate.js";
import { requireAuth, requirePermission, resolveStoreId } from "../../middleware/auth.js";
import { customerQuery, customerSchema, customerUpdateSchema, paymentSchema } from "./customers.schemas.js";
import * as service from "./customers.service.js";
import { customerStatement } from "../reports/reports.service.js";
import { renderStatementPdf } from "../reports/report-pdf.js";

export const customersRouter = Router();
customersRouter.use(requireAuth, requirePermission("customers:manage"));

customersRouter.get("/", async (req, res) => {
  const query = parse(customerQuery, req.query);
  const storeId = resolveStoreId(req.auth!, query.storeId);
  res.json({ customers: await service.listCustomers(storeId, query.search) });
});

customersRouter.post("/", async (req, res) => {
  const input = parse(customerSchema, req.body);
  const storeId = resolveStoreId(req.auth!, input.storeId);
  const { storeId: _ignored, ...data } = input;
  res.status(201).json({ customer: await service.createCustomer(req.auth!, storeId, data) });
});

customersRouter.get("/:id", async (req, res) => {
  const storeId = resolveStoreId(req.auth!, typeof req.query.storeId === "string" ? req.query.storeId : undefined);
  res.json(await service.customerDetail(req.auth!, storeId, req.params.id));
});

// Statement of account: purchases, payments and balance for a period. JSON, or PDF with ?format=pdf.
// Full ledger: every bill (cash, UPI, card and credit), amounts received, cancellations and payments, with the balance after each.
customersRouter.get("/:id/ledger", async (req, res) => {
  const storeId = resolveStoreId(req.auth!, typeof req.query.storeId === "string" ? req.query.storeId : undefined);
  const from = typeof req.query.from === "string" ? req.query.from : undefined;
  const to = typeof req.query.to === "string" ? req.query.to : undefined;
  res.json(await service.customerLedger(storeId, req.params.id, from, to));
});

customersRouter.get("/:id/statement", async (req, res) => {
  const storeId = resolveStoreId(req.auth!, typeof req.query.storeId === "string" ? req.query.storeId : undefined);
  const from = typeof req.query.from === "string" ? req.query.from : undefined;
  const to = typeof req.query.to === "string" ? req.query.to : undefined;
  const statement = await customerStatement(storeId, req.params.id, { from, to });
  if (req.query.format === "pdf") {
    const pdf = await renderStatementPdf(statement);
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="statement-${statement.customer.name.replace(/[^A-Za-z0-9]+/g, "-")}.pdf"`,
      "Cache-Control": "no-store",
    });
    res.send(pdf);
    return;
  }
  res.json(statement);
});

customersRouter.patch("/:id", async (req, res) => {
  const storeId = resolveStoreId(req.auth!, typeof req.body?.storeId === "string" ? req.body.storeId : undefined);
  const changes = parse(customerUpdateSchema, req.body);
  res.json({ customer: await service.updateCustomer(req.auth!, storeId, req.params.id, changes) });
});

customersRouter.post("/:id/payments", async (req, res) => {
  const input = parse(paymentSchema, req.body);
  const storeId = resolveStoreId(req.auth!, input.storeId);
  res.status(201).json(await service.recordPayment(req.auth!, storeId, req.params.id, input.amount, input.mode, input.note));
});
