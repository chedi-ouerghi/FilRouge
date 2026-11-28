import Link from "next/link";
import { LogoMark } from "@/components/Logo";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 px-6 text-center">
      <LogoMark size={48} />
      <h1 className="text-3xl font-semibold tracking-[-0.035em]">This thread leads nowhere.</h1>
      <p className="max-w-sm text-muted">The page you’re looking for doesn’t exist, or it’s no longer yours to see.</p>
      <Link href="/app" className="btn btn-ink">
        Back to my Radar
      </Link>
    </main>
  );
}
