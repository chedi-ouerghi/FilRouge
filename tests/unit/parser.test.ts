import { describe, expect, it } from "vitest";
import { buildNoteInput, fieldsFor, parseCapture } from "@/lib/parser";
import { noteInput } from "@/lib/schemas";

const now = new Date("2026-11-27T10:00:00Z");
const parse = (text: string, extra: Parameters<typeof parseCapture>[1] = {}) => parseCapture(text, { now, leadDays: 30, ...extra });

describe("parseCapture — the mockup examples", () => {
  it("boiler service: Things, ref, remind in 1 year", () => {
    const r = parse("Boiler serviced 27/11, filter ref X42, remind me in 1 year");
    expect(r.category).toBe("THINGS");
    expect(r.fields.reference).toBe("X42");
    expect(r.dueAt).toBe("2027-11-27");
    expect(r.remindAt).toBe("2027-11-27");
    expect(r.title).toBe("Boiler serviced 27/11");
  });

  it("mum's allergy: People, person, allergy and gift idea", () => {
    const r = parse("Mum is allergic to nuts, loves jasmine tea");
    expect(r.category).toBe("PEOPLE");
    expect(r.fields).toMatchObject({ person: "Mum", allergies: "nuts", giftIdeas: "jasmine tea" });
    expect(r.tags).toEqual(expect.arrayContaining(["allergy", "gift-idea"]));
    expect(r.title).toBe("Mum");
  });

  it("sleep routine: Health, works, sleep", () => {
    const r = parse("Magnesium before bed helps me sleep — works");
    expect(r.category).toBe("HEALTH");
    expect(r.fields.effectiveness).toBe("WORKS");
    expect(r.fields.area).toBe("sleep");
    expect(r.title).toBe("Magnesium before bed helps me sleep");
    expect(r.dueAt).toBeUndefined();
  });

  it("big decision: Decisions, why, review in 6 months", () => {
    const r = parse("Chose the fixed-rate mortgage because rates are rising, review in 6 months");
    expect(r.category).toBe("DECISIONS");
    expect(r.fields.context).toBe("rates are rising");
    expect(r.dueAt).toBe("2027-05-27");
    expect(r.title).toBe("Chose the fixed-rate mortgage");
  });

  it("car insurance: contract reference, ends in 12 months, reminder 30 days before", () => {
    const r = parse("Car insurance renewed with Axa, contract AX-55190, ends in 12 months");
    expect(r.category).toBe("THINGS");
    expect(r.fields.reference).toBe("AX-55190");
    expect(r.dueAt).toBe("2027-11-27");
    expect(r.remindAt).toBe("2027-10-28");
  });

  it("mobile capture: tap cartridge, check again in 6 months", () => {
    const r = parse("Kitchen tap cartridge ref C-35mm, replaced today, check again in 6 months");
    expect(r.category).toBe("THINGS");
    expect(r.fields.reference).toBe("C-35mm");
    expect(r.remindAt).toBe("2027-05-27");
  });
});

describe("parseCapture — French", () => {
  it("rappel dans 1 an", () => {
    const r = parse("Chaudière révisée, filtre réf X42, rappel dans 1 an");
    expect(r.category).toBe("THINGS");
    expect(r.fields.reference).toBe("X42");
    expect(r.dueAt).toBe("2027-11-27");
  });

  it("garantie 2 ans from a purchase date computes the expiry", () => {
    const r = parse("Lave-vaisselle acheté le 15/12/2024, garantie 2 ans");
    expect(r.category).toBe("THINGS");
    expect(r.fields.purchaseDate).toBe("2024-12-15");
    expect(r.fields.warrantyMonths).toBe(24);
    expect(r.dueAt).toBe("2026-12-15");
    expect(r.remindAt).toBe("2026-11-27"); // lead time would be in the past: clamp to today
  });

  it("dans 2 semaines", () => {
    expect(parse("Rendre le colis dans 2 semaines").dueAt).toBe("2026-12-11");
  });
});

describe("parseCapture — dates, durations, references", () => {
  it("reads 'Dec 3' and '3 December 2027'", () => {
    expect(parse("Dentist appointment Dec 3").dueAt).toBe("2026-12-03");
    expect(parse("Passport renewal due 3 December 2027").dueAt).toBe("2027-12-03");
  });

  it("rolls a year-less past date to next year when it is a deadline", () => {
    expect(parse("Renew the parking permit before 12/02").dueAt).toBe("2027-02-12");
  });

  it("reads durations in weeks and days", () => {
    expect(parse("Return the parcel in 2 weeks").dueAt).toBe("2026-12-11");
    expect(parse("Call the plumber back in 3 days").dueAt).toBe("2026-11-30");
  });

  it("does not treat adjectives or frequencies as durations", () => {
    const r = parse("Switched to a 4-day work week");
    expect(r.category).toBe("DECISIONS");
    expect(r.dueAt).toBe("2027-05-27"); // default review in 6 months, not "in 4 days"
    expect(parse("Vitamin D once a day in winter").dueAt).toBeUndefined();
  });

  it("finds bare uppercase model numbers", () => {
    expect(parse("Dishwasher SMS4HVI33E making noise").fields.reference).toBe("SMS4HVI33E");
  });

  it("extracts warranty length written as '2-year warranty'", () => {
    const r = parse("New laptop with a 2-year warranty");
    expect(r.fields.warrantyMonths).toBe(24);
    expect(r.dueAt).toBe("2028-11-27");
  });

  it("collects hashtags as tags", () => {
    expect(parse("Fuse box in the entrance cupboard #home #electric").tags).toEqual(["home", "electric"]);
  });
});

describe("parseCapture — health and people", () => {
  it("detects 'avoid' before 'works'", () => {
    const r = parse("Ibuprofen upsets my stomach, avoid");
    expect(r.category).toBe("HEALTH");
    expect(r.fields.effectiveness).toBe("AVOID");
    expect(r.fields.area).toBe("treatment");
    expect(parse("Melatonin 1 mg has no effect").fields.effectiveness).toBe("NEUTRAL");
  });

  it("reads a birthday, a name and a size", () => {
    const r = parse("Sarah's birthday 12/02, size M");
    expect(r.category).toBe("PEOPLE");
    expect(r.fields.person).toBe("Sarah");
    expect(r.fields.keyDate).toEqual({ label: "Birthday", date: "02-12" });
    expect(r.fields.sizes).toBe("M");
    expect(r.dueAt).toBe("2027-02-12");
  });

  it("reads honorifics", () => {
    expect(parse("Mr. Haddad has the spare key").fields.person).toBe("Mr. Haddad");
  });
});

describe("parseCapture — contract", () => {
  it("handles empty input", () => {
    const r = parse("   ");
    expect(r).toMatchObject({ category: "THINGS", confidence: 0, title: "" });
  });

  it("respects a forced category", () => {
    const r = parse("Mum loves tea", { category: "THINGS" });
    expect(r.category).toBe("THINGS");
    expect(r.confidence).toBe(1);
  });

  it("filters fields by category", () => {
    const r = parse("Mum is allergic to nuts, ref X42");
    expect(fieldsFor("PEOPLE", r.fields).reference).toBeUndefined();
    expect(fieldsFor("THINGS", r.fields).reference).toBe("X42");
  });

  it.each([
    "Boiler serviced 27/11, filter ref X42, remind me in 1 year",
    "Mum is allergic to nuts, loves jasmine tea",
    "Magnesium before bed helps me sleep — works",
    "Chose the fixed-rate mortgage because rates are rising, review in 6 months",
    "Sarah's birthday 12/02, size M",
    "x",
  ])("builds a valid note payload from %j", (text) => {
    expect(() => noteInput.parse(buildNoteInput(parse(text), text))).not.toThrow();
  });
});
