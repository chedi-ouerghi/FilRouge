import "server-only";
import { randomUUID } from "node:crypto";
import type { Asset, Coverage, CoverageKind, Prisma, Role } from "@prisma/client";
import { recordEvent } from "@/lib/audit-events";
import { assertCan } from "@/lib/authz";
import { openV2, recordAad, sealV2 } from "@/lib/crypto";
import { addDays, isoDate, toDate } from "@/lib/dates";
import { DomainError, notFound, ruleViolation } from "@/lib/errors";
import { keyring } from "@/lib/keys";
import { reminderFireAt, todayIn } from "@/lib/schedule";
import { withTenant, type TenantCtx, type Tx } from "@/lib/tenancy";
import { ASSET_TRANSITIONS, findTransition, type AssetAction } from "@/lib/workflow";

// Equipment registry: sites, assets, coverages, deadlines. Every function: tenant context first,
// permission + state checked here (never only in the page), audit event in the same transaction.

/** Reminder plan for a deadline: who hears about it and when (relative days). */
export const REMINDER_PLAN: { offsetDays: number; to: "owner" | "managers" | "admins" }[] = [
  { offsetDays: -30, to: "owner" },
  { offsetDays: -7, to: "owner" },
  { offsetDays: 0, to: "owner" },
  { offsetDays: 0, to: "managers" },
  // Escalation: still not handled a week after the date.
  { offsetDays: 7, to: "admins" },
];

const MANAGER_ROLES: Role[] = ["OWNER", "ADMIN", "MANAGER"];
const ADMIN_ROLES: Role[] = ["OWNER", "ADMIN"];

export type AssetInput = {
  name: string;
  reference?: string | null;
  serialNumber?: string | null;
  supplier?: string | null;
  purchaseDate?: string | null;
  siteId?: string | null;
  ownerId?: string | null;
  notes?: string | null;
};

export type CoverageInput = {
  kind: CoverageKind;
  provider?: string | null;
  contractRef?: string | null;
  startsOn: string;
  endsOn: string;
  noticeDays?: number;
};

// ── helpers ──────────────────────────────────────────────────────────────────

async function sealNotes(tx: Tx, ctx: TenantCtx, assetId: string, notes: string | null | undefined) {
  if (!notes) return { notesEnc: null, keyVersion: null };
  const key = await keyring(tx, ctx.organizationId).current();
  return { notesEnc: new Uint8Array(sealV2(key.key, key.version, Buffer.from(notes, "utf8"), recordAad("asset", ctx.organizationId, assetId, "notes"))), keyVersion: key.version };
}

async function openNotes(tx: Tx, a: Pick<Asset, "id" | "organizationId" | "notesEnc" | "keyVersion">) {
  if (!a.notesEnc || !a.keyVersion) return "";
  return openV2(await keyring(tx, a.organizationId).version(a.keyVersion), a.notesEnc, recordAad("asset", a.organizationId, a.id, "notes")).toString("utf8");
}

async function lockAsset(tx: Tx, ctx: TenantCtx, id: string): Promise<Asset> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Asset" WHERE "id" = ${id} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  if (!rows.length) throw notFound("That equipment no longer exists.");
  return tx.asset.findUniqueOrThrow({ where: { id } });
}

function checkCoverage(c: CoverageInput) {
  const s = toDate(c.startsOn);
  const e = toDate(c.endsOn);
  if (s.getTime() > e.getTime()) throw ruleViolation("R3", "A coverage can't end before it starts.");
}

async function assertMemberOf(tx: Tx, ctx: TenantCtx, userId: string, rule: string, message: string) {
  const m = await tx.member.findUnique({ where: { organizationId_userId: { organizationId: ctx.organizationId, userId } } });
  if (!m || m.role === "VIEWER") throw ruleViolation(rule, message);
}

async function recipients(tx: Tx, ctx: TenantCtx, ownerId: string | null, to: "owner" | "managers" | "admins"): Promise<string[]> {
  if (to === "owner") return ownerId ? [ownerId] : [];
  const roles = to === "managers" ? MANAGER_ROLES : ADMIN_ROLES;
  const rows = await tx.member.findMany({ where: { organizationId: ctx.organizationId, role: { in: roles } }, select: { userId: true } });
  return rows.map((r) => r.userId);
}

/** Deadlines for one active coverage (end, and notice date if any), with their reminders. */
async function planCoverageDeadlines(tx: Tx, ctx: TenantCtx, asset: Asset, coverage: Coverage) {
  const items: { kind: "COVERAGE_END" | "NOTICE"; dueOn: Date; label: string }[] = [
    { kind: "COVERAGE_END", dueOn: coverage.endsOn, label: `${KIND_LABEL[coverage.kind]} ends` },
  ];
  if (coverage.noticeDays > 0) {
    items.push({ kind: "NOTICE", dueOn: addDays(coverage.endsOn, -coverage.noticeDays), label: `Last day to give notice (${KIND_LABEL[coverage.kind].toLowerCase()})` });
  }
  for (const item of items) {
    const d = await tx.deadline.create({ data: { organizationId: ctx.organizationId, assetId: asset.id, coverageId: coverage.id, ...item } });
    await planReminders(tx, ctx, asset.ownerId, d.id, d.dueOn);
  }
}

/** One outbox row per (deadline, offset, recipient) (R4: unique in the database). Only future days. */
async function planReminders(tx: Tx, ctx: TenantCtx, ownerId: string | null, deadlineId: string, dueOn: Date) {
  const org = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { timeZone: true } });
  const today = todayIn(org.timeZone);
  const data: Prisma.ReminderCreateManyInput[] = [];
  for (const step of REMINDER_PLAN) {
    const day = addDays(dueOn, step.offsetDays);
    if (day.getTime() < today.getTime()) continue;
    for (const recipientId of new Set(await recipients(tx, ctx, ownerId, step.to))) {
      data.push({ organizationId: ctx.organizationId, deadlineId, offsetDays: step.offsetDays, recipientId, fireAt: reminderFireAt(day, org.timeZone) });
    }
  }
  if (data.length) await tx.reminder.createMany({ data, skipDuplicates: true });
}

async function cancelReminders(tx: Tx, where: Prisma.ReminderWhereInput) {
  await tx.reminder.updateMany({ where: { ...where, status: { in: ["PENDING", "FAILED"] } }, data: { status: "CANCELLED", lastError: "superseded" } });
}

export const KIND_LABEL: Record<CoverageKind, string> = {
  WARRANTY: "Warranty",
  MAINTENANCE: "Maintenance contract",
  INSURANCE: "Insurance",
  INSPECTION: "Mandatory inspection",
};

const clean = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

/** Fields copied by hand: never a spread of client input. */
function assetFields(input: AssetInput) {
  return {
    name: input.name.trim(),
    reference: clean(input.reference),
    serialNumber: clean(input.serialNumber)?.toUpperCase() ?? null,
    supplier: clean(input.supplier),
    purchaseDate: input.purchaseDate ? toDate(input.purchaseDate) : null,
    siteId: clean(input.siteId),
    ownerId: clean(input.ownerId),
  };
}

// ── sites ────────────────────────────────────────────────────────────────────

export async function listSites(ctx: TenantCtx) {
  return withTenant(ctx, "asset.read", (tx) => tx.site.findMany({ where: { organizationId: ctx.organizationId, archivedAt: null }, orderBy: { name: "asc" } }));
}

export async function createSite(ctx: TenantCtx, input: { name: string; address?: string | null }) {
  return withTenant(ctx, "site.manage", async (tx) => {
    const exists = await tx.site.findFirst({ where: { organizationId: ctx.organizationId, name: input.name.trim() } });
    if (exists) throw new DomainError("CONFLICT", "A site with this name already exists.");
    const site = await tx.site.create({ data: { organizationId: ctx.organizationId, name: input.name.trim(), address: clean(input.address) } });
    await recordEvent(tx, ctx, { action: "site.create", entity: "site", entityId: site.id, after: { name: site.name } });
    return site;
  });
}

export async function archiveSite(ctx: TenantCtx, siteId: string) {
  return withTenant(ctx, "site.manage", async (tx) => {
    const active = await tx.asset.count({ where: { organizationId: ctx.organizationId, siteId, status: { not: "RETIRED" } } });
    if (active) throw ruleViolation("R2", `Move or retire the ${active} equipment item(s) of this site first.`);
    const res = await tx.site.updateMany({ where: { id: siteId, organizationId: ctx.organizationId, archivedAt: null }, data: { archivedAt: new Date() } });
    if (res.count) await recordEvent(tx, ctx, { action: "site.archive", entity: "site", entityId: siteId });
    return res.count > 0;
  });
}

// ── assets ───────────────────────────────────────────────────────────────────

export async function listAssets(ctx: TenantCtx, opts: { q?: string; status?: Asset["status"]; includeRetired?: boolean } = {}) {
  return withTenant(ctx, "asset.read", (tx) => {
    const q = opts.q?.trim();
    return tx.asset.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: opts.status ?? (opts.includeRetired ? undefined : { not: "RETIRED" }),
        ...(q
          ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { reference: { contains: q, mode: "insensitive" } }, { serialNumber: { contains: q.toUpperCase() } }, { supplier: { contains: q, mode: "insensitive" } }] }
          : {}),
      },
      include: {
        site: { select: { name: true } },
        owner: { select: { name: true } },
        coverages: { where: { status: "ACTIVE" }, orderBy: { endsOn: "asc" }, select: { kind: true, endsOn: true } },
      },
      orderBy: [{ status: "asc" }, { name: "asc" }],
      take: 500,
    });
  });
}

export async function getAsset(ctx: TenantCtx, id: string) {
  return withTenant(ctx, "asset.read", async (tx) => {
    const a = await tx.asset.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        site: true,
        owner: { select: { id: true, name: true, email: true } },
        coverages: { orderBy: { startsOn: "asc" } },
        deadlines: { orderBy: { dueOn: "asc" } },
        interventions: { orderBy: { createdAt: "desc" }, select: { id: true, title: true, status: true, failureDate: true, underCoverage: true, actualCost: true } },
        documents: { where: { deletedAt: null }, select: { id: true, kind: true, filename: true, size: true, createdAt: true } },
      },
    });
    if (!a) return null;
    const history = ctx.role === "MEMBER" ? [] : await tx.auditEvent.findMany({ where: { organizationId: ctx.organizationId, entity: "asset", entityId: id }, orderBy: { at: "desc" }, take: 50 });
    return { ...a, notes: await openNotes(tx, a), notesEnc: undefined, history };
  });
}

/** New equipment always starts as a draft; a parser's coverage stays "proposed" (R3). */
export async function createAsset(ctx: TenantCtx, input: AssetInput, coverage?: CoverageInput & { fromParser?: boolean }, opts: { sourceNoteId?: string } = {}) {
  if (ctx.personal) throw ruleViolation("R1", "The equipment registry lives in an organization. Create one first.");
  if (coverage) checkCoverage(coverage);
  return withTenant(ctx, "asset.draft", async (tx) => {
    const id = randomUUID();
    const fields = assetFields(input);
    if (fields.siteId && !(await tx.site.findFirst({ where: { id: fields.siteId, organizationId: ctx.organizationId, archivedAt: null } }))) throw notFound("That site no longer exists.");
    if (fields.ownerId) await assertMemberOf(tx, ctx, fields.ownerId, "R2", "The responsible person must be a member of the organization.");
    const asset = await tx.asset.create({
      data: { id, organizationId: ctx.organizationId, ...fields, ...(await sealNotes(tx, ctx, id, input.notes)), createdById: ctx.userId, sourceNoteId: opts.sourceNoteId ?? null },
    });
    if (coverage) {
      await tx.coverage.create({
        data: {
          organizationId: ctx.organizationId,
          assetId: id,
          kind: coverage.kind,
          provider: clean(coverage.provider),
          contractRef: clean(coverage.contractRef),
          startsOn: toDate(coverage.startsOn),
          endsOn: toDate(coverage.endsOn),
          noticeDays: coverage.noticeDays ?? 0,
          status: "PROPOSED",
          proposedByParser: coverage.fromParser ?? false,
        },
      });
    }
    await recordEvent(tx, ctx, { action: "asset.create", entity: "asset", entityId: id, after: { name: asset.name, status: asset.status, sourceNoteId: opts.sourceNoteId ?? null } });
    return asset;
  });
}

/** Drafts are edited freely; equipment in service only by managers (site, responsible, identity fields). */
export async function updateAsset(ctx: TenantCtx, id: string, input: AssetInput) {
  return withTenant(ctx, "asset.draft", async (tx) => {
    const before = await lockAsset(tx, ctx, id);
    if (before.status === "RETIRED") throw ruleViolation("R10", "Retired equipment is kept as history and can't be edited.");
    if (before.status !== "DRAFT" && before.status !== "PENDING_REVIEW") assertCan(ctx, "asset.validate");
    const fields = assetFields(input);
    if (fields.siteId && !(await tx.site.findFirst({ where: { id: fields.siteId, organizationId: ctx.organizationId, archivedAt: null } }))) throw notFound("That site no longer exists.");
    if (fields.ownerId) await assertMemberOf(tx, ctx, fields.ownerId, "R2", "The responsible person must be a member of the organization.");
    if (before.status !== "DRAFT" && before.status !== "PENDING_REVIEW" && (!fields.siteId || !fields.ownerId)) {
      throw ruleViolation("R2", "Equipment in service needs a site and a responsible member.");
    }
    const after = await tx.asset.update({ where: { id }, data: { ...fields, ...(await sealNotes(tx, ctx, id, input.notes)) } });
    if (before.ownerId !== after.ownerId) {
      // The new responsible gets the reminders still to come.
      const open = await tx.deadline.findMany({ where: { assetId: id, organizationId: ctx.organizationId, status: "PLANNED" } });
      for (const d of open) {
        await cancelReminders(tx, { deadlineId: d.id, recipientId: before.ownerId ?? undefined, offsetDays: { lt: 0 } });
        await planReminders(tx, ctx, after.ownerId, d.id, d.dueOn);
      }
    }
    const pick = (a: Asset) => ({ name: a.name, reference: a.reference, serialNumber: a.serialNumber, supplier: a.supplier, siteId: a.siteId, ownerId: a.ownerId });
    await recordEvent(tx, ctx, { action: "asset.update", entity: "asset", entityId: id, before: pick(before), after: pick(after) });
    return after;
  });
}

export async function addCoverage(ctx: TenantCtx, assetId: string, input: CoverageInput) {
  checkCoverage(input);
  return withTenant(ctx, "asset.draft", async (tx) => {
    const asset = await lockAsset(tx, ctx, assetId);
    if (asset.status === "RETIRED") throw ruleViolation("R10", "Retired equipment can't get new coverage.");
    const live = asset.status !== "DRAFT" && asset.status !== "PENDING_REVIEW";
    // On equipment in service, a coverage is confirmed at once (by a manager) and plans its deadlines.
    if (live) assertCan(ctx, "coverage.manage");
    const c = await tx.coverage.create({
      data: {
        organizationId: ctx.organizationId,
        assetId,
        kind: input.kind,
        provider: clean(input.provider),
        contractRef: clean(input.contractRef),
        startsOn: toDate(input.startsOn),
        endsOn: toDate(input.endsOn),
        noticeDays: input.noticeDays ?? 0,
        status: live ? "ACTIVE" : "PROPOSED",
      },
    });
    if (live) await planCoverageDeadlines(tx, ctx, asset, c);
    await recordEvent(tx, ctx, { action: "coverage.add", entity: "asset", entityId: assetId, after: { coverageId: c.id, kind: c.kind, endsOn: isoDate(c.endsOn), status: c.status } });
    return c;
  });
}

export async function removeProposedCoverage(ctx: TenantCtx, coverageId: string) {
  return withTenant(ctx, "asset.draft", async (tx) => {
    const c = await tx.coverage.findFirst({ where: { id: coverageId, organizationId: ctx.organizationId } });
    if (!c) throw notFound();
    if (c.status !== "PROPOSED") throw ruleViolation("R10", "A confirmed coverage is history: terminate it instead.");
    await tx.coverage.delete({ where: { id: c.id } });
    await recordEvent(tx, ctx, { action: "coverage.remove_proposal", entity: "asset", entityId: c.assetId, before: { coverageId: c.id, kind: c.kind } });
  });
}

/** Refused moves are written to the audit trail too (R9), outside the rolled-back transaction. */
async function auditRefusal(ctx: TenantCtx, entity: string, entityId: string, action: string, error: unknown) {
  if (!(error instanceof DomainError)) return;
  await withTenant(ctx, "asset.read", (tx) => recordEvent(tx, ctx, { action: `${entity}.refused`, entity, entityId, after: { attempted: action, code: error.code, rule: error.rule ?? null } })).catch(() => undefined);
}

export async function transitionAsset(ctx: TenantCtx, id: string, action: Exclude<AssetAction, "break" | "repair">, opts: { reason?: string } = {}) {
  try {
    return await withTenant(ctx, "asset.read", async (tx) => {
      const asset = await lockAsset(tx, ctx, id);
      const t = findTransition(ASSET_TRANSITIONS, "equipment", asset.status, action);
      assertCan(ctx, t.permission);

      if (action === "activate") {
        // R2: a site and a responsible member.
        if (!asset.siteId) throw ruleViolation("R2", "Choose a site before putting this equipment in service.");
        if (!asset.ownerId) throw ruleViolation("R2", "Choose a responsible member before putting this equipment in service.");
        await assertMemberOf(tx, ctx, asset.ownerId, "R2", "The responsible person is no longer a member: choose someone else.");
        // Validation confirms the proposed coverages (a human checked the dates: R3) and plans deadlines.
        const proposed = await tx.coverage.findMany({ where: { assetId: id, organizationId: ctx.organizationId, status: "PROPOSED" } });
        for (const c of proposed) {
          const active = await tx.coverage.update({ where: { id: c.id }, data: { status: "ACTIVE" } });
          await planCoverageDeadlines(tx, ctx, asset, active);
        }
      }
      if (action === "restore") {
        const open = await tx.interventionRequest.count({ where: { assetId: id, organizationId: ctx.organizationId, status: { in: ["SUBMITTED", "APPROVED", "AT_VENDOR", "RESOLVED"] } } });
        if (open) throw ruleViolation("R9", "Close the open intervention request first.");
      }
      if (action === "retire") {
        const open = await tx.interventionRequest.count({ where: { assetId: id, organizationId: ctx.organizationId, status: { in: ["SUBMITTED", "APPROVED", "AT_VENDOR", "RESOLVED"] } } });
        if (open) throw ruleViolation("R10", "Close or reject the open intervention request before retiring this equipment.");
        // R10: future reminders stop, history stays.
        await tx.deadline.updateMany({ where: { assetId: id, organizationId: ctx.organizationId, status: "PLANNED" }, data: { status: "CANCELLED", reason: opts.reason ?? "Equipment retired" } });
        await cancelReminders(tx, { deadline: { assetId: id }, organizationId: ctx.organizationId });
      }

      const after = await tx.asset.update({ where: { id }, data: { status: t.to, retiredAt: t.to === "RETIRED" ? new Date() : asset.retiredAt } });
      await recordEvent(tx, ctx, { action: `asset.${action}`, entity: "asset", entityId: id, before: { status: asset.status }, after: { status: after.status, reason: opts.reason ?? null } });
      return after;
    });
  } catch (e) {
    await auditRefusal(ctx, "asset", id, action, e);
    throw e;
  }
}

// ── deadlines ────────────────────────────────────────────────────────────────

export type DeadlineDecision =
  | { kind: "renew"; endsOn: string; startsOn?: string; provider?: string | null; contractRef?: string | null; noticeDays?: number }
  | { kind: "postpone"; dueOn: string; reason: string }
  | { kind: "expire"; reason: string };

/** Renew (a new coverage), postpone (with a reason) or let expire (with a reason). Each choice is audited. */
export async function handleDeadline(ctx: TenantCtx, deadlineId: string, decision: DeadlineDecision) {
  if (decision.kind !== "renew" && !decision.reason.trim()) throw ruleViolation("R9", "Give a reason: it is kept in the history.");
  return withTenant(ctx, "deadline.handle", async (tx) => {
    const d = await tx.deadline.findFirst({ where: { id: deadlineId, organizationId: ctx.organizationId }, include: { coverage: true } });
    if (!d) throw notFound("That deadline no longer exists.");
    if (d.status !== "PLANNED") throw new DomainError("INVALID_TRANSITION", "This deadline was already handled.", "R9");
    const asset = await lockAsset(tx, ctx, d.assetId);
    await cancelReminders(tx, { deadlineId: d.id });

    if (decision.kind === "postpone") {
      const to = toDate(decision.dueOn);
      if (to.getTime() <= d.dueOn.getTime()) throw ruleViolation("R9", "Postpone to a later date.");
      // The old deadline is closed as "postponed" (kept in history) and a new one carries the new date,
      // so its reminders are fresh rows under the unique (deadline, offset, recipient) key.
      await tx.deadline.update({ where: { id: d.id }, data: { status: "POSTPONED", reason: decision.reason.trim(), handledById: ctx.userId, handledAt: new Date() } });
      const next = await tx.deadline.create({ data: { organizationId: ctx.organizationId, assetId: d.assetId, coverageId: d.coverageId, kind: d.kind, label: d.label, dueOn: to, reason: `Postponed from ${isoDate(d.dueOn)}: ${decision.reason.trim()}` } });
      await planReminders(tx, ctx, asset.ownerId, next.id, to);
    } else if (decision.kind === "expire") {
      await tx.deadline.update({ where: { id: d.id }, data: { status: "EXPIRED", reason: decision.reason.trim(), handledById: ctx.userId, handledAt: new Date() } });
      if (d.coverage && d.kind === "COVERAGE_END") await tx.coverage.update({ where: { id: d.coverage.id }, data: { status: "TERMINATED" } });
    } else {
      const startsOn = decision.startsOn ?? isoDate(addDays(d.coverage?.endsOn ?? d.dueOn, 1));
      const c = { kind: d.coverage?.kind ?? "MAINTENANCE", startsOn, endsOn: decision.endsOn, provider: decision.provider ?? d.coverage?.provider, contractRef: decision.contractRef ?? d.coverage?.contractRef, noticeDays: decision.noticeDays ?? d.coverage?.noticeDays ?? 0 };
      checkCoverage(c);
      await tx.deadline.update({ where: { id: d.id }, data: { status: "HANDLED", reason: "Renewed", handledById: ctx.userId, handledAt: new Date() } });
      // The notice deadline of the same coverage is moot once renewed.
      if (d.coverageId) {
        const siblings = await tx.deadline.findMany({ where: { coverageId: d.coverageId, id: { not: d.id }, status: "PLANNED" } });
        for (const s of siblings) {
          await cancelReminders(tx, { deadlineId: s.id });
          await tx.deadline.update({ where: { id: s.id }, data: { status: "HANDLED", reason: "Renewed", handledById: ctx.userId, handledAt: new Date() } });
        }
      }
      const created = await tx.coverage.create({
        data: { organizationId: ctx.organizationId, assetId: asset.id, kind: c.kind, provider: clean(c.provider), contractRef: clean(c.contractRef), startsOn: toDate(c.startsOn), endsOn: toDate(c.endsOn), noticeDays: c.noticeDays, status: "ACTIVE" },
      });
      if (asset.status !== "RETIRED") await planCoverageDeadlines(tx, ctx, asset, created);
    }
    await recordEvent(tx, ctx, {
      action: `deadline.${decision.kind}`,
      entity: "asset",
      entityId: asset.id,
      before: { deadlineId: d.id, dueOn: isoDate(d.dueOn), status: d.status },
      after: decision.kind === "renew" ? { endsOn: decision.endsOn } : decision.kind === "postpone" ? { dueOn: decision.dueOn, reason: decision.reason } : { reason: decision.reason },
    });
  });
}

// ── dashboard (from the Radar) ───────────────────────────────────────────────

export const DASHBOARD_DAYS = 90;

export async function dashboard(ctx: TenantCtx) {
  return withTenant(ctx, "asset.read", async (tx) => {
    const org = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { timeZone: true, currency: true } });
    const today = todayIn(org.timeZone);
    const horizon = addDays(today, DASHBOARD_DAYS);
    const yearStart = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
    const [deadlines, uncovered, open, spent, counts] = await Promise.all([
      tx.deadline.findMany({
        where: { organizationId: ctx.organizationId, status: "PLANNED", dueOn: { lte: horizon }, asset: { status: { not: "RETIRED" } } },
        include: { asset: { select: { id: true, name: true, owner: { select: { name: true } } } } },
        orderBy: { dueOn: "asc" },
        take: 50,
      }),
      tx.asset.findMany({
        where: { organizationId: ctx.organizationId, status: { in: ["IN_SERVICE", "BROKEN", "IN_REPAIR"] }, coverages: { none: { status: "ACTIVE", endsOn: { gte: today } } } },
        select: { id: true, name: true, reference: true },
        take: 50,
      }),
      tx.interventionRequest.findMany({
        where: { organizationId: ctx.organizationId, status: { in: ["DRAFT", "SUBMITTED", "APPROVED", "AT_VENDOR", "RESOLVED"] } },
        include: { asset: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
        take: 50,
      }),
      tx.interventionRequest.aggregate({ where: { organizationId: ctx.organizationId, status: "CLOSED", closedAt: { gte: yearStart } }, _sum: { actualCost: true }, _count: true }),
      tx.asset.groupBy({ by: ["status"], where: { organizationId: ctx.organizationId }, _count: true }),
    ]);
    return {
      today,
      currency: org.currency,
      deadlines: deadlines.map((d) => ({ ...d, overdue: d.dueOn.getTime() < today.getTime() })),
      uncovered,
      open,
      spentThisYear: spent._sum.actualCost?.toString() ?? "0",
      closedThisYear: spent._count,
      byStatus: Object.fromEntries(counts.map((c) => [c.status, c._count])) as Partial<Record<Asset["status"], number>>,
    };
  });
}

// ── export (R14: available during the deletion grace period) ────────────────

/** The whole registry in clear JSON (documents listed, not embedded). Readers and auditors may export too. */
export async function exportRegistry(ctx: TenantCtx) {
  return withTenant(ctx, "data.export", async (tx) => {
    const org = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { name: true, timeZone: true, currency: true } });
    const [sites, rows, requests] = await Promise.all([
      tx.site.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, name: true, address: true, archivedAt: true } }),
      tx.asset.findMany({ where: { organizationId: ctx.organizationId }, include: { coverages: true, deadlines: true, documents: { where: { deletedAt: null }, select: { id: true, kind: true, filename: true, size: true } } } }),
      tx.interventionRequest.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true, assetId: true, title: true, status: true, failureDate: true, estimatedCost: true, actualCost: true, underCoverage: true, autoApproved: true, submittedAt: true, closedAt: true } }),
    ]);
    const assetsOut = await Promise.all(
      rows.map(async (a) => ({
        id: a.id, name: a.name, reference: a.reference, serialNumber: a.serialNumber, supplier: a.supplier, status: a.status, siteId: a.siteId, ownerId: a.ownerId,
        purchaseDate: a.purchaseDate ? isoDate(a.purchaseDate) : null,
        notes: await openNotes(tx, a),
        coverages: a.coverages.map((c) => ({ kind: c.kind, provider: c.provider, contractRef: c.contractRef, startsOn: isoDate(c.startsOn), endsOn: isoDate(c.endsOn), noticeDays: c.noticeDays, status: c.status })),
        deadlines: a.deadlines.map((d) => ({ kind: d.kind, label: d.label, dueOn: isoDate(d.dueOn), status: d.status, reason: d.reason })),
        documents: a.documents,
      })),
    );
    await recordEvent(tx, ctx, { action: "registry.export", entity: "organization", entityId: ctx.organizationId, after: { assets: rows.length } });
    return {
      app: "filrouge-pro" as const,
      version: 2 as const,
      exportedAt: new Date().toISOString(),
      organization: org,
      sites,
      assets: assetsOut,
      interventions: requests.map((r) => ({ ...r, failureDate: isoDate(r.failureDate), estimatedCost: r.estimatedCost?.toString() ?? null, actualCost: r.actualCost?.toString() ?? null })),
    };
  }, { timeout: 60_000 });
}
