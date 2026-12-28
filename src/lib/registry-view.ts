import "server-only";
import { db } from "@/lib/db";
import type { TenantCtx } from "@/lib/tenancy";
import { listSites } from "@/lib/dal/assets";

/** Options for the site and responsible selects (members who can own equipment). */
export async function registryOptions(ctx: TenantCtx) {
  const [sites, members] = await Promise.all([
    listSites(ctx),
    db.member.findMany({ where: { organizationId: ctx.organizationId, role: { not: "VIEWER" } }, select: { user: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } }),
  ]);
  return { sites: sites.map((s) => ({ id: s.id, name: s.name })), members: members.map((m) => ({ id: m.user.id, name: m.user.name })) };
}

export const money = (v: { toString(): string } | null | undefined, currency: string) =>
  v == null ? "—" : `${Number(v.toString()).toLocaleString("fr-TN", { minimumFractionDigits: 0, maximumFractionDigits: 3 })} ${currency}`;
