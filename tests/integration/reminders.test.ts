import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as dal from "@/lib/dal/notes";
import { db } from "@/lib/db";
import { CLAIM_TTL_MS, MAX_ATTEMPTS, runReminders, type Mailer } from "@/lib/reminders";
import { withSystem, type TenantCtx } from "@/lib/tenancy";
import { cleanup, makeUser, personal } from "../helpers";

let ctx: TenantCtx;
const past = { dueAt: "2026-01-01", remindAt: "2026-01-01" };

/** A fake provider that records what it was asked to send, deduplicating like Resend does. */
function fakeMailer(opts: { failTimes?: number } = {}) {
  const keys = new Set<string>();
  const delivered: string[] = [];
  let failures = opts.failTimes ?? 0;
  const mailer: Mailer = async (m) => {
    if (failures > 0) {
      failures--;
      throw new Error("provider 503");
    }
    if (!keys.has(m.idempotencyKey)) delivered.push(m.subject);
    keys.add(m.idempotencyKey);
  };
  return { mailer, delivered, calls: () => keys.size };
}

const reminderFor = (noteId: string) => withSystem((tx) => tx.reminder.findFirstOrThrow({ where: { noteId } }));

beforeAll(async () => {
  ctx = await personal(await makeUser("Rania"));
});

beforeEach(async () => {
  // Isolate each test: cancel anything still queued from other tests.
  await withSystem((tx) => tx.reminder.updateMany({ where: { status: { in: ["PENDING", "SENDING"] } }, data: { status: "CANCELLED" } }));
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("reminder outbox (R4)", () => {
  it("never double-sends when two cron runs overlap", async () => {
    const note = await dal.createNote(ctx, { title: "Boiler annual service", ...past, meta: { category: "THINGS" } });
    const fake = fakeMailer();
    const [a, b] = await Promise.all([runReminders(new Date(), fake.mailer), runReminders(new Date(), fake.mailer)]);
    expect(a.claimed + b.claimed).toBe(1);
    expect(fake.delivered).toHaveLength(1);
    expect(await reminderFor(note.id)).toMatchObject({ status: "SENT", attempts: 1 });
    expect((await runReminders(new Date(), fake.mailer)).claimed).toBe(0);
  });

  it("is only marked sent after the provider confirmed, and retries with backoff", async () => {
    const note = await dal.createNote(ctx, { title: "Fire extinguisher check", ...past, meta: { category: "THINGS" } });
    const fake = fakeMailer({ failTimes: 1 });
    const now = new Date();
    const first = await runReminders(now, fake.mailer);
    expect(first.failed).toBe(1);
    const r = await reminderFor(note.id);
    expect(r.status).toBe("PENDING");
    expect(r.sentAt).toBeNull();
    expect(r.lastError).toContain("503");
    expect(r.nextAttemptAt!.getTime()).toBeGreaterThan(now.getTime());
    // Not before the backoff…
    expect((await runReminders(now, fake.mailer)).claimed).toBe(0);
    // …then it goes out.
    const later = new Date(r.nextAttemptAt!.getTime() + 1000);
    expect((await runReminders(later, fake.mailer)).sent).toBe(1);
    expect(await reminderFor(note.id)).toMatchObject({ status: "SENT", attempts: 2 });
  });

  it("gives up after MAX_ATTEMPTS and reports it", async () => {
    const note = await dal.createNote(ctx, { title: "Lift inspection", ...past, meta: { category: "THINGS" } });
    const fake = fakeMailer({ failTimes: 100 });
    let at = new Date();
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await runReminders(at, fake.mailer);
      at = new Date(at.getTime() + 24 * 3_600_000);
    }
    const r = await reminderFor(note.id);
    expect(r).toMatchObject({ status: "FAILED", attempts: MAX_ATTEMPTS });
    const run = await runReminders(at, fake.mailer);
    expect(run.gaveUp).toBeGreaterThanOrEqual(1);
  });

  it("survives a crash between the claim and the send (no reminder is lost)", async () => {
    const note = await dal.createNote(ctx, { title: "Insurance renewal", ...past, meta: { category: "THINGS" } });
    const crashedAt = new Date();
    // Simulate a worker that claimed the row and died: SENDING, never finished.
    await withSystem((tx) => tx.reminder.updateMany({ where: { noteId: note.id }, data: { status: "SENDING", claimedAt: crashedAt, attempts: 1 } }));
    const fake = fakeMailer();
    expect((await runReminders(new Date(crashedAt.getTime() + 60_000), fake.mailer)).claimed).toBe(0);
    const resumed = await runReminders(new Date(crashedAt.getTime() + CLAIM_TTL_MS + 60_000), fake.mailer);
    expect(resumed.sent).toBe(1);
    expect(await reminderFor(note.id)).toMatchObject({ status: "SENT", attempts: 2 });
  });

  it("survives a crash after the send: the retry reuses the idempotency key", async () => {
    const note = await dal.createNote(ctx, { title: "Water filter", ...past, meta: { category: "THINGS" } });
    const fake = fakeMailer();
    const r = await reminderFor(note.id);
    // The email went out but the worker died before recording it.
    await fake.mailer({ to: "x", subject: "first try", text: "", idempotencyKey: `reminder-${r.id}` });
    const crashedAt = new Date();
    await withSystem((tx) => tx.reminder.update({ where: { id: r.id }, data: { status: "SENDING", claimedAt: crashedAt, attempts: 1 } }));
    await runReminders(new Date(crashedAt.getTime() + CLAIM_TTL_MS + 60_000), fake.mailer);
    expect(fake.delivered).toEqual(["first try"]);
    expect(await reminderFor(note.id)).toMatchObject({ status: "SENT" });
  });

  it("cancels instead of sending when the note was archived meanwhile", async () => {
    const note = await dal.createNote(ctx, { title: "Old contract", ...past, meta: { category: "THINGS" } });
    await withSystem((tx) => tx.note.update({ where: { id: note.id }, data: { archivedAt: new Date() } }));
    const fake = fakeMailer();
    expect((await runReminders(new Date(), fake.mailer)).skipped).toBe(1);
    expect(fake.delivered).toEqual([]);
    expect(await reminderFor(note.id)).toMatchObject({ status: "CANCELLED", lastError: "note_gone" });
  });

  it("fires at 08:00 in the organization's time zone (R5)", async () => {
    const note = await dal.createNote(ctx, { title: "Passport", dueAt: "2030-06-10", remindAt: "2030-06-01", meta: { category: "THINGS" } });
    expect((await reminderFor(note.id)).fireAt.toISOString()).toBe("2030-06-01T07:00:00.000Z");
  });
});
