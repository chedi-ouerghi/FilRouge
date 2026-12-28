// Shared fixtures for the integration suites (real database: docker compose up -d && pnpm db:deploy).
import { randomUUID } from "node:crypto";
import type { Role } from "@prisma/client";
import { createOrganization, purgeOrganization, resolveContext } from "@/lib/dal/orgs";
import { db } from "@/lib/db";
import { personalOrgId, type TenantCtx } from "@/lib/tenancy";

export type TestUser = { id: string; name: string; email: string };

const created: { users: string[]; orgs: string[] } = { users: [], orgs: [] };

export async function makeUser(name: string): Promise<TestUser> {
  const user = { id: randomUUID(), name, email: `${name.toLowerCase()}-${randomUUID()}@test.local` };
  await db.user.create({ data: user });
  created.users.push(user.id);
  created.orgs.push(personalOrgId(user.id));
  return user;
}

/** Personal space context (created on first use, like a first sign-in). */
export const personal = (u: TestUser) => resolveContext(u.id, u.name);

export async function makeOrg(owner: TestUser, name = `Clinique ${randomUUID().slice(0, 6)}`, timeZone = "Africa/Tunis"): Promise<string> {
  const id = await createOrganization(owner.id, { name, timeZone });
  created.orgs.push(id);
  return id;
}

/** Adds a member directly (the invitation flow has its own tests). */
export async function addMember(orgId: string, u: TestUser, role: Role): Promise<TenantCtx> {
  await db.member.create({ data: { organizationId: orgId, userId: u.id, role } });
  return ctxIn(orgId, u);
}

export const ctxIn = (orgId: string, u: TestUser) => resolveContext(u.id, u.name, orgId);

export async function cleanup() {
  for (const org of created.orgs) await purgeOrganization(org).catch(() => undefined);
  await db.user.deleteMany({ where: { id: { in: created.users } } });
  created.users = [];
  created.orgs = [];
}
