"use client";
import { ChevronDown, Plus, X } from "lucide-react";
import { useId, useMemo, useState, useTransition } from "react";
import { createNoteAction } from "@/actions/notes";
import { useToast } from "@/components/Toast";
import { useDebounced } from "@/components/useDebounced";
import { PILLAR_LIST, PILLARS, type CategoryKey } from "@/lib/categories";
import { cn } from "@/lib/cn";
import { addDays, formatDate, isoDate } from "@/lib/dates";
import { AREA_LABEL, EFFECT_LABEL } from "@/lib/note-view";
import { buildNoteInput, fieldsFor, parseCapture, type ParsedFields, type ParseResult } from "@/lib/parser";
import { EFFECTIVENESS, HEALTH_AREAS, type Effectiveness, type HealthArea } from "@/lib/schemas";

type TextField = "reference" | "person" | "context" | "allergies" | "giftIdeas";
type Edits = Partial<Record<TextField, string | null>> & {
  category?: CategoryKey;
  dueAt?: string | null;
  remindAt?: string | null;
  effectiveness?: Effectiveness | null;
  area?: HealthArea | null;
};

const EDITABLE = ["reference", "person", "context", "allergies", "giftIdeas", "effectiveness", "area"] as const;

function applyEdits(r: ParseResult, e: Edits): ParseResult {
  const fields: ParsedFields = { ...r.fields };
  for (const k of EDITABLE) {
    if (!(k in e)) continue;
    const v = e[k];
    if (v === null || v === "") delete fields[k];
    else (fields as Record<string, unknown>)[k] = v;
  }
  return {
    ...r,
    fields,
    dueAt: "dueAt" in e ? (e.dueAt ?? undefined) : r.dueAt,
    remindAt: "remindAt" in e ? (e.remindAt ?? undefined) : r.remindAt,
  };
}

const CATEGORY_CHIP: Record<CategoryKey, string> = {
  THINGS: "bg-things text-things-fg",
  HEALTH: "bg-health text-health-fg",
  DECISIONS: "bg-decisions text-decisions-fg",
  PEOPLE: "bg-people text-people-fg",
};
const CATEGORY_BUTTON: Record<CategoryKey, string> = {
  THINGS: "border-things-fg bg-things text-things-fg",
  HEALTH: "border-health-fg bg-health text-health-fg",
  DECISIONS: "border-decisions-fg bg-decisions text-decisions-fg",
  PEOPLE: "border-people-fg bg-people text-people-fg",
};

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Remove ${label}`}
      onClick={onClick}
      className="-mr-1 grid size-6 cursor-pointer place-items-center rounded-full text-muted hover:bg-subtle hover:text-ink"
    >
      <X size={12} aria-hidden="true" />
    </button>
  );
}

function ChipText({ label, value, onChange, mono = true }: { label: string; value: string; onChange: (v: string | null) => void; mono?: boolean }) {
  const id = useId();
  return (
    <span className="chip">
      <label htmlFor={id} className="text-muted">
        {label}
      </label>
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} size={Math.max(3, value.length)} className={cn("chip-input", !mono && "font-sans")} />
      <RemoveButton label={label.toLowerCase()} onClick={() => onChange(null)} />
    </span>
  );
}

function ChipDate({ label, value, onChange }: { label: string; value: string; onChange: (v: string | null) => void }) {
  const id = useId();
  return (
    <span className="chip">
      <label htmlFor={id} className="text-muted">
        {label}
      </label>
      <input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value || null)} className="chip-input" />
      <RemoveButton label={label.toLowerCase()} onClick={() => onChange(null)} />
    </span>
  );
}

function ChipSelect<T extends string>({ label, value, options, labels, onChange }: { label: string; value: T; options: readonly T[]; labels: Record<T, string>; onChange: (v: T | null) => void }) {
  const id = useId();
  return (
    <span className="chip">
      <label htmlFor={id} className="text-muted">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} className="chip-input cursor-pointer appearance-none font-sans">
        {options.map((o) => (
          <option key={o} value={o}>
            {labels[o]}
          </option>
        ))}
      </select>
      <RemoveButton label={label.toLowerCase()} onClick={() => onChange(null)} />
    </span>
  );
}

/** Smart capture: parses on every keystroke (debounced 120 ms, in the browser), every detected value is editable. */
export function CaptureBar({ leadDays, autoFocus }: { leadDays: number; autoFocus?: boolean }) {
  const [text, setText] = useState("");
  const [edits, setEdits] = useState<Edits>({});
  const [pending, start] = useTransition();
  const toast = useToast();
  const debounced = useDebounced(text, 120);
  const parsed = useMemo(() => parseCapture(debounced, { leadDays, category: edits.category }), [debounced, leadDays, edits.category]);
  const result = applyEdits(parsed, edits);
  const f = fieldsFor(result.category, result.fields);
  const hasText = text.trim().length > 0;
  const edit = <K extends keyof Edits>(k: K, v: Edits[K]) => setEdits((e) => ({ ...e, [k]: v }));

  function save() {
    if (!hasText || pending) return;
    const fresh = applyEdits(parseCapture(text, { leadDays, category: edits.category }), edits);
    const input = buildNoteInput(fresh, text);
    start(async () => {
      const res = await createNoteAction(input);
      if (!res.ok) return toast(res.error, "error");
      toast(`Saved to ${PILLARS[res.data.category].label}.`);
      setText("");
      setEdits({});
    });
  }

  const warrantyExpiry = result.category === "THINGS" && f.warrantyMonths !== undefined ? result.dueAt : undefined;
  const dueLabel = result.category === "DECISIONS" ? "Review" : result.remindAt && result.remindAt !== result.dueAt ? "Ends" : "Due";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="flex flex-col gap-4"
    >
      <div className="rounded-[18px] border-2 border-ink bg-card shadow-[0_10px_30px_-22px_rgb(11_15_23/0.35)] md:border md:border-line">
        <div className="flex items-start gap-3 px-4 py-3.5 md:px-4.5">
          <Plus size={18} strokeWidth={2.2} className="mt-1 hidden shrink-0 text-accent md:block" aria-hidden="true" />
          <label htmlFor="capture-input" className="sr-only">
            Capture a note
          </label>
          <textarea
            id="capture-input"
            rows={1}
            value={text}
            autoFocus={autoFocus}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                save();
              }
            }}
            placeholder="Write one sentence… e.g. Car insurance renewed, contract AX-55190, ends in 12 months"
            className="max-h-40 min-h-[78px] flex-1 resize-none bg-transparent text-[17px] leading-relaxed text-ink outline-none [field-sizing:content] placeholder:text-muted md:min-h-7 md:text-base"
          />
          <kbd className="mt-0.5 hidden rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] text-muted md:inline">⌘K</kbd>
        </div>

        {hasText && (
          <div aria-label="Detected details" role="group" className="flex flex-wrap items-center gap-2 border-t border-line-soft px-4 pt-2.5 pb-3.5 md:px-4.5">
            <span className={cn("relative hidden items-center rounded-full md:inline-flex", CATEGORY_CHIP[result.category])}>
              <label htmlFor="capture-category" className="sr-only">
                Pillar
              </label>
              <select
                id="capture-category"
                value={result.category}
                onChange={(e) => edit("category", e.target.value as CategoryKey)}
                className="min-h-8 cursor-pointer appearance-none rounded-full bg-transparent py-1 pr-7 pl-3 text-xs font-semibold outline-none"
              >
                {PILLAR_LIST.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} className="pointer-events-none absolute right-2.5" aria-hidden="true" />
            </span>
            <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold md:hidden", CATEGORY_CHIP[result.category])}>{PILLARS[result.category].label}</span>

            {warrantyExpiry ? (
              <span className="chip">
                <span className="text-muted">Expires</span> <span className="font-mono font-medium">{formatDate(warrantyExpiry)}</span>
              </span>
            ) : (
              result.dueAt && (result.remindAt !== result.dueAt || result.category === "DECISIONS") && (
                <ChipDate label={dueLabel} value={result.dueAt} onChange={(v) => edit("dueAt", v)} />
              )
            )}
            {result.remindAt && result.category !== "DECISIONS" && <ChipDate label="Remind" value={result.remindAt} onChange={(v) => edit("remindAt", v)} />}
            {!result.remindAt && !result.dueAt && (
              <button type="button" className="chip cursor-pointer border-dashed text-muted hover:text-ink" onClick={() => edit("remindAt", isoDate(addDays(new Date(), 7)))}>
                + Reminder
              </button>
            )}

            {result.category === "THINGS" && f.reference !== undefined && <ChipText label="Ref" value={f.reference} onChange={(v) => edit("reference", v)} />}
            {result.category === "HEALTH" && (
              <>
                {f.effectiveness ? (
                  <ChipSelect label="Effect" value={f.effectiveness} options={EFFECTIVENESS} labels={EFFECT_LABEL} onChange={(v) => edit("effectiveness", v)} />
                ) : (
                  <button type="button" className="chip cursor-pointer border-dashed text-muted hover:text-ink" onClick={() => edit("effectiveness", "WORKS")}>
                    + Effect
                  </button>
                )}
                {f.area && <ChipSelect label="Area" value={f.area} options={HEALTH_AREAS} labels={AREA_LABEL} onChange={(v) => edit("area", v)} />}
              </>
            )}
            {result.category === "DECISIONS" && f.context !== undefined && <ChipText label="Why" value={f.context} onChange={(v) => edit("context", v)} mono={false} />}
            {result.category === "PEOPLE" && (
              <>
                {f.person !== undefined && <ChipText label="Person" value={f.person} onChange={(v) => edit("person", v)} mono={false} />}
                {f.allergies !== undefined && <ChipText label="Allergic to" value={f.allergies} onChange={(v) => edit("allergies", v)} mono={false} />}
                {f.giftIdeas !== undefined && <ChipText label="Gift idea" value={f.giftIdeas} onChange={(v) => edit("giftIdeas", v)} mono={false} />}
              </>
            )}
            {result.tags.map((t) => (
              <span key={t} className="chip text-muted">
                #{t}
              </span>
            ))}
            <button type="submit" disabled={pending} className="btn btn-ink ml-auto hidden min-h-9 rounded-[10px] px-3.5 text-[13px] md:inline-flex">
              {pending ? "Saving…" : "Save note"}
            </button>
          </div>
        )}
      </div>

      <fieldset className="grid grid-cols-4 gap-1.5 md:hidden">
        <legend className="sr-only">Pillar</legend>
        {PILLAR_LIST.map((p) => {
          const on = result.category === p.key && hasText;
          return (
            <button
              key={p.key}
              type="button"
              aria-pressed={on}
              onClick={() => edit("category", p.key)}
              className={cn(
                "min-h-[52px] cursor-pointer rounded-xl border text-[11px]",
                on ? cn("border-2 font-semibold", CATEGORY_BUTTON[p.key]) : "border-line bg-card font-medium text-muted",
              )}
            >
              {p.short}
            </button>
          );
        })}
      </fieldset>
      <button type="submit" disabled={pending || !hasText} className="btn btn-accent min-h-[52px] rounded-[14px] text-base md:hidden">
        {pending ? "Saving…" : "Save to my vault"}
      </button>
    </form>
  );
}
