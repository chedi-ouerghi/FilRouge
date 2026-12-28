"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import * as orgs from "@/lib/dal/orgs";
import { db } from "@/lib/db";
import { appUrl, emails, sendEmail } from "@/lib/email";
import { runForm, str, type FormState } from "@/lib/form-state";
import { withTenant } from "@/lib/tenancy";
import { rotateOrgKey } from "@/lib/keys";
import { recordEvent } from "@/lib/audit-events";
import { throttle } from "@/lib/rate-limit";
import { isValidTimeZone } from "@/lib/schedule";
import { requireMember, requireUser } from "@/lib/session";
import { DomainError } from "@/lib/errors";

const tooFast = () => new DomainError("CONFLICT", "Too many attempts in a short time. Try again in a while.");

const ROLE = z.enum(["OWNER", "ADMIN", "MANAGER", "MEMBER", "VIEWER"]);
const name = z.string().trim().min(2, "Give it a name of at least 2 characters.").max(120);
const timeZone = z.string().refine(isValidTimeZone, "Choose a valid time zone.");
const id = z.string().min(1).max(64);
const refresh = () => revalidatePath("/app", "layout");

export async function createOrganizationAction(_: FormState, fd: FormData): Promise<FormState> {
  const { session } = await requireMember();
  const r = await runForm("org.create", async () => {
    if (!(await throttle(`org-create:${session.user.id}`, 5, 3_600_000))) throw tooFast();
    await orgs.createOrganization(session.user.id, { name: name.parse(str(fd, "name")), timeZone: timeZone.parse(str(fd, "timeZone") || "Africa/Tunis") });
  });
  if (r?.ok) {
    refresh();
    redirect("/app/assets");
  }
  return r;
}

export async function switchOrganizationAction(fd: FormData): Promise<void> {
  const { session } = await requireMember();
  await orgs.switchOrganization(session.user.id, id.parse(str(fd, "organizationId")));
  refresh();
  redirect("/app");
}

export async function updateOrganizationAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("org.update", async () => {
    await orgs.updateOrganization(ctx, {
      name: name.parse(str(fd, "name")),
      timeZone: timeZone.parse(str(fd, "timeZone")),
      approvalThreshold: z.coerce.number().min(0).max(1e9).parse(str(fd, "approvalThreshold")),
    });
    refresh();
    return "Organization updated.";
  });
}

export async function inviteAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx, session } = await requireMember();
  return runForm("member.invite", async () => {
    if (!(await throttle(`invite:${ctx.organizationId}`, 30, 3_600_000))) throw tooFast();
    const email = z.email("Enter a valid email address.").parse(str(fd, "email").trim().toLowerCase());
    const { token } = await orgs.inviteMember(ctx, { email, role: ROLE.parse(str(fd, "role")) });
    const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { name: true } });
    await sendEmail({ to: email, ...emails.invite(org.name, session.user.name, appUrl(`/invite?token=${encodeURIComponent(token)}`)) });
    revalidatePath("/app/org");
    return `Invitation sent to ${email}.`;
  });
}

export async function revokeInvitationAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("member.invite_revoke", async () => {
    await orgs.revokeInvitation(ctx, id.parse(str(fd, "invitationId")));
    revalidatePath("/app/org");
    return "Invitation cancelled.";
  });
}

export async function changeRoleAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("member.role", async () => {
    await orgs.changeRole(ctx, id.parse(str(fd, "memberId")), ROLE.parse(str(fd, "role")));
    revalidatePath("/app/org");
    return "Role changed.";
  });
}

export async function removeMemberAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("member.remove", async () => {
    const heir = str(fd, "reassignTo");
    await orgs.removeMember(ctx, id.parse(str(fd, "memberId")), heir ? id.parse(heir) : null);
    revalidatePath("/app/org");
    return "Member removed. Their history stays with the organization.";
  });
}

export async function leaveOrganizationAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  const r = await runForm("member.leave", async () => {
    const heir = str(fd, "reassignTo");
    await orgs.leaveOrganization(ctx, heir ? id.parse(heir) : null);
  });
  if (r?.ok) {
    refresh();
    redirect("/app");
  }
  return r;
}

export async function scheduleDeletionAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("org.delete", async () => {
    const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { name: true } });
    if (str(fd, "confirm").trim() !== org.name) throw new DomainError("RULE", "Type the organization's exact name to confirm.");
    const at = await orgs.scheduleOrganizationDeletion(ctx);
    refresh();
    return `Deletion scheduled. Everything stays exportable until ${at.toISOString().slice(0, 10)}; you can cancel until then.`;
  });
}

export async function cancelDeletionAction(_: FormState): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("org.delete_cancel", async () => {
    await orgs.cancelOrganizationDeletion(ctx);
    refresh();
    return "Deletion cancelled.";
  });
}

export async function rotateKeyAction(_: FormState): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("org.keys.rotate", async () => {
    const version = await withTenant(ctx, "org.keys.rotate", async (tx) => {
      const v = await rotateOrgKey(tx, ctx.organizationId);
      await recordEvent(tx, ctx, { action: "org.key_rotate", entity: "organization", entityId: ctx.organizationId, after: { version: v } });
      return v;
    });
    return `New key version ${version} in use. Run the re-encryption job to move older rows.`;
  });
}

export async function acceptInvitationAction(_: FormState, fd: FormData): Promise<FormState> {
  const session = await requireUser();
  const r = await runForm("member.accept", async () => {
    await orgs.acceptInvitation({ id: session.user.id, email: session.user.email }, z.string().min(10).max(200).parse(str(fd, "token")));
  });
  if (r?.ok) {
    refresh();
    redirect("/app/assets");
  }
  return r;
}
