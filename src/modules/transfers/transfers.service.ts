import mongoose from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { writeAudit } from "../../lib/audit.js";
import { nextSequence } from "../../lib/sequence.js";
import type { AuthUser } from "../../middleware/auth.js";
import { Item } from "../../models/Item.js";
import { Stock } from "../../models/Stock.js";
import { Store } from "../../models/Store.js";
import { StockTransfer } from "../../models/StockTransfer.js";
import { applyMovement } from "../stock/stock.core.js";
import { roundQty } from "../../lib/number.js";

export function transferView(t: {
  _id: unknown; transferNo: string; fromStoreId: unknown; toStoreId: unknown; status: string;
  lines: { itemId: unknown; sku: string; name: string; unit: string; quantity: number }[];
  note: string; requestedByEmail: string; reviewedByEmail: string; reviewedAt?: Date | null; reviewNote: string; createdAt?: Date;
}) {
  return {
    id: String(t._id),
    transferNo: t.transferNo,
    fromStoreId: String(t.fromStoreId),
    toStoreId: String(t.toStoreId),
    status: t.status,
    lines: t.lines.map((l) => ({ itemId: String(l.itemId), sku: l.sku, name: l.name, unit: l.unit, quantity: l.quantity })),
    note: t.note,
    requestedByEmail: t.requestedByEmail,
    reviewedByEmail: t.reviewedByEmail,
    reviewedAt: t.reviewedAt ?? null,
    reviewNote: t.reviewNote,
    createdAt: t.createdAt,
  };
}

async function assertActiveStore(id: string, label: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(422, `Choose a valid ${label} store.`);
  const store = await Store.findById(id).select("name status").lean();
  if (!store) throw new HttpError(404, "Store not found.");
  if (store.status !== "active") throw new HttpError(422, `${store.name} is inactive, so it cannot take part in a transfer.`);
  return store;
}

// Merges duplicate lines for the same item and checks the items exist and are active.
async function buildLines(rawLines: { itemId: string; quantity: number }[]) {
  const merged = new Map<string, number>();
  for (const line of rawLines) {
    if (!mongoose.isValidObjectId(line.itemId)) throw new HttpError(422, "Choose valid items.");
    merged.set(line.itemId, roundQty((merged.get(line.itemId) ?? 0) + line.quantity));
  }
  const items = await Item.find({ _id: { $in: [...merged.keys()] } }).lean();
  if (items.length !== merged.size) throw new HttpError(404, "One of the items was not found.");
  return items.map((item) => {
    if (!item.isActive) throw new HttpError(422, `${item.name} is inactive and cannot be transferred.`);
    return { itemId: item._id, sku: item.sku, name: item.name, unit: item.unit, quantity: merged.get(String(item._id))! };
  });
}

async function shortages(storeId: string, lines: { itemId: unknown; name: string; unit: string; quantity: number }[]) {
  const itemIds = lines.map((l) => l.itemId as mongoose.Types.ObjectId);
  const stocks = await Stock.find({ storeId: new mongoose.Types.ObjectId(storeId), itemId: { $in: itemIds } }).lean();
  const available = new Map(stocks.map((s) => [String(s.itemId), s.quantity]));
  return lines
    .map((l) => ({ name: l.name, unit: l.unit, available: available.get(String(l.itemId)) ?? 0, needed: l.quantity }))
    .filter((l) => l.available < l.needed);
}

export async function createTransfer(actor: AuthUser, input: {
  fromStoreId?: string; toStoreId: string; note: string; lines: { itemId: string; quantity: number }[];
}) {
  const fromStoreId = actor.role === "superadmin" ? input.fromStoreId : actor.storeId;
  if (!fromStoreId) throw new HttpError(400, "Choose the store the stock is leaving from.");
  if (fromStoreId === input.toStoreId) throw new HttpError(422, "Choose a different destination store.");

  await assertActiveStore(fromStoreId, "source");
  await assertActiveStore(input.toStoreId, "destination");

  const lines = await buildLines(input.lines);
  const short = await shortages(fromStoreId, lines);
  if (short.length > 0) {
    throw new HttpError(409, `Not enough stock to request this transfer: ${short.map((s) => `${s.name} (available ${s.available} ${s.unit}, requested ${s.needed})`).join("; ")}.`);
  }

  const seq = await nextSequence("transfer");
  const transfer = await StockTransfer.create({
    transferNo: `TR-${String(seq).padStart(5, "0")}`,
    fromStoreId,
    toStoreId: input.toStoreId,
    status: "pending",
    lines,
    note: input.note,
    requestedById: actor.id,
    requestedByEmail: actor.email,
  });

  await writeAudit({ actor, action: "transfer_requested", target: transfer.transferNo, details: `${lines.length} item(s) to ${input.toStoreId}`, storeId: fromStoreId });
  return transferView(transfer.toObject());
}

export async function listTransfers(actor: AuthUser, filter: { status?: string; storeId?: string }) {
  const query: Record<string, unknown> = {};
  if (filter.status) query.status = filter.status;

  if (actor.role === "superadmin") {
    if (filter.storeId) query.$or = [{ fromStoreId: filter.storeId }, { toStoreId: filter.storeId }];
  } else {
    query.$or = [{ fromStoreId: actor.storeId }, { toStoreId: actor.storeId }];
  }

  const transfers = await StockTransfer.find(query).sort({ createdAt: -1 }).limit(200).lean();
  return transfers.map(transferView);
}

function canSeeTransfer(actor: AuthUser, transfer: { fromStoreId: unknown; toStoreId: unknown }) {
  if (actor.role === "superadmin") return true;
  return String(transfer.fromStoreId) === actor.storeId || String(transfer.toStoreId) === actor.storeId;
}

export async function getTransfer(actor: AuthUser, id: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Transfer not found.");
  const transfer = await StockTransfer.findById(id).lean();
  // Transfers the user cannot see are reported as not found.
  if (!transfer || !canSeeTransfer(actor, transfer)) throw new HttpError(404, "Transfer not found.");
  return transferView(transfer);
}

export async function cancelTransfer(actor: AuthUser, id: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Transfer not found.");
  const transfer = await StockTransfer.findById(id);
  if (!transfer || !canSeeTransfer(actor, transfer)) throw new HttpError(404, "Transfer not found.");
  if (actor.role !== "superadmin" && String(transfer.fromStoreId) !== actor.storeId) {
    throw new HttpError(403, "Only the store that requested this transfer can cancel it.");
  }
  if (transfer.status !== "pending") throw new HttpError(409, `This transfer is already ${transfer.status}.`);

  transfer.status = "cancelled";
  transfer.reviewedById = new mongoose.Types.ObjectId(actor.id);
  transfer.reviewedByEmail = actor.email;
  transfer.reviewedAt = new Date();
  await transfer.save();
  await writeAudit({ actor, action: "transfer_cancelled", target: transfer.transferNo, storeId: String(transfer.fromStoreId) });
  return transferView(transfer.toObject());
}

// Approval moves stock in one transaction. If any line is short, nothing moves and the transfer stays pending.
export async function approveTransfer(actor: AuthUser, id: string, note: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Transfer not found.");

  const session = await mongoose.startSession();
  try {
    let saved: InstanceType<typeof StockTransfer> | null = null;
    await session.withTransaction(async () => {
      const transfer = await StockTransfer.findById(id).session(session);
      if (!transfer) throw new HttpError(404, "Transfer not found.");
      if (transfer.status !== "pending") throw new HttpError(409, `This transfer is already ${transfer.status}.`);

      await assertActiveStore(String(transfer.fromStoreId), "source");
      await assertActiveStore(String(transfer.toStoreId), "destination");

      for (const line of transfer.lines) {
        await applyMovement(
          {
            storeId: String(transfer.fromStoreId), itemId: String(line.itemId), itemName: line.name, unit: line.unit,
            type: "transfer_out", change: -line.quantity, reference: transfer.transferNo, reason: `Transfer to ${transfer.toStoreId}`, actor,
          },
          session,
        );
        await applyMovement(
          {
            storeId: String(transfer.toStoreId), itemId: String(line.itemId), itemName: line.name, unit: line.unit,
            type: "transfer_in", change: line.quantity, reference: transfer.transferNo, reason: `Transfer from ${transfer.fromStoreId}`, actor,
          },
          session,
        );
      }

      transfer.status = "approved";
      transfer.reviewedById = new mongoose.Types.ObjectId(actor.id);
      transfer.reviewedByEmail = actor.email;
      transfer.reviewedAt = new Date();
      transfer.reviewNote = note;
      await transfer.save({ session });
      saved = transfer;
    });

    const approved = saved as InstanceType<typeof StockTransfer> | null;
    if (!approved) throw new HttpError(500, "Approval did not complete.");
    await writeAudit({ actor, action: "transfer_approved", target: approved.transferNo, details: note });
    return transferView(approved.toObject());
  } finally {
    await session.endSession();
  }
}

export async function rejectTransfer(actor: AuthUser, id: string, note: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Transfer not found.");
  const transfer = await StockTransfer.findById(id);
  if (!transfer) throw new HttpError(404, "Transfer not found.");
  if (transfer.status !== "pending") throw new HttpError(409, `This transfer is already ${transfer.status}.`);

  transfer.status = "rejected";
  transfer.reviewedById = new mongoose.Types.ObjectId(actor.id);
  transfer.reviewedByEmail = actor.email;
  transfer.reviewedAt = new Date();
  transfer.reviewNote = note;
  await transfer.save();
  await writeAudit({ actor, action: "transfer_rejected", target: transfer.transferNo, details: note });
  return transferView(transfer.toObject());
}
