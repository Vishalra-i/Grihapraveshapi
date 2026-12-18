import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

// Amount owed by the customer. Positive increases what they owe (credit sales), negative reduces it (payments).
const customerLedgerSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    type: { type: String, enum: ["sale", "payment", "adjustment"], required: true },
    amount: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    reference: { type: String, default: "", maxlength: 60 },
    note: { type: String, default: "", maxlength: 300 },
    // How the money was received (payments only). Used for the day closing.
    paymentMode: { type: String, enum: ["cash", "upi", "card", ""], default: "" },
    actorEmail: { type: String, default: "", maxlength: 120 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

customerLedgerSchema.index({ customerId: 1, createdAt: -1 });

export type CustomerLedgerDoc = InferSchemaType<typeof customerLedgerSchema>;

export const CustomerLedger: Model<CustomerLedgerDoc> =
  (mongoose.models.CustomerLedger as Model<CustomerLedgerDoc>) ||
  mongoose.model<CustomerLedgerDoc>("CustomerLedger", customerLedgerSchema);
