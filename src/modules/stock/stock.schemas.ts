import { z } from "zod";
import { MAX_QTY } from "../../lib/number.js";

const quantity = z.coerce
  .number({ error: "Enter a quantity" })
  .refine((n) => Number.isFinite(n), "Enter a valid number")
  .refine((n) => Math.abs(n) <= MAX_QTY, "Quantity is too large")
  .refine((n) => Math.round(n * 1000) === n * 1000, "Use at most 3 decimal places");

export const adjustSchema = z.object({
  itemId: z.string().min(1, "Choose an item"),
  change: quantity.refine((n) => n !== 0, "Enter a quantity other than zero"),
  reason: z.string().trim().min(3, "Give a reason, e.g. 'Counted on shelf' or 'Damaged'").max(300),
  storeId: z.string().optional(),
});

export const openingSchema = z.object({
  storeId: z.string().min(1, "Choose a store"),
  itemId: z.string().min(1, "Choose an item"),
  quantity: quantity.refine((n) => n >= 0, "Opening stock cannot be negative"),
  lowStockLevel: quantity.refine((n) => n >= 0, "Low-stock level cannot be negative"),
});

export const lowStockSchema = z.object({
  lowStockLevel: quantity.refine((n) => n >= 0, "Low-stock level cannot be negative"),
  storeId: z.string().optional(),
});

export const stockQuery = z.object({
  storeId: z.string().optional(),
  search: z.string().trim().max(100).optional(),
  lowOnly: z.enum(["true", "false"]).optional(),
});

export const ledgerQuery = z.object({
  storeId: z.string().optional(),
  itemId: z.string().min(1, "Choose an item"),
});
