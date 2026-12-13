import { HttpError } from "../../lib/errors.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { signToken } from "../../lib/tokens.js";
import { writeAudit } from "../../lib/audit.js";
import { User } from "../../models/User.js";
import { Store } from "../../models/Store.js";
import type { AuthUser } from "../../middleware/auth.js";

export type PublicUser = AuthUser & { mustChangePassword: boolean };

export function toPublicUser(user: {
  _id: unknown;
  email: string;
  name: string;
  role: AuthUser["role"];
  storeId?: unknown;
  mustChangePassword: boolean;
}): PublicUser {
  return {
    id: String(user._id),
    email: user.email,
    name: user.name,
    role: user.role,
    storeId: user.storeId ? String(user.storeId) : null,
    mustChangePassword: user.mustChangePassword,
  };
}

let dummyHash: Promise<string> | null = null;
// Used when the email is unknown, so response time does not reveal which emails exist.
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword("not-a-real-password-for-timing");
  return dummyHash;
}

export async function login(email: string, password: string) {
  const user = await User.findOne({ email }).select("+passwordHash");

  if (!user) {
    await verifyPassword(password, await getDummyHash());
    throw new HttpError(401, "Incorrect email or password.");
  }

  const passwordOk = await verifyPassword(password, user.passwordHash);
  if (!passwordOk || !user.isActive) {
    await writeAudit({ actor: null, actorEmail: email, action: "login_failed", target: String(user._id) });
    throw new HttpError(401, "Incorrect email or password.");
  }

  if (user.storeId) {
    const store = await Store.findById(user.storeId).select("status").lean();
    if (!store || store.status !== "active") {
      throw new HttpError(403, "This store is inactive. Please contact admin.");
    }
  }

  user.lastLoginAt = new Date();
  await user.save();

  const publicUser = toPublicUser(user);
  await writeAudit({ actor: publicUser, action: "login" });
  return { token: signToken(String(user._id), user.tokenVersion), user: publicUser };
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await User.findById(userId).select("+passwordHash");
  if (!user) throw new HttpError(401, "Please sign in again.");

  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new HttpError(422, "Your current password is incorrect.", { currentPassword: ["Your current password is incorrect."] });
  }

  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = false;
  // Invalidates every token issued before this change, on every device.
  user.tokenVersion += 1;
  await user.save();

  const publicUser = toPublicUser(user);
  await writeAudit({ actor: publicUser, action: "password_changed" });
  return { token: signToken(String(user._id), user.tokenVersion), user: publicUser };
}
