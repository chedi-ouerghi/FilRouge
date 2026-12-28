import "server-only";
import { randomUUID } from "node:crypto";
import type { Category, Note, Prisma } from "@prisma/client";
import { recordEvent } from "@/lib/audit-events";
import type { CategoryKey } from "@/lib/categories";
import { decryptField, openV2, recordAad, sealV2 } from "@/lib/crypto";
import { isoDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { demoNotes } from "@/lib/demo";
import { ruleViolation } from "@/lib/errors";
import { getUserDataKey, keyring, type OrgKey } from "@/lib/keys";
import { matchesQuery, type NoteView } from "@/lib/note-view";
import { deriveSchedule, reminderFireAt } from "@/lib/schedule";
import { exportFile, noteInput, noteMeta, type ExportFile, type NoteInput, type NoteInputDraft, type Rating } from "@/lib/schemas";
import { withTenant, type TenantCtx, type Tx } from "@/lib/tenancy";

// The data-access layer for notes. Every function takes the tenant context first; every query runs in
// withTenant (row-level security) AND filters on ctx.organizationId, so another organization's note is
// indistinguishable from a note that doesn't exist.

/** HEALTH and PEOPLE are about one person's private life: they only exist in a personal space. */
export const PERSONAL_ONLY: readonly Category[] = ["HEALTH", "PEOPLE"];

export function allowedCategories(ctx: Pick<TenantCtx, "personal">): CategoryKey[] {
  return ctx.personal ? ["THINGS", "HEALTH", "DECISIONS", "PEOPLE"] : ["THINGS", "DECISIONS"];
}

function assertCategory(ctx: TenantCtx, category: Category) {
  if (!ctx.personal && PERSONAL_ONLY.includes(category)) {
    throw ruleViolation("R1", "Health and People notes stay in your personal space, never in an organization.");
  }
}

type Ring = ReturnType<typeof keyring>;

async function decryptNoteField(ring: Ring, row: Note, field: "body" | "meta"): Promise<string> {
  const sealed = field === "body" ? row.bodyEnc : row.metaEnc;
  if (row.keyVersion === null) {
    // Not re-encrypted yet (scripts/reencrypt.ts): the author's legacy key and AAD.
    if (!row.createdById) throw new Error("Legacy note without author cannot be decrypted");
    return decryptField(await getUserDataKey(row.createdById), row.createdById, field, sealed);
  }
  return openV2(await ring.version(row.keyVersion), sealed, recordAad("note", row.organizationId, row.id, field)).toString("utf8");
}

async function toView(ring: Ring, row: Note): Promise<NoteView> {
  const [body, metaJson] = await Promise.all([decryptNoteField(ring, row, "body"), decryptNoteField(ring, row, "meta")]);
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    body,
    tags: row.tags,
    pinned: row.pinned,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    dueAt: row.dueAt ? isoDate(row.dueAt) : null,
    remindAt: row.remindAt ? isoDate(row.remindAt) : null,
    isDemo: row.isDemo,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    meta: noteMeta.parse(JSON.parse(metaJson)),
  };
}

/** Explicit field picks only: request bodies are never spread into Prisma. */
function writeFields(organizationId: string, noteId: string, key: OrgKey, input: NoteInput, now: Date, leadDays: number) {
  const { dueAt, remindAt } = deriveSchedule(input, now, leadDays);
  const enc = (field: string, value: string) => new Uint8Array(sealV2(key.key, key.version, Buffer.from(value, "utf8"), recordAad("note", organizationId, noteId, field)));
  return {
    category: input.meta.category,
    title: input.title,
    bodyEnc: enc("body", input.body),
    metaEnc: enc("meta", JSON.stringify(input.meta)),
    keyVersion: key.version,
    tags: [...new Set(input.tags)],
    pinned: input.pinned,
    dueAt,
    remindAt,
  };
}

async function settingsFor(tx: Tx, ctx: TenantCtx) {
  const [user, org] = await Promise.all([
    tx.user.findUnique({ where: { id: ctx.userId }, select: { reminderLeadDays: true } }),
    tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { timeZone: true } }),
  ]);
  return { lead: user?.reminderLeadDays ?? 30, timeZone: org.timeZone };
}

/** A note reminds its author (in a personal space, the owner). Sent reminders are kept: never re-sent. */
async function replaceReminders(tx: Tx, ctx: TenantCtx, noteId: string, recipientId: string, remindAt: Date | null, timeZone: string) {
  await tx.reminder.deleteMany({ where: { noteId, organizationId: ctx.organizationId, status: { in: ["PENDING", "FAILED"] } } });
  if (remindAt) {
    await tx.reminder.createMany({
      data: [{ organizationId: ctx.organizationId, noteId, recipientId, fireAt: reminderFireAt(remindAt, timeZone) }],
      skipDuplicates: true,
    });
  }
}

export async function listNotes(ctx: TenantCtx, opts: { category?: CategoryKey; archived?: boolean } = {}): Promise<NoteView[]> {
  return withTenant(ctx, "note.read", async (tx) => {
    const rows = await tx.note.findMany({
      where: { organizationId: ctx.organizationId, category: opts.category, archivedAt: opts.archived ? { not: null } : null },
      orderBy: [{ pinned: "desc" }, { dueAt: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
    });
    const ring = keyring(tx, ctx.organizationId);
    return Promise.all(rows.map((r) => toView(ring, r)));
  });
}

/** Metadata only (nothing to decrypt): for counts in the navigation. */
export async function noteSummaries(ctx: TenantCtx) {
  return withTenant(ctx, "note.read", (tx) =>
    tx.note.findMany({ where: { organizationId: ctx.organizationId, archivedAt: null }, select: { category: true, dueAt: true, pinned: true } }),
  );
}

export async function countDemoNotes(ctx: TenantCtx): Promise<number> {
  return withTenant(ctx, "note.read", (tx) => tx.note.count({ where: { organizationId: ctx.organizationId, isDemo: true } }));
}

export async function getNote(ctx: TenantCtx, id: string): Promise<NoteView | null> {
  return withTenant(ctx, "note.read", async (tx) => {
    const row = await tx.note.findFirst({ where: { id, organizationId: ctx.organizationId } });
    return row ? toView(keyring(tx, ctx.organizationId), row) : null;
  });
}

export async function searchNotes(ctx: TenantCtx, query: string): Promise<NoteView[]> {
  // Bodies are encrypted, so full-content search decrypts this organization's notes and filters in memory
  // (documented trade-off; equipment search uses indexed clear-text columns instead).
  const notes = await listNotes(ctx);
  return notes.filter((n) => matchesQuery(n, query));
}

async function insertNote(tx: Tx, ctx: TenantCtx, raw: NoteInputDraft, opts: { isDemo?: boolean; now?: Date; lead: number; timeZone: string }) {
  const input = noteInput.parse(raw);
  assertCategory(ctx, input.meta.category);
  const id = randomUUID();
  const key = await keyring(tx, ctx.organizationId).current();
  const fields = writeFields(ctx.organizationId, id, key, input, opts.now ?? new Date(), opts.lead);
  const note = await tx.note.create({ data: { id, organizationId: ctx.organizationId, createdById: ctx.userId, isDemo: opts.isDemo ?? false, ...fields } });
  await replaceReminders(tx, ctx, note.id, ctx.userId, fields.remindAt, opts.timeZone);
  return note;
}

export async function createNote(ctx: TenantCtx, raw: NoteInputDraft, opts: { isDemo?: boolean; now?: Date } = {}): Promise<NoteView> {
  return withTenant(ctx, "note.write", async (tx) => {
    const s = await settingsFor(tx, ctx);
    const row = await insertNote(tx, ctx, raw, { ...opts, ...s });
    if (!ctx.personal) await recordEvent(tx, ctx, { action: "note.create", entity: "note", entityId: row.id, after: { category: row.category, title: row.title } });
    return toView(keyring(tx, ctx.organizationId), row);
  });
}

export async function updateNote(ctx: TenantCtx, id: string, raw: NoteInputDraft): Promise<NoteView | null> {
  const input = noteInput.parse(raw);
  assertCategory(ctx, input.meta.category);
  return withTenant(ctx, "note.write", async (tx) => {
    const existing = await tx.note.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { createdById: true, title: true } });
    if (!existing) return null;
    const s = await settingsFor(tx, ctx);
    const key = await keyring(tx, ctx.organizationId).current();
    const fields = writeFields(ctx.organizationId, id, key, input, new Date(), s.lead);
    const res = await tx.note.updateMany({ where: { id, organizationId: ctx.organizationId }, data: fields });
    if (res.count === 0) return null;
    await replaceReminders(tx, ctx, id, existing.createdById ?? ctx.userId, fields.remindAt, s.timeZone);
    if (!ctx.personal) await recordEvent(tx, ctx, { action: "note.update", entity: "note", entityId: id, before: { title: existing.title }, after: { title: input.title } });
    const row = await tx.note.findFirstOrThrow({ where: { id, organizationId: ctx.organizationId } });
    return toView(keyring(tx, ctx.organizationId), row);
  });
}

export async function setPinned(ctx: TenantCtx, id: string, pinned: boolean): Promise<boolean> {
  return withTenant(ctx, "note.write", async (tx) => (await tx.note.updateMany({ where: { id, organizationId: ctx.organizationId }, data: { pinned } })).count > 0);
}

export async function setArchived(ctx: TenantCtx, id: string, archived: boolean): Promise<boolean> {
  return withTenant(ctx, "note.write", async (tx) => {
    const res = await tx.note.updateMany({ where: { id, organizationId: ctx.organizationId }, data: { archivedAt: archived ? new Date() : null } });
    if (res.count && archived) await tx.reminder.updateMany({ where: { noteId: id, status: { in: ["PENDING", "FAILED"] } }, data: { status: "CANCELLED" } });
    if (res.count && !ctx.personal) await recordEvent(tx, ctx, { action: archived ? "note.archive" : "note.unarchive", entity: "note", entityId: id });
    return res.count > 0;
  });
}

export async function deleteNote(ctx: TenantCtx, id: string): Promise<boolean> {
  return withTenant(ctx, "note.write", async (tx) => {
    const res = await tx.note.deleteMany({ where: { id, organizationId: ctx.organizationId } });
    if (res.count && !ctx.personal) await recordEvent(tx, ctx, { action: "note.delete", entity: "note", entityId: id });
    return res.count > 0;
  });
}

export async function reviewDecision(ctx: TenantCtx, id: string, rating: Rating, outcome?: string): Promise<NoteView | null> {
  const note = await getNote(ctx, id);
  if (!note || note.meta.category !== "DECISIONS") return null;
  return updateNote(ctx, id, {
    title: note.title,
    body: note.body,
    tags: note.tags,
    pinned: note.pinned,
    dueAt: null,
    remindAt: null,
    meta: { ...note.meta, rating, outcome: outcome ?? note.meta.outcome, reviewedAt: isoDate(new Date()) },
  });
}

export async function exportNotes(ctx: TenantCtx): Promise<ExportFile> {
  return withTenant(ctx, "data.export", async (tx) => {
    const rows = await tx.note.findMany({ where: { organizationId: ctx.organizationId }, orderBy: { createdAt: "asc" } });
    const ring = keyring(tx, ctx.organizationId);
    const notes = await Promise.all(rows.map((r) => toView(ring, r)));
    return {
      app: "filrouge" as const,
      version: 1 as const,
      exportedAt: new Date().toISOString(),
      notes: notes.map((n) => ({
        id: n.id,
        category: n.category,
        title: n.title,
        body: n.body,
        tags: n.tags,
        pinned: n.pinned,
        archivedAt: n.archivedAt,
        dueAt: n.dueAt,
        remindAt: n.remindAt,
        createdAt: n.createdAt,
        meta: n.meta,
      })),
    };
  }, { timeout: 60_000 });
}

/** Strict import into the current organization only, with fresh ids, all-or-nothing. */
export async function importNotes(ctx: TenantCtx, raw: unknown): Promise<number> {
  const file = exportFile.parse(raw);
  for (const n of file.notes) assertCategory(ctx, n.category);
  return withTenant(
    ctx,
    "data.import",
    async (tx) => {
      const s = await settingsFor(tx, ctx);
      const key = await keyring(tx, ctx.organizationId).current();
      const now = new Date();
      const notes: Prisma.NoteCreateManyInput[] = [];
      const reminders: Prisma.ReminderCreateManyInput[] = [];
      for (const n of file.notes) {
        const input = noteInput.parse({ title: n.title, body: n.body, tags: n.tags, pinned: n.pinned, dueAt: n.dueAt, remindAt: n.remindAt, meta: n.meta });
        const id = randomUUID();
        const fields = writeFields(ctx.organizationId, id, key, input, now, s.lead);
        notes.push({ id, organizationId: ctx.organizationId, createdById: ctx.userId, ...fields, archivedAt: n.archivedAt ? new Date(n.archivedAt) : null, createdAt: new Date(n.createdAt) });
        if (fields.remindAt && !n.archivedAt) reminders.push({ organizationId: ctx.organizationId, noteId: id, recipientId: ctx.userId, fireAt: reminderFireAt(fields.remindAt, s.timeZone) });
      }
      await tx.note.createMany({ data: notes });
      if (reminders.length) await tx.reminder.createMany({ data: reminders, skipDuplicates: true });
      if (!ctx.personal) await recordEvent(tx, ctx, { action: "note.import", entity: "organization", entityId: ctx.organizationId, after: { count: notes.length } });
      return notes.length;
    },
    { timeout: 60_000 },
  );
}

export async function clearDemoNotes(ctx: TenantCtx): Promise<number> {
  return withTenant(ctx, "note.write", async (tx) => (await tx.note.deleteMany({ where: { organizationId: ctx.organizationId, isDemo: true } })).count);
}

/**
 * First visit of a personal space: claim and seed in one transaction. The demo set is personal by
 * design (it has Health and People notes), so business organizations never get it.
 */
export async function ensureDemoSeeded(ctx: TenantCtx): Promise<void> {
  if (!ctx.personal || ctx.role !== "OWNER") return;
  const seeded = await db.user.findUnique({ where: { id: ctx.userId }, select: { demoSeededAt: true } });
  if (seeded?.demoSeededAt) return;
  const now = new Date();
  await withTenant(
    ctx,
    "note.write",
    async (tx) => {
      const claim = await tx.user.updateMany({ where: { id: ctx.userId, demoSeededAt: null }, data: { demoSeededAt: now } });
      if (claim.count === 0) return;
      const s = await settingsFor(tx, ctx);
      for (const note of demoNotes(now)) await insertNote(tx, ctx, note, { isDemo: true, now, ...s });
    },
    { timeout: 20_000 },
  );
}
