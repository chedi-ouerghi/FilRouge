import { Download, Lock, ShieldCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";

const PROMISES = [
  { icon: Lock, text: "Encrypted in transit and at rest" },
  { icon: ShieldCheck, text: "Passkeys and two-step verification" },
  { icon: Download, text: "Export or delete your data anytime" },
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-bg">
      <aside className="relative hidden w-[min(620px,44vw)] shrink-0 flex-col justify-between overflow-hidden bg-[#0B0F17] p-14 text-[#F9FAFB] lg:flex">
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 620 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <path
            d="M-40 760C120 760 160 600 260 520s260-120 250 20-210 140-190-20 160-260 360-300"
            fill="none"
            stroke="#E5684C"
            strokeWidth="3"
            strokeLinecap="round"
            opacity=".9"
          />
        </svg>
        <Link href="/" className="relative self-start" aria-label="FilRouge home">
          <Logo variant="dark" size={36} textClass="text-[22px]" accent="text-[#E5684C]" />
        </Link>
        <div className="relative flex flex-col gap-7">
          <p className="text-[clamp(36px,3.4vw,48px)] leading-[1.05] font-semibold tracking-[-0.04em]">
            Everything you’d hate to forget, in one quiet vault.
          </p>
          <ul className="flex flex-col gap-3.5">
            {PROMISES.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-[15px] text-[#D1D5DB]">
                <Icon size={18} className="text-[#E5684C]" aria-hidden="true" />
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative font-mono text-xs text-[#9CA3AF]">Session protected · HttpOnly cookies · 2FA ready</p>
      </aside>
      <main className="flex flex-1 items-center justify-center px-6 py-12 md:px-10">
        <div className="w-full max-w-[390px]">
          <Link href="/" className="mb-10 inline-flex lg:hidden" aria-label="FilRouge home">
            <Logo size={32} />
          </Link>
          {children}
        </div>
      </main>
    </div>
  );
}
