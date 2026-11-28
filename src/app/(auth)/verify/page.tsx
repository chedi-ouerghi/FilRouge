import type { Metadata } from "next";
import { VerifyForm } from "@/components/AuthForms";
import { safeNext } from "@/lib/request";

export const metadata: Metadata = { title: "Two-step verification" };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return <VerifyForm next={safeNext(next)} />;
}
