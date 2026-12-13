import { Router } from "express";
import { parse } from "../../lib/validate.js";
import { requireAuth, requirePermission, requireSuperadmin } from "../../middleware/auth.js";
import { cancelInvoiceSchema, invoiceInputSchema, listInvoicesQuery } from "./invoices.schemas.js";
import * as invoices from "./invoices.service.js";
import * as approvals from "./sale-approvals.service.js";
import { renderInvoicePdf } from "./invoice-pdf.js";
import { Invoice } from "../../models/Invoice.js";
import { Store } from "../../models/Store.js";
import { HttpError } from "../../lib/errors.js";
import mongoose from "mongoose";

export const invoicesRouter = Router();
invoicesRouter.use(requireAuth);

invoicesRouter.get("/", requirePermission("sales:create"), async (req, res) => {
  const query = parse(listInvoicesQuery, req.query);
  res.json({ invoices: await invoices.listInvoices(req.auth!, query) });
});

invoicesRouter.post("/", requirePermission("sales:create"), async (req, res) => {
  const input = parse(invoiceInputSchema, req.body);
  res.status(201).json({ invoice: await invoices.createInvoice(req.auth!, input) });
});

invoicesRouter.get("/:id", requirePermission("sales:create"), async (req, res) => {
  res.json({ invoice: await invoices.getInvoice(req.auth!, req.params.id) });
});

// Printable A4 invoice. Store staff can print invoices from their own store only.
invoicesRouter.get("/:id/pdf", requirePermission("sales:create"), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, "Invoice not found.");
  const invoice = await Invoice.findById(req.params.id).lean();
  if (!invoice || (req.auth!.role !== "superadmin" && String(invoice.storeId) !== req.auth!.storeId)) {
    throw new HttpError(404, "Invoice not found.");
  }
  const store = await Store.findById(invoice.storeId).lean();
  if (!store) throw new HttpError(404, "Store not found.");
  const pdf = await renderInvoicePdf(
    { name: store.name, address: store.address, phone: store.phone, gstin: store.gstin, gstEnabled: store.gstEnabled },
    invoice as unknown as Parameters<typeof renderInvoicePdf>[1],
  );
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `inline; filename="${invoice.invoiceNo.replace(/[^A-Za-z0-9-]/g, "_")}.pdf"`,
    "Cache-Control": "no-store",
  });
  res.send(pdf);
});

invoicesRouter.post("/:id/cancel", requirePermission("sales:cancel"), async (req, res) => {
  const input = parse(cancelInvoiceSchema, req.body);
  res.json({ invoice: await invoices.cancelInvoice(req.auth!, req.params.id, input.reason) });
});

export const saleApprovalsRouter = Router();
saleApprovalsRouter.use(requireAuth);

saleApprovalsRouter.get("/", requirePermission("sales:create"), async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const storeId = typeof req.query.storeId === "string" ? req.query.storeId : undefined;
  res.json({ requests: await approvals.listSaleApprovals(req.auth!, { status, storeId }) });
});

saleApprovalsRouter.post("/", requirePermission("sales:create"), async (req, res) => {
  const input = parse(invoiceInputSchema, req.body);
  res.status(201).json({ request: await approvals.requestSaleApproval(req.auth!, input) });
});

saleApprovalsRouter.get("/:id", requirePermission("sales:create"), async (req, res) => {
  res.json({ request: await approvals.getSaleApproval(req.auth!, req.params.id) });
});

saleApprovalsRouter.post("/:id/cancel", requirePermission("sales:create"), async (req, res) => {
  res.json({ request: await approvals.cancelSaleApproval(req.auth!, req.params.id) });
});

saleApprovalsRouter.post("/:id/approve", requireSuperadmin, async (req, res) => {
  const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : "";
  res.json(await approvals.approveSaleApproval(req.auth!, req.params.id, note));
});

saleApprovalsRouter.post("/:id/reject", requireSuperadmin, async (req, res) => {
  const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : "";
  res.json({ request: await approvals.rejectSaleApproval(req.auth!, req.params.id, note) });
});
