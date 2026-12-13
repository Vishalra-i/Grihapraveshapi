import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export type TokenPayload = { sub: string; tv: number };

export function signToken(userId: string, tokenVersion: number): string {
  const payload: TokenPayload = { sub: userId, tv: tokenVersion };
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"] });
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded !== "object" || typeof decoded.sub !== "string" || typeof decoded.tv !== "number") return null;
    return { sub: decoded.sub, tv: decoded.tv };
  } catch {
    return null;
  }
}
