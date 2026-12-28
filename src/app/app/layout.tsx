import type { ReactNode } from "react";
import { MobileChrome, Sidebar } from "@/components/AppShell";
import { Shortcuts } from "@/components/Shortcuts";
import { ThemeSync } from "@/components/Theme";
import { CATEGORIES, type CategoryKey } from "@/lib/categories";
import { can } from "@/lib/authz";
import { allowedCategories, noteSummaries } from "@/lib/dal/notes";
import { db } from "@/lib/db";
import { radarStats } from "@/lib/radar";
import { requireVaultMember } from "@/lib/session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { session, ctx } = await requireVaultMember();
  const user = session.user;
  const [profile, summaries, org] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true, theme: true, twoFactorEnabled: true } }),
    noteSummaries(ctx),
    db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { name: true } }),
  ]);
  const perPillar = Object.fromEntries(CATEGORIES.map((c) => [c, summaries.filter((s) => s.category === c).length])) as Record<CategoryKey, number>;
  const shell = {
    user: { name: profile.name, twoFactorEnabled: profile.twoFactorEnabled },
    counts: { radar: radarStats(summaries, new Date()).needYou, ...perPillar },
    org: { name: org.name, personal: ctx.personal, canAudit: !ctx.personal && can(ctx, "audit.read"), pillars: allowedCategories(ctx) },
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
