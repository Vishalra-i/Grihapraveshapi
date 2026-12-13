import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

// Customers belong to one store. Phone numbers are unique within a store.
const customerSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, default: "", trim: true, maxlength: 15 },
    email: { type: String, default: "", trim: true, lowercase: true, maxlength: 120 },
    address: { type: String, default: "", trim: true, maxlength: 300 },
    gstin: { type: String, default: "", trim: true, uppercase: true, maxlength: 15 },
    stateCode: { type: String, default: "", trim: true, maxlength: 2 },
    creditLimit: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

customerSchema.index({ storeId: 1, phone: 1 }, { unique: true, partialFilterExpression: { phone: { $gt: "" } } });

export type CustomerDoc = InferSchemaType<typeof customerSchema>;

export const Customer: Model<CustomerDoc> =
  (mongoose.models.Customer as Model<CustomerDoc>) || mongoose.model<CustomerDoc>("Customer", customerSchema);
