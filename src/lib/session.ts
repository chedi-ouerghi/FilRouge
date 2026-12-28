import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/lib/auth";
import { ensureDemoSeeded } from "@/lib/dal/notes";
import { resolveContext } from "@/lib/dal/orgs";
import { db } from "@/lib/db";
import type { TenantCtx } from "@/lib/tenancy";

export const getSession = cache(async () => auth.api.getSession({ headers: await headers() }));

/** Every protected page and server action starts here or with requireMember(). */
export async function requireUser() {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  return session;
}

/**
 * The tenant context for this request: the session's user and the organization they last chose,
 * re-checked against Member every time (removing a member cuts their access on the next request).
 */
export const requireMember = cache(async (): Promise<{ session: Awaited<ReturnType<typeof requireUser>>; ctx: TenantCtx }> => {
  const session = await requireUser();
  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { lastOrganizationId: true, name: true } });
  const ctx = await resolveContext(session.user.id, user?.name ?? session.user.name, user?.lastOrganizationId);
  return { session, ctx };
});

/** For /app pages: the layout and the page render in parallel, so both await the same (cached) first-visit seed. */
export const requireVaultMember = cache(async () => {
  const res = await requireMember();
  await ensureDemoSeeded(res.ctx);
  return res;
});
