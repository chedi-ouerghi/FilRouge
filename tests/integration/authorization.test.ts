// Runs against the real database (docker compose up -d && pnpm db:deploy).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as dal from "@/lib/dal/notes";
import { decryptField } from "@/lib/crypto";
import { db } from "@/lib/db";
import { getUserDataKey } from "@/lib/keys";
import { runReminders } from "@/lib/reminders";

const alice = { id: randomUUID(), name: "Alice", email: `alice-${randomUUID()}@test.local` };
const bob = { id: randomUUID(), name: "Bob", email: `bob-${randomUUID()}@test.local` };
let noteId = "";

beforeAll(async () => {
  await db.user.createMany({ data: [alice, bob] });
  const note = await dal.createNote(alice.id, {
    title: "Spare key",
    body: "With Mr. Haddad, flat 3B",
    meta: { category: "THINGS", reference: "KEY-001" },
  });
  noteId = note.id;
});

afterAll(async () => {
  await db.user.deleteMany({ where: { id: { in: [alice.id, bob.id] } } });
  await db.$disconnect();
});

describe("authorization: user B can never touch user A's notes", () => {
  it("cannot read", async () => {
    expect(await dal.getNote(bob.id, noteId)).toBeNull();
    expect(await dal.listNotes(bob.id)).toEqual([]);
    expect(await dal.searchNotes(bob.id, "Haddad")).toEqual([]);
  });

  it("cannot edit, pin, archive or review", async () => {
    expect(await dal.updateNote(bob.id, noteId, { title: "Hacked", meta: { category: "THINGS" } })).toBeNull();
    expect(await dal.setPinned(bob.id, noteId, true)).toBe(false);
    expect(await dal.setArchived(bob.id, noteId, true)).toBe(false);
    expect(await dal.reviewDecision(bob.id, noteId, "GOOD")).toBeNull();
  });

  it("cannot delete", async () => {
    expect(await dal.deleteNote(bob.id, noteId)).toBe(false);
  });

  it("cannot export", async () => {
    const file = await dal.exportNotes(bob.id);
    expect(file.notes).toEqual([]);
  });

  it("leaves the owner's note untouched", async () => {
    const mine = await dal.getNote(alice.id, noteId);
    expect(mine).toMatchObject({ title: "Spare key", body: "With Mr. Haddad, flat 3B", pinned: false, archivedAt: null });
  });

  it("imports only into the importing user, with fresh ids", async () => {
    const file = await dal.exportNotes(alice.id);
    expect(await dal.importNotes(bob.id, file)).toBe(1);
    const bobs = await dal.listNotes(bob.id);
    expect(bobs).toHaveLength(1);
    expect(bobs[0]!.id).not.toBe(noteId);
    expect(await dal.listNotes(alice.id)).toHaveLength(1);
  });
});

describe("encryption at rest", () => {
  it("stores body and meta as ciphertext bound to the owner", async () => {
    const row = await db.note.findUniqueOrThrow({ where: { id: noteId } });
    expect(Buffer.from(row.bodyEnc).includes(Buffer.from("Haddad"))).toBe(false);
    expect(Buffer.from(row.metaEnc).includes(Buffer.from("KEY-001"))).toBe(false);
    const bobKey = await getUserDataKey(bob.id);
    expect(() => decryptField(bobKey, bob.id, "body", row.bodyEnc)).toThrow();
  });
});

describe("reminders", () => {
  it("never double-sends when two cron runs overlap", async () => {
    const note = await dal.createNote(alice.id, {
      title: "Boiler annual service",
      dueAt: "2026-01-01",
      remindAt: "2026-01-01",
      meta: { category: "THINGS" },
    });
    const due = await db.reminder.count({ where: { sentAt: null, fireAt: { lte: new Date() } } });
    const [a, b] = await Promise.all([runReminders(), runReminders()]);
    expect(a.claimed + b.claimed).toBe(due);
    const reminder = await db.reminder.findFirstOrThrow({ where: { noteId: note.id } });
    expect(reminder.sentAt).not.toBeNull();
    const again = await runReminders();
    expect(again.claimed).toBe(0);
  });
});
