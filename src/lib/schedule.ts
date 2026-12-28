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

// ── Time zones (R5) ──────────────────────────────────────────────────────────
// Dates stay calendar days (00:00 UTC); a reminder fires at 08:00 local time in the organization's zone,
// stored as a UTC instant. No dependency: Intl knows the IANA database.

export const DEFAULT_TIME_ZONE = "Africa/Tunis";
export const REMINDER_LOCAL_HOUR = 8;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Offset of `tz` from UTC at `instant`, in milliseconds (positive east of Greenwich). */
export function timeZoneOffsetMs(instant: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The UTC instant of a wall-clock time on a calendar day in `tz` (DST-safe: re-checks the offset). */
export function zonedTime(day: Date, hour: number, tz: string): Date {
  const d = startOfDay(day);
  const wall = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour);
  let utc = wall - timeZoneOffsetMs(new Date(wall), tz);
  utc = wall - timeZoneOffsetMs(new Date(utc), tz);
  return new Date(utc);
}

/** Today's calendar day in `tz` (as 00:00 UTC, like every date in FilRouge). */
export function todayIn(tz: string, now = new Date()): Date {
  return startOfDay(new Date(now.getTime() + timeZoneOffsetMs(now, tz)));
}

/** A reminder fires at 08:00 in the organization's time zone on its reminder day. */
export const reminderFireAt = (remindAt: Date, timeZone: string = DEFAULT_TIME_ZONE) => zonedTime(remindAt, REMINDER_LOCAL_HOUR, timeZone);
