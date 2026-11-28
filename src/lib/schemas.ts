import { z } from "zod";

const isoDate = z.iso.date();
const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).optional();

export const HEALTH_AREAS = ["treatment", "routine", "food", "sleep", "other"] as const;
export const EFFECTIVENESS = ["WORKS", "NEUTRAL", "AVOID"] as const;
export const RATINGS = ["GOOD", "MIXED", "LESSON"] as const;
export type HealthArea = (typeof HEALTH_AREAS)[number];
export type Effectiveness = (typeof EFFECTIVENESS)[number];
export type Rating = (typeof RATINGS)[number];

export const thingsMeta = z.strictObject({
  category: z.literal("THINGS"),
  reference: optText(80),
  purchaseDate: isoDate.optional(),
  warrantyMonths: z.int().min(0).max(600).optional(),
  noticeDays: z.int().min(0).max(365).optional(),
});

export const healthMeta = z.strictObject({
  category: z.literal("HEALTH"),
  area: z.enum(HEALTH_AREAS).default("other"),
  effectiveness: z.enum(EFFECTIVENESS).optional(),
  since: isoDate.optional(),
});

export const decisionsMeta = z.strictObject({
  category: z.literal("DECISIONS"),
  context: optText(1000),
  outcome: optText(2000),
  rating: z.enum(RATINGS).optional(),
  reviewedAt: isoDate.optional(),
});

export const keyDate = z.strictObject({
  label: text(40).min(1),
  /** MM-DD, recurring every year */
  date: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/),
});

export const peopleMeta = z.strictObject({
  category: z.literal("PEOPLE"),
  person: text(80).min(1),
  relationship: optText(60),
  allergies: optText(300),
  sizes: optText(200),
  giftIdeas: optText(500),
  keyDates: z.array(keyDate).max(10).default([]),
});

export const noteMeta = z.discriminatedUnion("category", [thingsMeta, healthMeta, decisionsMeta, peopleMeta]);
export type NoteMeta = z.infer<typeof noteMeta>;
export type KeyDate = z.infer<typeof keyDate>;

export const tag = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,31}$/u, "Tags are short words without spaces");

export const noteInput = z.strictObject({
  title: text(200).min(1, "Give it a title"),
  body: text(10_000).default(""),
  tags: z.array(tag).max(20).default([]),
  pinned: z.boolean().default(false),
  dueAt: isoDate.nullable().optional(),
  remindAt: isoDate.nullable().optional(),
  meta: noteMeta,
});
export type NoteInput = z.output<typeof noteInput>;
export type NoteInputDraft = z.input<typeof noteInput>;

export const noteId = z.string().min(1).max(64);

// ── Export / import file (version 1) ─────────────────────────────────────────
export const exportedNote = z.strictObject({
  id: z.string().max(64).optional(),
  category: z.enum(["THINGS", "HEALTH", "DECISIONS", "PEOPLE"]),
  title: text(200).min(1),
  body: text(10_000),
  tags: z.array(tag).max(20),
  pinned: z.boolean(),
  archivedAt: z.iso.datetime().nullable(),
  dueAt: isoDate.nullable(),
  remindAt: isoDate.nullable(),
  createdAt: z.iso.datetime(),
  meta: noteMeta,
}).refine((n) => n.category === n.meta.category, { message: "category must match meta.category", path: ["meta"] });

export const exportFile = z.strictObject({
  app: z.literal("filrouge"),
  version: z.literal(1),
  exportedAt: z.iso.datetime(),
  notes: z.array(exportedNote).max(5000),
});
export type ExportFile = z.infer<typeof exportFile>;

// ── Settings ─────────────────────────────────────────────────────────────────
export const LEAD_DAYS = [7, 14, 30, 60] as const;
export const notificationPrefs = z.strictObject({
  emailReminders: z.boolean(),
  reminderLeadDays: z.union([z.literal(7), z.literal(14), z.literal(30), z.literal(60)]),
});
export const themeInput = z.enum(["SYSTEM", "LIGHT", "DARK"]);
export const profileInput = z.strictObject({ name: text(80).min(1, "Your name can't be empty") });
export const deleteAccountInput = z.strictObject({
  password: z.string().max(128).optional(),
  confirm: z.literal("DELETE"),
});
