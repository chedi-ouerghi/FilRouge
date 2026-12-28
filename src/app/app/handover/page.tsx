import type { Metadata } from "next";
import { HandoverBuilder } from "@/components/HandoverBuilder";
import { listNotes } from "@/lib/dal/notes";
import { requireVaultMember } from "@/lib/session";

export const metadata: Metadata = { title: "Handover" };

export default async function HandoverPage() {
  const { ctx } = await requireVaultMember();
  return <HandoverBuilder notes={await listNotes(ctx)} />;
}
