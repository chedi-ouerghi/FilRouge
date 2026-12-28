import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { Prisma, type Role } from "@prisma/client";
import { recordEvent } from "@/lib/audit-events";
import { assertCan, assignableRoles } from "@/lib/authz";
import { db } from "@/lib/db";
import { DomainError, forbidden, notFound, ruleViolation } from "@/lib/errors";
import { personalOrgId, withSystem, withTenant, type TenantCtx, type Tx } from "@/lib/tenancy";

// Organizations, members and invitations. Organization, Member and Invitation are not behind RLS (they
// are what decides the tenant), so every query here filters by hand on the caller's organization.

export const INVITE_TTL_MS = 7 * 24 * 3_600_000;
export const DELETION_GRACE_DAYS = 30;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Transaction with app.org_id set to an organization the caller just proved it belongs to. */
async function inOrg<T>(organizationId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.org_id', ${organizationId}, true)`;
    return fn(tx);
  });
}

/** Every account owns exactly one personal organization (idempotent, safe under concurrency). */
export async function ensurePersonalOrg(userId: string, name: string): Promise<string> {
  const id = personalOrgId(userId);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO "Organization" ("id", "name", "personal", "updatedAt")
      VALUES (${id}, ${`${name.trim() || "Personal"} (personal)`.slice(0, 120)}, true, now())
      ON CONFLICT ("id") DO NOTHING`;
    await tx.$executeRaw`
      INSERT INTO "Member" ("id", "organizationId", "userId", "role")
      VALUES (${`m${id.slice(1)}`}, ${id}, ${userId}, 'OWNER')
      ON CONFLICT ("organizationId", "userId") DO NOTHING`;
  });
  return id;
}

/**
 * Resolves the caller's tenant context from a Member row. `preferred` is the organization the user
 * last worked in; it only counts if the membership still exists, otherwise we fall back to personal.
 */
export async function resolveContext(userId: string, name: string, preferred?: string | null): Promise<TenantCtx> {
  const select = { role: true, organizationId: true, organization: { select: { personal: true, status: true } } } as const;
  let member = preferred ? await db.member.findUnique({ where: { organizationId_userId: { organizationId: preferred, userId } }, select }) : null;
  if (!member) {
    const personal = await ensurePersonalOrg(userId, name);
    member = await db.member.findUniqueOrThrow({ where: { organizationId_userId: { organizationId: personal, userId } }, select });
  }
  return {
    userId,
    organizationId: member.organizationId,
    role: member.role,
    personal: member.organization.personal,
    orgStatus: member.organization.status,
  };
}

export async function listMyOrganizations(userId: string) {
  const rows = await db.member.findMany({
    where: { userId },
    select: { role: true, organization: { select: { id: true, name: true, personal: true, status: true } } },
    orderBy: [{ organization: { personal: "desc" } }, { createdAt: "asc" }],
  });
  return rows.map((r) => ({ ...r.organization, role: r.role }));
}

export async function switchOrganization(userId: string, organizationId: string): Promise<boolean> {
  const member = await db.member.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
  if (!member) return false;
  await db.user.update({ where: { id: userId }, data: { lastOrganizationId: organizationId } });
  return true;
}

export async function createOrganization(userId: string, input: { name: string; timeZone: string; currency?: string }): Promise<string> {
  const org = await db.organization.create({
    data: { name: input.name, timeZone: input.timeZone, currency: input.currency ?? "TND", members: { create: { userId, role: "OWNER" } } },
  });
  await inOrg(org.id, (tx) =>
    recordEvent(tx, { organizationId: org.id, userId }, { action: "org.create", entity: "organization", entityId: org.id, after: { name: org.name, timeZone: org.timeZone } }),
  );
  await db.user.update({ where: { id: userId }, data: { lastOrganizationId: org.id } });
  return org.id;
}

export async function getOrganization(ctx: TenantCtx) {
  assertCan(ctx, "member.read");
  return db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId } });
}

export async function updateOrganization(ctx: TenantCtx, input: { name: string; timeZone: string; approvalThreshold: number }) {
  return withTenant(ctx, "org.update", async (tx) => {
    const before = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { name: true, timeZone: true, approvalThreshold: true } });
    const after = await tx.organization.update({
      where: { id: ctx.organizationId },
      data: { name: input.name, timeZone: input.timeZone, approvalThreshold: new Prisma.Decimal(input.approvalThreshold) },
      select: { name: true, timeZone: true, approvalThreshold: true },
    });
    await recordEvent(tx, ctx, {
      action: "org.update",
      entity: "organization",
      entityId: ctx.organizationId,
      before: { ...before, approvalThreshold: before.approvalThreshold.toString() },
      after: { ...after, approvalThreshold: after.approvalThreshold.toString() },
    });
  });
}

export async function listMembers(ctx: TenantCtx) {
  assertCan(ctx, "member.read");
  const [members, invitations] = await Promise.all([
    db.member.findMany({
      where: { organizationId: ctx.organizationId },
      select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    db.invitation.findMany({
      where: { organizationId: ctx.organizationId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, email: true, role: true, expiresAt: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return { members, invitations };
}

/** Returns the raw token, to be emailed once; only its hash is stored. */
export async function inviteMember(ctx: TenantCtx, input: { email: string; role: Role }): Promise<{ token: string; invitationId: string }> {
  assertCan(ctx, "member.invite");
  if (ctx.personal) throw ruleViolation("R1", "A personal space can't have other members. Create an organization first.");
  if (!assignableRoles(ctx.role).includes(input.role)) throw forbidden("You can't give that role.");
  const email = input.email.trim().toLowerCase();
  const already = await db.member.findFirst({ where: { organizationId: ctx.organizationId, user: { email } } });
  if (already) throw new DomainError("CONFLICT", "This person is already a member.");
  const token = randomBytes(32).toString("base64url");
  return inOrg(ctx.organizationId, async (tx) => {
    // One live invitation per address: a new one replaces the previous.
    await tx.invitation.updateMany({ where: { organizationId: ctx.organizationId, email, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    const inv = await tx.invitation.create({
      data: { organizationId: ctx.organizationId, email, role: input.role, tokenHash: hashToken(token), invitedById: ctx.userId, expiresAt: new Date(Date.now() + INVITE_TTL_MS) },
    });
    await recordEvent(tx, ctx, { action: "member.invite", entity: "invitation", entityId: inv.id, after: { email, role: input.role } });
    return { token, invitationId: inv.id };
  });
}

export async function revokeInvitation(ctx: TenantCtx, invitationId: string): Promise<boolean> {
  assertCan(ctx, "member.invite");
  return inOrg(ctx.organizationId, async (tx) => {
    const res = await tx.invitation.updateMany({ where: { id: invitationId, organizationId: ctx.organizationId, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    if (res.count) await recordEvent(tx, ctx, { action: "member.invite_revoke", entity: "invitation", entityId: invitationId });
    return res.count > 0;
  });
}

/** What an invitation page may show before accepting (nothing for an unknown or used token). */
export async function previewInvitation(token: string) {
  const inv = await db.invitation.findUnique({ where: { tokenHash: hashToken(token) }, include: { organization: { select: { name: true } } } });
  if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt < new Date()) return null;
  return { organization: inv.organization.name, role: inv.role, email: inv.email };
}

export async function acceptInvitation(user: { id: string; email: string }, token: string): Promise<string> {
  const inv = await db.invitation.findUnique({ where: { tokenHash: hashToken(token) } });
  // Same message for unknown, used, revoked and expired tokens: nothing to enumerate.
  const invalid = () => new DomainError("NOT_FOUND", "This invitation is no longer valid. Ask for a new one.");
  if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt < new Date()) throw invalid();
  if (inv.email !== user.email.trim().toLowerCase()) throw forbidden("This invitation was sent to another email address.");
  return inOrg(inv.organizationId, async (tx) => {
    const claimed = await tx.invitation.updateMany({ where: { id: inv.id, acceptedAt: null, revokedAt: null }, data: { acceptedAt: new Date() } });
    if (claimed.count === 0) throw invalid();
    await tx.member.upsert({
      where: { organizationId_userId: { organizationId: inv.organizationId, userId: user.id } },
      create: { organizationId: inv.organizationId, userId: user.id, role: inv.role },
      update: {},
    });
    await tx.user.update({ where: { id: user.id }, data: { lastOrganizationId: inv.organizationId } });
    await recordEvent(tx, { organizationId: inv.organizationId, userId: user.id }, { action: "member.join", entity: "member", entityId: user.id, after: { role: inv.role } });
    return inv.organizationId;
  });
}

async function ownerCount(tx: Tx, organizationId: string) {
  return tx.member.count({ where: { organizationId, role: "OWNER" } });
}

export async function changeRole(ctx: TenantCtx, memberId: string, role: Role): Promise<void> {
  assertCan(ctx, "member.manage");
  await inOrg(ctx.organizationId, async (tx) => {
    // Lock the organization's member rows so two parallel demotions can't leave it without an owner.
    await tx.$queryRaw`SELECT 1 FROM "Member" WHERE "organizationId" = ${ctx.organizationId} FOR UPDATE`;
    const target = await tx.member.findFirst({ where: { id: memberId, organizationId: ctx.organizationId } });
    if (!target) throw notFound("That member is no longer here.");
    if ((target.role === "OWNER" || role === "OWNER") && ctx.role !== "OWNER") throw forbidden("Only an owner can change who owns the organization.");
    if (!assignableRoles(ctx.role).includes(role)) throw forbidden("You can't give that role.");
    if (target.role === "OWNER" && role !== "OWNER" && (await ownerCount(tx, ctx.organizationId)) <= 1) {
      throw ruleViolation("R12", "The organization needs at least one owner. Make someone else owner first.");
    }
    await tx.member.update({ where: { id: target.id }, data: { role } });
    await recordEvent(tx, ctx, { action: "member.role", entity: "member", entityId: target.userId, before: { role: target.role }, after: { role } });
  });
}

/**
 * R11 + R12: a member leaves only once their equipment and open requests have someone else, and never
 * the last owner. Their notes and history stay with the organization (authors are SetNull on delete).
 */
async function removeMemberTx(tx: Tx, ctx: TenantCtx, target: { id: string; userId: string; role: Role }, reassignTo: string | null) {
  if (target.role === "OWNER" && (await ownerCount(tx, ctx.organizationId)) <= 1) {
    throw ruleViolation("R12", "The organization needs at least one owner. Make someone else owner first.");
  }
  const open: Prisma.InterventionRequestWhereInput = {
    organizationId: ctx.organizationId,
    requesterId: target.userId,
    status: { in: ["DRAFT", "SUBMITTED", "APPROVED", "AT_VENDOR", "RESOLVED"] },
  };
  const [assets, requests] = await Promise.all([
    tx.asset.count({ where: { organizationId: ctx.organizationId, ownerId: target.userId, status: { not: "RETIRED" } } }),
    tx.interventionRequest.count({ where: open }),
  ]);
  if (assets + requests > 0) {
    if (!reassignTo) throw ruleViolation("R11", `Reassign their ${assets} equipment item(s) and ${requests} open request(s) to another member first.`);
    if (reassignTo === target.userId) throw ruleViolation("R11", "Pick someone other than the person leaving.");
    const heir = await tx.member.findUnique({ where: { organizationId_userId: { organizationId: ctx.organizationId, userId: reassignTo } } });
    if (!heir || heir.role === "VIEWER") throw ruleViolation("R11", "The new owner must be a member who can manage equipment.");
    await tx.asset.updateMany({ where: { organizationId: ctx.organizationId, ownerId: target.userId, status: { not: "RETIRED" } }, data: { ownerId: reassignTo } });
    await tx.interventionRequest.updateMany({ where: open, data: { requesterId: reassignTo } });
  }
  // Their pending emails in this organization stop; reminders for the new owner are rebuilt by the worker.
  await tx.reminder.updateMany({ where: { organizationId: ctx.organizationId, recipientId: target.userId, status: { in: ["PENDING", "FAILED"] } }, data: { status: "CANCELLED" } });
  await tx.member.delete({ where: { id: target.id } });
  await tx.user.updateMany({ where: { id: target.userId, lastOrganizationId: ctx.organizationId }, data: { lastOrganizationId: null } });
  await recordEvent(tx, ctx, { action: "member.remove", entity: "member", entityId: target.userId, before: { role: target.role }, after: { reassignedTo: reassignTo, assets, requests } });
}

export async function removeMember(ctx: TenantCtx, memberId: string, reassignTo: string | null): Promise<void> {
  await withTenant(ctx, "member.manage", async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Member" WHERE "organizationId" = ${ctx.organizationId} FOR UPDATE`;
    const target = await tx.member.findFirst({ where: { id: memberId, organizationId: ctx.organizationId } });
    if (!target) throw notFound("That member is no longer here.");
    if (target.role === "OWNER" && ctx.role !== "OWNER") throw forbidden("Only an owner can remove an owner.");
    await removeMemberTx(tx, ctx, target, reassignTo);
  });
}

export async function leaveOrganization(ctx: TenantCtx, reassignTo: string | null): Promise<void> {
  if (ctx.personal) throw forbidden("You can't leave your personal space.");
  await withTenant(ctx, "member.read", async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Member" WHERE "organizationId" = ${ctx.organizationId} FOR UPDATE`;
    const me = await tx.member.findUniqueOrThrow({ where: { organizationId_userId: { organizationId: ctx.organizationId, userId: ctx.userId } } });
    await removeMemberTx(tx, ctx, me, reassignTo);
  });
}

/** R14: deletion starts a 30-day grace period (read-only, export still works), then the purge job erases it. */
export async function scheduleOrganizationDeletion(ctx: TenantCtx): Promise<Date> {
  if (ctx.personal) throw forbidden("Your personal space is deleted with your account.");
  return withTenant(ctx, "org.delete", async (tx) => {
    const at = new Date();
    await tx.organization.update({ where: { id: ctx.organizationId }, data: { status: "PENDING_DELETION", deletionScheduledAt: at } });
    await recordEvent(tx, ctx, { action: "org.delete_scheduled", entity: "organization", entityId: ctx.organizationId });
    return new Date(at.getTime() + DELETION_GRACE_DAYS * 86_400_000);
  });
}

export async function cancelOrganizationDeletion(ctx: TenantCtx): Promise<void> {
  // Owners only, and allowed while read-only: checked by hand instead of assertCan.
  if (ctx.role !== "OWNER") throw forbidden();
  await inOrg(ctx.organizationId, async (tx) => {
    await tx.organization.update({ where: { id: ctx.organizationId }, data: { status: "ACTIVE", deletionScheduledAt: null } });
    await recordEvent(tx, ctx, { action: "org.delete_cancelled", entity: "organization", entityId: ctx.organizationId });
  });
}

/**
 * Deletes an organization and everything in it, keys included: once OrganizationKey rows are gone,
 * any copy of its ciphertext (backups) is unreadable (crypto-erasure).
 */
export async function purgeOrganization(organizationId: string): Promise<void> {
  await withSystem((tx) => tx.organization.deleteMany({ where: { id: organizationId } }).then(() => undefined), { purge: true });
}

/** Scheduled job (called from the cron route). */
export async function purgeDueOrganizations(now = new Date()): Promise<number> {
  const due = await db.organization.findMany({
    where: { status: "PENDING_DELETION", deletionScheduledAt: { lte: new Date(now.getTime() - DELETION_GRACE_DAYS * 86_400_000) } },
    select: { id: true },
    take: 20,
  });
  for (const o of due) await purgeOrganization(o.id);
  return due.length;
}

/** Organizations that would be left without an owner if this user deleted their account. */
export async function orgsBlockingAccountDeletion(userId: string) {
  const owned = await db.member.findMany({
    where: { userId, role: "OWNER", organization: { personal: false, status: { not: "PENDING_DELETION" } } },
    select: { organizationId: true, organization: { select: { name: true } } },
  });
  const blocking: string[] = [];
  for (const o of owned) {
    const owners = await db.member.count({ where: { organizationId: o.organizationId, role: "OWNER" } });
    if (owners <= 1) blocking.push(o.organization.name);
  }
  return blocking;
}
