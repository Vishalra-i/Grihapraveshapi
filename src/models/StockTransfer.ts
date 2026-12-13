import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

export const TRANSFER_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;

const transferLineSchema = new Schema(
  {
    itemId: { type: Schema.Types.ObjectId, ref: "Item", required: true },
    // Copied at request time so the record stays readable even if the item is renamed later.
    sku: { type: String, required: true },
    name: { type: String, required: true },
    unit: { type: String, required: true },
    quantity: { type: Number, required: true, min: 0.001 },
  },
  { _id: false },
);

const stockTransferSchema = new Schema(
  {
    transferNo: { type: String, required: true, unique: true },
    fromStoreId: { type: Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    toStoreId: { type: Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    status: { type: String, enum: TRANSFER_STATUSES, default: "pending", index: true },
    lines: { type: [transferLineSchema], required: true },
    note: { type: String, default: "", maxlength: 500 },
    requestedById: { type: Schema.Types.ObjectId, ref: "User", required: true },
    requestedByEmail: { type: String, required: true },
    reviewedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reviewedByEmail: { type: String, default: "" },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: "", maxlength: 500 },
  },
  { timestamps: true },
);

export type StockTransferDoc = InferSchemaType<typeof stockTransferSchema>;

export const StockTransfer: Model<StockTransferDoc> =
  (mongoose.models.StockTransfer as Model<StockTransferDoc>) ||
  mongoose.model<StockTransferDoc>("StockTransfer", stockTransferSchema);
