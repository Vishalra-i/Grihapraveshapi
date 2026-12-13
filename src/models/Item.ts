import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

// Item catalogue shared by all stores. Stock levels are per store (see Stock).
const itemSchema = new Schema(
  {
    sku: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 30 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    categoryId: { type: Schema.Types.ObjectId, ref: "Category", required: true, index: true },
    // Default unit is box. The superadmin can change it per item.
    unit: { type: String, default: "box", trim: true, maxlength: 20 },
    salePrice: { type: Number, required: true, min: 0 },
    // Purchase price is visible to the superadmin only.
    purchasePrice: { type: Number, required: true, min: 0 },
    hsnCode: { type: String, default: "", trim: true, maxlength: 12 },
    gstRate: { type: Number, default: 0, min: 0, max: 28 },
    // Optional item-level cap on discounts. Null means the store's cap applies.
    maxDiscountPercent: { type: Number, default: null, min: 0, max: 100 },
    description: { type: String, default: "", trim: true, maxlength: 1000 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

export type ItemDoc = InferSchemaType<typeof itemSchema>;

export const Item: Model<ItemDoc> =
  (mongoose.models.Item as Model<ItemDoc>) || mongoose.model<ItemDoc>("Item", itemSchema);
