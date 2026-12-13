import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

// One row per store and item. Quantity never goes below zero, except for sales an admin approved (see stock.core).
const stockSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true },
    itemId: { type: Schema.Types.ObjectId, ref: "Item", required: true },
    quantity: { type: Number, required: true, default: 0 },
    lowStockLevel: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

stockSchema.index({ storeId: 1, itemId: 1 }, { unique: true });

export type StockDoc = InferSchemaType<typeof stockSchema>;

export const Stock: Model<StockDoc> =
  (mongoose.models.Stock as Model<StockDoc>) || mongoose.model<StockDoc>("Stock", stockSchema);
