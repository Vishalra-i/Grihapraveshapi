import { z } from "zod";
import { MIN_PASSWORD_LENGTH } from "../../lib/password.js";

const temporaryPassword = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Temporary password must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(200);

export const createUserSchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(120),
  role: z.enum(["storeManager", "associate"], { error: "Choose Store Manager or Associate" }),
  // Required for superadmin. Store managers always create users in their own store.
  storeId: z.string().trim().optional(),
  temporaryPassword,
});

export const updateUserSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    role: z.enum(["storeManager", "associate"]),
    isActive: z.boolean(),
    newPassword: temporaryPassword,
  })
  .partial();

export const listUsersQuery = z.object({
  storeId: z.string().trim().optional(),
});
