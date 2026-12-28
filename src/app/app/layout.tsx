import type { ReactNode } from "react";
import { MobileChrome, Sidebar } from "@/components/AppShell";
import { Shortcuts } from "@/components/Shortcuts";
import { ThemeSync } from "@/components/Theme";
import { CATEGORIES, type CategoryKey } from "@/lib/categories";
import { noteSummaries } from "@/lib/dal/notes";
import { db } from "@/lib/db";
import { radarStats } from "@/lib/radar";
import { requireVaultMember } from "@/lib/session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { session, ctx } = await requireVaultMember();
  const user = session.user;
  const [profile, summaries] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true, theme: true, twoFactorEnabled: true } }),
    noteSummaries(ctx),
  ]);
  const perPillar = Object.fromEntries(CATEGORIES.map((c) => [c, summaries.filter((s) => s.category === c).length])) as Record<CategoryKey, number>;
  const shell = {
    user: { name: profile.name, twoFactorEnabled: profile.twoFactorEnabled },
    counts: { radar: radarStats(summaries, new Date()).needYou, ...perPillar },
  };

  return (
    <div className="min-h-dvh md:flex">
      <Sidebar {...shell} />
      <MobileChrome {...shell} />
      <div className="min-w-0 flex-1 pb-28 md:pb-0">{children}</div>
      <Shortcuts />
      <ThemeSync theme={profile.theme} />
    </div>
  );
}
