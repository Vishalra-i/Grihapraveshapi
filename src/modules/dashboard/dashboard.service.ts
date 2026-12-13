import mongoose from "mongoose";
import { istStartOf, round2 } from "../../lib/money.js";
import { Invoice } from "../../models/Invoice.js";
import { Item } from "../../models/Item.js";
import { Stock } from "../../models/Stock.js";
import { Store } from "../../models/Store.js";
import { invoiceView } from "../invoices/invoices.service.js";

const DAY_MS = 24 * 60 * 60 * 1000;

async function salesSince(storeId: mongoose.Types.ObjectId, since: Date) {
  const [row] = await Invoice.aggregate<{ total: number; count: number }>([
    { $match: { storeId, status: "active", createdAt: { $gte: since } } },
    { $group: { _id: null, total: { $sum: "$grandTotal" }, count: { $sum: 1 } } },
  ]);
  return { total: round2(row?.total ?? 0), count: row?.count ?? 0 };
}

// Store dashboard for the store manager.
export async function storeDashboard(storeId: string) {
  const id = new mongoose.Types.ObjectId(storeId);
  const now = new Date();
  const store = await Store.findById(id).select("name code").lean();
  if (!store) throw new Error("Store not found");

  const [today, month, allTime, stocks, items, recent] = await Promise.all([
    salesSince(id, istStartOf(now, "day")),
    salesSince(id, istStartOf(now, "month")),
    salesSince(id, new Date(0)),
    Stock.find({ storeId: id }).lean(),
    Item.find({ isActive: true }).select("name sku unit").lean(),
    Invoice.find({ storeId: id }).sort({ createdAt: -1 }).limit(5).lean(),
  ]);

  const itemInfo = new Map(items.map((i) => [String(i._id), i]));
  const activeStocks = stocks.filter((s) => itemInfo.has(String(s.itemId)));

  const lowStock = activeStocks
    .filter((s) => s.quantity <= s.lowStockLevel && s.quantity >= 0)
    .map((s) => ({ itemId: String(s.itemId), ...pick(itemInfo.get(String(s.itemId))!), quantity: s.quantity, lowStockLevel: s.lowStockLevel }));

  const negativeStock = activeStocks
    .filter((s) => s.quantity < 0)
    .map((s) => ({ itemId: String(s.itemId), ...pick(itemInfo.get(String(s.itemId))!), quantity: s.quantity }));

  // Items with stock that have not sold in the last 90 days.
  const since90 = new Date(now.getTime() - 90 * DAY_MS);
  const soldRecently = await Invoice.aggregate<{ _id: mongoose.Types.ObjectId }>([
    { $match: { storeId: id, status: "active", createdAt: { $gte: since90 } } },
    { $unwind: "$lines" },
    { $group: { _id: "$lines.itemId" } },
  ]);
  const soldSet = new Set(soldRecently.map((r) => String(r._id)));
  const notSold90Days = activeStocks
    .filter((s) => s.quantity > 0 && !soldSet.has(String(s.itemId)))
    .map((s) => ({ itemId: String(s.itemId), ...pick(itemInfo.get(String(s.itemId))!), quantity: s.quantity }));

  return {
    storeId,
    storeName: store.name,
    storeCode: store.code,
    todaySales: today.total,
    todayOrders: today.count,
    monthSales: month.total,
    monthOrders: month.count,
    allTimeSales: allTime.total,
    allTimeOrders: allTime.count,
    lowStockCount: lowStock.length,
    negativeStockCount: negativeStock.length,
    lowStock: lowStock.sort((a, b) => a.quantity - b.quantity).slice(0, 50),
    negativeStock,
    notSold90Days: notSold90Days.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 100),
    recentInvoices: recent.map((r) => invoiceView(r)),
  };
}

function pick(item: { name: string; sku: string; unit: string }) {
  return { name: item.name, sku: item.sku, unit: item.unit };
}

// All stores for the superadmin.
export async function allStoresDashboard() {
  const now = new Date();
  const stores = await Store.find().sort({ name: 1 }).select("name code status gstEnabled").lean();
  const rows = await Promise.all(
    stores.map(async (store) => {
      const id = store._id as mongoose.Types.ObjectId;
      const [today, month, allTime, low] = await Promise.all([
        salesSince(id, istStartOf(now, "day")),
        salesSince(id, istStartOf(now, "month")),
        salesSince(id, new Date(0)),
        Stock.aggregate<{ count: number }>([
          { $match: { storeId: id } },
          { $lookup: { from: "items", localField: "itemId", foreignField: "_id", as: "item" } },
          { $unwind: "$item" },
          { $match: { "item.isActive": true, $expr: { $lte: ["$quantity", "$lowStockLevel"] } } },
          { $count: "count" },
        ]),
      ]);
      return {
        storeId: String(id),
        name: store.name,
        code: store.code,
        status: store.status,
        gstEnabled: store.gstEnabled,
        todaySales: today.total,
        todayOrders: today.count,
        monthSales: month.total,
        allTimeSales: allTime.total,
        allTimeOrders: allTime.count,
        lowStockCount: low[0]?.count ?? 0,
      };
    }),
  );
  const totals = rows.reduce(
    (t, r) => ({
      todaySales: round2(t.todaySales + r.todaySales),
      monthSales: round2(t.monthSales + r.monthSales),
      allTimeSales: round2(t.allTimeSales + r.allTimeSales),
      allTimeOrders: t.allTimeOrders + r.allTimeOrders,
      lowStockCount: t.lowStockCount + r.lowStockCount,
    }),
    { todaySales: 0, monthSales: 0, allTimeSales: 0, allTimeOrders: 0, lowStockCount: 0 },
  );
  return { totals, stores: rows };
}
