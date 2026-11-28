import Link from "next/link";
import { Pill } from "@/components/Badge";
import { DemoCapture } from "@/components/DemoCapture";
import { Logo } from "@/components/Logo";
import { getSession } from "@/lib/session";

const STEPS = [
  { n: "01", title: "Write one sentence", text: "Type like you talk. No forms, no folders. FilRouge reads dates, durations and references as you type." },
  { n: "02", title: "It files itself", text: "The right pillar, the right expiry, the right reminder — suggested instantly, always editable before you save." },
  { n: "03", title: "It comes back on time", text: "Your Radar shows what expires in the next 30 days and which decisions are ready for review." },
];

const SECURITY = [
  { title: "Encrypted at rest", text: "Notes travel over TLS and are stored encrypted, each vault sealed with its own key." },
  { title: "Passkeys & 2FA", text: "Sign in with a passkey, or email + an authenticator app. Breached passwords are refused." },
  { title: "No ads, no selling", text: "We never sell, share or train on your notes. No third-party trackers inside the app." },
  { title: "Export anytime", text: "One-click JSON backup and restore. Delete your account and all its data in two steps." },
];

export default async function Landing() {
  const session = await getSession();

  return (
    <div className="min-h-dvh bg-bg text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-20 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 py-4">
          <Link href="/" aria-label="FilRouge home">
            <Logo size={32} />
          </Link>
          <nav aria-label="Sections" className="hidden gap-7 text-sm font-medium md:flex">
            <a href="#how" className="hover:text-accent">How it works</a>
            <a href="#pillars" className="hover:text-accent">Pillars</a>
            <a href="#handover" className="hover:text-accent">Handover</a>
            <a href="#security" className="hover:text-accent">Security</a>
          </nav>
          <div className="flex items-center gap-2">
            {session ? (
              <Link href="/app" className="btn btn-ink min-h-10 rounded-[10px]">Open my vault</Link>
            ) : (
              <>
                <Link href="/sign-in" className="btn btn-ghost min-h-10 rounded-[10px]">Sign in</Link>
                <Link href="/sign-up" className="btn btn-ink min-h-10 rounded-[10px]">Start free</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main">
        <section className="mx-auto flex max-w-[1200px] flex-col items-center gap-6 px-6 pt-20 pb-16 text-center md:pt-24">
          <span className="rounded-full bg-accent-soft px-3 py-1.5 font-mono text-xs tracking-[0.1em] text-accent-soft-fg uppercase">
            Your personal user manual
          </span>
          <h1 className="max-w-[980px] text-[clamp(40px,7vw,84px)] leading-none font-semibold tracking-[-0.045em]">
            Note it once.
            <br />
            <span className="text-accent">Recall it when it matters.</span>
          </h1>
          <p className="max-w-[640px] text-lg leading-relaxed text-muted md:text-[19px]">
            FilRouge turns one-line notes into an active memory. Warranties, spare-part references, what works for your body, the
            decisions you made and why, the people you love — resurfaced at exactly the right moment.
          </p>
          <DemoCapture />
        </section>

        <section id="how" aria-labelledby="how-title" className="mx-auto max-w-[1200px] scroll-mt-20 px-6 py-14">
          <h2 id="how-title" className="sr-only">How it works</h2>
          <ol className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-5">
            {STEPS.map((s) => (
              <li key={s.n} className="card p-7">
                <div className="font-mono text-[13px] text-accent">{s.n}</div>
                <h3 className="mt-3.5 mb-2 text-[22px] font-semibold tracking-[-0.02em]">{s.title}</h3>
                <p className="text-[15px] leading-relaxed text-muted">{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="pillars" className="mx-auto flex max-w-[1200px] scroll-mt-20 flex-col gap-8 px-6 py-14">
          <h2 className="max-w-[640px] text-[clamp(32px,4.5vw,44px)] leading-[1.05] font-semibold tracking-[-0.035em]">
            Four pillars for everything you shouldn’t have to remember.
          </h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-5">
            <article className="card flex flex-col gap-3.5 p-6">
              <Pill tone="things" className="self-start font-semibold">Things &amp; Contracts</Pill>
              <h3 className="text-lg font-semibold">Dishwasher Bosch SMS4</h3>
              <p className="font-mono text-xs text-muted">REF SMS4HVI33E · bought 14/03/2025</p>
              <Pill tone="soon" dot className="self-start">Warranty ends in 18 days</Pill>
            </article>
            <article className="card flex flex-col gap-3.5 p-6">
              <Pill tone="health" className="self-start font-semibold">Health &amp; Energy</Pill>
              <h3 className="text-lg font-semibold">Magnesium before bed</h3>
              <p className="text-[13px] leading-normal text-muted">Falling asleep faster since October.</p>
              <Pill tone="ok" className="self-start">Works</Pill>
            </article>
            <article className="card flex flex-col gap-3.5 p-6">
              <Pill tone="decisions" className="self-start font-semibold">Decisions &amp; Lessons</Pill>
              <h3 className="text-lg font-semibold">Switched to a 4-day week</h3>
              <p className="text-[13px] leading-normal text-muted">Why: more time for the side project.</p>
              <Pill tone="neutral" mono className="self-start">Review · 01/03/2027</Pill>
            </article>
            <article className="card flex flex-col gap-3.5 p-6">
              <Pill tone="people" className="self-start font-semibold">People</Pill>
              <h3 className="text-lg font-semibold">Mum</h3>
              <p className="text-[13px] leading-normal text-muted">Allergic to nuts · loves jasmine tea · size M</p>
              <Pill tone="neutral" mono className="self-start">Birthday · 12/02</Pill>
            </article>
          </div>
        </section>

        <section id="handover" className="mx-auto max-w-[1200px] scroll-mt-20 px-6 py-14">
          <div className="flex flex-wrap items-center gap-12 rounded-[28px] bg-[#0B0F17] p-8 text-[#F9FAFB] md:p-14">
            <div className="flex flex-[1_1_380px] flex-col gap-4.5">
              <span className="font-mono text-xs tracking-[0.1em] text-[#E5684C] uppercase">Handover mode</span>
              <h2 className="text-[clamp(30px,4vw,40px)] leading-[1.08] font-semibold tracking-[-0.035em]">
                Pass the thread to someone you trust.
              </h2>
              <p className="leading-relaxed text-[#D1D5DB]">
                Going away? Moving out? Pick a pillar or a few notes and generate a clean handover sheet — print it as PDF or copy it as
                plain text for a partner, a house-sitter or a parent.
              </p>
              <Link
                href={session ? "/app/handover" : "/sign-up"}
                className="btn min-h-12 self-start bg-[#E5684C] text-[15px] text-[#0B0F17] hover:bg-[#F08068]"
              >
                {session ? "Make a handover sheet" : "Try it free"}
              </Link>
            </div>
            <div
              aria-hidden="true"
              className="flex-[1_1_380px] rotate-[1.5deg] rounded-2xl bg-white p-7 text-[#0B0F17] shadow-[0_30px_60px_-20px_rgb(0_0_0/0.5)] motion-reduce:rotate-0"
            >
              <div className="flex justify-between border-b border-[#E5E7EB] pb-3 font-mono text-[11px] text-[#4B5563]">
                <span>HANDOVER SHEET · HOME</span>
                <span>27/11/2026</span>
              </div>
              <div className="mt-4 mb-3 text-[22px] font-semibold tracking-[-0.02em]">The apartment, explained</div>
              <div className="flex flex-col gap-2.5 text-sm leading-normal">
                <div className="flex justify-between gap-3 border-b border-dashed border-[#E5E7EB] pb-2">
                  <span>Boiler filter</span>
                  <span className="font-mono">X42 · next 27/11/27</span>
                </div>
                <div className="flex justify-between gap-3 border-b border-dashed border-[#E5E7EB] pb-2">
                  <span>Water shut-off</span>
                  <span className="font-mono">Under kitchen sink</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>Internet contract</span>
                  <span className="font-mono">Ends 30/06/2027</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="security" className="mx-auto flex max-w-[1200px] scroll-mt-20 flex-col gap-8 px-6 py-14">
          <h2 className="max-w-[720px] text-[clamp(32px,4.5vw,44px)] leading-[1.05] font-semibold tracking-[-0.035em]">
            A vault, not a feed. Your life stays yours.
          </h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-5">
            {SECURITY.map((s) => (
              <div key={s.title} className="border-t-2 border-ink pt-4.5">
                <h3 className="text-[17px] font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{s.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-[1200px] px-6 pt-16 pb-24">
          <div className="card flex flex-col items-center gap-5 rounded-[28px] px-8 py-16 text-center">
            <h2 className="text-[clamp(32px,5vw,48px)] leading-[1.05] font-semibold tracking-[-0.04em]">Start your red thread today.</h2>
            <p className="text-[17px] text-muted">Free to start. Your first note takes ten seconds.</p>
            <Link href={session ? "/app" : "/sign-up"} className="btn btn-accent min-h-12 px-5.5 text-base">
              {session ? "Open my vault" : "Create my vault"}
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1200px] flex-wrap justify-between gap-4 px-6 py-7 text-[13px] text-muted">
          <span>© 2026 FilRouge</span>
          <nav aria-label="Legal" className="flex gap-5">
            <Link href="/privacy" className="hover:text-accent">Privacy</Link>
            <a href="#security" className="hover:text-accent">Security</a>
            <Link href="/terms" className="hover:text-accent">Terms</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
