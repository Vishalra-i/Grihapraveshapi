import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

export const LEDGER_TYPES = [
  "opening",
  "adjustment",
  "transfer_out",
  "transfer_in",
  "purchase",
  "sale",
  "sale_reversal",
] as const;

// Every stock change writes one row here. Sum of changes for a store and item equals its current quantity.
const stockLedgerSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true },
    itemId: { type: Schema.Types.ObjectId, ref: "Item", required: true },
    type: { type: String, enum: LEDGER_TYPES, required: true },
    change: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    reference: { type: String, default: "", maxlength: 60 },
    reason: { type: String, default: "", maxlength: 300 },
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    actorEmail: { type: String, default: "", maxlength: 120 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

stockLedgerSchema.index({ storeId: 1, itemId: 1, createdAt: -1 });

export type StockLedgerDoc = InferSchemaType<typeof stockLedgerSchema>;

export const StockLedger: Model<StockLedgerDoc> =
  (mongoose.models.StockLedger as Model<StockLedgerDoc>) ||
  mongoose.model<StockLedgerDoc>("StockLedger", stockLedgerSchema);
