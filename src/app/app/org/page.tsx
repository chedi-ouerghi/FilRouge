import type { Metadata } from "next";
import { archiveSiteAction, createSiteAction } from "@/actions/registry";
import {
  cancelDeletionAction,
  changeRoleAction,
  createOrganizationAction,
  inviteAction,
  leaveOrganizationAction,
  removeMemberAction,
  revokeInvitationAction,
  rotateKeyAction,
  scheduleDeletionAction,
  switchOrganizationAction,
  updateOrganizationAction,
} from "@/actions/org";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/registry/AssetCapture";
import { assignableRoles, can, ROLE_LABEL } from "@/lib/authz";
import { listSites } from "@/lib/dal/assets";
import { DELETION_GRACE_DAYS, getOrganization, listMembers, listMyOrganizations } from "@/lib/dal/orgs";
import { formatDate } from "@/lib/dates";
import { requireVaultMember } from "@/lib/session";

export const metadata: Metadata = { title: "Organization" };

export default async function OrgPage() {
  const { ctx } = await requireVaultMember();
  const [mine, org, team, sites] = await Promise.all([
    listMyOrganizations(ctx.userId),
    getOrganization(ctx),
    ctx.personal ? null : listMembers(ctx),
    ctx.personal ? [] : listSites(ctx),
  ]);
  const roles = assignableRoles(ctx.role);
  const heirs = team?.members.filter((m) => m.role !== "VIEWER") ?? [];

  return (
    <main className="mx-auto flex max-w-[900px] flex-col gap-5 px-5 py-2 md:px-10 md:py-7">
      <div>
        <span className="eyebrow">{ctx.personal ? "Personal space" : ROLE_LABEL[ctx.role]}</span>
        <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.035em]">{org.name}</h1>
        {org.status === "PENDING_DELETION" && org.deletionScheduledAt && (
          <p role="alert" className="mt-2 text-sm text-[var(--danger)]">
            Scheduled for deletion: read-only, everything stays exportable until {formatDate(new Date(org.deletionScheduledAt.getTime() + DELETION_GRACE_DAYS * 86_400_000))}.
          </p>
        )}
      </div>

      <section aria-labelledby="switch-title" className="card flex flex-col gap-3 p-5">
        <h2 id="switch-title" className="text-[15px] font-semibold">Your spaces</h2>
        <ul className="flex flex-col gap-2 text-sm">
          {mine.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-2">
              <span>{o.name} <span className="text-muted">· {o.personal ? "private" : ROLE_LABEL[o.role]}</span></span>
              {o.id === ctx.organizationId ? (
                <span className="text-muted">current</span>
              ) : (
                <form action={switchOrganizationAction}>
                  <input type="hidden" name="organizationId" value={o.id} />
                  <button type="submit" className="btn btn-outline min-h-8 text-xs">Open</button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <details>
          <summary className="cursor-pointer text-sm font-semibold">Create an organization</summary>
          <ActionForm action={createOrganizationAction} className="mt-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" name="name" required />
              <Field label="Time zone" name="timeZone" defaultValue="Africa/Tunis" />
            </div>
            <button type="submit" className="btn btn-ink self-start">Create</button>
          </ActionForm>
        </details>
      </section>

      {!ctx.personal && team && (
        <>
          {can(ctx, "org.update") && (
            <section aria-labelledby="settings-title" className="card flex flex-col gap-3 p-5">
              <h2 id="settings-title" className="text-[15px] font-semibold">Settings</h2>
              <ActionForm action={updateOrganizationAction}>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Name" name="name" defaultValue={org.name} required />
                  <Field label="Time zone (reminders at 08:00 local)" name="timeZone" defaultValue={org.timeZone} />
                  <Field label={`Approval threshold (${org.currency})`} name="approvalThreshold" type="number" defaultValue={org.approvalThreshold.toString()} />
                </div>
                <button type="submit" className="btn btn-ink self-start">Save</button>
              </ActionForm>
            </section>
          )}

          <section aria-labelledby="members-title" className="card flex flex-col gap-3 p-5">
            <h2 id="members-title" className="text-[15px] font-semibold">Members</h2>
            <ul className="flex flex-col gap-3 text-sm">
              {team.members.map((m) => (
                <li key={m.id} className="flex flex-wrap items-end justify-between gap-2 border-t border-line pt-3 first:border-0 first:pt-0">
                  <span>{m.user.name} <span className="text-muted">· {m.user.email} · {ROLE_LABEL[m.role]}</span></span>
                  {can(ctx, "member.manage") && m.user.id !== ctx.userId && (
                    <span className="flex flex-wrap items-end gap-2">
                      <ActionForm action={changeRoleAction} className="flex-row items-end">
                        <input type="hidden" name="memberId" value={m.id} />
                        <select name="role" aria-label={`Role of ${m.user.name}`} className="field min-h-8 w-auto text-xs" defaultValue={m.role}>
                          {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </select>
                        <button type="submit" className="btn btn-outline min-h-8 text-xs">Change</button>
                      </ActionForm>
                      <ActionForm action={removeMemberAction} className="flex-row items-end">
                        <input type="hidden" name="memberId" value={m.id} />
                        <select name="reassignTo" aria-label={`Give ${m.user.name}'s equipment to`} className="field min-h-8 w-auto text-xs" defaultValue="">
                          <option value="">Their equipment goes to…</option>
                          {heirs.filter((h) => h.user.id !== m.user.id).map((h) => <option key={h.user.id} value={h.user.id}>{h.user.name}</option>)}
                        </select>
                        <button type="submit" className="btn btn-outline min-h-8 text-xs">Remove</button>
                      </ActionForm>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {team.invitations.length > 0 && (
              <>
                <h3 className="text-sm font-semibold">Pending invitations</h3>
                <ul className="flex flex-col gap-2 text-sm">
                  {team.invitations.map((i) => (
                    <li key={i.id} className="flex items-center justify-between gap-2">
                      <span>{i.email} <span className="text-muted">· {ROLE_LABEL[i.role]} · until {formatDate(i.expiresAt)}</span></span>
                      {can(ctx, "member.invite") && (
                        <ActionForm action={revokeInvitationAction}>
                          <input type="hidden" name="invitationId" value={i.id} />
                          <button type="submit" className="btn btn-ghost min-h-8 text-xs">Cancel</button>
                        </ActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {can(ctx, "member.invite") && (
              <ActionForm action={inviteAction} className="flex-row flex-wrap items-end" resetOnSuccess label="Invite someone">
                <Field label="Email" name="email" type="email" required />
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="invite-role" className="label">Role</label>
                  <select id="invite-role" name="role" className="field" defaultValue="MEMBER">
                    {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                  </select>
                </div>
                <button type="submit" className="btn btn-ink">Send invitation</button>
              </ActionForm>
            )}
          </section>

          <section aria-labelledby="sites-title" className="card flex flex-col gap-3 p-5">
            <h2 id="sites-title" className="text-[15px] font-semibold">Sites</h2>
            <ul className="flex flex-col gap-2 text-sm">
              {sites.map((s) => (
                <li key={s.id} className="flex items-center justify-between">
                  <span>{s.name}{s.address && <span className="text-muted"> · {s.address}</span>}</span>
                  {can(ctx, "site.manage") && (
                    <ActionForm action={archiveSiteAction}>
                      <input type="hidden" name="siteId" value={s.id} />
                      <button type="submit" className="btn btn-ghost min-h-8 text-xs">Archive</button>
                    </ActionForm>
                  )}
                </li>
              ))}
              {sites.length === 0 && <li className="text-muted">Add a site before putting equipment in service.</li>}
            </ul>
            {can(ctx, "site.manage") && (
              <ActionForm action={createSiteAction} className="flex-row flex-wrap items-end" resetOnSuccess>
                <Field label="Site name" name="name" required />
                <Field label="Address" name="address" />
                <button type="submit" className="btn btn-ink">Add site</button>
              </ActionForm>
            )}
          </section>

          <section aria-labelledby="danger-title" className="card flex flex-col gap-3 border-[var(--danger-line)] p-5">
            <h2 id="danger-title" className="text-[15px] font-semibold">Leaving and deleting</h2>
            <ActionForm action={leaveOrganizationAction} className="flex-row flex-wrap items-end">
              <select name="reassignTo" aria-label="Give my equipment to" className="field w-auto" defaultValue="">
                <option value="">My equipment goes to…</option>
                {heirs.filter((h) => h.user.id !== ctx.userId).map((h) => <option key={h.user.id} value={h.user.id}>{h.user.name}</option>)}
              </select>
              <button type="submit" className="btn btn-outline">Leave this organization</button>
            </ActionForm>
            {ctx.role === "OWNER" && org.status === "ACTIVE" && (
              <>
                <ActionForm action={rotateKeyAction}><button type="submit" className="btn btn-outline self-start">Rotate the encryption key</button></ActionForm>
                <ActionForm action={scheduleDeletionAction} className="flex-row flex-wrap items-end">
                  <Field label={`Type “${org.name}” to delete it after ${DELETION_GRACE_DAYS} days`} name="confirm" required />
                  <button type="submit" className="btn btn-outline text-[var(--danger)]">Delete organization</button>
                </ActionForm>
              </>
            )}
            {ctx.role === "OWNER" && org.status === "PENDING_DELETION" && (
              <ActionForm action={cancelDeletionAction}><button type="submit" className="btn btn-ink self-start">Cancel the deletion</button></ActionForm>
            )}
          </section>
        </>
      )}
    </main>
  );
}
