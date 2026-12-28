"use client";
import { useActionState, useState } from "react";
import { createAssetAction, proposeAssetAction } from "@/actions/registry";
import { ActionForm } from "@/components/ActionForm";
import type { AssetProposal } from "@/lib/asset-capture";

type Option = { id: string; name: string };
const KINDS = [
  ["WARRANTY", "Warranty"],
  ["MAINTENANCE", "Maintenance contract"],
  ["INSURANCE", "Insurance"],
  ["INSPECTION", "Mandatory inspection"],
] as const;

/** Paste an invoice line → a proposal you correct → a draft. Nothing is in service before a manager validates it. */
export function AssetCapture({ sites, members }: { sites: Option[]; members: Option[] }) {
  const [proposed, propose, pending] = useActionState(proposeAssetAction, null);
  const [manual, setManual] = useState(false);
  const p: AssetProposal | undefined = proposed && "proposal" in proposed ? proposed.proposal : undefined;
  const show = Boolean(p) || manual;

  return (
    <section aria-labelledby="capture-title" className="card flex flex-col gap-4 p-5">
      <div>
        <h2 id="capture-title" className="text-lg font-semibold">Add equipment</h2>
        <p className="text-sm text-muted">Paste a line from an invoice or a warranty card, in English or French. You check every field before saving.</p>
      </div>
      <form action={propose} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="sentence" className="sr-only">Invoice or warranty text</label>
        <input id="sentence" name="sentence" className="field flex-1" maxLength={1000} placeholder="Autoclave Melag bought from Medisoft on 12/03/2026, warranty 2 years, S/N MLG-88231" />
        <button type="submit" className="btn btn-outline" disabled={pending}>Read it</button>
        <button type="button" className="btn btn-ghost" onClick={() => setManual(true)}>Fill by hand</button>
      </form>
      {proposed?.error && <p role="alert" className="text-sm text-[var(--danger)]">{proposed.error}</p>}

      {show && (
        <ActionForm action={createAssetAction} key={JSON.stringify(p ?? {})} label="New equipment draft">
          <input type="hidden" name="fromParser" value={p ? "1" : "0"} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" name="name" defaultValue={p?.name} required />
            <Field label="Reference / model" name="reference" defaultValue={p?.reference} />
            <Field label="Serial number" name="serialNumber" defaultValue={p?.serialNumber} />
            <Field label="Supplier" name="supplier" defaultValue={p?.supplier} />
            <Field label="Purchase date" name="purchaseDate" type="date" defaultValue={p?.purchaseDate} />
            <Select label="Site" name="siteId" options={sites} />
            <Select label="Responsible" name="ownerId" options={members} />
          </div>
          <fieldset className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-3">
            <legend className="label px-1">Coverage {p?.coverage ? "(proposed: check the dates)" : "(optional)"}</legend>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="coverage.kind" className="label">Kind</label>
              <select id="coverage.kind" name="coverage.kind" className="field" defaultValue={p?.coverage?.kind ?? ""}>
                <option value="">None</option>
                {KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <Field label="Starts on" name="coverage.startsOn" type="date" defaultValue={p?.coverage?.startsOn} />
            <Field label="Ends on" name="coverage.endsOn" type="date" defaultValue={p?.coverage?.endsOn} />
            <Field label="Provider" name="coverage.provider" defaultValue={p?.coverage?.provider} />
            <Field label="Contract ref." name="coverage.contractRef" />
            <Field label="Notice (days)" name="coverage.noticeDays" type="number" defaultValue={String(p?.coverage?.noticeDays ?? 0)} />
          </fieldset>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="notes" className="label">Notes (encrypted)</label>
            <textarea id="notes" name="notes" className="field min-h-20" maxLength={5000} />
          </div>
          <button type="submit" className="btn btn-ink self-start">Save draft</button>
        </ActionForm>
      )}
    </section>
  );
}

export function Field({ label, name, type = "text", defaultValue, required }: { label: string; name: string; type?: string; defaultValue?: string; required?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={name} className="label">{label}</label>
      <input id={name} name={name} type={type} defaultValue={defaultValue ?? ""} required={required} className="field" />
    </div>
  );
}

export function Select({ label, name, options, defaultValue }: { label: string; name: string; options: Option[]; defaultValue?: string | null }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={name} className="label">{label}</label>
      <select id={name} name={name} className="field" defaultValue={defaultValue ?? ""}>
        <option value="">Not set</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </div>
  );
}
