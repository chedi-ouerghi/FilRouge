export const CATEGORIES = ["THINGS", "HEALTH", "DECISIONS", "PEOPLE"] as const;
export type CategoryKey = (typeof CATEGORIES)[number];

export type Pillar = {
  key: CategoryKey;
  slug: "things" | "health" | "decisions" | "people";
  label: string;
  short: string;
  newLabel: string;
};

export const PILLARS: Record<CategoryKey, Pillar> = {
  THINGS: { key: "THINGS", slug: "things", label: "Things & Contracts", short: "Things", newLabel: "New thing" },
  HEALTH: { key: "HEALTH", slug: "health", label: "Health & Energy", short: "Health", newLabel: "New note" },
  DECISIONS: { key: "DECISIONS", slug: "decisions", label: "Decisions & Lessons", short: "Decisions", newLabel: "New decision" },
  PEOPLE: { key: "PEOPLE", slug: "people", label: "People", short: "People", newLabel: "New person" },
};

export const PILLAR_LIST = CATEGORIES.map((k) => PILLARS[k]);

export function categoryFromSlug(slug: string): CategoryKey | null {
  return PILLAR_LIST.find((p) => p.slug === slug)?.key ?? null;
}

export const isCategory = (v: unknown): v is CategoryKey => CATEGORIES.includes(v as CategoryKey);
