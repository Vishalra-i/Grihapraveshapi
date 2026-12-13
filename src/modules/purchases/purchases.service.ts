import mongoose from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { writeAudit } from "../../lib/audit.js";
import { round2 } from "../../lib/money.js";
import { nextSequence } from "../../lib/sequence.js";
import type { AuthUser } from "../../middleware/auth.js";
import { Item } from "../../models/Item.js";
import { Purchase } from "../../models/Purchase.js";
import { PurchaseRequest } from "../../models/PurchaseRequest.js";
import { Store } from "../../models/Store.js";
import { applyMovement } from "../stock/stock.core.js";

export function purchaseView(p: {
  _id: unknown; storeId: unknown; purchaseNo: string; supplierName: string; supplierInvoiceNo: string; purchaseDate: Date;
  lines: { itemId: unknown; sku: string; name: string; unit: string; quantity: number; unitCost: number; lineTotal: number }[];
  total: number; createdByEmail: string; createdAt?: Date;
}) {
  return {
    id: String(p._id),
    storeId: String(p.storeId),
    purchaseNo: p.purchaseNo,
    supplierName: p.supplierName,
    supplierInvoiceNo: p.supplierInvoiceNo,
    purchaseDate: p.purchaseDate,
    lines: p.lines.map((l) => ({ itemId: String(l.itemId), sku: l.sku, name: l.name, unit: l.unit, quantity: l.quantity, unitCost: l.unitCost, lineTotal: l.lineTotal })),
    total: p.total,
    createdByEmail: p.createdByEmail,
    createdAt: p.createdAt,
  };
}

// Records goods received. Each line adds stock through the ledger, in one transaction.
export async function createPurchase(actor: AuthUser, storeId: string, input: {
  supplierName: string; supplierInvoiceNo: string; purchaseDate: string;
  lines: { itemId: string; quantity: number; unitCost: number }[];
}) {
  const store = await Store.findById(storeId).select("status").lean();
  if (!store) throw new HttpError(404, "Store not found.");
  if (store.status !== "active") throw new HttpError(403, "This store is inactive.");

  const merged = new Map<string, { quantity: number; unitCost: number }>();
  for (const line of input.lines) {
    if (!mongoose.isValidObjectId(line.itemId)) throw new HttpError(422, "Choose valid items.");
    const existing = merged.get(line.itemId);
    merged.set(line.itemId, { quantity: (existing?.quantity ?? 0) + line.quantity, unitCost: line.unitCost });
  }
  const items = await Item.find({ _id: { $in: [...merged.keys()] } }).lean();
  if (items.length !== merged.size) throw new HttpError(404, "One of the items was not found.");
  const byId = new Map(items.map((i) => [String(i._id), i]));
  for (const item of items) {
    if (!item.isActive) throw new HttpError(422, `${item.name} is inactive and cannot be purchased.`);
  }

  const lines = [...merged].map(([itemId, l]) => {
    const item = byId.get(itemId)!;
    return { itemId: item._id, sku: item.sku, name: item.name, unit: item.unit, quantity: l.quantity, unitCost: l.unitCost, lineTotal: round2(l.quantity * l.unitCost) };
  });
  const total = round2(lines.reduce((t, l) => t + l.lineTotal, 0));
  const seq = await nextSequence("purchase");
  const purchaseNo = `PU-${String(seq).padStart(5, "0")}`;

  const session = await mongoose.startSession();
  try {
    const holder: { purchase?: InstanceType<typeof Purchase> } = {};
    await session.withTransaction(async () => {
      for (const line of lines) {
        await applyMovement(
          { storeId, itemId: String(line.itemId), itemName: line.name, unit: line.unit, type: "purchase", change: line.quantity, reference: purchaseNo, reason: `From ${input.supplierName}`, actor },
          session,
        );
      }
      const [created] = await Purchase.create(
        [{
          storeId, purchaseNo, supplierName: input.supplierName, supplierInvoiceNo: input.supplierInvoiceNo,
          purchaseDate: new Date(`${input.purchaseDate}T00:00:00.000+05:30`), lines, total,
          createdById: new mongoose.Types.ObjectId(actor.id), createdByEmail: actor.email,
        }],
        { session },
      );
      holder.purchase = created;
    });
    const purchase = holder.purchase;
    if (!purchase) throw new HttpError(500, "Purchase did not complete.");
    await writeAudit({ actor, action: "purchase_recorded", target: purchaseNo, details: `${input.supplierName} ₹${total}`, storeId });
    return purchaseView(purchase.toObject());
  } finally {
    await session.endSession();
  }
}

export async function listPurchases(storeId: string) {
  const rows = await Purchase.find({ storeId: new mongoose.Types.ObjectId(storeId) }).sort({ purchaseDate: -1, createdAt: -1 }).limit(200).lean();
  return rows.map(purchaseView);
}

export async function getPurchase(storeId: string, id: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Purchase not found.");
  const row = await Purchase.findOne({ _id: id, storeId }).lean();
  if (!row) throw new HttpError(404, "Purchase not found.");
  return purchaseView(row);
}

// Purchase requests: a store asks for stock. Closed once it is ordered or received.
export async function createPurchaseRequest(actor: AuthUser, storeId: string, input: { note: string; lines: { itemId: string; quantity: number }[] }) {
  const merged = new Map<string, number>();
  for (const line of input.lines) merged.set(line.itemId, (merged.get(line.itemId) ?? 0) + line.quantity);
  const items = await Item.find({ _id: { $in: [...merged.keys()].filter((id) => mongoose.isValidObjectId(id)) } }).lean();
  if (items.length !== merged.size) throw new HttpError(404, "One of the items was not found.");
  const request = await PurchaseRequest.create({
    storeId,
    note: input.note,
    requestedByEmail: actor.email,
    lines: items.map((i) => ({ itemId: i._id, sku: i.sku, name: i.name, unit: i.unit, quantity: merged.get(String(i._id)) })),
  });
  await writeAudit({ actor, action: "purchase_request_created", target: String(request._id), storeId });
  return purchaseRequestView(request.toObject());
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function purchaseRequestView(r: any) {
  return {
    id: String(r._id),
    storeId: String(r.storeId),
    note: r.note,
    status: r.status,
    requestedByEmail: r.requestedByEmail,
    closedByEmail: r.closedByEmail,
    closedAt: r.closedAt ?? null,
    createdAt: r.createdAt,
    lines: r.lines.map((l: { itemId: unknown; sku: string; name: string; unit: string; quantity: number }) => ({ itemId: String(l.itemId), sku: l.sku, name: l.name, unit: l.unit, quantity: l.quantity })),
  };
}

export async function listPurchaseRequests(storeId: string) {
  const rows = await PurchaseRequest.find({ storeId: new mongoose.Types.ObjectId(storeId) }).sort({ createdAt: -1 }).limit(200).lean();
  return rows.map(purchaseRequestView);
}

export async function closePurchaseRequest(actor: AuthUser, storeId: string, id: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Request not found.");
  const request = await PurchaseRequest.findOne({ _id: id, storeId });
  if (!request) throw new HttpError(404, "Request not found.");
  if (request.status === "closed") throw new HttpError(409, "This request is already closed.");
  request.status = "closed";
  request.closedByEmail = actor.email;
  request.closedAt = new Date();
  await request.save();
  await writeAudit({ actor, action: "purchase_request_closed", target: String(request._id), storeId });
  return purchaseRequestView(request.toObject());
}
