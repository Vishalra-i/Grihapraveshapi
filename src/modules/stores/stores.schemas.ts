import { z } from "zod";

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const optionalGstin = z
  .string()
  .trim()
  .toUpperCase()
  .refine((value) => value === "" || GSTIN.test(value), { message: "Enter a valid 15-character GSTIN" });

const optionalStateCode = z
  .string()
  .trim()
  .refine((value) => value === "" || /^\d{2}$/.test(value), { message: "State code must be 2 digits (e.g. 22 for Chhattisgarh)" });

export const createStoreSchema = z.object({
  name: z.string().trim().min(2, "Enter a store name").max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,12}$/, "Code must be 2-12 letters or digits, e.g. JASH1"),
  address: z.string().trim().max(300).default(""),
  phone: z.string().trim().max(30).default(""),
  gstin: optionalGstin.default(""),
  stateCode: optionalStateCode.default(""),
});

export const updateStoreSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    address: z.string().trim().max(300),
    phone: z.string().trim().max(30),
    status: z.enum(["active", "inactive"]),
    gstEnabled: z.boolean(),
    gstin: optionalGstin,
    stateCode: optionalStateCode,
    priceIncludesGst: z.boolean(),
    maxDiscountPercent: z.coerce.number().min(0).max(100),
    invoicePrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{0,10}$/, "Use letters and numbers only (max 10)"),
  })
  .partial();
