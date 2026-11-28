"use client";
import { Pin, Plus, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { setPinnedAction } from "@/actions/notes";
import { CategoryBadge, Pill } from "@/components/Badge";
import { NoteDrawer, type DrawerState } from "@/components/NoteDrawer";
import { useToast } from "@/components/Toast";
import { PILLAR_LIST, PILLARS, type CategoryKey } from "@/lib/categories";
import { cn } from "@/lib/cn";
import { matchesQuery, noteBadge, noteDataLines, noteSummary, PILLAR_FILTERS, thingState, type NoteView } from "@/lib/note-view";

const BAR: Record<string, string> = { UNDER_WARRANTY: "bg-ok-bar", EXPIRING_SOON: "bg-soon-bar", EXPIRED: "bg-gone-bar" };

function NoteCard({ note, now, selected, showCategory, onOpen, onPin }: { note: NoteView; now: Date; selected: boolean; showCategory: boolean; onOpen: () => void; onPin: () => void }) {
  const badge = noteBadge(note, now);
  const st = thingState(note, now);
  const lines = noteDataLines(note, now);
  const summary = note.category === "THINGS" ? "" : noteSummary(note);
  return (
    <article className={cn("relative flex flex-col gap-3 rounded-2xl border bg-card p-4.5 transition-colors hover:border-muted/60", selected ? "border-accent" : "border-line")}>
      <div className="flex min-h-9 items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {showCategory && <CategoryBadge category={note.category} />}
          {badge && (
            <Pill tone={badge.tone} dot={note.category === "THINGS"}>
              {badge.label}
            </Pill>
          )}
        </div>
        <button
          type="button"
          aria-label={note.pinned ? `Unpin ${note.title}` : `Pin ${note.title}`}
          aria-pressed={note.pinned}
          onClick={onPin}
          className="relative z-10 grid size-9 cursor-pointer place-items-center rounded-lg hover:bg-subtle"
        >
          <Pin size={15} aria-hidden="true" className={note.pinned ? "fill-accent text-accent" : "text-muted"} />
        </button>
      </div>
      <h3 className="text-base font-semibold tracking-[-0.01em]">
        <button
          type="button"
          onClick={onOpen}
          className="cursor-pointer text-left after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-accent"
        >
          {note.title}
        </button>
      </h3>
      {lines.length > 0 && (
        <div className="flex flex-col gap-1 font-mono text-xs text-muted">
          {lines.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
      )}
      {summary && <p className="line-clamp-2 text-[13px] leading-normal text-muted">{summary}</p>}
      {st && (
        <div className="h-1 overflow-hidden rounded-sm bg-line" role="img" aria-label={`${st.pct}% of the warranty elapsed`}>
          <div className={cn("h-1", BAR[st.status])} style={{ width: `${st.pct}%` }} />
        </div>
      )}
    </article>
  );
}

export function PillarBoard({
  mode,
  category,
  title,
  notes,
  openId,
  leadDays,
  initialQuery = "",
}: {
  mode: "pillar" | "archive" | "search";
  category: CategoryKey | null;
  title: string;
  notes: NoteView[];
  openId?: string;
  leadDays: number;
  initialQuery?: string;
}) {
  const [items, setItems] = useState(notes);
  useEffect(() => setItems(notes), [notes]);
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState("all");
  const [drawer, setDrawer] = useState<DrawerState>(() => {
    const n = openId ? notes.find((x) => x.id === openId) : undefined;
    return n ? { note: n, category: n.category } : null;
  });
  const [, start] = useTransition();
  const toast = useToast();
  const path = usePathname();
  const now = useMemo(() => new Date(), []);
  const filters = mode === "pillar" && category ? PILLAR_FILTERS[category] : PILLAR_FILTERS.ALL;
  const liveFilter = mode !== "search";

  const visible = items.filter((n) => (!liveFilter || matchesQuery(n, query)) && (filter === "all" || filters.find((f) => f.id === filter)?.test(n, now)));

  function togglePin(n: NoteView) {
    const next = !n.pinned;
    setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, pinned: next } : x)));
    start(async () => {
      const res = await setPinnedAction(n.id, next);
      if (!res.ok) {
        setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, pinned: !next } : x)));
        toast(res.error, "error");
      }
    });
  }

  function closeDrawer() {
    setDrawer(null);
    if (window.location.search.includes("note=")) window.history.replaceState(null, "", path);
  }

  return (
    <main className="mx-auto flex max-w-[1280px] flex-col gap-5 px-5 py-2 md:px-[clamp(16px,3vw,36px)] md:py-7">
      {mode === "pillar" && (
        <nav aria-label="Pillars" className="-mx-5 flex gap-1.5 overflow-x-auto px-5 md:hidden">
          {PILLAR_LIST.map((p) => (
            <Link
              key={p.key}
              href={`/app/${p.slug}`}
              aria-current={p.key === category ? "page" : undefined}
              className={cn("min-h-10 shrink-0 rounded-full border px-3.5 py-2 text-[13px]", p.key === category ? "border-ink bg-ink font-semibold text-bg" : "border-line bg-card")}
            >
              {p.short}
            </Link>
          ))}
        </nav>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {category && mode === "pillar" ? <CategoryBadge category={category} /> : <span className="eyebrow">{mode === "archive" ? "Archive" : "Search"}</span>}
          <h1 className="mt-2.5 text-[28px] font-semibold tracking-[-0.035em] md:text-[32px]">{title}</h1>
        </div>
        {mode === "pillar" && category && (
          <button type="button" className="btn btn-accent min-h-[42px]" onClick={() => setDrawer({ note: null, category })}>
            <Plus size={16} aria-hidden="true" /> {PILLARS[category].newLabel}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <form role="search" action={mode === "search" ? "/app/search" : undefined} onSubmit={(e) => liveFilter && e.preventDefault()} className="flex min-h-[42px] flex-[1_1_280px] items-center gap-2.5 rounded-xl border border-line bg-card px-3.5 focus-within:border-accent">
          <Search size={16} className="shrink-0 text-muted" aria-hidden="true" />
          <label htmlFor="search-input" className="sr-only">
            Search notes
          </label>
          <input
            id="search-input"
            name="q"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={mode === "search" ? "Search every note… then press Enter" : "Search title, reference, tags…"}
            className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
          />
          <kbd className="hidden rounded border border-line px-1.5 font-mono text-[11px] text-muted sm:inline">/</kbd>
        </form>
        <div role="group" aria-label="Filter" className="flex flex-wrap gap-1.5">
          {[{ id: "all", label: "All" }, ...filters].map((f) => {
            const count = f.id === "soon" || f.id === "review" || f.id === "upcoming" ? items.filter((n) => filters.find((x) => x.id === f.id)?.test(n, now)).length : null;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={cn("min-h-[42px] cursor-pointer rounded-xl border px-3.5 text-[13px]", filter === f.id ? "border-ink bg-ink font-semibold text-bg" : "border-line text-muted hover:text-ink")}
              >
                {f.label}
                {count ? ` · ${count}` : ""}
              </button>
            );
          })}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
          {items.length === 0 ? (
            mode === "archive" ? (
              <>
                <h2 className="text-lg font-semibold">Nothing archived</h2>
                <p className="max-w-sm text-sm text-muted">Archive notes you no longer need on your Radar. They stay searchable here, and you can restore them anytime.</p>
              </>
            ) : mode === "search" ? (
              <>
                <h2 className="text-lg font-semibold">{initialQuery ? `Nothing matches “${initialQuery}”` : "Search your whole vault"}</h2>
                <p className="max-w-sm text-sm text-muted">Titles, notes, references and tags — everything is searched, in every pillar.</p>
              </>
            ) : (
              <>
                <h2 className="text-lg font-semibold">No {category ? PILLARS[category].label.toLowerCase() : "notes"} yet</h2>
                <p className="max-w-sm text-sm text-muted">Write one sentence on your Radar, or add the details here yourself.</p>
                {category && (
                  <button type="button" className="btn btn-ink" onClick={() => setDrawer({ note: null, category })}>
                    {PILLARS[category].newLabel}
                  </button>
                )}
              </>
            )
          ) : (
            <>
              <h2 className="text-lg font-semibold">Nothing matches</h2>
              <p className="text-sm text-muted">Try another word, or clear the filter.</p>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
              >
                Clear search and filters
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3.5">
          {visible.map((n) => (
            <NoteCard
              key={n.id}
              note={n}
              now={now}
              selected={drawer?.note?.id === n.id}
              showCategory={mode !== "pillar"}
              onOpen={() => setDrawer({ note: n, category: n.category })}
              onPin={() => togglePin(n)}
            />
          ))}
        </div>
      )}

      <NoteDrawer
        state={drawer}
        leadDays={leadDays}
        onClose={closeDrawer}
        onSaved={(saved, isNew) => {
          setItems((xs) => (isNew ? (saved.category === category || mode !== "pillar" ? [saved, ...xs] : xs) : xs.map((x) => (x.id === saved.id ? saved : x))));
          setDrawer({ note: saved, category: saved.category });
        }}
        onRemoved={(id) => {
          setItems((xs) => xs.filter((x) => x.id !== id));
          closeDrawer();
        }}
      />
    </main>
  );
}
