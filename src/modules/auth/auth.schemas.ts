import { z } from "zod";
import { MIN_PASSWORD_LENGTH } from "../../lib/password.js";

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(120),
  password: z.string().min(1, "Enter your password").max(200),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password").max(200),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`).max(200),
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "Choose a password different from the current one",
    path: ["newPassword"],
  });
