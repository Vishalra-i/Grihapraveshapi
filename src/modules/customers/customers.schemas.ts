import { z } from "zod";

const phone = z.string().trim().regex(/^(\d{10})?$/, "Enter a 10-digit mobile number").default("");
const stateCode = z.string().trim().regex(/^(\d{2})?$/, "State code must be 2 digits").default("");
const gstin = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => v === "" || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v), "Enter a valid 15-character GSTIN")
  .default("");

export const customerSchema = z.object({
  storeId: z.string().optional(),
  name: z.string().trim().min(2, "Enter the customer's name").max(100),
  phone,
  email: z.string().trim().toLowerCase().max(120).refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email").default(""),
  address: z.string().trim().max(300).default(""),
  gstin,
  stateCode,
  creditLimit: z.coerce.number().min(0, "Credit limit cannot be negative").max(10_000_000).default(0),
});

export const customerUpdateSchema = customerSchema.omit({ storeId: true }).partial().extend({ isActive: z.boolean().optional() });

export const paymentSchema = z.object({
  storeId: z.string().optional(),
  amount: z.coerce.number({ error: "Enter the amount received" }).positive("Amount must be more than zero").max(10_000_000),
  mode: z.enum(["cash", "upi", "card"]).default("cash"),
  note: z.string().trim().max(300).default(""),
});

export const customerQuery = z.object({
  storeId: z.string().optional(),
  search: z.string().trim().max(100).optional(),
});
