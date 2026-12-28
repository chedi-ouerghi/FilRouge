import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as assets from "@/lib/dal/assets";
import * as iv from "@/lib/dal/interventions";
import { db } from "@/lib/db";
import { addDays, isoDate } from "@/lib/dates";
import { todayIn } from "@/lib/schedule";
import { withSystem, type TenantCtx } from "@/lib/tenancy";
import { addMember, cleanup, ctxIn, makeOrg, makeUser, type TestUser } from "../helpers";

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);
// Calendar days in the organization's time zone (Africa/Tunis), like the app computes them.
const today = isoDate(todayIn("Africa/Tunis"));
const inDays = (n: number) => isoDate(addDays(today, n));

let owner: TestUser;
let manager: TestUser;
let manager2: TestUser;
let tech: TestUser;
let ownerCtx: TenantCtx;
let managerCtx: TenantCtx;
let manager2Ctx: TenantCtx;
let techCtx: TenantCtx;
let viewerCtx: TenantCtx;
let rivalCtx: TenantCtx;
let orgId = "";
let siteId = "";

beforeAll(async () => {
  owner = await makeUser("Owner");
  manager = await makeUser("Manager");
  manager2 = await makeUser("Manager2");
  tech = await makeUser("Tech");
  const viewer = await makeUser("Viewer");
  const rival = await makeUser("Rival");
  orgId = await makeOrg(owner, "Clinique Pasteur");
  ownerCtx = await ctxIn(orgId, owner);
  managerCtx = await addMember(orgId, manager, "MANAGER");
  manager2Ctx = await addMember(orgId, manager2, "MANAGER");
  techCtx = await addMember(orgId, tech, "MEMBER");
  viewerCtx = await addMember(orgId, viewer, "VIEWER");
  const rivalOrg = await makeOrg(rival, "Clinique Rivale");
  rivalCtx = await ctxIn(rivalOrg, rival);
  siteId = (await assets.createSite(managerCtx, { name: "Bloc opératoire" })).id;
  await db.organization.update({ where: { id: orgId }, data: { approvalThreshold: 300 } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const events = (entityId: string) => withSystem((tx) => tx.auditEvent.findMany({ where: { organizationId: orgId, entityId }, orderBy: { id: "asc" } }));

async function inService(name: string, coverage?: assets.CoverageInput) {
  const a = await assets.createAsset(techCtx, { name, siteId, ownerId: tech.id }, coverage);
  await assets.transitionAsset(managerCtx, a.id, "activate");
  return a;
}

describe("equipment: capture, validation, retirement", () => {
  it("is born as a draft with a proposed coverage that plans nothing (R3)", async () => {
    const a = await assets.createAsset(techCtx, { name: "Autoclave Melag", reference: "MLG-23V", serialNumber: "mlg-88231" }, { kind: "WARRANTY", startsOn: "2026-03-12", endsOn: inDays(400), fromParser: true });
    const full = await assets.getAsset(managerCtx, a.id);
    expect(full).toMatchObject({ status: "DRAFT", serialNumber: "MLG-88231" });
    expect(full!.coverages[0]).toMatchObject({ status: "PROPOSED", proposedByParser: true });
    expect(full!.deadlines).toEqual([]);
    expect(await withSystem((tx) => tx.reminder.count({ where: { deadline: { assetId: a.id } } }))).toBe(0);
  });

  it("refuses a coverage that ends before it starts, in code and in the database (R3)", async () => {
    await expect(assets.createAsset(techCtx, { name: "X" }, { kind: "WARRANTY", startsOn: "2027-01-02", endsOn: "2027-01-01" })).rejects.toThrow("end before it starts");
    const a = await assets.createAsset(techCtx, { name: "Y" });
    await expect(
      withSystem((tx) => tx.coverage.create({ data: { organizationId: orgId, assetId: a.id, kind: "WARRANTY", startsOn: new Date("2027-01-02"), endsOn: new Date("2027-01-01") } })),
    ).rejects.toThrow(/Coverage_dates_check/);
  });

  it("needs a site and a responsible member to go into service (R2)", async () => {
    const a = await assets.createAsset(techCtx, { name: "Monitor" });
    await expect(assets.transitionAsset(managerCtx, a.id, "activate")).rejects.toThrow("site");
    await assets.updateAsset(techCtx, a.id, { name: "Monitor", siteId });
    await expect(assets.transitionAsset(managerCtx, a.id, "activate")).rejects.toThrow("responsible");
    await expect(assets.updateAsset(techCtx, a.id, { name: "Monitor", siteId, ownerId: rivalCtx.userId })).rejects.toThrow("member");
  });

  it("lets only a manager validate; validation confirms coverages and plans deadlines and reminders", async () => {
    const a = await assets.createAsset(techCtx, { name: "Ascenseur", siteId, ownerId: tech.id }, { kind: "MAINTENANCE", startsOn: today, endsOn: inDays(60), noticeDays: 30 });
    await assets.transitionAsset(techCtx, a.id, "submit");
    await expect(assets.transitionAsset(techCtx, a.id, "activate")).rejects.toThrow("role");
    await assets.transitionAsset(managerCtx, a.id, "activate");
    const full = await assets.getAsset(managerCtx, a.id);
    expect(full!.status).toBe("IN_SERVICE");
    expect(full!.coverages[0]!.status).toBe("ACTIVE");
    expect(full!.deadlines.map((d) => d.kind).sort()).toEqual(["COVERAGE_END", "NOTICE"]);
    const reminders = await withSystem((tx) => tx.reminder.findMany({ where: { deadline: { assetId: a.id } } }));
    // End in 60 days and notice in 30 days: -30, -7 and 0 to the tech for each; 0 to owner and managers; +7 to admins.
    const toTech = reminders.filter((r) => r.recipientId === tech.id).map((r) => r.offsetDays).sort((x, y) => x! - y!);
    expect(toTech).toEqual([-30, -30, -7, -7, 0, 0]);
    expect(reminders.some((r) => r.offsetDays === 7 && r.recipientId === owner.id)).toBe(true);
    expect(reminders.some((r) => r.offsetDays === 7 && r.recipientId === tech.id)).toBe(false);
    // Unique (deadline, offset, recipient) in the database (R4).
    const r0 = reminders[0]!;
    await expect(withSystem((tx) => tx.reminder.create({ data: { organizationId: orgId, deadlineId: r0.deadlineId, offsetDays: r0.offsetDays, recipientId: r0.recipientId, fireAt: new Date() } }))).rejects.toThrow();
    expect((await events(a.id)).map((e) => e.action)).toEqual(["asset.create", "asset.submit", "asset.refused", "asset.activate"]);
  });

  it("refuses and audits a move that isn't in the table (R9)", async () => {
    const a = await assets.createAsset(techCtx, { name: "Scanner" });
    await expect(assets.transitionAsset(managerCtx, a.id, "restore")).rejects.toThrow("can't be");
    expect((await events(a.id)).at(-1)).toMatchObject({ action: "asset.refused", after: { attempted: "restore", code: "INVALID_TRANSITION", rule: "R9" } });
  });

  it("retiring cancels future reminders and keeps the history (R10)", async () => {
    const a = await inService("Old fridge", { kind: "WARRANTY", startsOn: today, endsOn: inDays(20) });
    await expect(assets.transitionAsset(techCtx, a.id, "retire")).rejects.toThrow("role");
    await assets.transitionAsset(managerCtx, a.id, "retire", { reason: "Replaced" });
    const pending = await withSystem((tx) => tx.reminder.count({ where: { deadline: { assetId: a.id }, status: "PENDING" } }));
    expect(pending).toBe(0);
    const full = await assets.getAsset(managerCtx, a.id);
    expect(full!.status).toBe("RETIRED");
    expect(full!.deadlines.every((d) => d.status === "CANCELLED")).toBe(true);
    await expect(assets.updateAsset(managerCtx, a.id, { name: "Renamed" })).rejects.toThrow("history");
    expect(await withSystem((tx) => tx.asset.count({ where: { id: a.id } }))).toBe(1);
  });
});

describe("deadlines: renew, postpone, expire", () => {
  it("renews into a new coverage with new deadlines, and audits it", async () => {
    const a = await inService("Contrat climatisation", { kind: "MAINTENANCE", startsOn: today, endsOn: inDays(10) });
    const d = (await assets.getAsset(managerCtx, a.id))!.deadlines[0]!;
    await expect(assets.handleDeadline(techCtx, d.id, { kind: "renew", endsOn: inDays(375) })).rejects.toThrow("role");
    await assets.handleDeadline(managerCtx, d.id, { kind: "renew", endsOn: inDays(375) });
    const full = (await assets.getAsset(managerCtx, a.id))!;
    expect(full.coverages).toHaveLength(2);
    expect(full.deadlines.find((x) => x.id === d.id)!.status).toBe("HANDLED");
    expect(full.deadlines.filter((x) => x.status === "PLANNED")).toHaveLength(1);
    await expect(assets.handleDeadline(managerCtx, d.id, { kind: "expire", reason: "x" })).rejects.toThrow("already handled");
  });

  it("needs a reason to postpone or let expire, and re-plans reminders on the new date", async () => {
    const a = await inService("Extincteurs", { kind: "INSPECTION", startsOn: today, endsOn: inDays(5) });
    const d = (await assets.getAsset(managerCtx, a.id))!.deadlines[0]!;
    await expect(assets.handleDeadline(managerCtx, d.id, { kind: "postpone", dueOn: inDays(30), reason: " " })).rejects.toThrow("reason");
    await assets.handleDeadline(managerCtx, d.id, { kind: "postpone", dueOn: inDays(30), reason: "Inspector booked" });
    const full = (await assets.getAsset(managerCtx, a.id))!;
    const next = full.deadlines.find((x) => x.status === "PLANNED")!;
    expect(isoDate(next.dueOn)).toBe(inDays(30));
    expect(await withSystem((tx) => tx.reminder.count({ where: { deadlineId: d.id, status: "PENDING" } }))).toBe(0);
    expect(await withSystem((tx) => tx.reminder.count({ where: { deadlineId: next.id, status: "PENDING" } }))).toBeGreaterThan(0);
  });
});

describe("intervention requests", () => {
  it("runs the whole flow: covered breakdown, auto-approval, vendor, closure with a document", async () => {
    const a = await inService("Échographe", { kind: "WARRANTY", startsOn: inDays(-100), endsOn: inDays(200) });
    const req = await iv.createIntervention(techCtx, { assetId: a.id, title: "Écran noir", description: "Ne s'allume plus", failureDate: today, estimatedCost: 2000 });
    const submitted = await iv.moveIntervention(techCtx, req.id, { action: "submit" });
    // R6: under warranty on the failure date → approved without a manager, even above the threshold.
    expect(submitted).toMatchObject({ status: "APPROVED", underCoverage: true, autoApproved: true });
    expect((await assets.getAsset(managerCtx, a.id))!.status).toBe("BROKEN");

    await expect(iv.moveIntervention(techCtx, req.id, { action: "dispatch" })).rejects.toThrow("role");
    await iv.moveIntervention(managerCtx, req.id, { action: "dispatch" });
    expect((await assets.getAsset(managerCtx, a.id))!.status).toBe("IN_REPAIR");
    await iv.moveIntervention(managerCtx, req.id, { action: "resolve" });

    // R8: no closing without a document.
    await expect(iv.moveIntervention(managerCtx, req.id, { action: "close", actualCost: 0, outcome: "IN_SERVICE" })).rejects.toThrow("report or invoice");
    await iv.uploadDocument(techCtx, { interventionId: req.id, kind: "REPORT", filename: "rapport.pdf", bytes: PDF });
    await iv.moveIntervention(managerCtx, req.id, { action: "close", actualCost: 0, outcome: "IN_SERVICE" });
    expect((await assets.getAsset(managerCtx, a.id))!.status).toBe("IN_SERVICE");

    const full = await iv.getIntervention(managerCtx, req.id);
    expect(full).toMatchObject({ status: "CLOSED", description: "Ne s'allume plus" });
    // Every move, the refused ones included (R9), in order.
    expect(full!.history.map((e) => e.action)).toEqual([
      "intervention.create",
      "intervention.auto_approve",
      "intervention.refused",
      "intervention.dispatch",
      "intervention.resolve",
      "intervention.refused",
      "document.upload",
      "intervention.close",
    ]);
  });

  it("freezes the coverage decision at submission (R6)", async () => {
    const a = await inService("Pompe", { kind: "WARRANTY", startsOn: inDays(-30), endsOn: inDays(30) });
    const req = await iv.createIntervention(techCtx, { assetId: a.id, title: "Fuite", failureDate: today, estimatedCost: 50 });
    await iv.moveIntervention(techCtx, req.id, { action: "submit" });
    // Changing the coverage afterwards doesn't rewrite the decision.
    await withSystem((tx) => tx.coverage.updateMany({ where: { assetId: a.id }, data: { endsOn: new Date(inDays(-60)), startsOn: new Date(inDays(-90)) } }));
    expect(await iv.getIntervention(managerCtx, req.id)).toMatchObject({ underCoverage: true, status: "APPROVED" });
  });

  it("needs another manager above the threshold and outside coverage (R7)", async () => {
    const a = await inService("Groupe électrogène");
    const req = await iv.createIntervention(managerCtx, { assetId: a.id, title: "Panne démarreur", failureDate: today, estimatedCost: 1200 });
    expect(await iv.moveIntervention(managerCtx, req.id, { action: "submit" })).toMatchObject({ status: "SUBMITTED", underCoverage: false, autoApproved: false });
    await expect(iv.moveIntervention(managerCtx, req.id, { action: "approve" })).rejects.toThrow("Another manager");
    await expect(iv.moveIntervention(techCtx, req.id, { action: "approve" })).rejects.toThrow("role");
    await expect(iv.moveIntervention(manager2Ctx, req.id, { action: "reject", note: "" })).rejects.toThrow("why");
    expect(await iv.moveIntervention(manager2Ctx, req.id, { action: "approve", note: "OK, devis reçu" })).toMatchObject({ status: "APPROVED", decidedById: manager2.id });
  });

  it("auto-approves small repairs under the threshold, and a rejection puts the equipment back", async () => {
    const small = await inService("Fauteuil");
    const r1 = await iv.createIntervention(techCtx, { assetId: small.id, title: "Roulette", failureDate: today, estimatedCost: 80 });
    expect(await iv.moveIntervention(techCtx, r1.id, { action: "submit" })).toMatchObject({ status: "APPROVED", autoApproved: true, underCoverage: false });

    const big = await inService("Radiologie");
    const r2 = await iv.createIntervention(techCtx, { assetId: big.id, title: "Tube", failureDate: today, estimatedCost: 9000 });
    await iv.moveIntervention(techCtx, r2.id, { action: "submit" });
    expect((await assets.getAsset(managerCtx, big.id))!.status).toBe("BROKEN");
    await iv.moveIntervention(managerCtx, r2.id, { action: "reject", note: "Hors budget, on remplace" });
    expect((await assets.getAsset(managerCtx, big.id))!.status).toBe("IN_SERVICE");
  });

  it("refuses requests on drafts, future failure dates and fake files", async () => {
    const draft = await assets.createAsset(techCtx, { name: "Draft thing" });
    await expect(iv.createIntervention(techCtx, { assetId: draft.id, title: "x", failureDate: today })).rejects.toThrow("in service");
    const a = await inService("Stérilisateur");
    await expect(iv.createIntervention(techCtx, { assetId: a.id, title: "x", failureDate: inDays(3) })).rejects.toThrow("future");
    const req = await iv.createIntervention(techCtx, { assetId: a.id, title: "x", failureDate: today });
    await expect(iv.uploadDocument(techCtx, { interventionId: req.id, kind: "REPORT", filename: "evil.pdf", bytes: new TextEncoder().encode("<script>alert(1)</script>") })).rejects.toThrow("Only PDF");
    await expect(iv.uploadDocument(techCtx, { interventionId: req.id, kind: "REPORT", filename: "big.pdf", bytes: new Uint8Array(5 * 1024 * 1024 + 1).fill(0x25) })).rejects.toThrow("5 MB");
  });

  it("can close by retiring the equipment, which stops its reminders (R10)", async () => {
    const a = await inService("Vieille centrifugeuse", { kind: "MAINTENANCE", startsOn: inDays(-300), endsOn: inDays(40) });
    const req = await iv.createIntervention(techCtx, { assetId: a.id, title: "Moteur HS", failureDate: today, estimatedCost: 10 });
    await iv.moveIntervention(techCtx, req.id, { action: "submit" });
    await iv.moveIntervention(managerCtx, req.id, { action: "dispatch" });
    await iv.moveIntervention(managerCtx, req.id, { action: "resolve" });
    await iv.uploadDocument(managerCtx, { interventionId: req.id, kind: "INVOICE", filename: "facture.pdf", bytes: PDF });
    await iv.moveIntervention(managerCtx, req.id, { action: "close", actualCost: 150.5, outcome: "RETIRED" });
    expect((await assets.getAsset(managerCtx, a.id))!.status).toBe("RETIRED");
    expect(await withSystem((tx) => tx.reminder.count({ where: { deadline: { assetId: a.id }, status: "PENDING" } }))).toBe(0);
    const d = await assets.dashboard(managerCtx);
    expect(Number(d.spentThisYear)).toBeGreaterThanOrEqual(150.5);
  });
});

describe("cross-organization attacks on the registry (R1)", () => {
  it("never shows, moves or attaches to another organization's equipment", async () => {
    const a = await inService("Secret device", { kind: "WARRANTY", startsOn: today, endsOn: inDays(100) });
    const req = await iv.createIntervention(techCtx, { assetId: a.id, title: "Mine", failureDate: today });
    const doc = await iv.uploadDocument(techCtx, { assetId: a.id, kind: "WARRANTY", filename: "bon.pdf", bytes: PDF });

    expect(await assets.getAsset(rivalCtx, a.id)).toBeNull();
    expect((await assets.listAssets(rivalCtx, { q: "Secret" })).length).toBe(0);
    expect(await iv.getIntervention(rivalCtx, req.id)).toBeNull();
    expect(await iv.readDocument(rivalCtx, doc.id)).toBeNull();
    await expect(assets.transitionAsset(rivalCtx, a.id, "retire")).rejects.toThrow("no longer exists");
    await expect(assets.updateAsset(rivalCtx, a.id, { name: "Pwned" })).rejects.toThrow("no longer exists");
    await expect(assets.addCoverage(rivalCtx, a.id, { kind: "WARRANTY", startsOn: today, endsOn: inDays(1) })).rejects.toThrow("no longer exists");
    await expect(iv.createIntervention(rivalCtx, { assetId: a.id, title: "x", failureDate: today })).rejects.toThrow("no longer exists");
    await expect(iv.moveIntervention(rivalCtx, req.id, { action: "submit" })).rejects.toThrow("no longer exists");
    await expect(iv.uploadDocument(rivalCtx, { interventionId: req.id, kind: "REPORT", filename: "x.pdf", bytes: PDF })).rejects.toThrow("no longer exists");
    const deadline = (await assets.getAsset(managerCtx, a.id))!.deadlines[0]!;
    await expect(assets.handleDeadline(rivalCtx, deadline.id, { kind: "expire", reason: "x" })).rejects.toThrow("no longer exists");
    // A site from another organization can't be borrowed either.
    const rivalSite = await assets.createSite(rivalCtx, { name: "Rival site" });
    await expect(assets.createAsset(techCtx, { name: "Z", siteId: rivalSite.id })).rejects.toThrow("no longer exists");
  });

  it("keeps a viewer read-only on the registry", async () => {
    const a = await inService("Read-only thing");
    expect(await assets.getAsset(viewerCtx, a.id)).not.toBeNull();
    await expect(assets.createAsset(viewerCtx, { name: "x" })).rejects.toThrow("role");
    await expect(assets.transitionAsset(viewerCtx, a.id, "retire")).rejects.toThrow("role");
    await expect(iv.createIntervention(viewerCtx, { assetId: a.id, title: "x", failureDate: today })).rejects.toThrow("role");
  });

  it("keeps the registry out of personal spaces", async () => {
    const solo = await makeUser("Solo");
    const { personal } = await import("../helpers");
    await expect(assets.createAsset(await personal(solo), { name: "x" })).rejects.toThrow("organization");
  });

  it("exports the registry for a viewer, without another organization's rows (R14)", async () => {
    const file = await assets.exportRegistry(viewerCtx);
    expect(file.version).toBe(2);
    expect(file.assets.length).toBeGreaterThan(5);
    expect(file.assets.some((a) => a.name === "Secret device")).toBe(true);
    expect((await assets.exportRegistry(rivalCtx)).assets.some((a) => a.name === "Secret device")).toBe(false);
  });

  it("lets the owner see everything the dashboard shows", async () => {
    const d = await assets.dashboard(ownerCtx);
    expect(d.deadlines.length).toBeGreaterThan(0);
    expect(d.byStatus.IN_SERVICE).toBeGreaterThan(0);
  });
});
