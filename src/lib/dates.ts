// Date-only maths. Every "date" in FilRouge is a calendar day stored at 00:00 UTC.
export type DateLike = Date | string;

export const DAY_MS = 86_400_000;
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function toDate(d: DateLike): Date {
  if (typeof d !== "string") return d;
  return new Date(d.length === 10 ? `${d}T00:00:00.000Z` : d);
}

export function startOfDay(d: DateLike): Date {
  const x = toDate(d);
  return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()));
}

export const addDays = (d: DateLike, n: number) => new Date(startOfDay(d).getTime() + n * DAY_MS);

/** Calendar months; clamps to the last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(d: DateLike, n: number): Date {
  const x = startOfDay(d);
  const y = x.getUTCFullYear();
  const m = x.getUTCMonth() + n;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(x.getUTCDate(), lastDay)));
}

export const daysUntil = (target: DateLike, now: DateLike) =>
  Math.round((startOfDay(target).getTime() - startOfDay(now).getTime()) / DAY_MS);

export const isoDate = (d: DateLike) => startOfDay(d).toISOString().slice(0, 10);

export function parseIsoDate(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = toDate(s);
  return Number.isNaN(d.getTime()) || isoDate(d) !== s ? null : d;
}

export const maxDate = (a: Date, b: Date) => (a.getTime() >= b.getTime() ? a : b);

const pad = (n: number) => String(n).padStart(2, "0");

/** 27/11/2026 */
export function formatDate(d: DateLike): string {
  const x = startOfDay(d);
  return `${pad(x.getUTCDate())}/${pad(x.getUTCMonth() + 1)}/${x.getUTCFullYear()}`;
}

/** 12/02 — from a date or a "MM-DD" key date */
export function formatDayMonth(d: DateLike): string {
  if (typeof d === "string" && /^\d{2}-\d{2}$/.test(d)) return `${d.slice(3)}/${d.slice(0, 2)}`;
  const x = startOfDay(d);
  return `${pad(x.getUTCDate())}/${pad(x.getUTCMonth() + 1)}`;
}

/** 27 Nov 2027 */
export function formatLong(d: DateLike): string {
  const x = startOfDay(d);
  return `${x.getUTCDate()} ${MONTHS_SHORT[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
}

/** Friday 27 November */
export function formatWeekday(d: Date): string {
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS_LONG[d.getMonth()]}`;
}

/** Next occurrence of a yearly "MM-DD" on or after today (29 Feb → 28 Feb in common years). */
export function nextYearly(monthDay: string, now: DateLike): Date {
  const [m, d] = monthDay.split("-").map(Number) as [number, number];
  const today = startOfDay(now);
  for (let y = today.getUTCFullYear(); ; y++) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const date = new Date(Date.UTC(y, m - 1, Math.min(d, last)));
    if (date.getTime() >= today.getTime()) return date;
  }
}

export function relativeDays(n: number): string {
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}
