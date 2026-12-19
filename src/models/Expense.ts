import mongoose, { Schema, InferSchemaType, Model } from "mongoose";

export const EXPENSE_CATEGORIES = ["Transport", "Labour", "Electricity", "Food and tea", "Repairs", "Stationery", "Rent", "Other"] as const;

// Money the store paid out. Cash expenses come out of the drawer, so they reduce the day's expected cash.
const expenseSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    date: { type: String, required: true, index: true },
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    paidTo: { type: String, default: "", trim: true, maxlength: 120 },
    description: { type: String, default: "", trim: true, maxlength: 300 },
    paymentMode: { type: String, enum: ["cash", "upi", "card"], required: true },
    addedByEmail: { type: String, required: true },
  },
  { timestamps: true },
);

export type ExpenseDoc = InferSchemaType<typeof expenseSchema>;

export const Expense: Model<ExpenseDoc> =
  (mongoose.models.Expense as Model<ExpenseDoc>) || mongoose.model<ExpenseDoc>("Expense", expenseSchema);
