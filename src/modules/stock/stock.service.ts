import mongoose from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { writeAudit } from "../../lib/audit.js";
import { roundQty } from "../../lib/number.js";
import type { AuthUser } from "../../middleware/auth.js";
import { Item } from "../../models/Item.js";
import { Stock } from "../../models/Stock.js";
import { StockLedger } from "../../models/StockLedger.js";
import { Store } from "../../models/Store.js";
import { applyMovement } from "./stock.core.js";

async function assertStoreExists(storeId: string) {
  if (!mongoose.isValidObjectId(storeId)) throw new HttpError(422, "Choose a valid store.");
  const store = await Store.findById(storeId).select("name code").lean();
  if (!store) throw new HttpError(404, "Store not found.");
  return store;
}

async function findActiveItem(itemId: string) {
  if (!mongoose.isValidObjectId(itemId)) throw new HttpError(422, "Choose a valid item.");
  const item = await Item.findById(itemId).lean();
  if (!item) throw new HttpError(404, "Item not found.");
  return item;
}

// Stock list for one store: every active item, with its quantity in that store (0 if none yet).
export async function listStock(actor: AuthUser, storeId: string, options: { search?: string; lowOnly?: boolean; includeAll?: boolean }) {
  await assertStoreExists(storeId);

  const itemFilter: Record<string, unknown> = { isActive: true };
  if (options.search) {
    const pattern = new RegExp(options.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    itemFilter.$or = [{ name: pattern }, { sku: pattern }];
  }

  const [items, stocks] = await Promise.all([
    Item.find(itemFilter).populate("categoryId", "name").sort({ name: 1 }).lean(),
    Stock.find({ storeId }).lean(),
  ]);
  const stockByItem = new Map(stocks.map((s) => [String(s.itemId), s]));

  // By default a store sees only items it holds, or has held: a stock row with a quantity,
  // or any past movement. Empty rows from zero entries are hidden unless asked for.
  const movedItemIds = new Set(
    (await StockLedger.distinct("itemId", { storeId: new mongoose.Types.ObjectId(storeId), change: { $ne: 0 } })).map(String),
  );
  const visibleItems = options.includeAll
    ? items
    : items.filter((item) => {
        const id = String(item._id);
        const stock = stockByItem.get(id);
        return (!!stock && stock.quantity !== 0) || movedItemIds.has(id);
      });

  const rows = visibleItems.map((item) => {
    const stock = stockByItem.get(String(item._id));
    const quantity = stock?.quantity ?? 0;
    const lowStockLevel = stock?.lowStockLevel ?? 0;
    const category = item.categoryId as unknown as { name?: string } | null;
    const row: Record<string, unknown> = {
      itemId: String(item._id),
      sku: item.sku,
      name: item.name,
      category: category?.name ?? "",
      unit: item.unit,
      salePrice: item.salePrice,
      quantity,
      lowStockLevel,
      isLow: quantity <= lowStockLevel,
      isOutOfStock: quantity === 0,
    };
    // Purchase prices are confidential to the superadmin.
    if (actor.role === "superadmin") row.purchasePrice = item.purchasePrice;
    return row;
  });

  return options.lowOnly ? rows.filter((r) => r.isLow) : rows;
}

export async function adjustStock(actor: AuthUser, storeId: string, itemId: string, change: number, reason: string) {
  await assertStoreExists(storeId);
  const item = await findActiveItem(itemId);
  if (!item.isActive) throw new HttpError(422, "This item is inactive.");

  const session = await mongoose.startSession();
  try {
    let after = 0;
    await session.withTransaction(async () => {
      after = await applyMovement(
        { storeId, itemId, itemName: item.name, unit: item.unit, type: "adjustment", change, reason, actor },
        session,
      );
    });
    await writeAudit({ actor, action: "stock_adjusted", target: item.sku, details: `${change > 0 ? "+" : ""}${roundQty(change)} → ${after}. ${reason}`, storeId });
    return { quantity: after };
  } finally {
    await session.endSession();
  }
}

// Opening stock can be set only before any movement is recorded for that store and item.
export async function setOpeningStock(actor: AuthUser, input: { storeId: string; itemId: string; quantity: number; lowStockLevel: number }) {
  const store = await assertStoreExists(input.storeId);
  const item = await findActiveItem(input.itemId);

  const movements = await StockLedger.countDocuments({ storeId: input.storeId, itemId: input.itemId });
  if (movements > 0) {
    throw new HttpError(409, "Opening stock is locked because this item already has stock movements. Use a stock adjustment instead.");
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      if (input.quantity > 0) {
        await applyMovement(
          { storeId: input.storeId, itemId: input.itemId, itemName: item.name, unit: item.unit, type: "opening", change: input.quantity, reason: "Opening stock", actor },
          session,
        );
      }
      await Stock.updateOne(
        { storeId: input.storeId, itemId: input.itemId },
        { $set: { lowStockLevel: input.lowStockLevel } },
        { upsert: true, session },
      );
    });
  } finally {
    await session.endSession();
  }

  await writeAudit({ actor, action: "opening_stock_set", target: item.sku, details: `${input.quantity} ${item.unit}`, storeId: input.storeId });
  return { storeName: store.name, quantity: input.quantity, lowStockLevel: input.lowStockLevel };
}

export async function setLowStockLevel(actor: AuthUser, storeId: string, itemId: string, level: number) {
  await assertStoreExists(storeId);
  const item = await findActiveItem(itemId);
  await Stock.updateOne({ storeId, itemId }, { $set: { lowStockLevel: level } }, { upsert: true });
  await writeAudit({ actor, action: "low_stock_level_set", target: item.sku, details: `${level} ${item.unit}`, storeId });
  return { lowStockLevel: level };
}

export async function listLedger(storeId: string, itemId: string) {
  await assertStoreExists(storeId);
  const rows = await StockLedger.find({ storeId, itemId }).sort({ createdAt: -1 }).limit(200).lean();
  return rows.map((row) => ({
    id: String(row._id),
    type: row.type,
    change: row.change,
    balanceAfter: row.balanceAfter,
    reference: row.reference,
    reason: row.reason,
    actorEmail: row.actorEmail,
    createdAt: row.createdAt,
  }));
}
