import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

// One closing per store per day (IST). Saved when the drawer is counted.
const dayClosingSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    date: { type: String, required: true },
    expectedCash: { type: Number, required: true },
    countedCash: { type: Number, required: true },
    difference: { type: Number, required: true },
    cashSales: { type: Number, required: true },
    upiSales: { type: Number, required: true },
    cardSales: { type: Number, required: true },
    creditSales: { type: Number, required: true },
    creditPaidNow: { type: Number, required: true },
    paymentsCash: { type: Number, required: true },
    paymentsUpi: { type: Number, required: true },
    paymentsCard: { type: Number, required: true },
    invoiceCount: { type: Number, required: true },
    note: { type: String, default: "", maxlength: 500 },
    closedByEmail: { type: String, required: true },
    closedAt: { type: Date, required: true },
  },
  { timestamps: true },
);

dayClosingSchema.index({ storeId: 1, date: 1 }, { unique: true });

export type DayClosingDoc = InferSchemaType<typeof dayClosingSchema>;

export const DayClosing: Model<DayClosingDoc> =
  (mongoose.models.DayClosing as Model<DayClosingDoc>) || mongoose.model<DayClosingDoc>("DayClosing", dayClosingSchema);
