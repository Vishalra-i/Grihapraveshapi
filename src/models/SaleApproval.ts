import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

// A sale that needs more stock than the store has. It becomes an invoice only when the admin approves it.
const saleApprovalSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    status: { type: String, enum: ["pending", "approved", "rejected", "cancelled"], default: "pending", index: true },
    request: { type: Schema.Types.Mixed, required: true },
    shortages: { type: [Schema.Types.Mixed], default: [] },
    requestedById: { type: Schema.Types.ObjectId, ref: "User", required: true },
    requestedByEmail: { type: String, required: true },
    reviewedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reviewedByEmail: { type: String, default: "" },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: "" },
    invoiceId: { type: Schema.Types.ObjectId, ref: "Invoice", default: null },
  },
  { timestamps: true },
);

export type SaleApprovalDoc = InferSchemaType<typeof saleApprovalSchema>;

export const SaleApproval: Model<SaleApprovalDoc> =
  (mongoose.models.SaleApproval as Model<SaleApprovalDoc>) ||
  mongoose.model<SaleApprovalDoc>("SaleApproval", saleApprovalSchema);
