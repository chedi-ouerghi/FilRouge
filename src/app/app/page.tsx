import type { Metadata } from "next";
import Link from "next/link";
import { CATEGORY_TEXT } from "@/components/Badge";
import { CaptureBar } from "@/components/CaptureBar";
import { FocusCaptureButton, Greeting, RadarList, ReviewCard } from "@/components/RadarPanels";
import { PILLARS } from "@/lib/categories";
import { cn } from "@/lib/cn";
import { listNotes } from "@/lib/dal/notes";
import { db } from "@/lib/db";
import { EFFECT_LABEL, type NoteView } from "@/lib/note-view";
import { radarKind, radarRows, radarStats } from "@/lib/radar";
import { requireVaultMember } from "@/lib/session";

export const metadata: Metadata = { title: "Radar" };

function PinnedValue({ note }: { note: NoteView }) {
  const m = note.meta;
  if (m.category === "THINGS" && m.reference) return <span className="font-mono text-xs text-muted">{m.reference}</span>;
  if (m.category === "HEALTH" && m.effectiveness)
    return <span className={cn("text-xs font-semibold", m.effectiveness === "AVOID" ? "text-today-fg" : "text-health-fg")}>{EFFECT_LABEL[m.effectiveness]}</span>;
  return <span className={cn("text-xs font-semibold", CATEGORY_TEXT[note.category])}>{PILLARS[note.category].short}</span>;
}

export default async function RadarPage({ searchParams }: { searchParams: Promise<{ capture?: string }> }) {
  const { session, ctx } = await requireVaultMember();
  const user = session.user;
  const [notes, prefs, sp] = await Promise.all([
    listNotes(ctx),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { reminderLeadDays: true, name: true } }),
    searchParams,
  ]);
  const now = new Date();
  const stats = radarStats(notes, now);
  const rows = radarRows(notes, now);
  const review = notes.find((n) => radarKind(n, now) === "review");
  const pinned = notes.filter((n) => n.pinned).slice(0, 6);
  const firstName = prefs.name.trim().split(/\s+/)[0] || "there";
  const needYou =
    stats.needYou === 0
      ? "Nothing needs you in the next 30 days."
      : `${stats.needYou} ${stats.needYou === 1 ? "thing needs" : "things need"} you in the next 30 days.`;

  return (
    <main className="mx-auto flex max-w-[1180px] flex-col gap-6 px-5 py-2 md:px-[clamp(16px,3vw,40px)] md:py-7">
      <div className="hidden flex-wrap items-end justify-between gap-3 md:flex">
        <Greeting name={firstName} />
        <span className="text-sm text-muted">{needYou}</span>
      </div>
      <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.03em] md:hidden">What should FilRouge remember?</h1>

      <CaptureBar leadDays={prefs.reminderLeadDays} autoFocus={sp.capture === "1"} />

      {notes.length === 0 ? (
        <section className="card flex flex-col items-center gap-4 px-6 py-14 text-center">
          <h2 className="text-2xl font-semibold tracking-[-0.03em]">Your vault is empty — for now.</h2>
          <p className="max-w-md text-[15px] leading-relaxed text-muted">
            Write one sentence above: a warranty, a remedy that works, a decision and why, a gift idea. FilRouge files it and brings it
            back when it matters.
          </p>
          <FocusCaptureButton />
        </section>
      ) : (
        <>
          <dl className="hidden grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3.5 md:grid">
            {[
              { label: "Active notes", value: stats.active },
              { label: "Due in 30 days", value: stats.due, accent: true },
              { label: "Reviews ready", value: stats.reviews },
              { label: "Pinned", value: stats.pinned },
            ].map((s) => (
              <div key={s.label} className="rounded-2xl border border-line bg-card p-4.5">
                <dt className="text-[13px] text-muted">{s.label}</dt>
                <dd className={cn("mt-1.5 text-[32px] font-semibold tracking-[-0.03em]", s.accent && s.value > 0 && "text-accent")}>{s.value}</dd>
              </div>
            ))}
          </dl>

          <p className="text-sm text-muted md:hidden">{needYou}</p>

          <div className="flex flex-wrap items-start gap-5">
            <RadarList rows={rows} />
            <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-5">
              {review && review.meta.category === "DECISIONS" && <ReviewCard id={review.id} title={review.title} context={review.meta.context} />}
              <section aria-labelledby="pinned-title" className="flex flex-col gap-3 rounded-[18px] border border-line bg-card p-4.5">
                <h2 id="pinned-title" className="text-[15px] font-semibold">
                  Pinned
                </h2>
                {pinned.length === 0 ? (
                  <p className="text-sm text-muted">Pin the notes you look up often — they’ll live here.</p>
                ) : (
                  <ul className="flex flex-col gap-2.5 text-sm">
                    {pinned.map((n) => (
                      <li key={n.id}>
                        <Link href={`/app/${PILLARS[n.category].slug}?note=${n.id}`} className="flex justify-between gap-2.5 hover:text-accent">
                          <span className="truncate">{n.title}</span>
                          <PinnedValue note={n} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
