import type { Metadata } from "next";
import { PillarBoard } from "@/components/PillarBoard";
import { searchNotes } from "@/lib/dal/notes";
import { db } from "@/lib/db";
import { requireVaultMember } from "@/lib/session";

export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { session, ctx } = await requireVaultMember();
  const user = session.user;
  const q = ((await searchParams).q ?? "").slice(0, 200).trim();
  const [results, prefs] = await Promise.all([
    q ? searchNotes(ctx, q) : Promise.resolve([]),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { reminderLeadDays: true } }),
  ]);
  return (
    <PillarBoard
      key={q}
      mode="search"
      category={null}
      title={q ? `${results.length} result${results.length === 1 ? "" : "s"} for “${q}”` : "Search"}
      notes={results}
      initialQuery={q}
      leadDays={prefs.reminderLeadDays}
    />
  );
}
