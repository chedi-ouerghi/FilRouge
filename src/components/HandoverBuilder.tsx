"use client";
import { Check, Copy, Printer } from "lucide-react";
import { useMemo, useState } from "react";
import { LogoMark } from "@/components/Logo";
import { useToast } from "@/components/Toast";
import { CATEGORIES, PILLARS, type CategoryKey } from "@/lib/categories";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { formatHandoverText, handoverGroups, handoverRow } from "@/lib/handover";
import type { NoteView } from "@/lib/note-view";

// The sheet is always printed on white, so it uses the light palette regardless of the app theme.
const SHEET_HEADING: Record<CategoryKey, string> = {
  THINGS: "text-[#1E3A8A]",
  HEALTH: "text-[#14532D]",
  DECISIONS: "text-[#78350F]",
  PEOPLE: "text-[#831843]",
};
const TOGGLE_ON: Record<CategoryKey, string> = {
  THINGS: "bg-things text-things-fg border-transparent",
  HEALTH: "bg-health text-health-fg border-transparent",
  DECISIONS: "bg-decisions text-decisions-fg border-transparent",
  PEOPLE: "bg-people text-people-fg border-transparent",
};

export function HandoverBuilder({ notes }: { notes: NoteView[] }) {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(notes.filter((n) => n.category === "THINGS" || n.category === "PEOPLE").map((n) => n.id)),
  );
  const [title, setTitle] = useState("");
  const [recipient, setRecipient] = useState("");
  const toast = useToast();
  const today = useMemo(() => new Date(), []);
  const chosen = notes.filter((n) => selected.has(n.id));
  const groups = handoverGroups(chosen);
  const sheetTitle = title.trim() || "Handover sheet";

  function togglePillar(category: CategoryKey) {
    const ids = notes.filter((n) => n.category === category).map((n) => n.id);
    const all = ids.length > 0 && ids.every((id) => selected.has(id));
    setSelected((s) => {
      const next = new Set(s);
      for (const id of ids) {
        if (all) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  function toggleNote(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(formatHandoverText(chosen, { title: sheetTitle, recipient, date: today }));
      toast("Copied as text.");
    } catch {
      toast("Your browser blocked clipboard access. Try Print / Save PDF instead.", "error");
    }
  }

  return (
    <main className="mx-auto flex max-w-[1100px] flex-col gap-6 px-5 py-2 md:px-10 md:py-7">
      <div>
        <span className="eyebrow">Handover</span>
        <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.035em] md:text-[32px]">Pass the thread to someone you trust.</h1>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card p-3">
        <div role="group" aria-label="Include pillars" className="flex flex-wrap items-center gap-2">
          <span className="px-1.5 text-[13px] text-muted">Include</span>
          {CATEGORIES.map((c) => {
            const total = notes.filter((n) => n.category === c).length;
            const count = chosen.filter((n) => n.category === c).length;
            const on = total > 0 && count === total;
            return (
              <button
                key={c}
                type="button"
                aria-pressed={on}
                disabled={total === 0}
                onClick={() => togglePillar(c)}
                className={cn(
                  "inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[13px] disabled:cursor-not-allowed disabled:opacity-50",
                  count > 0 ? cn("font-semibold", TOGGLE_ON[c]) : "border-line text-muted",
                )}
              >
                {count > 0 && <Check size={14} aria-hidden="true" />}
                {PILLARS[c].label}
                {count > 0 && ` · ${count}`}
              </button>
            );
          })}
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn btn-outline min-h-10 rounded-[10px]" onClick={copy} disabled={chosen.length === 0}>
            <Copy size={15} aria-hidden="true" /> Copy as text
          </button>
          <button type="button" className="btn btn-ink min-h-10 rounded-[10px]" onClick={() => window.print()} disabled={chosen.length === 0}>
            <Printer size={15} aria-hidden="true" /> Print / Save PDF
          </button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ho-title" className="label">
            Title <span className="font-normal text-muted">(optional)</span>
          </label>
          <input id="ho-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="The apartment, explained" className="field" maxLength={120} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ho-recipient" className="label">
            For <span className="font-normal text-muted">(optional)</span>
          </label>
          <input id="ho-recipient" value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="For Sarah — house-sitting 15 Dec to 3 Jan." className="field" maxLength={200} />
        </div>
      </div>

      <details className="rounded-2xl border border-line bg-card">
        <summary className="flex min-h-12 cursor-pointer items-center px-4 text-sm font-medium">
          Choose individual notes · {chosen.length} of {notes.length} selected
        </summary>
        <div className="grid gap-x-6 gap-y-4 border-t border-line p-4 sm:grid-cols-2">
          {CATEGORIES.map((c) => {
            const items = notes.filter((n) => n.category === c);
            if (items.length === 0) return null;
            return (
              <fieldset key={c} className="flex flex-col gap-1">
                <legend className="mb-1 text-xs font-semibold tracking-[0.08em] text-muted uppercase">{PILLARS[c].label}</legend>
                {items.map((n) => (
                  <label key={n.id} className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
                    <input type="checkbox" checked={selected.has(n.id)} onChange={() => toggleNote(n.id)} className="size-4 accent-[var(--accent)]" />
                    {n.title}
                  </label>
                ))}
              </fieldset>
            );
          })}
        </div>
      </details>

      <div className="overflow-x-auto rounded-2xl bg-subtle p-3 md:p-8">
        <article
          aria-label="Handover sheet preview"
          className="print-sheet mx-auto flex min-h-[600px] w-full max-w-[794px] flex-col gap-7 bg-white px-[clamp(20px,6vw,60px)] py-[clamp(24px,6vw,56px)] text-[#0B0F17] shadow-[0_24px_60px_-30px_rgb(11_15_23/0.35)]"
        >
          <header className="flex items-start justify-between gap-4 border-b-2 border-[#0B0F17] pb-5">
            <div>
              <div className="font-mono text-[11px] tracking-[0.1em] text-[#4B5563] uppercase">Handover sheet</div>
              <h2 className="mt-2 text-[clamp(24px,4vw,34px)] font-semibold tracking-[-0.035em]">{sheetTitle}</h2>
              {recipient.trim() && <p className="mt-1.5 text-sm text-[#4B5563]">{recipient}</p>}
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <LogoMark size={28} variant="light" />
              <span className="font-mono text-[11px] text-[#4B5563]">{formatDate(today)}</span>
            </div>
          </header>

          {groups.length === 0 && <p className="py-10 text-center text-sm text-[#4B5563]">Choose at least one pillar or note to build the sheet.</p>}

          {groups.map((g) => (
            <section key={g.category} className="flex flex-col gap-2.5">
              <h3 className={cn("text-[13px] font-semibold tracking-[0.08em] uppercase", SHEET_HEADING[g.category])}>{PILLARS[g.category].label}</h3>
              {g.category === "PEOPLE" ? (
                <div className="grid gap-3.5 sm:grid-cols-2">
                  {g.notes.map((n) => {
                    const r = handoverRow(n);
                    return (
                      <div key={n.id} className="flex break-inside-avoid flex-col gap-1.5 rounded-xl border border-[#E5E7EB] p-4">
                        <div className="text-base font-semibold">{r.label}</div>
                        <div className="text-[13px] leading-normal text-[#374151]">
                          {r.warning && <strong className="text-[#7F1D1D]">{r.warning} </strong>}
                          {r.detail}
                        </div>
                        {r.data && <div className="font-mono text-xs text-[#4B5563]">{r.data}</div>}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-sm leading-[1.45]">
                  {g.notes.map((n) => {
                    const r = handoverRow(n);
                    return (
                      <div key={n.id} className="grid break-inside-avoid grid-cols-1 border-b border-[#E5E7EB] py-2.5 last:border-b-0 sm:grid-cols-[minmax(120px,200px)_1fr_minmax(90px,150px)]">
                        <span className="font-semibold">{r.label}</span>
                        <span className="text-[#374151] sm:px-3">{r.detail || "—"}</span>
                        <span className="font-mono text-xs sm:text-right">{r.data}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ))}

          <footer className="mt-auto flex justify-between border-t border-[#E5E7EB] pt-3.5 font-mono text-[11px] text-[#4B5563]">
            <span>
              Generated with FilRouge · {chosen.length} note{chosen.length === 1 ? "" : "s"}
            </span>
            <span>{formatDate(today)}</span>
          </footer>
        </article>
      </div>
    </main>
  );
}
