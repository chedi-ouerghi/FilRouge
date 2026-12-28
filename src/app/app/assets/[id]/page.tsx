import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { addCoverageAction, createInterventionAction, handleDeadlineAction, removeProposedCoverageAction, transitionAssetAction, updateAssetAction, uploadDocumentAction } from "@/actions/registry";
import { ActionForm } from "@/components/ActionForm";
import { Field, Select } from "@/components/registry/AssetCapture";
import { NoOrganization } from "@/components/registry/NoOrganization";
import { can } from "@/lib/authz";
import { getAsset, KIND_LABEL } from "@/lib/dal/assets";
import { formatDate, isoDate } from "@/lib/dates";
import { registryOptions } from "@/lib/registry-view";
import { requireVaultMember } from "@/lib/session";
import { ASSET_STATUS_LABEL, ASSET_TRANSITIONS, availableActions, INTERVENTION_STATUS_LABEL } from "@/lib/workflow";

export const metadata: Metadata = { title: "Equipment" };

const ACTION_LABEL: Record<string, string> = { submit: "Submit for review", send_back: "Send back to draft", activate: "Put in service", restore: "Mark as working", retire: "Retire" };

export default async function AssetPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireVaultMember();
  if (ctx.personal) return <NoOrganization title="Equipment" />;
  const { id } = await params;
  const [asset, options] = await Promise.all([getAsset(ctx, id), registryOptions(ctx)]);
  if (!asset) notFound();
  const editable = asset.status !== "RETIRED" && (asset.status === "DRAFT" || asset.status === "PENDING_REVIEW" ? can(ctx, "asset.draft") : can(ctx, "asset.validate"));
  const actions = availableActions(ASSET_TRANSITIONS, asset.status).filter((t) => can(ctx, t.permission));
  const openDeadlines = asset.deadlines.filter((d) => d.status === "PLANNED");
  const today = isoDate(new Date());

  return (
    <main className="mx-auto flex max-w-[1000px] flex-col gap-5 px-5 py-2 md:px-10 md:py-7">
      <div>
        <Link href="/app/assets" className="text-sm text-muted hover:text-accent">← Equipment</Link>
        <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.035em]">{asset.name}</h1>
        <p className="text-sm text-muted">
          {ASSET_STATUS_LABEL[asset.status]} · {asset.site?.name ?? "no site"} · responsible: {asset.owner?.name ?? "nobody yet"}
          {asset.serialNumber && <> · S/N <span className="font-mono">{asset.serialNumber}</span></>}
        </p>
      </div>

      {actions.length > 0 && (
        <section aria-label="Workflow" className="card flex flex-wrap items-end gap-3 p-4">
          {actions.map((t) => (
            <ActionForm key={t.action} action={transitionAssetAction} className="flex-row items-end">
              <input type="hidden" name="assetId" value={asset.id} />
              <input type="hidden" name="action" value={t.action} />
              {t.action === "retire" && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="retire-reason" className="label">Reason</label>
                  <input id="retire-reason" name="reason" className="field min-h-9" maxLength={500} />
                </div>
              )}
              <button type="submit" className={t.action === "retire" ? "btn btn-outline" : "btn btn-ink"}>{ACTION_LABEL[t.action]}</button>
            </ActionForm>
          ))}
        </section>
      )}

      <section aria-labelledby="coverage-title" className="card flex flex-col gap-3 p-5">
        <h2 id="coverage-title" className="text-[15px] font-semibold">Coverage</h2>
        <ul className="flex flex-col gap-2 text-sm">
          {asset.coverages.map((c) => (
            <li key={c.id} className="flex flex-wrap justify-between gap-2">
              <span>{KIND_LABEL[c.kind]}{c.provider && ` · ${c.provider}`}{c.contractRef && ` · ${c.contractRef}`} · {formatDate(c.startsOn)} → {formatDate(c.endsOn)}{c.noticeDays > 0 && ` · notice ${c.noticeDays} days`}</span>
              <span className="flex items-center gap-2">
                <span className={c.status === "PROPOSED" ? "text-[var(--accent)]" : "text-muted"}>{c.status === "PROPOSED" ? (c.proposedByParser ? "Proposed by capture: confirm on validation" : "To confirm on validation") : c.status === "ACTIVE" ? "Active" : "Terminated"}</span>
                {c.status === "PROPOSED" && can(ctx, "asset.draft") && (
                  <ActionForm action={removeProposedCoverageAction}>
                    <input type="hidden" name="coverageId" value={c.id} />
                    <input type="hidden" name="assetId" value={asset.id} />
                    <button type="submit" className="btn btn-ghost min-h-8 text-xs">Remove</button>
                  </ActionForm>
                )}
              </span>
            </li>
          ))}
          {asset.coverages.length === 0 && <li className="text-muted">No coverage recorded.</li>}
        </ul>
        {asset.status !== "RETIRED" && can(ctx, asset.status === "DRAFT" || asset.status === "PENDING_REVIEW" ? "asset.draft" : "coverage.manage") && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Add a coverage</summary>
            <ActionForm action={addCoverageAction} className="mt-3" resetOnSuccess>
              <input type="hidden" name="assetId" value={asset.id} />
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="kind" className="label">Kind</label>
                  <select id="kind" name="kind" className="field" required>
                    {Object.entries(KIND_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
                <Field label="Starts on" name="startsOn" type="date" required />
                <Field label="Ends on" name="endsOn" type="date" required />
                <Field label="Provider" name="provider" />
                <Field label="Contract ref." name="contractRef" />
                <Field label="Notice (days)" name="noticeDays" type="number" defaultValue="0" />
              </div>
              <button type="submit" className="btn btn-ink self-start">Add coverage</button>
            </ActionForm>
          </details>
        )}
      </section>

      <section aria-labelledby="deadlines-title" className="card flex flex-col gap-3 p-5">
        <h2 id="deadlines-title" className="text-[15px] font-semibold">Deadlines</h2>
        <ul className="flex flex-col gap-3 text-sm">
          {asset.deadlines.map((d) => (
            <li key={d.id} className="flex flex-col gap-2 border-t border-line pt-3 first:border-0 first:pt-0">
              <div className="flex flex-wrap justify-between gap-2">
                <span>{d.label} · {formatDate(d.dueOn)}</span>
                <span className="text-muted">{d.status === "PLANNED" ? "Planned" : d.status.charAt(0) + d.status.slice(1).toLowerCase()}{d.reason && ` · ${d.reason}`}</span>
              </div>
              {d.status === "PLANNED" && can(ctx, "deadline.handle") && (
                <div className="flex flex-wrap gap-3">
                  <ActionForm action={handleDeadlineAction} className="flex-row items-end">
                    <input type="hidden" name="deadlineId" value={d.id} /><input type="hidden" name="decision" value="renew" />
                    <Field label="Renew until" name="endsOn" type="date" required />
                    <button className="btn btn-ink min-h-9" type="submit">Renew</button>
                  </ActionForm>
                  <ActionForm action={handleDeadlineAction} className="flex-row items-end">
                    <input type="hidden" name="deadlineId" value={d.id} /><input type="hidden" name="decision" value="postpone" />
                    <Field label="Postpone to" name="dueOn" type="date" required />
                    <Field label="Reason" name="reason" required />
                    <button className="btn btn-outline min-h-9" type="submit">Postpone</button>
                  </ActionForm>
                  <ActionForm action={handleDeadlineAction} className="flex-row items-end">
                    <input type="hidden" name="deadlineId" value={d.id} /><input type="hidden" name="decision" value="expire" />
                    <Field label="Why let it expire" name="reason" required />
                    <button className="btn btn-outline min-h-9" type="submit">Let it expire</button>
                  </ActionForm>
                </div>
              )}
            </li>
          ))}
          {asset.deadlines.length === 0 && <li className="text-muted">{openDeadlines.length === 0 && asset.status === "DRAFT" ? "Deadlines are planned when the equipment goes into service." : "No deadlines."}</li>}
        </ul>
      </section>

      <section aria-labelledby="requests-title" className="card flex flex-col gap-3 p-5">
        <h2 id="requests-title" className="text-[15px] font-semibold">Intervention requests</h2>
        <ul className="flex flex-col gap-2 text-sm">
          {asset.interventions.map((r) => (
            <li key={r.id} className="flex justify-between gap-2">
              <Link href={`/app/requests/${r.id}`} className="hover:text-accent">{r.title} · {formatDate(r.failureDate)}</Link>
              <span className="text-muted">{INTERVENTION_STATUS_LABEL[r.status]}{r.underCoverage && " · under coverage"}</span>
            </li>
          ))}
        </ul>
        {["IN_SERVICE", "BROKEN", "IN_REPAIR"].includes(asset.status) && can(ctx, "intervention.create") && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Report a breakdown</summary>
            <ActionForm action={createInterventionAction} className="mt-3">
              <input type="hidden" name="assetId" value={asset.id} />
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="What happened" name="title" required />
                <Field label="Failure date" name="failureDate" type="date" defaultValue={today} required />
                <Field label="Estimated cost" name="estimatedCost" type="number" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="description" className="label">Details (encrypted)</label>
                <textarea id="description" name="description" className="field min-h-20" maxLength={5000} />
              </div>
              <button type="submit" className="btn btn-ink self-start">Create request</button>
            </ActionForm>
          </details>
        )}
      </section>

      <section aria-labelledby="docs-title" className="card flex flex-col gap-3 p-5">
        <h2 id="docs-title" className="text-[15px] font-semibold">Documents</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {asset.documents.map((d) => (
            <li key={d.id}><a href={`/api/documents/${d.id}`} className="hover:text-accent">{d.filename}</a> <span className="text-muted">· {d.kind.toLowerCase()} · {Math.ceil(d.size / 1024)} KB</span></li>
          ))}
          {asset.documents.length === 0 && <li className="text-muted">No documents.</li>}
        </ul>
        {can(ctx, "document.upload") && asset.status !== "RETIRED" && (
          <ActionForm action={uploadDocumentAction} className="flex-row flex-wrap items-end" resetOnSuccess>
            <input type="hidden" name="assetId" value={asset.id} />
            <select name="kind" aria-label="Document kind" className="field min-h-9 w-auto" defaultValue="WARRANTY">
              <option value="WARRANTY">Warranty</option><option value="INVOICE">Invoice</option><option value="REPORT">Report</option><option value="OTHER">Other</option>
            </select>
            <input type="file" name="file" aria-label="File" accept="application/pdf,image/png,image/jpeg,image/webp" className="text-sm" required />
            <button type="submit" className="btn btn-outline min-h-9">Attach</button>
          </ActionForm>
        )}
      </section>

      {editable && (
        <section aria-labelledby="edit-title" className="card flex flex-col gap-3 p-5">
          <h2 id="edit-title" className="text-[15px] font-semibold">Details</h2>
          <ActionForm action={updateAssetAction}>
            <input type="hidden" name="assetId" value={asset.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" name="name" defaultValue={asset.name} required />
              <Field label="Reference / model" name="reference" defaultValue={asset.reference ?? ""} />
              <Field label="Serial number" name="serialNumber" defaultValue={asset.serialNumber ?? ""} />
              <Field label="Supplier" name="supplier" defaultValue={asset.supplier ?? ""} />
              <Field label="Purchase date" name="purchaseDate" type="date" defaultValue={asset.purchaseDate ? isoDate(asset.purchaseDate) : ""} />
              <Select label="Site" name="siteId" options={options.sites} defaultValue={asset.siteId} />
              <Select label="Responsible" name="ownerId" options={options.members} defaultValue={asset.ownerId} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="notes" className="label">Notes (encrypted)</label>
              <textarea id="notes" name="notes" className="field min-h-20" defaultValue={asset.notes} maxLength={5000} />
            </div>
            <button type="submit" className="btn btn-ink self-start">Save</button>
          </ActionForm>
        </section>
      )}

      {asset.history.length > 0 && (
        <section aria-labelledby="history-title" className="card flex flex-col gap-2 p-5">
          <h2 id="history-title" className="text-[15px] font-semibold">History</h2>
          <ol className="flex flex-col gap-1 text-sm text-muted">
            {asset.history.map((e) => (
              <li key={e.id.toString()}><span className="font-mono text-xs">{e.at.toISOString().slice(0, 16).replace("T", " ")}</span> · {e.action}</li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
