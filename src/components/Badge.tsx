import type { ReactNode } from "react";
import { PILLARS, type CategoryKey } from "@/lib/categories";
import { cn } from "@/lib/cn";
import { CATEGORY_TONE, type Tone } from "@/lib/note-view";

const TONE: Record<Tone, string> = {
  ok: "bg-ok text-ok-fg",
  soon: "bg-soon text-soon-fg",
  gone: "bg-gone text-gone-fg",
  today: "bg-today text-today-fg",
  neutral: "border border-line text-ink",
  things: "bg-things text-things-fg",
  health: "bg-health text-health-fg",
  decisions: "bg-decisions text-decisions-fg",
  people: "bg-people text-people-fg",
};

export const DOT: Record<CategoryKey, string> = {
  THINGS: "bg-things-dot",
  HEALTH: "bg-health-dot",
  DECISIONS: "bg-decisions-dot",
  PEOPLE: "bg-people-dot",
};

export const CATEGORY_TEXT: Record<CategoryKey, string> = {
  THINGS: "text-things-fg",
  HEALTH: "text-health-fg",
  DECISIONS: "text-decisions-fg",
  PEOPLE: "text-people-fg",
};

export function Pill({
  tone,
  dot,
  mono,
  className,
  children,
}: {
  tone: Tone;
  dot?: boolean;
  mono?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium",
        TONE[tone],
        mono && "font-mono",
        className,
      )}
    >
      {dot && <span aria-hidden="true">●</span>}
      {children}
    </span>
  );
}

export function CategoryBadge({ category, className }: { category: CategoryKey; className?: string }) {
  return (
    <Pill tone={CATEGORY_TONE[category]} className={cn("font-semibold", className)}>
      {PILLARS[category].label}
    </Pill>
  );
}
