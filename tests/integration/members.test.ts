import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as orgs from "@/lib/dal/orgs";
import { db } from "@/lib/db";
import { withSystem, withTenant, type TenantCtx } from "@/lib/tenancy";
import { addMember, cleanup, ctxIn, makeOrg, makeUser, personal, type TestUser } from "../helpers";

let owner: TestUser;
let admin: TestUser;
let tech: TestUser;
let ownerCtx: TenantCtx;
let adminCtx: TenantCtx;
let techCtx: TenantCtx;
let orgId = "";

beforeAll(async () => {
  owner = await makeUser("Owner");
  admin = await makeUser("Admin");
  tech = await makeUser("Tech");
  orgId = await makeOrg(owner, "Hôtel Sidi Bou");
  ownerCtx = await ctxIn(orgId, owner);
  adminCtx = await addMember(orgId, admin, "ADMIN");
  techCtx = await addMember(orgId, tech, "MEMBER");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const memberId = async (u: TestUser) => (await db.member.findUniqueOrThrow({ where: { organizationId_userId: { organizationId: orgId, userId: u.id } } })).id;

describe("invitations", () => {
  it("lets an admin invite and the right person accept, once", async () => {
    const guest = await makeUser("Guest");
    const { token } = await orgs.inviteMember(adminCtx, { email: guest.email.toUpperCase(), role: "MANAGER" });
    expect(await orgs.previewInvitation(token)).toMatchObject({ organization: "Hôtel Sidi Bou", role: "MANAGER" });
    const stranger = await makeUser("Stranger");
    await expect(orgs.acceptInvitation(stranger, token)).rejects.toThrow("another email");
    expect(await orgs.acceptInvitation(guest, token)).toBe(orgId);
    expect((await ctxIn(orgId, guest)).role).toBe("MANAGER");
    await expect(orgs.acceptInvitation(guest, token)).rejects.toThrow("no longer valid");
    expect(await orgs.previewInvitation(token)).toBeNull();
  });

  it("never stores the token, and a new invitation replaces the old one", async () => {
    const { token: first } = await orgs.inviteMember(adminCtx, { email: "late@test.local", role: "MEMBER" });
    const { token: second } = await orgs.inviteMember(adminCtx, { email: "late@test.local", role: "MEMBER" });
    expect(await db.invitation.count({ where: { tokenHash: { in: [first, second] } } })).toBe(0);
    expect(await orgs.previewInvitation(first)).toBeNull();
    expect(await orgs.previewInvitation(second)).not.toBeNull();
  });

  it("refuses expired tokens, made-up tokens and invitations from a member", async () => {
    const { token, invitationId } = await orgs.inviteMember(adminCtx, { email: "old@test.local", role: "MEMBER" });
    await db.invitation.update({ where: { id: invitationId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await orgs.previewInvitation(token)).toBeNull();
    expect(await orgs.previewInvitation("made-up")).toBeNull();
    await expect(orgs.inviteMember(techCtx, { email: "x@test.local", role: "MEMBER" })).rejects.toThrow("role");
  });

  it("stops an admin from inviting an owner, and anyone from inviting into a personal space", async () => {
    await expect(orgs.inviteMember(adminCtx, { email: "boss@test.local", role: "OWNER" })).rejects.toThrow("can't give that role");
    await expect(orgs.inviteMember(await personal(owner), { email: "a@test.local", role: "MEMBER" })).rejects.toThrow("personal space");
  });
});

describe("roles (R12: at least one owner)", () => {
  it("refuses to demote the last owner", async () => {
    await expect(orgs.changeRole(ownerCtx, await memberId(owner), "ADMIN")).rejects.toThrow("at least one owner");
  });

  it("keeps ownership changes with owners", async () => {
    await expect(orgs.changeRole(adminCtx, await memberId(tech), "OWNER")).rejects.toThrow("Only an owner");
    await expect(orgs.changeRole(adminCtx, await memberId(owner), "MEMBER")).rejects.toThrow("Only an owner");
    await orgs.changeRole(adminCtx, await memberId(tech), "MANAGER");
    expect((await ctxIn(orgId, tech)).role).toBe("MANAGER");
    await orgs.changeRole(adminCtx, await memberId(tech), "MEMBER");
  });

  it("refuses to remove the last owner", async () => {
    await expect(orgs.removeMember(ownerCtx, await memberId(owner), null)).rejects.toThrow("at least one owner");
  });
});

describe("removing a member (R11)", () => {
  it("needs a new owner for their equipment and open requests, then keeps everything", async () => {
    const leaver = await makeUser("Leaver");
    const leaverCtx = await addMember(orgId, leaver, "MEMBER");
    const asset = await withTenant(leaverCtx, "asset.draft", (tx) =>
      tx.asset.create({ data: { organizationId: orgId, name: "Autoclave", ownerId: leaver.id, createdById: leaver.id } }),
    );
    await expect(orgs.removeMember(adminCtx, await memberId(leaver), null)).rejects.toThrow("Reassign");
    await expect(orgs.removeMember(adminCtx, await memberId(leaver), leaver.id)).rejects.toThrow("someone other");
    await orgs.removeMember(adminCtx, await memberId(leaver), tech.id);

    const after = await withSystem((tx) => tx.asset.findUniqueOrThrow({ where: { id: asset.id } }));
    expect(after.ownerId).toBe(tech.id);
    // Access is gone on the very next request: the context falls back to their personal space.
    expect((await ctxIn(orgId, leaver)).personal).toBe(true);
    const events = await withSystem((tx) => tx.auditEvent.findMany({ where: { organizationId: orgId, action: "member.remove" } }));
    expect(events).toHaveLength(1);
  });

  it("keeps the organization's data when a member deletes their account", async () => {
    const quitter = await makeUser("Quitter");
    await addMember(orgId, quitter, "MEMBER");
    const before = await withSystem((tx) => tx.auditEvent.count({ where: { organizationId: orgId } }));
    await db.user.delete({ where: { id: quitter.id } });
    expect(await withSystem((tx) => tx.auditEvent.count({ where: { organizationId: orgId } }))).toBe(before);
    expect(await db.organization.findUnique({ where: { id: orgId } })).not.toBeNull();
  });

  it("blocks account deletion for the last owner of an organization", async () => {
    expect(await orgs.orgsBlockingAccountDeletion(owner.id)).toEqual(["Hôtel Sidi Bou"]);
    expect(await orgs.orgsBlockingAccountDeletion(admin.id)).toEqual([]);
  });
});

describe("audit trail (R13)", () => {
  it("is append-only, even for the database owner", async () => {
    await expect(withSystem((tx) => tx.auditEvent.updateMany({ where: { organizationId: orgId }, data: { action: "rewritten" } }))).rejects.toThrow("append-only");
    await expect(withSystem((tx) => tx.auditEvent.deleteMany({ where: { organizationId: orgId } }))).rejects.toThrow("append-only");
  });
});

describe("organization deletion (R14)", () => {
  it("goes read-only for 30 days, then the purge erases data and keys", async () => {
    const boss = await makeUser("Boss");
    const doomed = await makeOrg(boss, "Atelier Doomed");
    const bossCtx = await ctxIn(doomed, boss);
    await withTenant(bossCtx, "asset.draft", (tx) => tx.asset.create({ data: { organizationId: doomed, name: "Lathe" } }));
    await orgs.scheduleOrganizationDeletion(bossCtx);

    const readOnly = await ctxIn(doomed, boss);
    expect(readOnly.orgStatus).toBe("PENDING_DELETION");
    await expect(withTenant(readOnly, "asset.draft", async () => null)).rejects.toThrow("read-only");
    await expect(withTenant(readOnly, "data.export", async () => "ok")).resolves.toBe("ok");

    expect(await orgs.purgeDueOrganizations(new Date())).toBe(0);
    const later = new Date(Date.now() + 31 * 86_400_000);
    expect(await orgs.purgeDueOrganizations(later)).toBeGreaterThanOrEqual(1);
    expect(await db.organization.findUnique({ where: { id: doomed } })).toBeNull();
    expect(await withSystem((tx) => tx.organizationKey.count({ where: { organizationId: doomed } }))).toBe(0);
    expect(await withSystem((tx) => tx.asset.count({ where: { organizationId: doomed } }))).toBe(0);
  });
});
