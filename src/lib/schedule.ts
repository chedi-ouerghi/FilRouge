import { addDays, addMonths, maxDate, nextYearly, startOfDay, toDate } from "@/lib/dates";
import type { NoteMeta } from "@/lib/schemas";

export const DEFAULT_REVIEW_MONTHS = 6;

export function thingExpiry(meta: NoteMeta): Date | null {
  if (meta.category !== "THINGS" || !meta.purchaseDate || meta.warrantyMonths === undefined) return null;
  return addMonths(meta.purchaseDate, meta.warrantyMonths);
}

/**
 * The server-side source of truth for when a note matters (dueAt) and when to nudge (remindAt).
 * Explicit values win, except where the date is derived from the note itself (warranty, key dates).
 */
export function deriveSchedule(
  input: { meta: NoteMeta; dueAt?: string | null; remindAt?: string | null },
  now: Date,
  leadDays: number,
): { dueAt: Date | null; remindAt: Date | null } {
  const today = startOfDay(now);
  const meta = input.meta;
  let due: Date | null = input.dueAt ? toDate(input.dueAt) : null;

  if (meta.category === "THINGS") {
    const expiry = thingExpiry(meta);
    if (expiry) due = meta.noticeDays ? addDays(expiry, -meta.noticeDays) : expiry;
  }
  if (meta.category === "PEOPLE" && meta.keyDates.length > 0) {
    due = meta.keyDates
      .map((k) => nextYearly(k.date, today))
      .reduce((a, b) => (a.getTime() <= b.getTime() ? a : b));
  }
  if (meta.category === "DECISIONS") {
    if (meta.rating) return { dueAt: null, remindAt: null }; // reviewed: nothing left to resurface
    due ??= addMonths(today, DEFAULT_REVIEW_MONTHS);
  }

  let remind: Date | null = input.remindAt ? toDate(input.remindAt) : null;
  if (!remind && due && due.getTime() >= today.getTime()) {
    const lead = meta.category === "DECISIONS" ? 0 : leadDays;
    remind = maxDate(addDays(due, -lead), today);
  }
  return { dueAt: due, remindAt: remind };
}

// shortcut: reminders fire at 08:00 UTC on the reminder day; store a per-user timezone to fire at local morning.
export const reminderFireAt = (remindAt: Date) => new Date(startOfDay(remindAt).getTime() + 8 * 3_600_000);
