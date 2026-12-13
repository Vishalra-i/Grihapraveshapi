import { z } from "zod";

export const categorySchema = z.object({
  name: z.string().trim().min(2, "Enter a category name").max(80),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});

export const categoryUpdateSchema = categorySchema.partial();

const openingStockSchema = z.object({
  storeId: z.string().min(1, "Choose a store"),
  quantity: z.coerce.number().min(0, "Opening stock cannot be negative").max(1_000_000).default(0),
  lowStockLevel: z.coerce.number().min(0, "Low-stock level cannot be negative").max(1_000_000).default(0),
});

const price = z.coerce.number({ error: "Enter a price" }).min(0, "Price cannot be negative").max(10_000_000);

export const itemSchema = z.object({
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,30}$/, "SKU can use letters, numbers and hyphens (2-30 characters)"),
  name: z.string().trim().min(2, "Enter an item name").max(160),
  categoryId: z.string().min(1, "Choose a category"),
  unit: z.string().trim().min(1).max(20).default("box"),
  salePrice: price,
  purchasePrice: price,
  hsnCode: z.string().trim().max(12).default(""),
  gstRate: z.coerce.number().min(0).max(28, "GST rate must be between 0 and 28").default(0),
  // Optional item-level cap on discounts. Leave empty to use the store's cap.
  maxDiscountPercent: z.coerce.number().min(0).max(100).nullable().default(null),
  description: z.string().trim().max(1000).default(""),
  openingStocks: z.array(openingStockSchema).max(50).default([]),
});

export const itemUpdateSchema = itemSchema
  .omit({ openingStocks: true })
  .partial()
  .extend({ isActive: z.boolean().optional() });
