import "server-only";
import { Prisma } from "@prisma/client";
import { newDataKey, unwrapDataKey, unwrapOrgKey, wrapDataKey, wrapOrgKey } from "@/lib/crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Tx } from "@/lib/tenancy";

const master = () => Buffer.from(env.ENCRYPTION_KEY, "base64");

export type OrgKey = { version: number; key: Buffer };

/**
 * The organization's current data key, created (version 1) on first use. Must run inside withTenant or
 * withSystem: OrganizationKey is behind row-level security like every tenant table.
 */
export async function currentOrgKey(tx: Tx, organizationId: string): Promise<OrgKey> {
  const row = await tx.organizationKey.findFirst({ where: { organizationId, retiredAt: null }, orderBy: { version: "desc" } });
  if (row) return { version: row.version, key: unwrapOrgKey(master(), row.wrappedDek, organizationId, row.version) };
  const key = newDataKey();
  // ON CONFLICT: two first writes in parallel both end up with the key that won.
  await tx.$executeRaw`
    INSERT INTO "OrganizationKey" ("organizationId", "version", "wrappedDek")
    VALUES (${organizationId}, 1, ${new Uint8Array(wrapOrgKey(master(), key, organizationId, 1))})
    ON CONFLICT DO NOTHING`;
  const winner = await tx.organizationKey.findUniqueOrThrow({ where: { organizationId_version: { organizationId, version: 1 } } });
  return { version: 1, key: unwrapOrgKey(master(), winner.wrappedDek, organizationId, 1) };
}

/** A given (possibly retired) version, for reading rows sealed before a rotation. */
export async function orgKeyVersion(tx: Tx, organizationId: string, version: number): Promise<Buffer> {
  const row = await tx.organizationKey.findUnique({ where: { organizationId_version: { organizationId, version } } });
  if (!row) throw new Error("Organization key version not found");
  return unwrapOrgKey(master(), row.wrappedDek, organizationId, version);
}

/** Small per-transaction cache so a list of 200 notes unwraps each key once. */
export function keyring(tx: Tx, organizationId: string) {
  const cache = new Map<number, Promise<Buffer>>();
  return {
    current: () => currentOrgKey(tx, organizationId),
    version: (v: number) => {
      if (!cache.has(v)) cache.set(v, orgKeyVersion(tx, organizationId, v));
      return cache.get(v)!;
    },
  };
}

/** New key version; older ones stay readable until scripts/reencrypt.ts has moved every row (R14 needs them gone). */
export async function rotateOrgKey(tx: Tx, organizationId: string): Promise<number> {
  const latest = await tx.organizationKey.findFirst({ where: { organizationId }, orderBy: { version: "desc" } });
  const version = (latest?.version ?? 0) + 1;
  const key = newDataKey();
  await tx.organizationKey.updateMany({ where: { organizationId, retiredAt: null }, data: { retiredAt: new Date() } });
  await tx.organizationKey.create({ data: { organizationId, version, wrappedDek: new Uint8Array(wrapOrgKey(master(), key, organizationId, version)) } });
  return version;
}

/** Legacy per-user key (notes created before the B2B migration). Read-only: new data never uses it. */
export async function getUserDataKey(userId: string): Promise<Buffer> {
  const row = await db.userKey.findUnique({ where: { userId } });
  if (row) return unwrapDataKey(master(), row.wrappedDek, userId);

  const dek = newDataKey();
  try {
    await db.userKey.create({ data: { userId, wrappedDek: new Uint8Array(wrapDataKey(master(), dek, userId)) } });
    return dek;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const winner = await db.userKey.findUniqueOrThrow({ where: { userId } });
      return unwrapDataKey(master(), winner.wrappedDek, userId);
    }
    throw e;
  }
}
