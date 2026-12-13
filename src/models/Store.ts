import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

const storeSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 12 },
    address: { type: String, default: "", trim: true, maxlength: 300 },
    phone: { type: String, default: "", trim: true, maxlength: 30 },
    status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
    // GST is off by default. Only the superadmin can enable it per store.
    gstEnabled: { type: Boolean, default: false },
    gstin: { type: String, default: "", trim: true, uppercase: true, maxlength: 15 },
    stateCode: { type: String, default: "", trim: true, maxlength: 2 },
    // Sales settings, set by the superadmin.
    priceIncludesGst: { type: Boolean, default: true },
    maxDiscountPercent: { type: Number, default: 0, min: 0, max: 100 },
    invoicePrefix: { type: String, default: "", trim: true, uppercase: true, maxlength: 10 },
  },
  { timestamps: true },
);

export type StoreDoc = InferSchemaType<typeof storeSchema>;

export const Store: Model<StoreDoc> =
  (mongoose.models.Store as Model<StoreDoc>) || mongoose.model<StoreDoc>("Store", storeSchema);
