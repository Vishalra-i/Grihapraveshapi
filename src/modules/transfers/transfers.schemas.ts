import { z } from "zod";
import { MAX_QTY } from "../../lib/number.js";

export const createTransferSchema = z.object({
  // Required for the superadmin. Store managers always transfer out of their own store.
  fromStoreId: z.string().optional(),
  toStoreId: z.string().min(1, "Choose the destination store"),
  note: z.string().trim().max(500).default(""),
  lines: z
    .array(
      z.object({
        itemId: z.string().min(1, "Choose an item"),
        quantity: z.coerce
          .number({ error: "Enter a quantity" })
          .positive("Quantity must be more than zero")
          .max(MAX_QTY)
          .refine((n) => Math.round(n * 1000) === n * 1000, "Use at most 3 decimal places"),
      }),
    )
    .min(1, "Add at least one item")
    .max(50, "A transfer can have at most 50 items"),
});

export const reviewSchema = z.object({
  note: z.string().trim().max(500).default(""),
});

export const listTransfersQuery = z.object({
  status: z.enum(["pending", "approved", "rejected", "cancelled"]).optional(),
  storeId: z.string().optional(),
});
