import "server-only";
import { createHash } from "node:crypto";
import type { OrgStatus, Prisma, Role } from "@prisma/client";
import { assertCan, type Permission } from "@/lib/authz";
import { db } from "@/lib/db";

export type Tx = Prisma.TransactionClient;

/**
 * Who is acting, and in which organization. Built only on the server from the session and a
 * Member row (requireMember in src/lib/session.ts), never from anything the client sends (R1).
 */
export type TenantCtx = {
  userId: string;
  organizationId: string;
  role: Role;
  personal: boolean;
  orgStatus: OrgStatus;
};

type TxOptions = { timeout?: number };

/**
 * Runs `fn` in a transaction scoped to one organization. Every tenant query in the app goes through
 * here: the data layer filters on ctx.organizationId, and PostgreSQL row-level security (app.org_id)
 * hides every other organization's rows even if a filter is forgotten.
 */
export async function withTenant<T>(ctx: TenantCtx, permission: Permission, fn: (tx: Tx) => Promise<T>, opts: TxOptions = {}): Promise<T> {
  assertCan(ctx, permission);
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.org_id', ${ctx.organizationId}, true)`;
      return fn(tx);
    },
    { timeout: opts.timeout ?? 15_000 },
  );
}

/** Cross-organization work by the system itself (reminder worker, migrations, purge). Never for a request. */
export async function withSystem<T>(fn: (tx: Tx) => Promise<T>, opts: TxOptions & { purge?: boolean } = {}): Promise<T> {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.rls_bypass', 'on', true)`;
      if (opts.purge) await tx.$executeRaw`SELECT set_config('app.org_purge', 'on', true)`;
      return fn(tx);
    },
    { timeout: opts.timeout ?? 30_000 },
  );
}

/** Deterministic id of a user's personal organization (the same formula as the b2b_tenancy migration). */
export const personalOrgId = (userId: string) => `p${createHash("md5").update(`personal:${userId}`).digest("hex").slice(0, 24)}`;
