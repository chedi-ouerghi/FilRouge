import "server-only";
import type { Prisma } from "@prisma/client";
import type { TenantCtx, Tx } from "@/lib/tenancy";

type Json = Prisma.InputJsonValue;

/**
 * Business audit trail (R13). Written inside the same transaction as the change it describes, so a
 * change without its audit line cannot exist. Only clear-text fields: never pass decrypted content.
 */
export async function recordEvent(
  tx: Tx,
  ctx: Pick<TenantCtx, "organizationId" | "userId"> | { organizationId: string; userId: null },
  e: { action: string; entity: string; entityId: string; before?: Json | null; after?: Json | null; ip?: string | null },
): Promise<void> {
  await tx.auditEvent.create({
    data: {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      action: e.action,
      entity: e.entity,
      entityId: e.entityId,
      before: e.before ?? undefined,
      after: e.after ?? undefined,
      ip: e.ip ?? null,
    },
  });
}
