import { Router } from "express";
import { z } from "zod";
import { parse } from "../../lib/validate.js";
import { requireAuth, requirePermission, resolveStoreId } from "../../middleware/auth.js";
import { toCsv } from "../../lib/csv.js";
import { salesReport, stockReport, type GroupBy } from "./reports.service.js";
import { renderSalesReportPdf, renderStockReportPdf } from "./report-pdf.js";
import { Store } from "../../models/Store.js";
import { HttpError } from "../../lib/errors.js";
import mongoose from "mongoose";
import { monthlyClosing } from "./monthly.service.js";

const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD").optional();

const salesQuery = z.object({
  storeId: z.string().optional(),
  from: dateText,
  to: dateText,
  groupBy: z.enum(["day", "item", "category", "payment", "customer"]).default("day"),
  format: z.enum(["json", "csv", "pdf"]).default("json"),
});

const stockQuery = z.object({
  storeId: z.string().optional(),
  format: z.enum(["json", "csv", "pdf"]).default("json"),
});

export const reportsRouter = Router();
reportsRouter.use(requireAuth, requirePermission("reports:view"));

async function storeForPdf(storeId: string) {
  if (!mongoose.isValidObjectId(storeId)) throw new HttpError(404, "Store not found.");
  const store = await Store.findById(storeId).lean();
  if (!store) throw new HttpError(404, "Store not found.");
  return { name: store.name, address: store.address, phone: store.phone, gstin: store.gstin };
}

function sendFile(res: import("express").Response, body: string | Buffer, type: string, name: string) {
  res.set({ "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" });
  res.send(body);
}

reportsRouter.get("/sales", async (req, res) => {
  const q = parse(salesQuery, req.query);
  const storeId = resolveStoreId(req.auth!, q.storeId);
  const report = await salesReport(storeId, { from: q.from, to: q.to, groupBy: q.groupBy as GroupBy });
  const stamp = new Date().toISOString().slice(0, 10);

  if (q.format === "csv") {
    const byItem = q.groupBy === "item" || q.groupBy === "category";
    const csv = byItem
      ? toCsv(["Name", "Quantity", "Gross", "Discount", "Tax", "Total"], report.rows.map((r) => [r.label, r.quantity, r.gross, r.discount, r.tax, r.total]))
      : toCsv(["Name", "Bills", "Discount", "Tax", "Total", "Paid", "Due"], report.rows.map((r) => [r.label, r.invoices, r.discount, r.tax, r.total, r.paid, r.due]));
    sendFile(res, csv, "text/csv; charset=utf-8", `sales-${q.groupBy}-${stamp}.csv`);
    return;
  }
  if (q.format === "pdf") {
    const pdf = await renderSalesReportPdf(await storeForPdf(storeId), report);
    sendFile(res, pdf, "application/pdf", `sales-${q.groupBy}-${stamp}.pdf`);
    return;
  }
  res.json(report);
});

// Monthly closing: sales, collections, expenses by category, and what is left after expenses.
reportsRouter.get("/monthly", async (req, res) => {
  const storeId = resolveStoreId(req.auth!, typeof req.query.storeId === "string" ? req.query.storeId : undefined);
  const month = typeof req.query.month === "string" ? req.query.month : "";
  res.json(await monthlyClosing(storeId, month));
});

reportsRouter.get("/stock", async (req, res) => {
  const q = parse(stockQuery, req.query);
  const storeId = resolveStoreId(req.auth!, q.storeId);
  // Cost values are for the superadmin only.
  const canSeeCost = req.auth!.role === "superadmin";
  const report = await stockReport(storeId, canSeeCost);
  const stamp = new Date().toISOString().slice(0, 10);

  if (q.format === "csv") {
    const headers = ["SKU", "Item", "Category", "Unit", "Quantity", "Low at", "Sale price", "Sale value"];
    if (canSeeCost) headers.push("Purchase price", "Cost value");
    const csv = toCsv(headers, report.rows.map((r) => {
      const base: unknown[] = [r.sku, r.name, r.category, r.unit, r.quantity, r.lowStockLevel, r.salePrice, r.saleValue];
      if (canSeeCost) base.push(r.purchasePrice, r.costValue);
      return base;
    }));
    sendFile(res, csv, "text/csv; charset=utf-8", `stock-${stamp}.csv`);
    return;
  }
  if (q.format === "pdf") {
    const pdf = await renderStockReportPdf(await storeForPdf(storeId), report);
    sendFile(res, pdf, "application/pdf", `stock-${stamp}.pdf`);
    return;
  }
  res.json(report);
});
