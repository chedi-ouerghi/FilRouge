import type { Metadata } from "next";
import { HandoverBuilder } from "@/components/HandoverBuilder";
import { listNotes } from "@/lib/dal/notes";
import { requireVaultUser } from "@/lib/session";

export const metadata: Metadata = { title: "Handover" };

export default async function HandoverPage() {
  const { user } = await requireVaultUser();
  return <HandoverBuilder notes={await listNotes(user.id)} />;
}
