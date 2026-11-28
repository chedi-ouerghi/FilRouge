import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/AuthForms";
import { googleEnabled } from "@/lib/env";
import { safeNext } from "@/lib/request";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const dest = safeNext(next);
  if (await getSession()) redirect(dest);
  return <SignInForm next={dest} googleEnabled={googleEnabled} initialError={error ? "Sign-in didn’t complete. Please try again." : null} />;
}
