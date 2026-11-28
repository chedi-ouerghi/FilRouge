"use client";
import { LogoMark } from "@/components/Logo";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 px-6 text-center">
      <LogoMark size={48} />
      <h1 className="text-3xl font-semibold tracking-[-0.035em]">Something went wrong.</h1>
      <p className="max-w-sm text-muted">
        Your notes are safe. Please try again{error.digest ? <> — reference <span className="font-mono">{error.digest}</span></> : null}.
      </p>
      <button type="button" className="btn btn-ink" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
