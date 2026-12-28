import "server-only";
import type { Note } from "@prisma/client";
import { PILLARS } from "@/lib/categories";
import { decryptField, openV2, recordAad } from "@/lib/crypto";
import { addDays, formatDate, isoDate, maxDate, nextYearly, startOfDay } from "@/lib/dates";
import { purgeDueOrganizations } from "@/lib/dal/orgs";
import { appUrl, emails, sendEmail } from "@/lib/email";
import { getUserDataKey, keyring } from "@/lib/keys";
import { errorFields, log } from "@/lib/logger";
import { reminderSentence } from "@/lib/note-view";
import { pruneThrottles } from "@/lib/rate-limit";
import { reminderFireAt, todayIn } from "@/lib/schedule";
import { noteMeta, type NoteMeta } from "@/lib/schemas";
import { withSystem, type Tx } from "@/lib/tenancy";

// The reminder outbox (R4). One row = one email to one person.
//   PENDING ──claim──▶ SENDING ──provider OK──▶ SENT
//                         │ error          ▲
//                         ▼                │ stale claim (crash) is re-claimed after CLAIM_TTL
//                PENDING (backoff) … FAILED after MAX_ATTEMPTS
// A row is only SENT once the provider confirmed. A crash between the send and the update re-sends with
// the same idempotency key (the reminder id), which the provider deduplicates: at-least-once delivery,
// exactly-once effect.

export const MAX_ATTEMPTS = 5;
export const CLAIM_TTL_MS = 15 * 60_000;
export const BATCH = 200;
const CONCURRENCY = 5;

export type Mailer = (msg: { to: string; subject: string; text: string; idempotencyKey: string }) => Promise<void>;

type Claimed = { id: string; organizationId: string; noteId: string | null; deadlineId: string | null; offsetDays: number | null; recipientId: string; attempts: number; claimedAt: Date };

/** 5 min, 10, 20, 40… between attempts. */
export const backoffMs = (attempts: number) => 5 * 60_000 * 2 ** Math.max(0, attempts - 1);

async function claim(now: Date): Promise<Claimed[]> {
  const staleBefore = new Date(now.getTime() - CLAIM_TTL_MS);
  return withSystem((tx) =>
    tx.$queryRaw<Claimed[]>`
      UPDATE "Reminder" SET "status" = 'SENDING', "claimedAt" = ${now}, "attempts" = "attempts" + 1
      WHERE "id" IN (
        SELECT "id" FROM "Reminder"
        WHERE ("status" = 'PENDING' AND "fireAt" <= ${now} AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= ${now}))
           OR ("status" = 'SENDING' AND "claimedAt" < ${staleBefore})
        ORDER BY "fireAt"
        LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING "id", "organizationId", "noteId", "deadlineId", "offsetDays", "recipientId", "attempts", "claimedAt"`,
  );
}

async function decryptNoteMeta(tx: Tx, note: Note): Promise<NoteMeta> {
  if (note.keyVersion === null) {
    const userId = note.createdById!;
    return noteMeta.parse(JSON.parse(decryptField(await getUserDataKey(userId), userId, "meta", note.metaEnc)));
  }
  const key = await keyring(tx, note.organizationId).version(note.keyVersion);
  return noteMeta.parse(JSON.parse(openV2(key, note.metaEnc, recordAad("note", note.organizationId, note.id, "meta")).toString("utf8")));
}

type Built = { to: string; subject: string; text: string } | { skip: string };

/** What to send for one claimed row, or why it no longer applies. Reads everything fresh. */
async function build(tx: Tx, r: Claimed, now: Date): Promise<Built> {
  const recipient = await tx.user.findUnique({ where: { id: r.recipientId }, select: { email: true, emailReminders: true } });
  if (!recipient) return { skip: "recipient_gone" };
  const member = await tx.member.findUnique({ where: { organizationId_userId: { organizationId: r.organizationId, userId: r.recipientId } } });
  if (!member) return { skip: "not_member" };
  if (!recipient.emailReminders) return { skip: "opted_out" };

  if (r.noteId) {
    const note = await tx.note.findFirst({ where: { id: r.noteId, organizationId: r.organizationId } });
    if (!note || note.archivedAt) return { skip: "note_gone" };
    const meta = await decryptNoteMeta(tx, note);
    const sentence = reminderSentence(note.title, meta, note.dueAt, now);
    return { to: recipient.email, ...emails.reminder(sentence, appUrl(`/app/${PILLARS[note.category].slug}?note=${note.id}`)) };
  }

  const deadline = await tx.deadline.findFirst({
    where: { id: r.deadlineId!, organizationId: r.organizationId },
    include: { asset: { select: { id: true, name: true, status: true } }, organization: { select: { name: true, status: true } } },
  });
  if (!deadline || deadline.organization.status !== "ACTIVE") return { skip: "deadline_gone" };
  if (deadline.status !== "PLANNED" && deadline.status !== "POSTPONED") return { skip: "deadline_handled" };
  if (deadline.asset.status === "RETIRED") return { skip: "asset_retired" };
  const escalation = (r.offsetDays ?? 0) > 0;
  const sentence = `${deadline.label} — ${deadline.asset.name}, due ${formatDate(deadline.dueOn)}`;
  return { to: recipient.email, ...emails.deadline({ org: deadline.organization.name, sentence, url: appUrl(`/app/assets/${deadline.asset.id}`), escalation }) };
}

async function finish(r: Claimed, outcome: "sent" | { skip: string } | { error: unknown }, now: Date) {
  // Only the run that holds the claim may close it (a stale claim re-taken by another run wins).
  const mine = { id: r.id, status: "SENDING" as const, claimedAt: r.claimedAt };
  await withSystem(async (tx) => {
    if (outcome === "sent") {
      await tx.reminder.updateMany({ where: mine, data: { status: "SENT", sentAt: now, lastError: null } });
    } else if ("skip" in outcome) {
      await tx.reminder.updateMany({ where: mine, data: { status: "CANCELLED", lastError: outcome.skip } });
    } else {
      const detail = outcome.error instanceof Error ? outcome.error.message.slice(0, 300) : "unknown";
      const failed = r.attempts >= MAX_ATTEMPTS;
      await tx.reminder.updateMany({
        where: mine,
        data: { status: failed ? "FAILED" : "PENDING", lastError: detail, nextAttemptAt: failed ? null : new Date(now.getTime() + backoffMs(r.attempts)) },
      });
    }
  });
}

async function processOne(r: Claimed, now: Date, mailer: Mailer): Promise<"sent" | "skipped" | "failed"> {
  let built: Built;
  try {
    built = await withSystem((tx) => build(tx, r, now));
  } catch (e) {
    await finish(r, { error: e }, now);
    log("error", "reminder.build_failed", { reminderId: r.id, organizationId: r.organizationId, ...errorFields(e) });
    return "failed";
  }
  if ("skip" in built) {
    await finish(r, built, now);
    return "skipped";
  }
  try {
    await mailer({ ...built, idempotencyKey: `reminder-${r.id}` });
  } catch (e) {
    await finish(r, { error: e }, now);
    log("error", "reminder.send_failed", { reminderId: r.id, organizationId: r.organizationId, attempt: r.attempts, ...errorFields(e) });
    return "failed";
  }
  await finish(r, "sent", now);
  if (r.noteId) await queueNextYearly(r.noteId, r.organizationId, now);
  return "sent";
}

/** Bounded parallelism: a slow provider can't hold 200 sequential sends hostage, nor be flooded. */
async function pool<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]!);
      }
    }),
  );
  return out;
}

const defaultMailer: Mailer = (m) => sendEmail(m);

/** Hourly job (src/app/api/cron/reminders/route.ts). Safe to run twice at once: claims use SKIP LOCKED. */
export async function runReminders(now = new Date(), mailer: Mailer = defaultMailer) {
  const claimed = await claim(now);
  const results = await pool(claimed, CONCURRENCY, (r) => processOne(r, now, mailer));
  const count = (k: string) => results.filter((x) => x === k).length;

  const rolled = await rollYearlyDates(now);
  const purged = await purgeDueOrganizations(now);
  await pruneThrottles();
  const health = await outboxHealth(now);
  if (health.failed > 0 || health.oldestPendingMinutes > 120) log("warn", "reminder.outbox_lagging", health);
  return { claimed: claimed.length, sent: count("sent"), skipped: count("skipped"), failed: count("failed"), rolled, purged, due: health.due, gaveUp: health.failed, oldestPendingMinutes: health.oldestPendingMinutes };
}

/** Metrics for alerting: how late the outbox is and how many emails gave up. */
export async function outboxHealth(now = new Date()) {
  return withSystem(async (tx) => {
    const [oldest, failed, due] = await Promise.all([
      tx.reminder.findFirst({ where: { status: "PENDING", fireAt: { lte: now } }, orderBy: { fireAt: "asc" }, select: { fireAt: true } }),
      tx.reminder.count({ where: { status: "FAILED" } }),
      tx.reminder.count({ where: { status: { in: ["PENDING", "SENDING"] }, fireAt: { lte: now } } }),
    ]);
    return { due, failed, oldestPendingMinutes: oldest ? Math.round((now.getTime() - oldest.fireAt.getTime()) / 60_000) : 0 };
  });
}

/** Earliest yearly key date strictly after `after`. */
function nextKeyDateAfter(meta: NoteMeta, after: Date): Date | null {
  if (meta.category !== "PEOPLE" || meta.keyDates.length === 0) return null;
  return meta.keyDates.map((k) => nextYearly(k.date, addDays(after, 1))).reduce((a, b) => (a <= b ? a : b));
}

/** People notes: once this year's reminder went out, queue next year's. */
async function queueNextYearly(noteId: string, organizationId: string, now: Date) {
  await withSystem(async (tx) => {
    const note = await tx.note.findFirst({ where: { id: noteId, organizationId, category: "PEOPLE" } });
    if (!note?.dueAt || !note.createdById) return;
    const [meta, author, org] = await Promise.all([
      decryptNoteMeta(tx, note),
      tx.user.findUnique({ where: { id: note.createdById }, select: { reminderLeadDays: true } }),
      tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timeZone: true } }),
    ]);
    const next = nextKeyDateAfter(meta, note.dueAt);
    if (!next || !author) return;
    const remind = maxDate(addDays(next, -author.reminderLeadDays), addDays(todayIn(org.timeZone, now), 1));
    await tx.reminder.createMany({ data: [{ organizationId, noteId, recipientId: note.createdById, fireAt: reminderFireAt(remind, org.timeZone) }], skipDuplicates: true });
  });
}

/** Once a person's date has passed, move the note's due date to the next occurrence. */
async function rollYearlyDates(now: Date): Promise<number> {
  const today = startOfDay(now);
  return withSystem(async (tx) => {
    const stale = await tx.note.findMany({
      where: { category: "PEOPLE", archivedAt: null, dueAt: { lt: today }, createdById: { not: null } },
      include: { createdBy: { select: { reminderLeadDays: true } }, organization: { select: { timeZone: true } } },
      take: 500,
    });
    for (const note of stale) {
      const meta = await decryptNoteMeta(tx, note);
      const next = meta.category === "PEOPLE" && meta.keyDates.length ? meta.keyDates.map((k) => nextYearly(k.date, today)).reduce((a, b) => (a <= b ? a : b)) : null;
      const remindAt = next ? maxDate(addDays(next, -(note.createdBy?.reminderLeadDays ?? 30)), today) : null;
      await tx.note.updateMany({ where: { id: note.id, organizationId: note.organizationId }, data: { dueAt: next, remindAt } });
      await tx.reminder.deleteMany({ where: { noteId: note.id, status: { in: ["PENDING", "FAILED"] } } });
      if (remindAt) {
        await tx.reminder.createMany({
          data: [{ organizationId: note.organizationId, noteId: note.id, recipientId: note.createdById!, fireAt: reminderFireAt(remindAt, note.organization.timeZone) }],
          skipDuplicates: true,
        });
      }
    }
    if (stale.length) log("info", "reminder.rolled_yearly", { count: stale.length, today: isoDate(today) });
    return stale.length;
  }, { timeout: 60_000 });
}
