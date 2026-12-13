import type { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import { HttpError } from "../lib/errors.js";
import { verifyToken } from "../lib/tokens.js";
import { can, type Permission, type Role } from "../config/roles.js";
import { User } from "../models/User.js";
import { Store } from "../models/Store.js";

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  storeId: string | null;
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthUser;
    }
  }
}

const SIGN_IN_AGAIN = "Please sign in again.";

// Checks the token on every request: the user must still exist, be active, have a current token version,
// and belong to an active store. Deactivating a user or changing their password takes effect immediately.
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const payload = token ? verifyToken(token) : null;
  if (!payload || !mongoose.isValidObjectId(payload.sub)) {
    next(new HttpError(401, SIGN_IN_AGAIN));
    return;
  }

  const user = await User.findById(payload.sub).lean();
  if (!user || !user.isActive || user.tokenVersion !== payload.tv) {
    next(new HttpError(401, SIGN_IN_AGAIN));
    return;
  }

  if (user.storeId) {
    const store = await Store.findById(user.storeId).select("status").lean();
    if (!store || store.status !== "active") {
      next(new HttpError(403, "This store is inactive. Please contact admin."));
      return;
    }
  }

  req.auth = {
    id: String(user._id),
    email: user.email,
    name: user.name,
    role: user.role,
    storeId: user.storeId ? String(user.storeId) : null,
  };
  next();
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth || !can(req.auth.role, permission)) {
      next(new HttpError(403, "You do not have permission to do this."));
      return;
    }
    next();
  };
}

export function requireSuperadmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.role !== "superadmin") {
    next(new HttpError(403, "Only the superadmin can do this."));
    return;
  }
  next();
}

// Decides which store a request may act on.
// Superadmin must name the store. Everyone else is locked to their own store, and naming another store is refused.
export function resolveStoreId(auth: AuthUser, requested?: string | null): string {
  if (auth.role === "superadmin") {
    if (!requested) throw new HttpError(400, "A store must be specified.");
    if (!mongoose.isValidObjectId(requested)) throw new HttpError(400, "Invalid store.");
    return requested;
  }
  if (!auth.storeId) throw new HttpError(403, "Your account is not linked to a store.");
  if (requested && requested !== auth.storeId) throw new HttpError(403, "You can only access your own store.");
  return auth.storeId;
}
