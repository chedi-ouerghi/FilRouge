import { describe, expect, it } from "vitest";
import { addMonths, daysUntil, formatDate, formatDayMonth, formatLong, isoDate, nextYearly, parseIsoDate, relativeDays } from "@/lib/dates";
import { deriveSchedule, isValidTimeZone, reminderFireAt, thingExpiry, todayIn } from "@/lib/schedule";

const now = new Date("2026-11-27T22:30:00Z");

describe("date maths", () => {
  it("adds months and clamps to the end of the month", () => {
    expect(isoDate(addMonths("2026-01-31", 1))).toBe("2026-02-28");
    expect(isoDate(addMonths("2024-01-31", 1))).toBe("2024-02-29");
    expect(isoDate(addMonths("2024-12-15", 24))).toBe("2026-12-15");
    expect(isoDate(addMonths("2026-03-31", -1))).toBe("2026-02-28");
  });

  it("counts whole days regardless of the time of day", () => {
    expect(daysUntil("2026-11-27", now)).toBe(0);
    expect(daysUntil("2026-12-15", now)).toBe(18);
    expect(daysUntil("2026-11-20", now)).toBe(-7);
  });

  it("finds the next yearly occurrence", () => {
    expect(isoDate(nextYearly("02-12", now))).toBe("2027-02-12");
    expect(isoDate(nextYearly("11-27", now))).toBe("2026-11-27");
    expect(isoDate(nextYearly("02-29", now))).toBe("2027-02-28");
    expect(isoDate(nextYearly("02-29", "2027-03-01"))).toBe("2028-02-29");
  });

  it("formats exact data", () => {
    expect(formatDate("2026-11-27")).toBe("27/11/2026");
    expect(formatDayMonth("02-12")).toBe("12/02");
    expect(formatLong("2027-11-27")).toBe("27 Nov 2027");
    expect(relativeDays(12)).toBe("in 12 days");
    expect(relativeDays(0)).toBe("today");
  });

  it("validates ISO dates strictly", () => {
    expect(parseIsoDate("2026-02-30")).toBeNull();
    expect(parseIsoDate("27/11/2026")).toBeNull();
    expect(parseIsoDate("2026-11-27")?.toISOString()).toBe("2026-11-27T00:00:00.000Z");
  });
});

describe("deriveSchedule", () => {
  it("computes the warranty expiry and reminds 30 days before", () => {
    const meta = { category: "THINGS" as const, purchaseDate: "2025-04-02", warrantyMonths: 24 };
    expect(isoDate(thingExpiry(meta)!)).toBe("2027-04-02");
    const s = deriveSchedule({ meta }, now, 30);
    expect(isoDate(s.dueAt!)).toBe("2027-04-02");
    expect(isoDate(s.remindAt!)).toBe("2027-03-03");
  });

  it("uses the notice period as the due date for contracts", () => {
    const s = deriveSchedule({ meta: { category: "THINGS", purchaseDate: "2026-01-01", warrantyMonths: 12, noticeDays: 30 } }, now, 14);
    expect(isoDate(s.dueAt!)).toBe("2026-12-02");
    expect(isoDate(s.remindAt!)).toBe("2026-11-27"); // clamped to today
  });

  it("defaults a decision review to 6 months and clears it once reviewed", () => {
    expect(isoDate(deriveSchedule({ meta: { category: "DECISIONS" } }, now, 30).dueAt!)).toBe("2027-05-27");
    expect(deriveSchedule({ meta: { category: "DECISIONS", rating: "GOOD" }, dueAt: "2026-11-01" }, now, 30)).toEqual({ dueAt: null, remindAt: null });
  });

  it("schedules the nearest yearly key date for people", () => {
    const s = deriveSchedule(
      { meta: { category: "PEOPLE", person: "Mum", keyDates: [{ label: "Birthday", date: "02-12" }, { label: "Anniversary", date: "12-24" }] } },
      now,
      30,
    );
    expect(isoDate(s.dueAt!)).toBe("2026-12-24");
    expect(isoDate(s.remindAt!)).toBe("2026-11-27");
  });

  it("keeps an explicit reminder date and never reminds about the past", () => {
    const meta = { category: "HEALTH" as const, area: "other" as const };
    expect(isoDate(deriveSchedule({ meta, dueAt: "2027-01-10", remindAt: "2027-01-01" }, now, 30).remindAt!)).toBe("2027-01-01");
    expect(deriveSchedule({ meta, dueAt: "2026-10-01" }, now, 30).remindAt).toBeNull();
  });

  it("fires reminders at 08:00 UTC on the reminder day", () => {
    expect(reminderFireAt(new Date("2026-12-01T00:00:00Z"), "UTC").toISOString()).toBe("2026-12-01T08:00:00.000Z");
  });
});

describe("organization time zones (R5)", () => {
  it("fires at 08:00 local time in the organization's zone, stored in UTC", () => {
    // Tunis is UTC+1 all year (no daylight saving).
    expect(reminderFireAt(new Date("2026-12-01T00:00:00Z"), "Africa/Tunis").toISOString()).toBe("2026-12-01T07:00:00.000Z");
    expect(reminderFireAt(new Date("2026-07-01T00:00:00Z"), "Africa/Tunis").toISOString()).toBe("2026-07-01T07:00:00.000Z");
  });

  it("follows daylight saving where the zone has it", () => {
    expect(reminderFireAt(new Date("2026-01-15T00:00:00Z"), "Europe/Paris").toISOString()).toBe("2026-01-15T07:00:00.000Z");
    expect(reminderFireAt(new Date("2026-07-15T00:00:00Z"), "Europe/Paris").toISOString()).toBe("2026-07-15T06:00:00.000Z");
    // The day the clocks go forward (29 March 2026) is still 08:00 local.
    expect(reminderFireAt(new Date("2026-03-29T00:00:00Z"), "Europe/Paris").toISOString()).toBe("2026-03-29T06:00:00.000Z");
  });

  it("knows which calendar day it is in a zone", () => {
    const lateEvening = new Date("2026-12-31T23:30:00Z");
    expect(isoDate(todayIn("Africa/Tunis", lateEvening))).toBe("2027-01-01");
    expect(isoDate(todayIn("UTC", lateEvening))).toBe("2026-12-31");
    expect(isoDate(todayIn("America/New_York", lateEvening))).toBe("2026-12-31");
  });

  it("rejects unknown zones", () => {
    expect(isValidTimeZone("Africa/Tunis")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
  });
});
