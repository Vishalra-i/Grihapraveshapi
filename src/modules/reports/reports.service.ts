import mongoose from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { istDateKey, istDayRange } from "../../lib/dates.js";
import { round2 } from "../../lib/money.js";
import { Customer } from "../../models/Customer.js";
import { CustomerLedger } from "../../models/CustomerLedger.js";
import { Invoice } from "../../models/Invoice.js";
import { Item } from "../../models/Item.js";
import { Stock } from "../../models/Stock.js";
import { Store } from "../../models/Store.js";

export type GroupBy = "day" | "item" | "category" | "payment" | "customer";

export type SalesRow = {
  key: string;
  label: string;
  invoices: number;
  quantity: number;
  gross: number;
  discount: number;
  taxable: number;
  tax: number;
  total: number;
  paid: number;
  due: number;
};

const emptyRow = (key: string, label: string): SalesRow => ({ key, label, invoices: 0, quantity: 0, gross: 0, discount: 0, taxable: 0, tax: 0, total: 0, paid: 0, due: 0 });

async function storeInfo(storeId: string) {
  const store = await Store.findById(storeId).lean();
  if (!store) throw new HttpError(404, "Store not found.");
  return { name: store.name, address: store.address, phone: store.phone, gstin: store.gstin, gstEnabled: store.gstEnabled, status: store.status };
}

// Sales for a date range. Cancelled invoices are excluded from totals and counted separately.
export async function salesReport(storeId: string, options: { from?: string; to?: string; groupBy: GroupBy }) {
  const store = await storeInfo(storeId);
  const range = istDayRange(options.from, options.to);
  const invoices = await Invoice.find({
    storeId: new mongoose.Types.ObjectId(storeId),
    ...(range.$gte || range.$lte ? { createdAt: range } : {}),
  }).sort({ createdAt: 1 }).lean();

  const active = invoices.filter((i) => i.status === "active");
  const cancelled = invoices.length - active.length;
  const groups = new Map<string, SalesRow>();

  const bump = (row: SalesRow, src: { quantity?: number; gross?: number; discount?: number; taxable?: number; tax?: number; total?: number; paid?: number; due?: number }) => {
    row.quantity += src.quantity ?? 0;
    row.gross += src.gross ?? 0;
    row.discount += src.discount ?? 0;
    row.taxable += src.taxable ?? 0;
    row.tax += src.tax ?? 0;
    row.total += src.total ?? 0;
    row.paid += src.paid ?? 0;
    row.due += src.due ?? 0;
  };

  if (options.groupBy === "item" || options.groupBy === "category") {
    for (const inv of active) {
      for (const line of inv.lines) {
        const key = options.groupBy === "item" ? String(line.itemId) : (line.categoryName || "Uncategorised");
        const label = options.groupBy === "item" ? `${line.name} (${line.sku})` : key;
        const row = groups.get(key) ?? emptyRow(key, label);
        row.invoices = (row.invoices ?? 0);
        bump(row, {
          quantity: line.quantity,
          gross: line.grossAmount,
          discount: line.discountAmount,
          taxable: line.taxableValue,
          tax: line.taxAmount,
          total: line.lineTotal,
        });
        groups.set(key, row);
      }
    }
    // Count invoices per group once.
    for (const inv of active) {
      const seen = new Set<string>();
      for (const line of inv.lines) {
        const key = options.groupBy === "item" ? String(line.itemId) : (line.categoryName || "Uncategorised");
        if (!seen.has(key)) {
          seen.add(key);
          groups.get(key)!.invoices += 1;
        }
      }
    }
  } else {
    for (const inv of active) {
      let key: string;
      let label: string;
      if (options.groupBy === "day") {
        key = istDateKey(inv.createdAt);
        label = key;
      } else if (options.groupBy === "payment") {
        key = inv.paymentMode;
        label = inv.paymentMode.toUpperCase();
      } else {
        key = inv.customerId ? String(inv.customerId) : `walkin:${inv.customerName}`;
        label = inv.customerPhone ? `${inv.customerName} (${inv.customerPhone})` : inv.customerName;
      }
      const row = groups.get(key) ?? emptyRow(key, label);
      row.invoices += 1;
      row.quantity += inv.lines.reduce((t, l) => t + l.quantity, 0);
      bump(row, {
        gross: inv.lines.reduce((t, l) => t + l.grossAmount, 0),
        discount: inv.discountTotal,
        taxable: inv.subtotal,
        tax: inv.taxTotal,
        total: inv.grandTotal,
        paid: inv.paidAmount,
        due: inv.dueAmount,
      });
      groups.set(key, row);
    }
  }

  const rows = [...groups.values()]
    .map((r) => ({ ...r, gross: round2(r.gross), discount: round2(r.discount), taxable: round2(r.taxable), tax: round2(r.tax), total: round2(r.total), paid: round2(r.paid), due: round2(r.due), quantity: Number(r.quantity.toFixed(3)) }))
    .sort((a, b) => (options.groupBy === "day" ? a.key.localeCompare(b.key) : b.total - a.total));

  const totals = rows.reduce(
    (t, r) => ({
      invoices: t.invoices + (options.groupBy === "item" || options.groupBy === "category" ? 0 : r.invoices),
      gross: round2(t.gross + r.gross), discount: round2(t.discount + r.discount), taxable: round2(t.taxable + r.taxable),
      tax: round2(t.tax + r.tax), total: round2(t.total + r.total), paid: round2(t.paid + r.paid), due: round2(t.due + r.due),
    }),
    { invoices: 0, gross: 0, discount: 0, taxable: 0, tax: 0, total: 0, paid: 0, due: 0 },
  );
  if (options.groupBy === "item" || options.groupBy === "category") {
    totals.invoices = active.length;
  }

  return {
    store: { id: storeId, name: store.name, gstEnabled: store.gstEnabled },
    period: { from: options.from ?? null, to: options.to ?? null },
    groupBy: options.groupBy,
    rows,
    totals,
    cancelledInvoices: cancelled,
    note: options.groupBy === "item" || options.groupBy === "category"
      ? "Item and category totals are before round-off."
      : "Totals include round-off, so they can differ slightly from the sum of item totals.",
  };
}

// Stock for a store. Cost value is shown only when the caller is allowed to see it.
export async function stockReport(storeId: string, canSeeCost: boolean) {
  const store = await storeInfo(storeId);
  const [items, stocks] = await Promise.all([
    Item.find({ isActive: true }).populate("categoryId", "name").sort({ name: 1 }).lean(),
    Stock.find({ storeId: new mongoose.Types.ObjectId(storeId) }).lean(),
  ]);
  const byItem = new Map(stocks.map((s) => [String(s.itemId), s]));
  const rows = items.map((item) => {
    const stock = byItem.get(String(item._id));
    const quantity = stock?.quantity ?? 0;
    const lowStockLevel = stock?.lowStockLevel ?? 0;
    const category = item.categoryId as unknown as { name?: string } | null;
    const row: Record<string, unknown> = {
      sku: item.sku,
      name: item.name,
      category: category?.name ?? "",
      unit: item.unit,
      quantity,
      lowStockLevel,
      isLow: quantity <= lowStockLevel,
      salePrice: item.salePrice,
      saleValue: round2(Math.max(quantity, 0) * item.salePrice),
    };
    if (canSeeCost) {
      row.purchasePrice = item.purchasePrice;
      row.costValue = round2(Math.max(quantity, 0) * item.purchasePrice);
    }
    return row;
  });
  const totals: Record<string, number> = {
    items: rows.length,
    saleValue: round2(rows.reduce((t, r) => t + (r.saleValue as number), 0)),
    lowStock: rows.filter((r) => r.isLow).length,
  };
  if (canSeeCost) totals.costValue = round2(rows.reduce((t, r) => t + ((r.costValue as number) ?? 0), 0));
  return { store: { id: storeId, name: store.name }, rows, totals, canSeeCost };
}

// Customer statement: purchases (cash and credit), payments, and the balance.
export async function customerStatement(storeId: string, customerId: string, options: { from?: string; to?: string }) {
  if (!mongoose.isValidObjectId(customerId)) throw new HttpError(404, "Customer not found.");
  const store = await storeInfo(storeId);
  const customer = await Customer.findOne({ _id: customerId, storeId }).lean();
  if (!customer) throw new HttpError(404, "Customer not found.");

  const range = istDayRange(options.from, options.to);
  const [invoices, ledgerAll] = await Promise.all([
    Invoice.find({ customerId: customer._id, storeId, ...(range.$gte || range.$lte ? { createdAt: range } : {}) }).sort({ createdAt: 1 }).lean(),
    CustomerLedger.find({ customerId: customer._id, storeId }).sort({ createdAt: 1, _id: 1 }).lean(),
  ]);

  // Opening balance is everything before the period. Each ledger row already carries the running balance.
  const fromDate = range.$gte;
  const before = fromDate ? ledgerAll.filter((e) => e.createdAt < fromDate) : [];
  const openingBalance = round2(before.length ? before[before.length - 1]!.balanceAfter : 0);
  const periodLedger = ledgerAll.filter((e) => (!fromDate || e.createdAt >= fromDate) && (!range.$lte || e.createdAt <= range.$lte));
  const closingBalance = round2(periodLedger.length ? periodLedger[periodLedger.length - 1]!.balanceAfter : openingBalance);

  const activeInvoices = invoices.filter((i) => i.status === "active");
  const cashPurchases = round2(activeInvoices.filter((i) => i.paymentMode !== "credit").reduce((t, i) => t + i.grandTotal, 0));
  const creditPurchases = round2(activeInvoices.filter((i) => i.paymentMode === "credit").reduce((t, i) => t + i.grandTotal, 0));
  const payments = round2(-periodLedger.filter((e) => e.type === "payment").reduce((t, e) => t + e.amount, 0));

  return {
    store: { id: storeId, name: store.name, address: store.address, phone: store.phone, gstin: store.gstin, gstEnabled: store.gstEnabled },
    customer: { id: String(customer._id), name: customer.name, phone: customer.phone, gstin: customer.gstin, address: customer.address, creditLimit: customer.creditLimit },
    period: { from: options.from ?? null, to: options.to ?? null },
    summary: { openingBalance, cashPurchases, creditPurchases, payments, closingBalance },
    purchases: invoices.map((i) => ({
      id: String(i._id),
      date: i.createdAt,
      invoiceNo: i.invoiceNo,
      items: i.lines.map((l) => `${l.name} × ${l.quantity} ${l.unit}`).join(", "),
      paymentMode: i.paymentMode,
      total: i.grandTotal,
      paid: i.paidAmount,
      due: i.dueAmount,
      status: i.status,
    })),
    ledger: periodLedger.map((e) => ({
      date: e.createdAt,
      type: e.type,
      reference: e.reference,
      note: e.note,
      amount: e.amount,
      balanceAfter: e.balanceAfter,
    })),
  };
}
