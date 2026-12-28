import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { moveInterventionAction, uploadDocumentAction } from "@/actions/registry";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/registry/AssetCapture";
import { NoOrganization } from "@/components/registry/NoOrganization";
import { can } from "@/lib/authz";
import { KIND_LABEL } from "@/lib/dal/assets";
import { getIntervention } from "@/lib/dal/interventions";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/dates";
import { money } from "@/lib/registry-view";
import { requireVaultMember } from "@/lib/session";
import { INTERVENTION_STATUS_LABEL } from "@/lib/workflow";

export const metadata: Metadata = { title: "Intervention request" };

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireVaultMember();
  if (ctx.personal) return <NoOrganization title="Intervention request" />;
  const { id } = await params;
  const [r, org] = await Promise.all([getIntervention(ctx, id), db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { currency: true, approvalThreshold: true } })]);
  if (!r) notFound();
  const mine = r.requesterId === ctx.userId;
  const hidden = (action: string) => (
    <>
      <input type="hidden" name="interventionId" value={r.id} />
      <input type="hidden" name="action" value={action} />
    </>
  );

  return (
    <main className="mx-auto flex max-w-[900px] flex-col gap-5 px-5 py-2 md:px-10 md:py-7">
      <div>
        <Link href={`/app/assets/${r.asset.id}`} className="text-sm text-muted hover:text-accent">← {r.asset.name}</Link>
        <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.035em]">{r.title}</h1>
        <p className="text-sm text-muted">
          {INTERVENTION_STATUS_LABEL[r.status]} · failure on {formatDate(r.failureDate)} · asked by {r.requester?.name ?? "a former member"}
        </p>
      </div>

      <section className="card grid gap-3 p-5 text-sm sm:grid-cols-2">
        <div><span className="label">Estimated cost</span><p>{money(r.estimatedCost, org.currency)}</p></div>
        <div><span className="label">Real cost</span><p>{money(r.actualCost, org.currency)}</p></div>
        <div className="sm:col-span-2">
          <span className="label">Coverage decision (frozen at submission)</span>
          <p>
            {r.underCoverage === null
              ? "Decided when the request is submitted."
              : r.underCoverage && r.coveredBy
                ? `Under ${KIND_LABEL[r.coveredBy.kind].toLowerCase()} until ${formatDate(r.coveredBy.endsOn)}: approved automatically.`
                : r.autoApproved
                  ? `Not covered, under the ${money(org.approvalThreshold, org.currency)} threshold: approved automatically.`
                  : `Not covered and above ${money(org.approvalThreshold, org.currency)}: a manager other than the requester decides.`}
          </p>
        </div>
        {r.decisionNote && <div className="sm:col-span-2"><span className="label">Decision note</span><p>{r.decisionNote}</p></div>}
        {r.description && <div className="sm:col-span-2"><span className="label">Details</span><p className="whitespace-pre-wrap">{r.description}</p></div>}
      </section>

      <section aria-label="Next step" className="card flex flex-wrap items-end gap-3 p-5">
        {r.status === "DRAFT" && (mine || can(ctx, "intervention.decide")) && (
          <ActionForm action={moveInterventionAction}>{hidden("submit")}<button className="btn btn-ink" type="submit">Submit</button></ActionForm>
        )}
        {r.status === "SUBMITTED" && can(ctx, "intervention.decide") && !mine && (
          <>
            <ActionForm action={moveInterventionAction} className="flex-row items-end">{hidden("approve")}<Field label="Note" name="note" /><button className="btn btn-ink" type="submit">Approve</button></ActionForm>
            <ActionForm action={moveInterventionAction} className="flex-row items-end">{hidden("reject")}<Field label="Why reject" name="note" required /><button className="btn btn-outline" type="submit">Reject</button></ActionForm>
          </>
        )}
        {r.status === "SUBMITTED" && mine && <p className="text-sm text-muted">Waiting for another manager to decide.</p>}
        {r.status === "APPROVED" && can(ctx, "intervention.dispatch") && (
          <ActionForm action={moveInterventionAction}>{hidden("dispatch")}<button className="btn btn-ink" type="submit">Sent to the vendor</button></ActionForm>
        )}
        {r.status === "AT_VENDOR" && can(ctx, "intervention.dispatch") && (
          <ActionForm action={moveInterventionAction}>{hidden("resolve")}<button className="btn btn-ink" type="submit">Vendor has fixed it</button></ActionForm>
        )}
        {r.status === "RESOLVED" && can(ctx, "intervention.close") && (
          <ActionForm action={moveInterventionAction} className="flex-row flex-wrap items-end">
            {hidden("close")}
            <Field label={`Real cost (${org.currency})`} name="actualCost" type="number" required />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="outcome" className="label">Equipment</label>
              <select id="outcome" name="outcome" className="field"><option value="IN_SERVICE">Back in service</option><option value="RETIRED">Retire it</option></select>
            </div>
            <button className="btn btn-ink" type="submit">Close</button>
          </ActionForm>
        )}
        {(r.status === "CLOSED" || r.status === "REJECTED") && <p className="text-sm text-muted">This request is {r.status === "CLOSED" ? "closed" : "rejected"}.</p>}
      </section>

      <section aria-labelledby="docs-title" className="card flex flex-col gap-3 p-5">
        <h2 id="docs-title" className="text-[15px] font-semibold">Documents</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {r.documents.map((d) => <li key={d.id}><a href={`/api/documents/${d.id}`} className="hover:text-accent">{d.filename}</a> <span className="text-muted">· {d.kind.toLowerCase()}</span></li>)}
          {r.documents.length === 0 && <li className="text-muted">The vendor&apos;s report or invoice is needed to close the request.</li>}
        </ul>
        {r.status !== "CLOSED" && can(ctx, "document.upload") && (
          <ActionForm action={uploadDocumentAction} className="flex-row flex-wrap items-end" resetOnSuccess>
            <input type="hidden" name="interventionId" value={r.id} />
            <select name="kind" aria-label="Document kind" className="field min-h-9 w-auto" defaultValue="REPORT"><option value="REPORT">Report</option><option value="INVOICE">Invoice</option><option value="OTHER">Other</option></select>
            <input type="file" name="file" aria-label="File" accept="application/pdf,image/png,image/jpeg,image/webp" className="text-sm" required />
            <button type="submit" className="btn btn-outline min-h-9">Attach</button>
          </ActionForm>
        )}
      </section>

      <section aria-labelledby="history-title" className="card flex flex-col gap-2 p-5">
        <h2 id="history-title" className="text-[15px] font-semibold">History</h2>
        <ol className="flex flex-col gap-1 text-sm text-muted">
          {r.history.map((e) => <li key={e.id.toString()}><span className="font-mono text-xs">{e.at.toISOString().slice(0, 16).replace("T", " ")}</span> · {e.action}</li>)}
        </ol>
      </section>
    </main>
  );
}
