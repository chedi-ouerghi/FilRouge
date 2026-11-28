import { CATEGORIES, PILLARS, type CategoryKey } from "@/lib/categories";
import { formatDate, formatDayMonth } from "@/lib/dates";
import { AREA_LABEL, EFFECT_LABEL, RATING_LABEL, type NoteView } from "@/lib/note-view";

export type HandoverRow = { label: string; detail: string; data: string; warning?: string };

export function handoverGroups(notes: NoteView[]): { category: CategoryKey; notes: NoteView[] }[] {
  return CATEGORIES.map((category) => ({ category, notes: notes.filter((n) => n.category === category) })).filter(
    (g) => g.notes.length > 0,
  );
}

export function handoverRow(note: NoteView): HandoverRow {
  const m = note.meta;
  switch (m.category) {
    case "THINGS":
      return { label: note.title, detail: note.body, data: m.reference ?? "—" };
    case "HEALTH":
      return {
        label: note.title,
        detail: note.body,
        data: m.effectiveness ? EFFECT_LABEL[m.effectiveness] : AREA_LABEL[m.area],
      };
    case "DECISIONS":
      return {
        label: note.title,
        detail: m.context ? `Why: ${m.context}` : note.body,
        data: m.rating ? RATING_LABEL[m.rating] : note.dueAt ? `Review ${formatDate(note.dueAt)}` : "—",
      };
    case "PEOPLE":
      return {
        label: m.person,
        warning: m.allergies ? `Allergic to ${m.allergies}.` : undefined,
        detail: [note.body, m.giftIdeas && `Gift ideas: ${m.giftIdeas}.`, m.sizes && `Size ${m.sizes}.`].filter(Boolean).join(" "),
        data: m.keyDates.map((k) => `${k.label} ${formatDayMonth(k.date)}`).join(" · "),
      };
  }
}

/** Plain-text version of the handover sheet, for pasting into a message or email. */
export function formatHandoverText(notes: NoteView[], opts: { title: string; recipient: string; date: Date }): string {
  const lines: string[] = [opts.title.trim() || "Handover sheet"];
  if (opts.recipient.trim()) lines.push(opts.recipient.trim());
  lines.push(formatDate(opts.date), "");
  for (const group of handoverGroups(notes)) {
    lines.push(PILLARS[group.category].label.toUpperCase());
    for (const note of group.notes) {
      const r = handoverRow(note);
      const text = [r.warning, r.detail].filter(Boolean).join(" ");
      const data = r.data && r.data !== "—" ? ` [${r.data}]` : "";
      lines.push(`- ${r.label}${text ? ` — ${text}` : ""}${data}`);
    }
    lines.push("");
  }
  lines.push(`Generated with FilRouge · ${notes.length} note${notes.length === 1 ? "" : "s"}`);
  return lines.join("\n");
}
