import { describe, expect, it } from "vitest";
import { formatHandoverText } from "@/lib/handover";
import { matchesQuery, noteBadge, reminderSentence, thingState, type NoteView } from "@/lib/note-view";
import { passwordStrength } from "@/lib/password-strength";
import { radarKind, radarRows, radarStats } from "@/lib/radar";
import { exportFile, noteInput } from "@/lib/schemas";

const now = new Date("2026-11-27T10:00:00Z");

function note(partial: Partial<NoteView> & Pick<NoteView, "meta">): NoteView {
  return {
    id: Math.random().toString(36).slice(2),
    category: partial.meta.category,
    title: "Untitled",
    body: "",
    tags: [],
    pinned: false,
    archivedAt: null,
    dueAt: null,
    remindAt: null,
    isDemo: false,
    createdAt: "2026-05-27T09:00:00.000Z",
    updatedAt: "2026-05-27T09:00:00.000Z",
    ...partial,
  };
}

const dishwasher = note({ title: "Dishwasher Bosch SMS4", dueAt: "2026-12-15", meta: { category: "THINGS", reference: "SMS4HVI33E", purchaseDate: "2024-12-15", warrantyMonths: 24 } });
const boiler = note({ title: "Boiler annual service", dueAt: "2026-11-27", body: "Refill below 1 bar.", meta: { category: "THINGS", reference: "Filter X42" } });
const decision = note({ title: "Switched to a 4-day work week", dueAt: "2026-11-25", meta: { category: "DECISIONS", context: "More time for my side project." } });
const mum = note({ title: "Mum", dueAt: "2027-02-12", body: "Visits on Sundays.", meta: { category: "PEOPLE", person: "Mum", allergies: "nuts", giftIdeas: "jasmine tea", keyDates: [{ label: "Birthday", date: "02-12" }] } });

describe("status badges", () => {
  it("computes warranty status and progress", () => {
    expect(thingState(dishwasher, now)).toMatchObject({ status: "EXPIRING_SOON" });
    expect(thingState(dishwasher, now)!.pct).toBeGreaterThan(95);
    expect(noteBadge(dishwasher, now)).toEqual({ label: "Expiring soon", tone: "soon" });
    expect(noteBadge(boiler, now)).toEqual({ label: "Due today", tone: "today" });
    expect(noteBadge(decision, now)).toEqual({ label: "Review ready", tone: "today" });
    expect(noteBadge(mum, now)).toEqual({ label: "Birthday · 12/02", tone: "neutral" });
  });

  it("writes calm reminder sentences", () => {
    expect(reminderSentence("Boiler annual service", boiler.meta, new Date("2026-12-09"), now)).toBe("Your boiler annual service is due in 12 days.");
    expect(reminderSentence("MacBook Air M3", { category: "THINGS", purchaseDate: "2025-04-02", warrantyMonths: 24 }, new Date("2027-04-02"), now)).toContain("Your MacBook Air M3 warranty ends");
    expect(reminderSentence("Mum", mum.meta, null, now)).toBe("Mum’s birthday is in 77 days.");
  });
});

describe("radar", () => {
  it("classifies due items and ready reviews", () => {
    expect(radarKind(dishwasher, now)).toBe("due");
    expect(radarKind(decision, now)).toBe("review");
    expect(radarKind(mum, now)).toBeNull();
    expect(radarKind({ category: "THINGS", dueAt: "2026-11-01" }, now)).toBeNull();
    expect(radarStats([dishwasher, boiler, decision, mum], now)).toMatchObject({ active: 4, due: 2, reviews: 1, needYou: 3 });
  });

  it("orders rows: reviews first, then soonest", () => {
    const rows = radarRows([dishwasher, boiler, decision], now);
    expect(rows.map((r) => r.title)).toEqual(["Review: Switched to a 4-day work week", "Boiler annual service", "Dishwasher Bosch SMS4"]);
    expect(rows[1]!.badge).toEqual({ label: "today", tone: "today" });
    expect(rows[2]!.badge.label).toBe("in 18 days");
  });
});

describe("search", () => {
  it("matches title, body, tags and meta", () => {
    expect(matchesQuery(boiler, "x42")).toBe(true);
    expect(matchesQuery(boiler, "refill bar")).toBe(true);
    expect(matchesQuery(mum, "jasmine")).toBe(true);
    expect(matchesQuery(mum, "boiler")).toBe(false);
  });
});

describe("handover text", () => {
  it("formats a plain, readable sheet", () => {
    const text = formatHandoverText([boiler, mum], { title: "The apartment, explained", recipient: "For Sarah", date: now });
    expect(text).toBe(
      [
        "The apartment, explained",
        "For Sarah",
        "27/11/2026",
        "",
        "THINGS & CONTRACTS",
        "- Boiler annual service — Refill below 1 bar. [Filter X42]",
        "",
        "PEOPLE",
        "- Mum — Allergic to nuts. Visits on Sundays. Gift ideas: jasmine tea. [Birthday 12/02]",
        "",
        "Generated with FilRouge · 2 notes",
      ].join("\n"),
    );
  });
});

describe("validation", () => {
  const valid = {
    app: "filrouge",
    version: 1,
    exportedAt: "2026-11-27T10:00:00.000Z",
    notes: [
      { category: "THINGS", title: "Boiler", body: "", tags: [], pinned: false, archivedAt: null, dueAt: null, remindAt: null, createdAt: "2026-11-27T10:00:00.000Z", meta: { category: "THINGS" } },
    ],
  };

  it("accepts a version 1 export", () => {
    expect(exportFile.safeParse(valid).success).toBe(true);
  });

  it("rejects unknown keys, other versions and mismatched categories", () => {
    expect(exportFile.safeParse({ ...valid, extra: true }).success).toBe(false);
    expect(exportFile.safeParse({ ...valid, version: 2 }).success).toBe(false);
    expect(exportFile.safeParse({ ...valid, notes: [{ ...valid.notes[0], userId: "someone-else" }] }).success).toBe(false);
    expect(exportFile.safeParse({ ...valid, notes: [{ ...valid.notes[0], category: "PEOPLE" }] }).success).toBe(false);
  });

  it("rejects mass-assignment attempts on note input", () => {
    expect(noteInput.safeParse({ title: "x", meta: { category: "THINGS" }, userId: "other" }).success).toBe(false);
    expect(noteInput.safeParse({ title: "x", meta: { category: "THINGS", isDemo: true } }).success).toBe(false);
  });

  it("rates password strength", () => {
    expect(passwordStrength("short").score).toBe(1);
    expect(passwordStrength("correct-horse-battery").label).toMatch(/^Strong/);
  });
});
