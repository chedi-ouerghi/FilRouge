import { addDays, addMonths, isoDate } from "@/lib/dates";
import type { NoteInputDraft } from "@/lib/schemas";

/** Eight realistic notes, dated relative to `now` so the Radar always looks alive on first sign-in. */
export function demoNotes(now: Date): NoteInputDraft[] {
  const d = (n: number) => isoDate(addDays(now, n));
  const birthday = addDays(now, 77);
  const md = isoDate(birthday).slice(5);
  return [
    {
      title: "Dishwasher Bosch SMS4",
      body: "Bought at Darty, receipt in Drive. Salt every 2 months, filter rinse monthly.",
      tags: ["kitchen", "appliance"],
      pinned: true,
      meta: { category: "THINGS", reference: "SMS4HVI33E", purchaseDate: isoDate(addMonths(addDays(now, 18), -24)), warrantyMonths: 24 },
    },
    {
      title: "Boiler annual service",
      body: "Saunier Duval. If pressure drops below 1 bar, refill via the blue tap underneath.",
      tags: ["home"],
      dueAt: d(0),
      remindAt: d(0),
      meta: { category: "THINGS", reference: "Filter X42" },
    },
    {
      title: "Gym membership",
      body: "12-month commitment. Cancel by registered letter, 7 days' notice.",
      tags: ["contract"],
      meta: { category: "THINGS", reference: "FIT-20931", purchaseDate: isoDate(addMonths(addDays(now, 30), -12)), warrantyMonths: 12, noticeDays: 7 },
    },
    {
      title: "Wi-Fi router reset",
      body: "If it drops, hold the back button 10 seconds and wait 3 minutes.",
      tags: ["home", "internet"],
      pinned: true,
      meta: { category: "THINGS", reference: "Box 8 · Orange" },
    },
    {
      title: "Magnesium before bed",
      body: "Falling asleep faster. 300 mg about an hour before bed.",
      tags: ["sleep"],
      meta: { category: "HEALTH", area: "sleep", effectiveness: "WORKS", since: d(-56) },
    },
    {
      title: "Ibuprofen upsets stomach",
      body: "Paracetamol is fine instead.",
      tags: ["medication"],
      pinned: true,
      meta: { category: "HEALTH", area: "treatment", effectiveness: "AVOID" },
    },
    {
      title: "Switched to a 4-day work week",
      body: "Fridays off, 10% pay cut.",
      tags: ["work"],
      dueAt: d(-2),
      meta: { category: "DECISIONS", context: "More time for my side project." },
    },
    {
      title: "Mum",
      body: "Loves jasmine tea. Visits on Sundays.",
      tags: ["family"],
      pinned: true,
      meta: { category: "PEOPLE", person: "Mum", relationship: "Mother", allergies: "nuts", sizes: "M", giftIdeas: "jasmine tea set", keyDates: [{ label: "Birthday", date: md }] },
    },
  ];
}
