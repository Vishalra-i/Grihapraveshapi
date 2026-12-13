import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

export const PAYMENT_MODES = ["cash", "upi", "card", "credit"] as const;

const invoiceLineSchema = new Schema(
  {
    itemId: { type: Schema.Types.ObjectId, ref: "Item", required: true },
    sku: { type: String, required: true },
    name: { type: String, required: true },
    unit: { type: String, required: true },
    hsnCode: { type: String, default: "" },
    quantity: { type: Number, required: true },
    unitPrice: { type: Number, required: true },
    discountPercent: { type: Number, default: 0 },
    discountType: { type: String, enum: ["percent", "amount"], default: "percent" },
    discountValue: { type: Number, default: 0 },
    categoryName: { type: String, default: "" },
    gstRate: { type: Number, default: 0 },
    grossAmount: { type: Number, required: true },
    discountAmount: { type: Number, required: true },
    taxableValue: { type: Number, required: true },
    cgst: { type: Number, default: 0 },
    sgst: { type: Number, default: 0 },
    igst: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    lineTotal: { type: Number, required: true },
  },
  { _id: false },
);

const invoiceSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    invoiceNo: { type: String, required: true, unique: true },
    financialYear: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", default: null, index: true },
    customerName: { type: String, default: "Walk-in customer", maxlength: 100 },
    customerPhone: { type: String, default: "" },
    customerGstin: { type: String, default: "" },
    // Filled when the goods are delivered rather than collected from the shop.
    deliveryAddress: { type: String, default: "", maxlength: 300 },
    placeOfSupplyState: { type: String, default: "" },
    gstEnabled: { type: Boolean, default: false },
    isInterState: { type: Boolean, default: false },
    lines: { type: [invoiceLineSchema], required: true },
    subtotal: { type: Number, required: true },
    discountTotal: { type: Number, required: true },
    taxTotal: { type: Number, required: true },
    cgstTotal: { type: Number, default: 0 },
    sgstTotal: { type: Number, default: 0 },
    igstTotal: { type: Number, default: 0 },
    // Rounding adjustment added to the lines total (manual, or auto to the nearest rupee).
    roundOff: { type: Number, default: 0 },
    roundOffMode: { type: String, enum: ["none", "auto", "manual"], default: "none" },
    grandTotal: { type: Number, required: true },
    paymentMode: { type: String, enum: PAYMENT_MODES, required: true },
    paidAmount: { type: Number, required: true },
    dueAmount: { type: Number, required: true },
    // True when an admin approved a sale beyond the stock on hand.
    approvedOversell: { type: Boolean, default: false },
    status: { type: String, enum: ["active", "cancelled"], default: "active", index: true },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, default: "" },
    createdById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    createdByEmail: { type: String, default: "" },
    note: { type: String, default: "", maxlength: 500 },
  },
  { timestamps: true },
);

invoiceSchema.index({ storeId: 1, createdAt: -1 });

export type InvoiceDoc = InferSchemaType<typeof invoiceSchema>;

export const Invoice: Model<InvoiceDoc> =
  (mongoose.models.Invoice as Model<InvoiceDoc>) || mongoose.model<InvoiceDoc>("Invoice", invoiceSchema);
