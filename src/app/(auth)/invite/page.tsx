import type { Metadata } from "next";
import Link from "next/link";
import { acceptInvitationAction } from "@/actions/org";
import { ActionForm } from "@/components/ActionForm";
import { ROLE_LABEL } from "@/lib/authz";
import { previewInvitation } from "@/lib/dal/orgs";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Invitation", robots: { index: false } };

export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const [invite, session] = await Promise.all([token ? previewInvitation(token.slice(0, 200)) : null, getSession()]);
  const next = `/invite?token=${encodeURIComponent(token)}`;

  if (!invite) {
    return (
      <main className="flex w-full max-w-md flex-col gap-4">
        <h1 className="text-[28px] font-semibold tracking-[-0.03em]">This invitation is no longer valid</h1>
        <p className="text-muted">It may have expired, been replaced or already been used. Ask the person who invited you for a new one.</p>
      </main>
    );
  }
  return (
    <main className="flex w-full max-w-md flex-col gap-4">
      <h1 className="text-[28px] font-semibold tracking-[-0.03em]">Join {invite.organization}</h1>
      <p className="text-muted">You&apos;re invited as <strong>{ROLE_LABEL[invite.role]}</strong>. The invitation only works for the address it was sent to.</p>
      {session ? (
        <ActionForm action={acceptInvitationAction}>
          <input type="hidden" name="token" value={token} />
          <button type="submit" className="btn btn-ink">Accept and open {invite.organization}</button>
        </ActionForm>
      ) : (
        <div className="flex gap-2">
          <Link className="btn btn-ink" href={`/sign-in?next=${encodeURIComponent(next)}`}>Sign in to accept</Link>
          <Link className="btn btn-outline" href={`/sign-up?next=${encodeURIComponent(next)}`}>Create an account</Link>
        </div>
      )}
    </main>
  );
}
