import type { Metadata } from "next";
import { PillarBoard } from "@/components/PillarBoard";
import { listNotes } from "@/lib/dal/notes";
import { db } from "@/lib/db";
import { requireVaultUser } from "@/lib/session";

export const metadata: Metadata = { title: "Archive" };

export default async function ArchivePage() {
  const { user } = await requireVaultUser();
  const [notes, prefs] = await Promise.all([
    listNotes(user.id, { archived: true }),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { reminderLeadDays: true } }),
  ]);
  return (
    <PillarBoard
      mode="archive"
      category={null}
      title={notes.length ? `${notes.length} archived note${notes.length === 1 ? "" : "s"}` : "Archive"}
      notes={notes}
      leadDays={prefs.reminderLeadDays}
    />
  );
}
