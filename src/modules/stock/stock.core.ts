import mongoose, { type ClientSession } from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { roundQty } from "../../lib/number.js";
import { Stock } from "../../models/Stock.js";
import { StockLedger } from "../../models/StockLedger.js";

export type Actor = { id: string; email: string } | null;

export type Movement = {
  storeId: string;
  itemId: string;
  itemName: string;
  unit: string;
  type: "opening" | "adjustment" | "transfer_out" | "transfer_in" | "purchase" | "sale" | "sale_reversal";
  change: number; // positive adds stock, negative removes it
  reference?: string;
  reason?: string;
  actor?: Actor;
  // Only for sales an admin approved. Ordinary movements never take stock below zero.
  allowNegative?: boolean;
};

// The only place stock quantities change. Refuses to go below zero, and writes a ledger row in the same transaction.
export async function applyMovement(m: Movement, session?: ClientSession): Promise<number> {
  const change = roundQty(m.change);
  if (change === 0) throw new HttpError(422, "Quantity must not be zero.");

  const storeObjectId = new mongoose.Types.ObjectId(m.storeId);
  const itemObjectId = new mongoose.Types.ObjectId(m.itemId);

  let quantityAfter: number;

  if (change < 0) {
    const needed = roundQty(-change);
    const filter: Record<string, unknown> = { storeId: storeObjectId, itemId: itemObjectId };
    if (!m.allowNegative) filter.quantity = { $gte: needed };
    const updated = await Stock.findOneAndUpdate(
      filter,
      { $inc: { quantity: change }, $setOnInsert: { lowStockLevel: 0 } },
      { new: true, session, upsert: !!m.allowNegative, setDefaultsOnInsert: true },
    );
    if (!updated) {
      const current = await Stock.findOne({ storeId: storeObjectId, itemId: itemObjectId }).session(session ?? null).lean();
      const available = current?.quantity ?? 0;
      throw new HttpError(409, `Not enough ${m.itemName} in stock. Available ${available} ${m.unit}, needed ${needed} ${m.unit}.`, {
        available,
        needed,
      });
    }
    quantityAfter = updated.quantity;
  } else {
    const updated = await Stock.findOneAndUpdate(
      { storeId: storeObjectId, itemId: itemObjectId },
      { $inc: { quantity: change }, $setOnInsert: { lowStockLevel: 0 } },
      { new: true, upsert: true, session, setDefaultsOnInsert: true },
    );
    quantityAfter = updated.quantity;
  }

  await StockLedger.create(
    [
      {
        storeId: storeObjectId,
        itemId: itemObjectId,
        type: m.type,
        change,
        balanceAfter: quantityAfter,
        reference: m.reference ?? "",
        reason: m.reason ?? "",
        actorId: m.actor ? new mongoose.Types.ObjectId(m.actor.id) : null,
        actorEmail: m.actor?.email ?? "",
      },
    ],
    { session },
  );

  return quantityAfter;
}
