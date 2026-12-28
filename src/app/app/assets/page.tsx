import type { Metadata } from "next";
import Link from "next/link";
import { AssetCapture } from "@/components/registry/AssetCapture";
import { NoOrganization } from "@/components/registry/NoOrganization";
import { can } from "@/lib/authz";
import { dashboard, KIND_LABEL, listAssets } from "@/lib/dal/assets";
import { daysUntil, formatDate, relativeDays } from "@/lib/dates";
import { money, registryOptions } from "@/lib/registry-view";
import { requireVaultMember } from "@/lib/session";
import { ASSET_STATUS_LABEL, INTERVENTION_STATUS_LABEL } from "@/lib/workflow";

export const metadata: Metadata = { title: "Equipment" };

export default async function AssetsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { ctx } = await requireVaultMember();
  if (ctx.personal) return <NoOrganization title="Equipment" />;
  const { q } = await searchParams;
  const [board, list, options] = await Promise.all([dashboard(ctx), listAssets(ctx, { q }), registryOptions(ctx)]);

  return (
    <main className="mx-auto flex max-w-[1180px] flex-col gap-6 px-5 py-2 md:px-10 md:py-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="eyebrow">Registry</span>
          <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.035em]">Equipment</h1>
        </div>
        <div className="flex gap-2">
          <a href="/api/export/registry" download className="btn btn-outline">Export</a>
          <Link href="/app/requests" className="btn btn-outline">Intervention requests</Link>
        </div>
      </div>

      <dl className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3.5">
        {[
          ["In service", board.byStatus.IN_SERVICE ?? 0],
          ["Broken or in repair", (board.byStatus.BROKEN ?? 0) + (board.byStatus.IN_REPAIR ?? 0)],
          ["To validate", (board.byStatus.DRAFT ?? 0) + (board.byStatus.PENDING_REVIEW ?? 0)],
          ["Deadlines in 90 days", board.deadlines.length],
          [`Repairs paid this year`, money(board.spentThisYear, board.currency)],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-2xl border border-line bg-card p-4">
            <dt className="text-[13px] text-muted">{label}</dt>
            <dd className="mt-1.5 text-[26px] font-semibold tracking-[-0.03em]">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-labelledby="deadlines-title" className="card flex flex-col gap-3 p-5">
          <h2 id="deadlines-title" className="text-[15px] font-semibold">Deadlines (90 days)</h2>
          {board.deadlines.length === 0 ? (
            <p className="text-sm text-muted">Nothing due in the next 90 days.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {board.deadlines.map((d) => (
                <li key={d.id} className="flex justify-between gap-3">
                  <Link href={`/app/assets/${d.asset.id}`} className="hover:text-accent">{d.label} — {d.asset.name}</Link>
                  <span className={d.overdue ? "font-semibold text-[var(--danger)]" : "text-muted"}>{formatDate(d.dueOn)} · {relativeDays(daysUntil(d.dueOn, board.today))}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="attention-title" className="card flex flex-col gap-3 p-5">
          <h2 id="attention-title" className="text-[15px] font-semibold">Needs attention</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {board.open.map((r) => (
              <li key={r.id} className="flex justify-between gap-3">
                <Link href={`/app/requests/${r.id}`} className="hover:text-accent">{r.title} — {r.asset.name}</Link>
                <span className="text-muted">{INTERVENTION_STATUS_LABEL[r.status]}</span>
              </li>
            ))}
            {board.uncovered.map((a) => (
              <li key={a.id} className="flex justify-between gap-3">
                <Link href={`/app/assets/${a.id}`} className="hover:text-accent">{a.name}</Link>
                <span className="text-muted">No active coverage</span>
              </li>
            ))}
            {board.open.length + board.uncovered.length === 0 && <li className="text-muted">Nothing open.</li>}
          </ul>
        </section>
      </div>

      {can(ctx, "asset.draft") && <AssetCapture sites={options.sites} members={options.members} />}

      <section aria-labelledby="list-title" className="card flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="list-title" className="text-[15px] font-semibold">All equipment</h2>
          <form className="flex gap-2" role="search">
            <label htmlFor="asset-q" className="sr-only">Search equipment</label>
            <input id="asset-q" name="q" defaultValue={q} className="field min-h-9" placeholder="Name, reference, serial, supplier" />
            <button className="btn btn-outline min-h-9" type="submit">Search</button>
          </form>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr><th className="py-2 pr-3 font-medium">Name</th><th className="pr-3 font-medium">Status</th><th className="pr-3 font-medium">Site</th><th className="pr-3 font-medium">Responsible</th><th className="font-medium">Coverage</th></tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id} className="border-t border-line">
                  <td className="py-2 pr-3"><Link href={`/app/assets/${a.id}`} className="font-medium hover:text-accent">{a.name}</Link>{a.reference && <span className="ml-2 font-mono text-xs text-muted">{a.reference}</span>}</td>
                  <td className="pr-3">{ASSET_STATUS_LABEL[a.status]}</td>
                  <td className="pr-3">{a.site?.name ?? "—"}</td>
                  <td className="pr-3">{a.owner?.name ?? "—"}</td>
                  <td>{a.coverages[0] ? `${KIND_LABEL[a.coverages[0].kind]} until ${formatDate(a.coverages[0].endsOn)}` : "—"}</td>
                </tr>
              ))}
              {list.length === 0 && <tr><td colSpan={5} className="py-4 text-muted">No equipment yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
