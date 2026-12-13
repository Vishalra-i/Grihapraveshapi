import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

// A store asks for stock. Closed when the goods are ordered or received.
const purchaseRequestSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    lines: {
      type: [{ itemId: { type: Schema.Types.ObjectId, ref: "Item" }, sku: String, name: String, unit: String, quantity: Number }],
      required: true,
    },
    note: { type: String, default: "", maxlength: 500 },
    status: { type: String, enum: ["open", "closed"], default: "open", index: true },
    requestedByEmail: { type: String, required: true },
    closedByEmail: { type: String, default: "" },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export type PurchaseRequestDoc = InferSchemaType<typeof purchaseRequestSchema>;

export const PurchaseRequest: Model<PurchaseRequestDoc> =
  (mongoose.models.PurchaseRequest as Model<PurchaseRequestDoc>) ||
  mongoose.model<PurchaseRequestDoc>("PurchaseRequest", purchaseRequestSchema);
