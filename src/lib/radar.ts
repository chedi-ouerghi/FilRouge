import type { CategoryKey } from "@/lib/categories";
import { daysUntil, formatDate, formatDayMonth, relativeDays, type DateLike } from "@/lib/dates";
import { AREA_LABEL, nextKeyDate, thingState, type NoteView, type Tone } from "@/lib/note-view";

export const RADAR_DAYS = 30;
export type RadarKind = "due" | "review";

/** A note is on the Radar when it is due within 30 days, or is a decision whose review date has come. */
export function radarKind(n: { category: CategoryKey; dueAt: DateLike | null }, now: Date): RadarKind | null {
  if (!n.dueAt) return null;
  const d = daysUntil(n.dueAt, now);
  if (n.category === "DECISIONS" && d <= 0) return "review";
  return d >= 0 && d <= RADAR_DAYS ? "due" : null;
}

export function radarStats(notes: { category: CategoryKey; dueAt: DateLike | null; pinned: boolean }[], now: Date) {
  let due = 0;
  let reviews = 0;
  let pinned = 0;
  for (const n of notes) {
    const kind = radarKind(n, now);
    if (kind === "due") due++;
    if (kind === "review") reviews++;
    if (n.pinned) pinned++;
  }
  return { active: notes.length, due, reviews, pinned, needYou: due + reviews };
}

export type RadarRow = {
  id: string;
  kind: RadarKind;
  category: CategoryKey;
  title: string;
  meta: string;
  badge: { label: string; tone: Tone };
  days: number;
};

export function radarRows(notes: NoteView[], now: Date): RadarRow[] {
  const rows: RadarRow[] = [];
  for (const n of notes) {
    const kind = radarKind(n, now);
    if (!kind) continue;
    const days = daysUntil(n.dueAt!, now);
    const m = n.meta;
    let title = n.title;
    let meta = "";
    if (m.category === "THINGS") {
      const st = thingState(n, now);
      meta = [m.reference && `REF ${m.reference}`, `${st ? "ends" : "due"} ${formatDate(n.dueAt!)}`].filter(Boolean).join(" · ");
    } else if (m.category === "DECISIONS") {
      title = `Review: ${n.title}`;
      meta = `Decided ${formatDate(n.createdAt)} · ${days <= 0 ? "review now" : `review ${formatDate(n.dueAt!)}`}`;
    } else if (m.category === "PEOPLE") {
      const next = nextKeyDate(m, now);
      if (next) title = `${m.person}’s ${next.label.toLowerCase()}`;
      meta = [next && formatDayMonth(next.md), m.giftIdeas && `gift idea: ${m.giftIdeas}`].filter(Boolean).join(" · ");
    } else {
      meta = `${AREA_LABEL[m.area]} · ${formatDate(n.dueAt!)}`;
    }
    const badge: RadarRow["badge"] =
      kind === "review" ? { label: "review", tone: "decisions" } : days === 0 ? { label: "today", tone: "today" } : { label: relativeDays(days), tone: "soon" };
    rows.push({ id: n.id, kind, category: n.category, title, meta, badge, days });
  }
  // Reviews and today first, then soonest.
  return rows.sort((a, b) => (a.kind === b.kind ? a.days - b.days : a.kind === "review" ? -1 : 1));
}
