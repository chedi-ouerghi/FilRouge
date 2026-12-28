import type { Metadata } from "next";
import Link from "next/link";
import { NoOrganization } from "@/components/registry/NoOrganization";
import { listInterventions } from "@/lib/dal/interventions";
import { formatDate } from "@/lib/dates";
import { requireVaultMember } from "@/lib/session";
import { INTERVENTION_STATUS_LABEL } from "@/lib/workflow";

export const metadata: Metadata = { title: "Intervention requests" };

export default async function RequestsPage() {
  const { ctx } = await requireVaultMember();
  if (ctx.personal) return <NoOrganization title="Intervention requests" />;
  const rows = await listInterventions(ctx);
  return (
    <main className="mx-auto flex max-w-[1000px] flex-col gap-5 px-5 py-2 md:px-10 md:py-7">
      <div>
        <span className="eyebrow">Registry</span>
        <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.035em]">Intervention requests</h1>
        <p className="text-sm text-muted">Report a breakdown from the equipment page. Requests under coverage, or under your approval threshold, are approved automatically.</p>
      </div>
      <section className="card overflow-x-auto p-5">
        <table className="w-full text-left text-sm">
          <thead className="text-muted"><tr><th className="py-2 pr-3 font-medium">Request</th><th className="pr-3 font-medium">Equipment</th><th className="pr-3 font-medium">Failure</th><th className="pr-3 font-medium">Status</th><th className="font-medium">By</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="py-2 pr-3"><Link href={`/app/requests/${r.id}`} className="font-medium hover:text-accent">{r.title}</Link></td>
                <td className="pr-3">{r.asset.name}</td>
                <td className="pr-3">{formatDate(r.failureDate)}</td>
                <td className="pr-3">{INTERVENTION_STATUS_LABEL[r.status]}{r.underCoverage && " · covered"}</td>
                <td>{r.requester?.name ?? "former member"}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="py-4 text-muted">No requests yet.</td></tr>}
          </tbody>
        </table>
      </section>
    </main>
  );
}
