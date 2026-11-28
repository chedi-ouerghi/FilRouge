import "server-only";
import { randomUUID } from "node:crypto";
import type { Note, Prisma } from "@prisma/client";
import type { CategoryKey } from "@/lib/categories";
import { decryptField, encryptField } from "@/lib/crypto";
import { isoDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { demoNotes } from "@/lib/demo";
import { getUserDataKey } from "@/lib/keys";
import { matchesQuery, type NoteView } from "@/lib/note-view";
import { deriveSchedule, reminderFireAt } from "@/lib/schedule";
import { exportFile, noteInput, noteMeta, type ExportFile, type NoteInput, type NoteInputDraft, type Rating } from "@/lib/schemas";

// The data-access layer. Every function takes the session user's id first and every query filters on it:
// an id coming from the client is only ever used together with `userId`, so another user's note is
// indistinguishable from a note that doesn't exist.

type Tx = Prisma.TransactionClient;

function toView(row: Note, dek: Buffer): NoteView {
  const meta = noteMeta.parse(JSON.parse(decryptField(dek, row.userId, "meta", row.metaEnc)));
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    body: decryptField(dek, row.userId, "body", row.bodyEnc),
    tags: row.tags,
    pinned: row.pinned,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    dueAt: row.dueAt ? isoDate(row.dueAt) : null,
    remindAt: row.remindAt ? isoDate(row.remindAt) : null,
    isDemo: row.isDemo,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    meta,
  };
}

/** Explicit field picks only: request bodies are never spread into Prisma. */
function writeFields(userId: string, dek: Buffer, input: NoteInput, now: Date, leadDays: number) {
  const { dueAt, remindAt } = deriveSchedule(input, now, leadDays);
  return {
    category: input.meta.category,
    title: input.title,
    bodyEnc: new Uint8Array(encryptField(dek, userId, "body", input.body)),
    metaEnc: new Uint8Array(encryptField(dek, userId, "meta", JSON.stringify(input.meta))),
    tags: [...new Set(input.tags)],
    pinned: input.pinned,
    dueAt,
    remindAt,
  };
}

async function leadDaysFor(userId: string): Promise<number> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { reminderLeadDays: true } });
  return user?.reminderLeadDays ?? 30;
}

async function replaceReminders(tx: Tx, noteId: string, userId: string, remindAt: Date | null) {
  await tx.reminder.deleteMany({ where: { noteId, userId, sentAt: null } });
  // skipDuplicates: a reminder already sent for the same moment is never re-sent.
  if (remindAt) await tx.reminder.createMany({ data: [{ noteId, userId, fireAt: reminderFireAt(remindAt) }], skipDuplicates: true });
}

export async function listNotes(
  userId: string,
  opts: { category?: CategoryKey; archived?: boolean } = {},
): Promise<NoteView[]> {
  const rows = await db.note.findMany({
    where: { userId, category: opts.category, archivedAt: opts.archived ? { not: null } : null },
    orderBy: [{ pinned: "desc" }, { dueAt: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
  });
  if (rows.length === 0) return [];
  const dek = await getUserDataKey(userId);
  return rows.map((r) => toView(r, dek));
}

/** Metadata only (nothing to decrypt): for counts in the navigation. */
export async function noteSummaries(userId: string) {
  return db.note.findMany({ where: { userId, archivedAt: null }, select: { category: true, dueAt: true, pinned: true } });
}

export async function getNote(userId: string, id: string): Promise<NoteView | null> {
  const row = await db.note.findFirst({ where: { id, userId } });
  return row ? toView(row, await getUserDataKey(userId)) : null;
}

export async function searchNotes(userId: string, query: string): Promise<NoteView[]> {
  // Bodies are encrypted, so full-content search decrypts this user's notes and filters in memory.
  const notes = await listNotes(userId);
  return notes.filter((n) => matchesQuery(n, query));
}

async function insertNote(tx: Tx, userId: string, dek: Buffer, lead: number, raw: NoteInputDraft, opts: { isDemo?: boolean; now?: Date }) {
  const fields = writeFields(userId, dek, noteInput.parse(raw), opts.now ?? new Date(), lead);
  const note = await tx.note.create({ data: { userId, isDemo: opts.isDemo ?? false, ...fields } });
  await replaceReminders(tx, note.id, userId, fields.remindAt);
  return note;
}

export async function createNote(
  userId: string,
  raw: NoteInputDraft,
  opts: { isDemo?: boolean; now?: Date } = {},
): Promise<NoteView> {
  const [dek, lead] = await Promise.all([getUserDataKey(userId), leadDaysFor(userId)]);
  const row = await db.$transaction((tx) => insertNote(tx, userId, dek, lead, raw, opts));
  return toView(row, dek);
}

export async function updateNote(userId: string, id: string, raw: NoteInputDraft): Promise<NoteView | null> {
  const input = noteInput.parse(raw);
  const [dek, lead] = await Promise.all([getUserDataKey(userId), leadDaysFor(userId)]);
  const fields = writeFields(userId, dek, input, new Date(), lead);
  const row = await db.$transaction(async (tx) => {
    const res = await tx.note.updateMany({ where: { id, userId }, data: fields });
    if (res.count === 0) return null;
    await replaceReminders(tx, id, userId, fields.remindAt);
    return tx.note.findFirst({ where: { id, userId } });
  });
  return row ? toView(row, dek) : null;
}

export async function setPinned(userId: string, id: string, pinned: boolean): Promise<boolean> {
  const res = await db.note.updateMany({ where: { id, userId }, data: { pinned } });
  return res.count > 0;
}

export async function setArchived(userId: string, id: string, archived: boolean): Promise<boolean> {
  const res = await db.note.updateMany({ where: { id, userId }, data: { archivedAt: archived ? new Date() : null } });
  return res.count > 0;
}

export async function deleteNote(userId: string, id: string): Promise<boolean> {
  const res = await db.note.deleteMany({ where: { id, userId } });
  return res.count > 0;
}

export async function reviewDecision(userId: string, id: string, rating: Rating, outcome?: string): Promise<NoteView | null> {
  const note = await getNote(userId, id);
  if (!note || note.meta.category !== "DECISIONS") return null;
  return updateNote(userId, id, {
    title: note.title,
    body: note.body,
    tags: note.tags,
    pinned: note.pinned,
    dueAt: null,
    remindAt: null,
    meta: { ...note.meta, rating, outcome: outcome ?? note.meta.outcome, reviewedAt: isoDate(new Date()) },
  });
}

export async function exportNotes(userId: string): Promise<ExportFile> {
  const rows = await db.note.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  const dek = rows.length ? await getUserDataKey(userId) : null;
  return {
    app: "filrouge",
    version: 1,
    exportedAt: new Date().toISOString(),
    notes: rows.map((r) => {
      const n = toView(r, dek!);
      return {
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
      };
    }),
  };
}

/** Strict import into the current user only, with fresh ids, all-or-nothing. */
export async function importNotes(userId: string, raw: unknown): Promise<number> {
  const file = exportFile.parse(raw);
  const [dek, lead] = await Promise.all([getUserDataKey(userId), leadDaysFor(userId)]);
  const now = new Date();
  const notes: Prisma.NoteCreateManyInput[] = [];
  const reminders: Prisma.ReminderCreateManyInput[] = [];
  for (const n of file.notes) {
    const input = noteInput.parse({
      title: n.title,
      body: n.body,
      tags: n.tags,
      pinned: n.pinned,
      dueAt: n.dueAt,
      remindAt: n.remindAt,
      meta: n.meta,
    });
    const id = randomUUID();
    const fields = writeFields(userId, dek, input, now, lead);
    notes.push({ id, userId, ...fields, archivedAt: n.archivedAt ? new Date(n.archivedAt) : null, createdAt: new Date(n.createdAt) });
    if (fields.remindAt && !n.archivedAt) reminders.push({ noteId: id, userId, fireAt: reminderFireAt(fields.remindAt) });
  }
  await db.$transaction(
    async (tx) => {
      await tx.note.createMany({ data: notes });
      if (reminders.length) await tx.reminder.createMany({ data: reminders, skipDuplicates: true });
    },
    { timeout: 30_000 },
  );
  return notes.length;
}

export async function clearDemoNotes(userId: string): Promise<number> {
  const res = await db.note.deleteMany({ where: { userId, isDemo: true } });
  return res.count;
}

/**
 * First sign-in: claim and seed in one transaction. A concurrent request blocks on the user row until the
 * seed commits, so it never renders an empty vault, and a failed seed leaves nothing half-done.
 */
export async function ensureDemoSeeded(userId: string): Promise<void> {
  const seeded = await db.user.findUnique({ where: { id: userId }, select: { demoSeededAt: true } });
  if (seeded?.demoSeededAt) return;
  const [dek, lead] = await Promise.all([getUserDataKey(userId), leadDaysFor(userId)]);
  const now = new Date();
  await db.$transaction(
    async (tx) => {
      const claim = await tx.user.updateMany({ where: { id: userId, demoSeededAt: null }, data: { demoSeededAt: now } });
      if (claim.count === 0) return;
      for (const note of demoNotes(now)) await insertNote(tx, userId, dek, lead, note, { isDemo: true, now });
    },
    { timeout: 20_000 },
  );
}
