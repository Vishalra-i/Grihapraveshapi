import { z } from "zod";
import { PAYMENT_MODES } from "../../models/Invoice.js";

const lineDiscount = z.object({
  // "percent" for a percentage off, "amount" for a fixed rupee amount off the line.
  discountType: z.enum(["percent", "amount"]).default("percent"),
  discountValue: z.coerce.number().min(0, "Discount cannot be negative").max(10_000_000).default(0),
  // Older clients send discountPercent. It is treated as a percentage discount.
  discountPercent: z.coerce.number().min(0).max(100).optional(),
});

export const invoiceInputSchema = z
  .object({
    storeId: z.string().optional(),
    customerId: z.string().optional(),
    // Create a new customer while billing, e.g. when the typed name is not in the saved list.
    newCustomer: z
      .object({
        name: z.string().trim().min(2, "Enter the customer's name").max(100),
        phone: z.string().trim().regex(/^(\d{10})?$/, "Enter a 10-digit mobile number").default(""),
        address: z.string().trim().max(300).default(""),
        creditLimit: z.coerce.number().min(0).max(10_000_000).default(0),
      })
      .optional(),
    customerName: z.string().trim().max(100).default(""),
    // Delivery address for this sale. Leave blank when the customer collects the goods.
    deliveryAddress: z.string().trim().max(300).default(""),
    // Round-off: none, auto (to the nearest rupee), or a manual amount between -10 and +10.
    roundOffMode: z.enum(["none", "auto", "manual"]).default("none"),
    roundOffAmount: z.coerce.number().min(-10, "Round-off cannot be more than 10 rupees").max(10, "Round-off cannot be more than 10 rupees").default(0),
    paymentMode: z.enum(PAYMENT_MODES, { error: "Choose a payment mode" }),
    paidAmount: z.coerce.number().min(0, "Paid amount cannot be negative").max(10_000_000).optional(),
    placeOfSupplyState: z.string().trim().regex(/^(\d{2})?$/, "State code must be 2 digits").default(""),
    note: z.string().trim().max(500).default(""),
    lines: z
      .array(
        lineDiscount.extend({
          itemId: z.string().min(1, "Choose an item"),
          quantity: z.coerce.number().positive("Quantity must be more than zero").max(1_000_000)
            .refine((n) => Math.round(n * 1000) === n * 1000, "Use at most 3 decimal places"),
        }),
      )
      .min(1, "Add at least one item")
      .max(50, "An invoice can have at most 50 items"),
  })
  // Turn an old-style discountPercent into the discountType and discountValue fields used everywhere else.
  .transform((input) => ({
    ...input,
    lines: input.lines.map((l) => ({
      itemId: l.itemId,
      quantity: l.quantity,
      discountType: l.discountType,
      discountValue: l.discountValue !== 0 || l.discountPercent === undefined ? l.discountValue : l.discountPercent,
    })),
  }));

export const cancelInvoiceSchema = z.object({
  reason: z.string().trim().min(3, "Give a reason for cancelling this invoice").max(300),
});

export const listInvoicesQuery = z.object({
  storeId: z.string().optional(),
  status: z.enum(["active", "cancelled"]).optional(),
  customerId: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});
