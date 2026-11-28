import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg text-ink">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[760px] items-center justify-between px-6 py-4">
          <Link href="/" aria-label="FilRouge home">
            <Logo size={28} />
          </Link>
          <nav aria-label="Legal" className="flex gap-5 text-sm text-muted">
            <Link href="/privacy" className="hover:text-accent">Privacy</Link>
            <Link href="/terms" className="hover:text-accent">Terms</Link>
          </nav>
        </div>
      </header>
      <main
        id="main"
        className="mx-auto flex max-w-[760px] flex-col gap-4 px-6 py-12 text-[15px] leading-relaxed [&_a]:text-accent [&_a]:underline [&_h1]:text-[34px] [&_h1]:leading-tight [&_h1]:font-semibold [&_h1]:tracking-[-0.035em] [&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-[-0.02em] [&_li]:ml-5 [&_li]:list-disc [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1.5"
      >
        {children}
      </main>
    </div>
  );
}
