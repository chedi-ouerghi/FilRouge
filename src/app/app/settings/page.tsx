import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppearanceForm, DataPanel, NotificationsForm, PasskeysPanel, ProfileForm, SessionsPanel, TwoFactorPanel } from "@/components/Settings";
import { AUDIT_LABEL } from "@/lib/audit";
import { db } from "@/lib/db";
import { countDemoNotes } from "@/lib/dal/notes";
import { requireVaultMember } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="card flex scroll-mt-6 flex-col gap-4 p-5 md:p-6">
      <div>
        <h2 id={`${id}-title`} className="text-lg font-semibold tracking-[-0.02em]">
          {title}
        </h2>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export default async function SettingsPage() {
  const { session, ctx } = await requireVaultMember();
  const user = session.user;
  const [profile, passwordAccounts, demoCount, audits] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { name: true, email: true, theme: true, emailReminders: true, reminderLeadDays: true, twoFactorEnabled: true },
    }),
    db.account.count({ where: { userId: user.id, providerId: "credential", password: { not: null } } }),
    countDemoNotes(ctx),
    db.auditLog.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const hasPassword = passwordAccounts > 0;

  return (
    <main className="mx-auto flex max-w-[880px] flex-col gap-5 px-5 py-2 md:px-10 md:py-7">
      <div>
        <span className="eyebrow">Account</span>
        <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.035em] md:text-[32px]">Settings</h1>
      </div>
      <nav aria-label="Settings sections" className="flex flex-wrap gap-1.5 text-[13px]">
        {[
          ["profile", "Profile"],
          ["security", "Security"],
          ["notifications", "Notifications"],
          ["data", "Data"],
          ["activity", "Activity"],
        ].map(([id, label]) => (
          <a key={id} href={`#${id}`} className="min-h-10 rounded-full border border-line bg-card px-3.5 py-2 hover:bg-subtle">
            {label}
          </a>
        ))}
      </nav>

      <Section id="profile" title="Profile">
        <ProfileForm name={profile.name} email={profile.email} />
        <AppearanceForm theme={profile.theme} />
      </Section>

      <Section id="security" title="Security" description="Passkeys, two-step verification and the devices signed in to your vault.">
        <h3 className="text-sm font-semibold">Passkeys</h3>
        <PasskeysPanel />
        <hr className="border-line" />
        <h3 className="text-sm font-semibold">Two-step verification</h3>
        <TwoFactorPanel enabled={profile.twoFactorEnabled} hasPassword={hasPassword} />
        <hr className="border-line" />
        <h3 className="text-sm font-semibold">Active sessions</h3>
        <SessionsPanel currentSessionId={session.session.id} />
      </Section>

      <Section id="notifications" title="Notifications" description="Calm, single emails — never a newsletter.">
        <NotificationsForm emailReminders={profile.emailReminders} reminderLeadDays={profile.reminderLeadDays} />
      </Section>

      <Section id="data" title="Your data" description="Your vault is yours: take it with you, or erase it.">
        <DataPanel demoCount={demoCount} hasPassword={hasPassword} />
      </Section>

      <Section id="activity" title="Security activity" description="The last 30 security events on your account. Times in UTC.">
        {audits.length === 0 ? (
          <p className="text-sm text-muted">No activity yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-medium">Event</th>
                  <th scope="col" className="py-2 pr-4 font-medium">When</th>
                  <th scope="col" className="py-2 font-medium">IP address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {audits.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 pr-4">{AUDIT_LABEL[a.action]}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs whitespace-nowrap">{when.format(a.createdAt)}</td>
                    <td className="py-2.5 font-mono text-xs text-muted">{a.ip ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </main>
  );
}
