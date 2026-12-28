import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can } from "@/lib/authz";
import { db } from "@/lib/db";
import { withTenant } from "@/lib/tenancy";
import { requireVaultMember } from "@/lib/session";

export const metadata: Metadata = { title: "Audit trail" };

export default async function AuditPage() {
  const { ctx } = await requireVaultMember();
  if (ctx.personal || !can(ctx, "audit.read")) notFound();
  const events = await withTenant(ctx, "audit.read", (tx) => tx.auditEvent.findMany({ where: { organizationId: ctx.organizationId }, orderBy: { id: "desc" }, take: 300 }));
  const actors = await db.user.findMany({ where: { id: { in: [...new Set(events.map((e) => e.actorId).filter((x): x is string => Boolean(x)))] } }, select: { id: true, name: true } });
  const name = new Map(actors.map((a) => [a.id, a.name]));
  return (
    <main className="mx-auto flex max-w-[1000px] flex-col gap-5 px-5 py-2 md:px-10 md:py-7">
      <div>
        <span className="eyebrow">Append-only</span>
        <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.035em]">Audit trail</h1>
        <p className="text-sm text-muted">Every change and every refused attempt, kept even after a member leaves. Nobody can edit or delete it.</p>
      </div>
      <section className="card overflow-x-auto p-5">
        <table className="w-full text-left text-sm">
          <thead className="text-muted"><tr><th className="py-2 pr-3 font-medium">When (UTC)</th><th className="pr-3 font-medium">Who</th><th className="pr-3 font-medium">What</th><th className="font-medium">Details</th></tr></thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id.toString()} className="border-t border-line align-top">
                <td className="py-2 pr-3 font-mono text-xs">{e.at.toISOString().slice(0, 16).replace("T", " ")}</td>
                <td className="pr-3">{e.actorId ? (name.get(e.actorId) ?? "former member") : "system"}</td>
                <td className="pr-3">{e.action}</td>
                <td className="font-mono text-xs break-all text-muted">{e.after ? JSON.stringify(e.after) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
