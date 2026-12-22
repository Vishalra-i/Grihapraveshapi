import mongoose from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { writeAudit } from "../../lib/audit.js";
import type { AuthUser } from "../../middleware/auth.js";
import { Category } from "../../models/Category.js";
import { Item } from "../../models/Item.js";
import { Stock } from "../../models/Stock.js";
import { Store } from "../../models/Store.js";
import { applyMovement } from "../stock/stock.core.js";
import { slugify } from "../../lib/slug.js";

// ---------- Categories ----------

export async function listCategories() {
  const categories = await Category.find().sort({ sortOrder: 1, name: 1 }).lean();
  return categories.map((c) => ({ id: String(c._id), name: c.name, slug: c.slug, sortOrder: c.sortOrder, isActive: c.isActive }));
}

export async function createCategory(actor: AuthUser, input: { name: string; sortOrder: number; isActive: boolean }) {
  const slug = slugify(input.name);
  if (!slug) throw new HttpError(422, "Please check the highlighted fields.", { name: ["Use letters or numbers in the name"] });
  if (await Category.exists({ slug })) throw new HttpError(409, "A category with this name already exists.");
  const category = await Category.create({ ...input, slug });
  await writeAudit({ actor, action: "category_created", target: slug });
  return { id: String(category._id), name: category.name, slug, sortOrder: category.sortOrder, isActive: category.isActive };
}

export async function updateCategory(actor: AuthUser, id: string, changes: Partial<{ name: string; sortOrder: number; isActive: boolean }>) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Category not found.");
  const category = await Category.findById(id);
  if (!category) throw new HttpError(404, "Category not found.");
  if (changes.name) {
    const slug = slugify(changes.name);
    if (await Category.exists({ slug, _id: { $ne: id } })) throw new HttpError(409, "Another category already uses this name.");
    category.name = changes.name;
    category.slug = slug;
  }
  if (changes.sortOrder !== undefined) category.sortOrder = changes.sortOrder;
  if (changes.isActive !== undefined) category.isActive = changes.isActive;
  await category.save();
  await writeAudit({ actor, action: "category_updated", target: category.slug });
  return { id, name: category.name, slug: category.slug, sortOrder: category.sortOrder, isActive: category.isActive };
}

// ---------- Items (catalogue, superadmin only) ----------

type PopulatedItem = {
  _id: unknown; sku: string; name: string; unit: string; salePrice: number; purchasePrice: number;
  hsnCode: string; gstRate: number; description: string; isActive: boolean; maxDiscountPercent?: number | null;
  categoryId: { _id: unknown; name: string } | null;
};

function itemView(item: PopulatedItem) {
  return {
    id: String(item._id),
    sku: item.sku,
    name: item.name,
    categoryId: item.categoryId ? String(item.categoryId._id) : "",
    category: item.categoryId?.name ?? "",
    unit: item.unit,
    salePrice: item.salePrice,
    purchasePrice: item.purchasePrice,
    hsnCode: item.hsnCode,
    gstRate: item.gstRate,
    maxDiscountPercent: item.maxDiscountPercent ?? null,
    description: item.description,
    isActive: item.isActive,
  };
}

export async function listItems(search?: string, includeInactive = false) {
  const filter: Record<string, unknown> = includeInactive ? {} : { isActive: true };
  if (search) {
    const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: pattern }, { sku: pattern }];
  }
  const items = await Item.find(filter).populate("categoryId", "name").sort({ name: 1 }).limit(500).lean();
  return items.map((item) => itemView(item as unknown as PopulatedItem));
}

export async function createItem(actor: AuthUser, input: {
  sku: string; name: string; categoryId: string; unit: string; salePrice: number; purchasePrice: number;
  hsnCode: string; gstRate: number; description: string; maxDiscountPercent?: number | null;
  openingStocks: { storeId: string; quantity: number; lowStockLevel: number }[];
}) {
  if (!mongoose.isValidObjectId(input.categoryId) || !(await Category.exists({ _id: input.categoryId }))) {
    throw new HttpError(422, "Please check the highlighted fields.", { categoryId: ["Choose a valid category"] });
  }
  if (await Item.exists({ sku: input.sku })) throw new HttpError(409, `SKU ${input.sku} is already used.`);

  const storeIds = input.openingStocks.map((o) => o.storeId);
  if (new Set(storeIds).size !== storeIds.length) throw new HttpError(422, "Each store can appear only once in opening stock.");
  for (const id of storeIds) {
    if (!mongoose.isValidObjectId(id) || !(await Store.exists({ _id: id }))) {
      throw new HttpError(422, "Please check the highlighted fields.", { openingStocks: ["Choose valid stores"] });
    }
  }

  const session = await mongoose.startSession();
  try {
    let itemId = "";
    await session.withTransaction(async () => {
      const [item] = await Item.create([{ ...input }], { session });
      itemId = String(item!._id);
      for (const opening of input.openingStocks) {
        if (opening.quantity > 0) {
          await applyMovement(
            { storeId: opening.storeId, itemId, itemName: item!.name, unit: item!.unit, type: "opening", change: opening.quantity, reason: "Opening stock", actor },
            session,
          );
        }
        // Only stores that actually receive stock get a row. Zero entries do not create one.
        if (opening.quantity > 0) {
          await Stock.updateOne(
            { storeId: opening.storeId, itemId },
            { $set: { lowStockLevel: opening.lowStockLevel } },
            { upsert: true, session },
          );
        }
      }
    });
    await writeAudit({ actor, action: "item_created", target: input.sku, details: `${input.name} (${input.unit})` });
    const created = await Item.findById(itemId).populate("categoryId", "name").lean();
    return itemView(created as unknown as PopulatedItem);
  } finally {
    await session.endSession();
  }
}

export async function updateItem(actor: AuthUser, id: string, changes: Record<string, unknown>) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Item not found.");
  const item = await Item.findById(id);
  if (!item) throw new HttpError(404, "Item not found.");

  if (typeof changes.sku === "string" && changes.sku !== item.sku) {
    if (await Item.exists({ sku: changes.sku, _id: { $ne: id } })) throw new HttpError(409, `SKU ${changes.sku} is already used.`);
  }
  if (typeof changes.categoryId === "string") {
    if (!mongoose.isValidObjectId(changes.categoryId) || !(await Category.exists({ _id: changes.categoryId }))) {
      throw new HttpError(422, "Please check the highlighted fields.", { categoryId: ["Choose a valid category"] });
    }
  }

  Object.assign(item, changes);
  await item.save();
  await writeAudit({ actor, action: "item_updated", target: item.sku, details: Object.keys(changes).join(", ") });
  const updated = await Item.findById(id).populate("categoryId", "name").lean();
  return itemView(updated as unknown as PopulatedItem);
}
