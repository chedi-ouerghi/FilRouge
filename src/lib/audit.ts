import "server-only";
import type { AuditAction } from "@prisma/client";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { errorFields, log } from "@/lib/logger";
import { clientIp } from "@/lib/request";

export const AUDIT_LABEL: Record<AuditAction, string> = {
  SIGN_IN: "Signed in",
  SIGN_IN_LOCKED: "Sign-in paused after 5 failed attempts",
  TWO_FACTOR_ENABLED: "Two-step verification turned on",
  TWO_FACTOR_DISABLED: "Two-step verification turned off",
  PASSWORD_RESET: "Password reset",
  PASSKEY_ADDED: "Passkey added",
  SESSIONS_REVOKED: "Signed out everywhere",
  EXPORT: "Exported notes",
  IMPORT: "Imported notes",
  DEMO_CLEARED: "Demo notes cleared",
};

/** Never throws: a failed audit write must not break the user's action. */
export async function audit(
  userId: string,
  action: AuditAction,
  meta: { ip?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  try {
    await db.auditLog.create({
      data: { userId, action, ip: meta.ip ?? null, userAgent: meta.userAgent?.slice(0, 300) ?? null },
    });
  } catch (e) {
    log("error", "audit.write_failed", { action, ...errorFields(e) });
  }
}

export async function auditRequest(userId: string, action: AuditAction): Promise<void> {
  const h = await headers();
  await audit(userId, action, { ip: clientIp(h), userAgent: h.get("user-agent") });
}
