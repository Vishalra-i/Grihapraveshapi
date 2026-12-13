import type { AuthUser } from "../middleware/auth.js";
import { AuditLog } from "../models/AuditLog.js";

type AuditInput = {
  actor: AuthUser | null;
  actorEmail?: string;
  action: string;
  target?: string;
  details?: string;
  storeId?: string | null;
};

// Audit writes must never break the action that triggered them.
export async function writeAudit(input: AuditInput): Promise<void> {
  try {
    await AuditLog.create({
      actorId: input.actor?.id ?? null,
      actorEmail: input.actor?.email ?? input.actorEmail ?? "anonymous",
      storeId: input.storeId ?? input.actor?.storeId ?? null,
      action: input.action,
      target: input.target ?? "",
      details: input.details ?? "",
    });
  } catch (error) {
    console.error("[audit] could not write log", error);
  }
}
