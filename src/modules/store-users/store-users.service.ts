import mongoose from "mongoose";
import { HttpError } from "../../lib/errors.js";
import { hashPassword } from "../../lib/password.js";
import { writeAudit } from "../../lib/audit.js";
import type { AuthUser } from "../../middleware/auth.js";
import { User } from "../../models/User.js";
import { Store } from "../../models/Store.js";
import { toPublicUser } from "../auth/auth.service.js";

function userRow(user: Parameters<typeof toPublicUser>[0] & { isActive: boolean; lastLoginAt?: Date | null; createdAt?: Date }) {
  return { ...toPublicUser(user), isActive: user.isActive, lastLoginAt: user.lastLoginAt ?? null, createdAt: user.createdAt };
}

export async function listUsers(actor: AuthUser, storeId: string | undefined) {
  const filter: Record<string, unknown> = { role: { $ne: "superadmin" } };
  if (actor.role === "superadmin") {
    if (storeId) filter.storeId = storeId;
  } else {
    filter.storeId = actor.storeId;
  }
  const users = await User.find(filter).sort({ role: 1, name: 1 }).lean();
  return users.map(userRow);
}

export async function createUser(actor: AuthUser, input: {
  name: string; email: string; role: "storeManager" | "associate"; storeId?: string; temporaryPassword: string;
}) {
  let storeId: string;

  if (actor.role === "storeManager") {
    // Store managers can only add associates, and only to their own store. Any storeId in the request is ignored.
    if (input.role !== "associate") throw new HttpError(403, "Store managers can only add associates.");
    storeId = actor.storeId!;
  } else {
    if (!input.storeId || !mongoose.isValidObjectId(input.storeId)) {
      throw new HttpError(422, "Please check the highlighted fields.", { storeId: ["Choose a store"] });
    }
    storeId = input.storeId;
  }

  const store = await Store.findById(storeId).select("code status").lean();
  if (!store) throw new HttpError(422, "Please check the highlighted fields.", { storeId: ["Store not found"] });

  if (await User.exists({ email: input.email })) {
    throw new HttpError(409, "A user with this email already exists.");
  }

  const user = await User.create({
    name: input.name,
    email: input.email,
    role: input.role,
    storeId,
    passwordHash: await hashPassword(input.temporaryPassword),
    isActive: true,
    mustChangePassword: true,
  });

  await writeAudit({ actor, action: "user_created", target: input.email, details: `role ${input.role}`, storeId });
  return userRow(user.toObject());
}

export async function updateUser(actor: AuthUser, userId: string, changes: {
  name?: string; role?: "storeManager" | "associate"; isActive?: boolean; newPassword?: string;
}) {
  if (!mongoose.isValidObjectId(userId)) throw new HttpError(404, "User not found.");
  const user = await User.findById(userId);
  if (!user || user.role === "superadmin") throw new HttpError(404, "User not found.");

  const isSelf = String(user._id) === actor.id;

  if (isSelf) {
    // Nobody can deactivate themselves or change their own role. Name and password changes are allowed.
    if (changes.isActive === false || (changes.role && changes.role !== user.role)) {
      throw new HttpError(422, "You cannot deactivate or change the role of your own account.");
    }
  } else if (actor.role === "storeManager") {
    const sameStore = String(user.storeId) === actor.storeId;
    if (!sameStore || user.role !== "associate") {
      // Hide users outside the manager's scope rather than revealing that they exist.
      throw new HttpError(404, "User not found.");
    }
    if (changes.role && changes.role !== user.role) throw new HttpError(403, "Store managers cannot change roles.");
  }

  const applied: string[] = [];
  let accessChanged = false;

  if (changes.name !== undefined && changes.name !== user.name) {
    user.name = changes.name;
    applied.push("name");
  }
  if (changes.role !== undefined && changes.role !== user.role) {
    applied.push(`role ${user.role} → ${changes.role}`);
    user.role = changes.role;
    accessChanged = true;
  }
  if (changes.isActive !== undefined && changes.isActive !== user.isActive) {
    applied.push(changes.isActive ? "activated" : "deactivated");
    user.isActive = changes.isActive;
    accessChanged = true;
  }
  if (changes.newPassword) {
    user.passwordHash = await hashPassword(changes.newPassword);
    user.mustChangePassword = true;
    applied.push("password reset");
    accessChanged = true;
  }

  if (accessChanged) user.tokenVersion += 1; // Ends existing sessions immediately.
  await user.save();

  if (applied.length > 0) {
    await writeAudit({
      actor,
      action: "user_updated",
      target: user.email,
      details: applied.join(", "),
      storeId: user.storeId ? String(user.storeId) : null,
    });
  }
  return userRow(user.toObject());
}
