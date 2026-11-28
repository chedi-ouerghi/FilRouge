"use client";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { reviewDecisionAction } from "@/actions/notes";
import { DOT, Pill } from "@/components/Badge";
import { useToast } from "@/components/Toast";
import { PILLARS } from "@/lib/categories";
import { cn } from "@/lib/cn";
import { formatWeekday } from "@/lib/dates";
import type { RadarRow } from "@/lib/radar";
import { RATINGS, type Rating } from "@/lib/schemas";
import { RATING_LABEL } from "@/lib/note-view";

/** Local-time greeting (the server doesn't know the user's timezone). */
export function Greeting({ name }: { name: string }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);
  const h = now?.getHours() ?? 12;
  const part = h < 5 || h >= 18 ? "evening" : h < 12 ? "morning" : "afternoon";
  return (
    <div>
      <div className="min-h-4 font-mono text-xs text-muted">{now ? formatWeekday(now) : ""}</div>
      <h1 className="mt-1 text-[34px] font-semibold tracking-[-0.035em]">
        {now ? `Good ${part}, ${name}.` : `Hello, ${name}.`}
      </h1>
    </div>
  );
}

const TABS = [
  { id: "all", label: "All" },
  { id: "due", label: "Due soon" },
  { id: "review", label: "Reviews" },
] as const;

export function RadarList({ rows }: { rows: RadarRow[] }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("all");
  const shown = tab === "all" ? rows : rows.filter((r) => r.kind === tab);
  return (
    <section aria-labelledby="radar-title" className="min-w-0 flex-[2_1_460px] overflow-hidden rounded-[18px] border border-line bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4.5 py-4">
        <h2 id="radar-title" className="text-[17px] font-semibold">
          On your radar
        </h2>
        <div role="tablist" aria-label="Filter the radar" className="flex gap-1 rounded-[10px] bg-subtle p-[3px]">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "min-h-[30px] cursor-pointer rounded-lg px-3 text-xs",
                tab === t.id ? "bg-card font-semibold text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]" : "font-medium text-muted hover:text-ink",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="px-4.5 py-10 text-center text-sm text-muted">Nothing here. Enjoy the quiet.</p>
      ) : (
        <ul>
          {shown.map((r) => (
            <li key={r.id} className="border-b border-line-soft last:border-b-0">
              <Link href={`/app/${PILLARS[r.category].slug}?note=${r.id}`} className="flex items-center gap-3.5 px-4.5 py-3.5 hover:bg-subtle/60">
                <span aria-hidden="true" className={cn("w-1 self-stretch rounded-sm", DOT[r.category])} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[15px] font-semibold">{r.title}</span>
                  <span className="truncate font-mono text-xs text-muted">{r.meta}</span>
                </span>
                <Pill tone={r.badge.tone}>{r.badge.label}</Pill>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ReviewCard({ id, title, context }: { id: string; title: string; context?: string }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState<Rating | null>(null);
  const toast = useToast();
  return (
    <section aria-label="Review ready" className="flex flex-col gap-3 rounded-[18px] bg-[#0B0F17] p-5 text-[#F9FAFB] dark:border dark:border-line">
      <span className="font-mono text-[11px] tracking-[0.08em] text-[#E5684C] uppercase">Review ready</span>
      <h2 className="text-lg font-semibold tracking-[-0.02em]">{title}</h2>
      <p className="text-[13px] leading-relaxed text-[#D1D5DB]">
        {context ? <>Why: “{context}” </> : null}It’s time to look back — how did it go?
      </p>
      {done ? (
        <p role="status" className="text-[13px] text-[#86E0B0]">
          Saved as “{RATING_LABEL[done]}”.
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {RATINGS.map((r) => (
            <button
              key={r}
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await reviewDecisionAction(id, r);
                  if (res.ok) setDone(r);
                  else toast(res.error, "error");
                })
              }
              className="min-h-11 cursor-pointer rounded-full border border-[#374151] px-3.5 text-xs text-[#F9FAFB] hover:border-[#E5684C] disabled:opacity-50"
            >
              {RATING_LABEL[r]}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function FocusCaptureButton() {
  return (
    <button type="button" className="btn btn-ink" onClick={() => document.getElementById("capture-input")?.focus()}>
      Write my first note
    </button>
  );
}
