import "server-only";
import { PILLARS } from "@/lib/categories";
import { decryptField } from "@/lib/crypto";
import { addDays, isoDate, maxDate, nextYearly, startOfDay } from "@/lib/dates";
import { db } from "@/lib/db";
import { appUrl, emails, sendEmail } from "@/lib/email";
import { getUserDataKey } from "@/lib/keys";
import { errorFields, log } from "@/lib/logger";
import { reminderSentence } from "@/lib/note-view";
import { pruneThrottles } from "@/lib/rate-limit";
import { reminderFireAt } from "@/lib/schedule";
import { noteMeta, type NoteMeta } from "@/lib/schemas";

type Claimed = { id: string; noteId: string; userId: string };

async function decryptMeta(userId: string, metaEnc: Uint8Array): Promise<NoteMeta> {
  return noteMeta.parse(JSON.parse(decryptField(await getUserDataKey(userId), userId, "meta", metaEnc)));
}

/** Earliest yearly key date strictly after `after`. */
function nextKeyDateAfter(meta: NoteMeta, after: Date): Date | null {
  if (meta.category !== "PEOPLE" || meta.keyDates.length === 0) return null;
  return meta.keyDates.map((k) => nextYearly(k.date, addDays(after, 1))).reduce((a, b) => (a <= b ? a : b));
}

/**
 * Hourly job. Claims due reminders with one atomic UPDATE … WHERE "sentAt" IS NULL RETURNING, so overlapping
 * or retried runs never send the same reminder twice. A failed send releases its claim for the next run.
 */
export async function runReminders(now = new Date()) {
  const claimed = await db.$queryRaw<Claimed[]>`
    UPDATE "Reminder" SET "sentAt" = now()
    WHERE "id" IN (
      SELECT "id" FROM "Reminder"
      WHERE "sentAt" IS NULL AND "fireAt" <= ${now}
      ORDER BY "fireAt"
      LIMIT 200
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "noteId", "userId"`;

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  for (const r of claimed) {
    const note = await db.note.findFirst({
      where: { id: r.noteId, userId: r.userId },
      include: { user: { select: { email: true, emailReminders: true, reminderLeadDays: true } } },
    });
    if (!note || note.archivedAt || !note.user.emailReminders) {
      skipped++;
      continue;
    }
    try {
      const meta = await decryptMeta(note.userId, note.metaEnc);
      const sentence = reminderSentence(note.title, meta, note.dueAt, now);
      const url = appUrl(`/app/${PILLARS[note.category].slug}?note=${note.id}`);
      await sendEmail({ to: note.user.email, ...emails.reminder(sentence, url) });
      sent++;
      // Yearly dates (People): queue next year's reminder right away.
      const next = note.dueAt ? nextKeyDateAfter(meta, note.dueAt) : null;
      if (next) {
        const remind = maxDate(addDays(next, -note.user.reminderLeadDays), addDays(startOfDay(now), 1));
        await db.reminder.createMany({ data: [{ noteId: note.id, userId: note.userId, fireAt: reminderFireAt(remind) }], skipDuplicates: true });
      }
    } catch (e) {
      failed++;
      await db.reminder.updateMany({ where: { id: r.id }, data: { sentAt: null } });
      log("error", "reminder.send_failed", { reminderId: r.id, ...errorFields(e) });
    }
  }

  const rolled = await rollYearlyDates(now);
  await pruneThrottles();
  return { claimed: claimed.length, sent, skipped, failed, rolled };
}

/** Once a person's date has passed, move the note's due date to the next occurrence. */
async function rollYearlyDates(now: Date): Promise<number> {
  const today = startOfDay(now);
  const stale = await db.note.findMany({
    where: { category: "PEOPLE", archivedAt: null, dueAt: { lt: today } },
    include: { user: { select: { reminderLeadDays: true } } },
    take: 500,
  });
  for (const note of stale) {
    const meta = await decryptMeta(note.userId, note.metaEnc);
    const next = meta.category === "PEOPLE" && meta.keyDates.length ? meta.keyDates.map((k) => nextYearly(k.date, today)).reduce((a, b) => (a <= b ? a : b)) : null;
    const remindAt = next ? maxDate(addDays(next, -note.user.reminderLeadDays), today) : null;
    await db.$transaction(async (tx) => {
      await tx.note.updateMany({ where: { id: note.id, userId: note.userId }, data: { dueAt: next, remindAt } });
      await tx.reminder.deleteMany({ where: { noteId: note.id, sentAt: null } });
      if (remindAt) await tx.reminder.createMany({ data: [{ noteId: note.id, userId: note.userId, fireAt: reminderFireAt(remindAt) }], skipDuplicates: true });
    });
  }
  if (stale.length) log("info", "reminder.rolled_yearly", { count: stale.length, today: isoDate(today) });
  return stale.length;
}
