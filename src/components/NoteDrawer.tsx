"use client";
import { Pin, Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { createNoteAction, deleteNoteAction, setArchivedAction, updateNoteAction } from "@/actions/notes";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/components/Toast";
import { PILLARS, type CategoryKey } from "@/lib/categories";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { AREA_LABEL, EFFECT_LABEL, RATING_LABEL, type NoteView } from "@/lib/note-view";
import { thingExpiry } from "@/lib/schedule";
import { EFFECTIVENESS, HEALTH_AREAS, RATINGS, tag as tagSchema, type NoteInputDraft, type NoteMeta } from "@/lib/schemas";

export type DrawerState = { note: NoteView | null; category: CategoryKey } | null;

type KeyDateRow = { label: string; dm: string };
type Form = {
  title: string;
  body: string;
  tags: string[];
  pinned: boolean;
  dueAt: string;
  remindAt: string;
  meta: NoteMeta;
  keyDates: KeyDateRow[];
};

function blankMeta(category: CategoryKey): NoteMeta {
  switch (category) {
    case "THINGS":
      return { category };
    case "HEALTH":
      return { category, area: "other" };
    case "DECISIONS":
      return { category };
    case "PEOPLE":
      return { category, person: "", keyDates: [] };
  }
}

function initialForm(note: NoteView | null, category: CategoryKey): Form {
  const meta = note?.meta ?? blankMeta(category);
  return {
    title: note?.title ?? "",
    body: note?.body ?? "",
    tags: note?.tags ?? [],
    pinned: note?.pinned ?? false,
    dueAt: note?.dueAt ?? "",
    remindAt: note?.remindAt ?? "",
    meta,
    keyDates: meta.category === "PEOPLE" ? meta.keyDates.map((k) => ({ label: k.label, dm: `${k.date.slice(3)}/${k.date.slice(0, 2)}` })) : [],
  };
}

const toMd = (dm: string) => {
  const m = dm.trim().match(/^(\d{1,2})\/(\d{1,2})$/);
  return m ? `${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : null;
};

const inputCls = "field min-h-11 rounded-[10px] px-3 text-sm";
const monoCls = "font-mono";

function Labeled({ label, children, className }: { label: string; children: (id: string) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-xs text-muted">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

function TagInput({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const t = tagSchema.safeParse(draft.trim().replace(/^#/, "").replace(/\s+/g, "-"));
    if (t.success && !tags.includes(t.data)) onChange([...tags, t.data]);
    setDraft("");
  };
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tags">
      {tags.map((t) => (
        <span key={t} className="chip text-muted">
          #{t}
          <button type="button" aria-label={`Remove tag ${t}`} className="-mr-1 grid size-6 cursor-pointer place-items-center rounded-full hover:bg-subtle" onClick={() => onChange(tags.filter((x) => x !== t))}>
            <X size={12} aria-hidden="true" />
          </button>
        </span>
      ))}
      <label className="sr-only" htmlFor="tag-draft">
        Add a tag
      </label>
      <input
        id="tag-draft"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          }
        }}
        onBlur={() => draft && add()}
        placeholder="+ tag"
        className="min-h-8 w-24 rounded-full border border-dashed border-line bg-transparent px-2.5 text-xs text-ink outline-none placeholder:text-muted focus:border-accent"
      />
    </div>
  );
}

function DrawerForm({
  note,
  category,
  leadDays,
  onClose,
  onSaved,
  onRemoved,
}: {
  note: NoteView | null;
  category: CategoryKey;
  leadDays: number;
  onClose: () => void;
  onSaved: (n: NoteView, isNew: boolean) => void;
  onRemoved: (id: string) => void;
}) {
  const [form, setForm] = useState<Form>(() => initialForm(note, category));
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const toast = useToast();
  const m = form.meta;
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const setMeta = (patch: Record<string, unknown>) => setForm((f) => ({ ...f, meta: { ...f.meta, ...patch } as NoteMeta }));
  const num = (v: string) => (v === "" || !Number.isFinite(Number(v)) ? undefined : Math.round(Number(v)));
  const expiry = thingExpiry(m);

  function save() {
    let meta = m;
    if (m.category === "PEOPLE") {
      const keyDates = [];
      for (const k of form.keyDates.filter((k) => k.label.trim() || k.dm.trim())) {
        const md = toMd(k.dm);
        if (!md || !k.label.trim()) return setError("Key dates need a name and a day as DD/MM, e.g. 12/02.");
        keyDates.push({ label: k.label.trim(), date: md });
      }
      meta = { ...m, person: m.person.trim() || form.title.trim(), keyDates };
    }
    const payload: NoteInputDraft = {
      title: meta.category === "PEOPLE" ? meta.person : form.title,
      body: form.body,
      tags: form.tags,
      pinned: form.pinned,
      dueAt: form.dueAt || null,
      remindAt: form.remindAt || null,
      meta,
    };
    start(async () => {
      setError(null);
      const res = note ? await updateNoteAction(note.id, payload) : await createNoteAction(payload);
      if (!res.ok) return setError(res.error);
      toast(note ? "Changes saved." : `Saved to ${PILLARS[res.data.category].label}.`);
      onSaved(res.data, !note);
    });
  }

  function archive() {
    if (!note) return;
    const archived = !note.archivedAt;
    start(async () => {
      const res = await setArchivedAction(note.id, archived);
      if (!res.ok) return toast(res.error, "error");
      toast(archived ? "Archived. You’ll find it in Archive." : "Restored.");
      onRemoved(note.id);
    });
  }

  function remove() {
    if (!note) return;
    start(async () => {
      const res = await deleteNoteAction(note.id);
      if (!res.ok) return setError(res.error);
      setConfirm(false);
      toast("Note deleted.");
      onRemoved(note.id);
    });
  }

  return (
    <form
      className="flex h-full flex-col gap-4.5 overflow-y-auto p-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex items-center justify-between">
        <span className="eyebrow">{note ? "Edit note" : `New · ${PILLARS[category].short}`}</span>
        <div className="flex gap-1.5">
          <button
            type="button"
            aria-label={form.pinned ? "Unpin" : "Pin"}
            aria-pressed={form.pinned}
            className="btn btn-outline btn-icon size-9 min-h-9 rounded-[10px]"
            onClick={() => set({ pinned: !form.pinned })}
          >
            <Pin size={15} aria-hidden="true" className={form.pinned ? "fill-accent text-accent" : "text-muted"} />
          </button>
          <button type="button" aria-label="Close" className="btn btn-outline btn-icon size-9 min-h-9 rounded-[10px]" onClick={onClose}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      {m.category === "PEOPLE" ? (
        <Labeled label="Name">{(id) => <input id={id} required value={m.person} onChange={(e) => setMeta({ person: e.target.value })} className={cn(inputCls, "text-lg font-semibold")} autoFocus={!note} />}</Labeled>
      ) : (
        <Labeled label={m.category === "DECISIONS" ? "Decision" : "Title"}>
          {(id) => <input id={id} required value={form.title} onChange={(e) => set({ title: e.target.value })} className={cn(inputCls, "text-lg font-semibold")} autoFocus={!note} />}
        </Labeled>
      )}

      {m.category === "THINGS" && (
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="Reference / model">{(id) => <input id={id} value={m.reference ?? ""} onChange={(e) => setMeta({ reference: e.target.value })} className={cn(inputCls, monoCls)} />}</Labeled>
          <Labeled label="Purchase date">{(id) => <input id={id} type="date" value={m.purchaseDate ?? ""} onChange={(e) => setMeta({ purchaseDate: e.target.value || undefined })} className={cn(inputCls, monoCls)} />}</Labeled>
          <Labeled label="Warranty / commitment (months)">
            {(id) => <input id={id} type="number" min={0} max={600} step={1} inputMode="numeric" value={m.warrantyMonths ?? ""} onChange={(e) => setMeta({ warrantyMonths: num(e.target.value) })} className={cn(inputCls, monoCls)} />}
          </Labeled>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted">Expires (auto)</span>
            <span className="flex min-h-11 items-center rounded-[10px] bg-decisions px-3 font-mono text-sm text-decisions-fg">{expiry ? formatDate(expiry) : "—"}</span>
          </div>
          <Labeled label="Notice period (days)">
            {(id) => <input id={id} type="number" min={0} max={365} step={1} inputMode="numeric" value={m.noticeDays ?? ""} onChange={(e) => setMeta({ noticeDays: num(e.target.value) })} className={cn(inputCls, monoCls)} />}
          </Labeled>
          {!expiry && <Labeled label="Due / next service">{(id) => <input id={id} type="date" value={form.dueAt} onChange={(e) => set({ dueAt: e.target.value })} className={cn(inputCls, monoCls)} />}</Labeled>}
        </div>
      )}

      {m.category === "HEALTH" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Labeled label="Area">
              {(id) => (
                <select id={id} value={m.area} onChange={(e) => setMeta({ area: e.target.value })} className={inputCls}>
                  {HEALTH_AREAS.map((a) => (
                    <option key={a} value={a}>
                      {AREA_LABEL[a]}
                    </option>
                  ))}
                </select>
              )}
            </Labeled>
            <Labeled label="Since">{(id) => <input id={id} type="date" value={m.since ?? ""} onChange={(e) => setMeta({ since: e.target.value || undefined })} className={cn(inputCls, monoCls)} />}</Labeled>
          </div>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-xs text-muted">Effectiveness</legend>
            <div className="grid grid-cols-3 gap-1.5">
              {EFFECTIVENESS.map((e) => (
                <label key={e} className={cn("flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border text-sm", m.effectiveness === e ? "border-ink font-semibold" : "border-line text-muted")}>
                  <input type="radio" name="effectiveness" className="sr-only" checked={m.effectiveness === e} onChange={() => setMeta({ effectiveness: e })} />
                  {EFFECT_LABEL[e]}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}

      {m.category === "DECISIONS" && (
        <>
          <Labeled label="Why I’m choosing this">{(id) => <textarea id={id} rows={3} value={m.context ?? ""} onChange={(e) => setMeta({ context: e.target.value })} className={cn(inputCls, "py-2.5")} />}</Labeled>
          {!m.rating && <Labeled label="Review on (default: in 6 months)">{(id) => <input id={id} type="date" value={form.dueAt} onChange={(e) => set({ dueAt: e.target.value })} className={cn(inputCls, monoCls)} />}</Labeled>}
          {note && (
            <fieldset className="flex flex-col gap-2 rounded-xl border border-line p-3">
              <legend className="px-1 text-xs text-muted">{m.reviewedAt ? `Reviewed on ${formatDate(m.reviewedAt)}` : "How did it go? (after the review)"}</legend>
              <div className="flex flex-wrap gap-1.5">
                {RATINGS.map((r) => (
                  <label key={r} className={cn("flex min-h-10 cursor-pointer items-center rounded-full border px-3 text-xs", m.rating === r ? "border-ink font-semibold" : "border-line text-muted")}>
                    <input type="radio" name="rating" className="sr-only" checked={m.rating === r} onChange={() => setMeta({ rating: r, reviewedAt: m.reviewedAt ?? new Date().toISOString().slice(0, 10) })} />
                    {RATING_LABEL[r]}
                  </label>
                ))}
              </div>
              <label htmlFor="outcome" className="sr-only">
                Outcome
              </label>
              <textarea id="outcome" rows={2} value={m.outcome ?? ""} onChange={(e) => setMeta({ outcome: e.target.value })} placeholder="What happened, what you learned…" className={cn(inputCls, "py-2.5")} />
            </fieldset>
          )}
        </>
      )}

      {m.category === "PEOPLE" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Labeled label="Relationship">{(id) => <input id={id} value={m.relationship ?? ""} onChange={(e) => setMeta({ relationship: e.target.value })} className={inputCls} />}</Labeled>
            <Labeled label="Sizes">{(id) => <input id={id} value={m.sizes ?? ""} onChange={(e) => setMeta({ sizes: e.target.value })} className={cn(inputCls, monoCls)} />}</Labeled>
          </div>
          <Labeled label="Allergies">{(id) => <input id={id} value={m.allergies ?? ""} onChange={(e) => setMeta({ allergies: e.target.value })} className={inputCls} />}</Labeled>
          <Labeled label="Gift ideas">{(id) => <input id={id} value={m.giftIdeas ?? ""} onChange={(e) => setMeta({ giftIdeas: e.target.value })} className={inputCls} />}</Labeled>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-xs text-muted">Key dates (every year)</legend>
            {form.keyDates.map((k, i) => (
              <div key={i} className="flex gap-2">
                <label className="sr-only" htmlFor={`kd-label-${i}`}>
                  Occasion
                </label>
                <input id={`kd-label-${i}`} value={k.label} placeholder="Birthday" onChange={(e) => set({ keyDates: form.keyDates.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} className={cn(inputCls, "flex-1")} />
                <label className="sr-only" htmlFor={`kd-date-${i}`}>
                  Day and month (DD/MM)
                </label>
                <input id={`kd-date-${i}`} value={k.dm} placeholder="DD/MM" inputMode="numeric" onChange={(e) => set({ keyDates: form.keyDates.map((x, j) => (j === i ? { ...x, dm: e.target.value } : x)) })} className={cn(inputCls, monoCls, "w-24")} />
                <button type="button" aria-label="Remove date" className="btn btn-ghost btn-icon" onClick={() => set({ keyDates: form.keyDates.filter((_, j) => j !== i) })}>
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            ))}
            <button type="button" className="btn btn-ghost self-start px-2 text-[13px]" onClick={() => set({ keyDates: [...form.keyDates, { label: "Birthday", dm: "" }] })}>
              <Plus size={14} aria-hidden="true" /> Add a date
            </button>
          </fieldset>
        </>
      )}

      <Labeled label="Notes">{(id) => <textarea id={id} rows={3} value={form.body} onChange={(e) => set({ body: e.target.value })} className={cn(inputCls, "resize-y py-2.5 leading-normal")} />}</Labeled>
      <TagInput tags={form.tags} onChange={(tags) => set({ tags })} />

      {m.category !== "DECISIONS" && (
        <Labeled label={`Remind me on (empty: ${leadDays} days before the date)`}>
          {(id) => <input id={id} type="date" value={form.remindAt} onChange={(e) => set({ remindAt: e.target.value })} className={cn(inputCls, monoCls)} />}
        </Labeled>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-today px-3 py-2 text-sm text-today-fg">
          {error}
        </p>
      )}

      <div className="mt-auto flex flex-wrap gap-2 pt-2">
        <button type="submit" disabled={pending} className="btn btn-ink flex-1">
          {pending ? "Saving…" : note ? "Save changes" : "Save note"}
        </button>
        {note && (
          <>
            <button type="button" disabled={pending} className="btn btn-outline" onClick={archive}>
              {note.archivedAt ? "Restore" : "Archive"}
            </button>
            <button type="button" disabled={pending} className="btn btn-danger" onClick={() => setConfirm(true)}>
              Delete…
            </button>
          </>
        )}
      </div>

      <ConfirmDialog open={confirm} title="Delete this note?" confirmLabel="Delete for good" danger pending={pending} onConfirm={remove} onClose={() => setConfirm(false)}>
        <p>“{note?.title}” and its reminders will be removed permanently. This can’t be undone — archive it instead if you might need it again.</p>
      </ConfirmDialog>
    </form>
  );
}

/** Right-side drawer to view and edit a note without leaving the page. Esc closes it (native <dialog>). */
export function NoteDrawer({
  state,
  leadDays,
  onClose,
  onSaved,
  onRemoved,
}: {
  state: DrawerState;
  leadDays: number;
  onClose: () => void;
  onSaved: (n: NoteView, isNew: boolean) => void;
  onRemoved: (id: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (state && !d.open) d.showModal();
    if (!state && d.open) d.close();
  }, [state]);

  return (
    <dialog ref={ref} className="drawer" aria-label={state?.note ? `Edit ${state.note.title}` : "New note"} onClose={onClose}>
      {state && (
        <DrawerForm
          key={state.note?.id ?? `new-${state.category}`}
          note={state.note}
          category={state.category}
          leadDays={leadDays}
          onClose={onClose}
          onSaved={onSaved}
          onRemoved={onRemoved}
        />
      )}
    </dialog>
  );
}
