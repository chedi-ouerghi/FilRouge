"use client";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { CategoryBadge } from "@/components/Badge";
import { useDebounced } from "@/components/useDebounced";
import { cn } from "@/lib/cn";
import { parseCapture, summarize } from "@/lib/parser";

const EXAMPLES = [
  { label: "Boiler service", text: "Boiler serviced 27/11, filter ref X42, remind me in 1 year" },
  { label: "Mum’s allergy", text: "Mum is allergic to nuts, loves jasmine tea" },
  { label: "Sleep routine", text: "Magnesium before bed helps me sleep — works" },
  { label: "Big decision", text: "Chose the fixed-rate mortgage because rates are rising, review in 6 months" },
];

/** The landing page's live demo: the real parser, running in the browser, nothing sent anywhere. */
export function DemoCapture() {
  const [text, setText] = useState(EXAMPLES[0]!.text);
  const debounced = useDebounced(text, 120);
  const result = useMemo(() => parseCapture(debounced), [debounced]);
  const chips = summarize(result);

  return (
    <div className="flex w-full flex-col items-center gap-4">
      <div className="mt-5 w-full max-w-[760px] overflow-hidden rounded-[20px] border border-line bg-card text-left shadow-[0_24px_60px_-30px_rgb(11_15_23/0.28)]">
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <Plus size={20} className="shrink-0 text-accent" aria-hidden="true" />
          <label htmlFor="demo-capture" className="sr-only">
            Try a note
          </label>
          <input
            id="demo-capture"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-[17px] text-ink outline-none"
            autoComplete="off"
          />
          <span className="hidden rounded-md border border-line px-1.5 py-0.5 font-mono text-[11px] text-muted sm:inline">⏎ Save</span>
        </div>
        <div className="flex min-h-[60px] flex-wrap items-center gap-2.5 bg-bg/60 px-5 py-4" aria-live="polite">
          <span className="font-mono text-[11px] tracking-[0.08em] text-muted uppercase">Detected</span>
          {text.trim() ? (
            <>
              <CategoryBadge category={result.category} className="px-3 py-1.5 text-[13px]" />
              {chips.map((c) => (
                <span key={c.label} className="rounded-full border border-line bg-card px-3 py-1.5 text-[13px]">
                  <span className="text-muted">{c.label}</span> <span className="font-mono font-medium">{c.value}</span>
                </span>
              ))}
            </>
          ) : (
            <span className="text-[13px] text-muted">Type a sentence about something that matters.</span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <span className="px-1 py-2 text-[13px] text-muted">Try:</span>
        {EXAMPLES.map((e) => {
          const on = e.text === text;
          return (
            <button
              key={e.label}
              type="button"
              aria-pressed={on}
              onClick={() => setText(e.text)}
              className={cn(
                "min-h-11 cursor-pointer rounded-full border px-3.5 text-[13px] font-medium transition-colors",
                on ? "border-ink bg-ink text-bg" : "border-line bg-card text-ink hover:bg-subtle",
              )}
            >
              {e.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
