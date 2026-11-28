import type { CategoryKey } from "@/lib/categories";
import { daysUntil, formatDate, formatDayMonth, nextYearly, relativeDays, startOfDay, toDate } from "@/lib/dates";
import { thingExpiry } from "@/lib/schedule";
import type { Effectiveness, HealthArea, NoteMeta, Rating } from "@/lib/schemas";

/** A decrypted note as the UI sees it (serialisable: dates are ISO strings). */
export type NoteView = {
  id: string;
  category: CategoryKey;
  title: string;
  body: string;
  tags: string[];
  pinned: boolean;
  archivedAt: string | null;
  dueAt: string | null;
  remindAt: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  meta: NoteMeta;
};

export type Tone = "ok" | "soon" | "gone" | "today" | "neutral" | "things" | "health" | "decisions" | "people";

export const EFFECT_LABEL: Record<Effectiveness, string> = { WORKS: "Works", NEUTRAL: "Neutral", AVOID: "Avoid" };
export const EFFECT_TONE: Record<Effectiveness, Tone> = { WORKS: "ok", NEUTRAL: "gone", AVOID: "today" };
export const RATING_LABEL: Record<Rating, string> = { GOOD: "Good call", MIXED: "Mixed", LESSON: "Lesson learned" };
export const AREA_LABEL: Record<HealthArea, string> = {
  treatment: "Treatment",
  routine: "Routine",
  food: "Food",
  sleep: "Sleep",
  other: "Other",
};
export const CATEGORY_TONE: Record<CategoryKey, Tone> = {
  THINGS: "things",
  HEALTH: "health",
  DECISIONS: "decisions",
  PEOPLE: "people",
};

export const SOON_DAYS = 30;

export type ThingState = {
  status: "UNDER_WARRANTY" | "EXPIRING_SOON" | "EXPIRED";
  start: Date;
  expiry: Date;
  /** Share of the warranty already elapsed, 0–100 */
  pct: number;
};

export function thingState(note: Pick<NoteView, "meta">, now: Date): ThingState | null {
  const expiry = thingExpiry(note.meta);
  if (!expiry || note.meta.category !== "THINGS" || !note.meta.purchaseDate) return null;
  const start = toDate(note.meta.purchaseDate);
  const days = daysUntil(expiry, now);
  const span = Math.max(1, expiry.getTime() - start.getTime());
  const pct = Math.min(100, Math.max(0, Math.round(((startOfDay(now).getTime() - start.getTime()) / span) * 100)));
  const status = days < 0 ? "EXPIRED" : days <= SOON_DAYS ? "EXPIRING_SOON" : "UNDER_WARRANTY";
  return { status, start, expiry, pct };
}

export function noteBadge(note: NoteView, now: Date): { label: string; tone: Tone } | null {
  const days = note.dueAt ? daysUntil(note.dueAt, now) : null;
  switch (note.meta.category) {
    case "THINGS": {
      const st = thingState(note, now);
      if (st) {
        if (st.status === "EXPIRED") return { label: "Expired", tone: "gone" };
        if (days === 0) return { label: "Due today", tone: "today" };
        return st.status === "EXPIRING_SOON" ? { label: "Expiring soon", tone: "soon" } : { label: "Under warranty", tone: "ok" };
      }
      if (days === null) return null;
      if (days < 0) return { label: `Was due ${formatDate(note.dueAt!)}`, tone: "gone" };
      if (days === 0) return { label: "Due today", tone: "today" };
      return days <= SOON_DAYS ? { label: `Due in ${days} days`, tone: "soon" } : { label: "Scheduled", tone: "neutral" };
    }
    case "HEALTH":
      return note.meta.effectiveness
        ? { label: EFFECT_LABEL[note.meta.effectiveness], tone: EFFECT_TONE[note.meta.effectiveness] }
        : null;
    case "DECISIONS":
      if (note.meta.rating) return { label: RATING_LABEL[note.meta.rating], tone: "decisions" };
      if (days === null) return null;
      return days <= 0 ? { label: "Review ready", tone: "today" } : { label: `Review · ${formatDate(note.dueAt!)}`, tone: "neutral" };
    case "PEOPLE": {
      const next = nextKeyDate(note.meta, now);
      if (!next) return null;
      const d = daysUntil(next.date, now);
      if (d === 0) return { label: `${next.label} today`, tone: "today" };
      if (d <= SOON_DAYS) return { label: `${next.label} in ${d} days`, tone: "soon" };
      return { label: `${next.label} · ${formatDayMonth(next.md)}`, tone: "neutral" };
    }
  }
}

export function nextKeyDate(meta: NoteMeta, now: Date): { label: string; md: string; date: Date } | null {
  if (meta.category !== "PEOPLE" || meta.keyDates.length === 0) return null;
  return meta.keyDates
    .map((k) => ({ label: k.label, md: k.date, date: nextYearly(k.date, now) }))
    .reduce((a, b) => (a.date.getTime() <= b.date.getTime() ? a : b));
}

/** Short exact-data lines for cards (rendered in Geist Mono). */
export function noteDataLines(note: NoteView, now: Date): string[] {
  const m = note.meta;
  switch (m.category) {
    case "THINGS": {
      const lines: string[] = [];
      if (m.reference) lines.push(`REF ${m.reference}`);
      const st = thingState(note, now);
      if (st) lines.push(`${formatDate(st.start)} → ${formatDate(st.expiry)}`);
      else if (note.dueAt) lines.push(`${m.noticeDays ? "Notice before" : "Due"} ${formatDate(note.dueAt)}`);
      return lines;
    }
    case "HEALTH":
      return [AREA_LABEL[m.area], ...(m.since ? [`since ${formatDate(m.since)}`] : [])];
    case "DECISIONS":
      return [m.reviewedAt ? `Reviewed ${formatDate(m.reviewedAt)}` : note.dueAt ? `Review ${formatDate(note.dueAt)}` : `Decided ${formatDate(note.createdAt)}`];
    case "PEOPLE":
      return m.keyDates.map((k) => `${k.label} · ${formatDayMonth(k.date)}`);
  }
}

/** Plain-language summary line for People / Decisions cards. */
export function noteSummary(note: NoteView): string {
  const m = note.meta;
  if (m.category === "PEOPLE") {
    return [m.allergies && `Allergic to ${m.allergies}`, m.giftIdeas && `gift idea: ${m.giftIdeas}`, m.sizes && `size ${m.sizes}`]
      .filter(Boolean)
      .join(" · ");
  }
  if (m.category === "DECISIONS" && m.context) return `Why: ${m.context}`;
  return note.body;
}

export function searchableText(note: NoteView): string {
  const metaValues = Object.values(note.meta).flatMap((v) =>
    Array.isArray(v) ? v.map((k) => (typeof k === "object" ? Object.values(k).join(" ") : String(k))) : [String(v ?? "")],
  );
  return [note.title, note.body, note.tags.join(" "), ...metaValues].join(" \n ").toLowerCase();
}

export function matchesQuery(note: NoteView, query: string): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const hay = searchableText(note);
  return terms.every((t) => hay.includes(t.replace(/^#/, "")));
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]*(\s|$)/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** Calm, precise reminder copy: "Your boiler annual service is due in 12 days." */
export function reminderSentence(title: string, meta: NoteMeta, dueAt: Date | null, now: Date): string {
  const when = dueAt ? relativeDays(daysUntil(dueAt, now)) : null;
  switch (meta.category) {
    case "THINGS":
      if (!when) return `A reminder about your ${lowerFirst(title)}.`;
      return thingExpiry(meta) && !meta.noticeDays
        ? `Your ${lowerFirst(title)} warranty ends ${when}.`
        : `Your ${lowerFirst(title)} is due ${when}.`;
    case "HEALTH":
      return `A note to revisit: ${title}.`;
    case "DECISIONS":
      return `Time to look back on a decision: ${title}.`;
    case "PEOPLE": {
      const next = nextKeyDate(meta, now);
      return next ? `${meta.person}’s ${next.label.toLowerCase()} is ${relativeDays(daysUntil(next.date, now))}.` : `A reminder about ${meta.person}.`;
    }
  }
}

export type FilterDef ={ id: string; label: string; test: (n: NoteView, now: Date) => boolean };

const pinned: FilterDef = { id: "pinned", label: "Pinned", test: (n) => n.pinned };
const due = (n: NoteView, now: Date, max = SOON_DAYS) => n.dueAt !== null && daysUntil(n.dueAt, now) >= 0 && daysUntil(n.dueAt, now) <= max;

export const PILLAR_FILTERS: Record<CategoryKey | "ALL", FilterDef[]> = {
  THINGS: [
    { id: "soon", label: "Expiring soon", test: (n, now) => { const s = thingState(n, now); return s ? s.status === "EXPIRING_SOON" : due(n, now); } },
    pinned,
    { id: "expired", label: "Expired", test: (n, now) => thingState(n, now)?.status === "EXPIRED" },
  ],
  HEALTH: [
    { id: "works", label: "Works", test: (n) => n.meta.category === "HEALTH" && n.meta.effectiveness === "WORKS" },
    { id: "neutral", label: "Neutral", test: (n) => n.meta.category === "HEALTH" && n.meta.effectiveness === "NEUTRAL" },
    { id: "avoid", label: "Avoid", test: (n) => n.meta.category === "HEALTH" && n.meta.effectiveness === "AVOID" },
    pinned,
  ],
  DECISIONS: [
    { id: "review", label: "Review ready", test: (n, now) => n.dueAt !== null && daysUntil(n.dueAt, now) <= 0 },
    { id: "reviewed", label: "Reviewed", test: (n) => n.meta.category === "DECISIONS" && Boolean(n.meta.rating) },
    pinned,
  ],
  PEOPLE: [{ id: "upcoming", label: "Upcoming", test: (n, now) => due(n, now) }, pinned],
  ALL: [{ id: "soon", label: "Due soon", test: (n, now) => due(n, now) }, pinned],
};
