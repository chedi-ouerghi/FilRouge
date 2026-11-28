import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignUpForm } from "@/components/AuthForms";
import { googleEnabled } from "@/lib/env";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Create your vault" };

export default async function SignUpPage() {
  if (await getSession()) redirect("/app");
  return <SignUpForm googleEnabled={googleEnabled} />;
}
