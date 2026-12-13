import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

const purchaseLineSchema = new Schema(
  {
    itemId: { type: Schema.Types.ObjectId, ref: "Item", required: true },
    sku: { type: String, required: true },
    name: { type: String, required: true },
    unit: { type: String, required: true },
    quantity: { type: Number, required: true },
    unitCost: { type: Number, required: true },
    lineTotal: { type: Number, required: true },
  },
  { _id: false },
);

// Goods received into a store. Each purchase adds stock through the stock ledger.
const purchaseSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    purchaseNo: { type: String, required: true, unique: true },
    supplierName: { type: String, required: true, trim: true, maxlength: 120 },
    supplierInvoiceNo: { type: String, default: "", trim: true, maxlength: 60 },
    purchaseDate: { type: Date, required: true },
    lines: { type: [purchaseLineSchema], required: true },
    total: { type: Number, required: true },
    createdById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    createdByEmail: { type: String, default: "" },
  },
  { timestamps: true },
);

export type PurchaseDoc = InferSchemaType<typeof purchaseSchema>;

export const Purchase: Model<PurchaseDoc> =
  (mongoose.models.Purchase as Model<PurchaseDoc>) || mongoose.model<PurchaseDoc>("Purchase", purchaseSchema);
