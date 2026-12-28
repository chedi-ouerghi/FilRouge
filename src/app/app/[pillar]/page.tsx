import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PillarBoard } from "@/components/PillarBoard";
import { categoryFromSlug, PILLARS, type CategoryKey } from "@/lib/categories";
import { allowedCategories, listNotes } from "@/lib/dal/notes";
import { db } from "@/lib/db";
import { PILLAR_FILTERS, type NoteView } from "@/lib/note-view";
import { requireVaultMember } from "@/lib/session";

export async function generateMetadata({ params }: { params: Promise<{ pillar: string }> }): Promise<Metadata> {
  const category = categoryFromSlug((await params).pillar);
  return { title: category ? PILLARS[category].label : "Not found" };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function headline(category: CategoryKey, notes: NoteView[], now: Date): string {
  const count = (id: string) => notes.filter((n) => PILLAR_FILTERS[category].find((f) => f.id === id)?.test(n, now)).length;
  switch (category) {
    case "THINGS": {
      const k = count("soon");
      return `${plural(notes.length, "thing", "things")}${k ? `, ${k} ${k === 1 ? "needs" : "need"} attention` : ", all in order"}`;
    }
    case "HEALTH":
      return `${plural(notes.length, "note", "notes")} on what works for you`;
    case "DECISIONS": {
      const k = count("review");
      return `${plural(notes.length, "decision", "decisions")}${k ? `, ${k} ready for review` : ""}`;
    }
    case "PEOPLE":
      return `${plural(notes.length, "person", "people")} you care about`;
  }
}

export default async function PillarPage({
  params,
  searchParams,
}: {
  params: Promise<{ pillar: string }>;
  searchParams: Promise<{ note?: string }>;
}) {
  const category = categoryFromSlug((await params).pillar);
  if (!category) notFound();
  const { session, ctx } = await requireVaultMember();
  // Health and People only exist in a personal space.
  if (!allowedCategories(ctx).includes(category)) notFound();
  const user = session.user;
  const [notes, prefs, sp] = await Promise.all([
    listNotes(ctx, { category }),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { reminderLeadDays: true } }),
    searchParams,
  ]);
  return (
    <PillarBoard
      mode="pillar"
      category={category}
      title={headline(category, notes, new Date())}
      notes={notes}
      openId={sp.note}
      leadDays={prefs.reminderLeadDays}
    />
  );
}
