import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma, type DocumentKind, type InterventionRequest } from "@prisma/client";
import { recordEvent } from "@/lib/audit-events";
import { assertCan } from "@/lib/authz";
import { openV2, recordAad, sealV2 } from "@/lib/crypto";
import { isoDate, toDate } from "@/lib/dates";
import { DomainError, notFound, ruleViolation } from "@/lib/errors";
import { keyring } from "@/lib/keys";
import { todayIn } from "@/lib/schedule";
import { withTenant, type TenantCtx, type Tx } from "@/lib/tenancy";
import { ASSET_TRANSITIONS, findTransition, INTERVENTION_TRANSITIONS, type InterventionAction } from "@/lib/workflow";

// Intervention requests: a breakdown becomes a request, gets a coverage decision frozen at submission
// (R6), an approval (automatic or by another manager: R7), goes to the vendor and is closed with a real
// cost and a document (R8). Every move goes through INTERVENTION_TRANSITIONS (R9).

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
/** Allowed types, checked against the file's first bytes, never only the declared type. */
const SIGNATURES: { mime: string; magic: number[] }[] = [
  { mime: "application/pdf", magic: [0x25, 0x50, 0x44, 0x46] },
  { mime: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  { mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  { mime: "image/webp", magic: [0x52, 0x49, 0x46, 0x46] },
];

export function sniffMime(bytes: Uint8Array): string | null {
  return SIGNATURES.find((s) => s.magic.every((b, i) => bytes[i] === b))?.mime ?? null;
}

/** Coverage kinds that pay for a repair (an inspection doesn't). */
const REPAIR_KINDS = ["WARRANTY", "MAINTENANCE", "INSURANCE"] as const;

async function lock(tx: Tx, ctx: TenantCtx, id: string): Promise<InterventionRequest> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "InterventionRequest" WHERE "id" = ${id} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  if (!rows.length) throw notFound("That request no longer exists.");
  return tx.interventionRequest.findUniqueOrThrow({ where: { id } });
}

async function moveAsset(tx: Tx, ctx: TenantCtx, assetId: string, action: "break" | "repair" | "restore" | "retire", reason: string) {
  const asset = await tx.asset.findFirstOrThrow({ where: { id: assetId, organizationId: ctx.organizationId } });
  const t = findTransition(ASSET_TRANSITIONS, "equipment", asset.status, action);
  const data: Prisma.AssetUpdateInput = { status: t.to };
  if (t.to === "RETIRED") {
    data.retiredAt = new Date();
    await tx.deadline.updateMany({ where: { assetId, organizationId: ctx.organizationId, status: "PLANNED" }, data: { status: "CANCELLED", reason: "Equipment retired" } });
    await tx.reminder.updateMany({ where: { organizationId: ctx.organizationId, deadline: { assetId }, status: { in: ["PENDING", "FAILED"] } }, data: { status: "CANCELLED", lastError: "asset_retired" } });
  }
  await tx.asset.update({ where: { id: assetId }, data });
  await recordEvent(tx, ctx, { action: `asset.${action}`, entity: "asset", entityId: assetId, before: { status: asset.status }, after: { status: t.to, reason } });
}

/** R6: the active coverage (warranty first) that includes the failure date, if any. */
export async function applicableCoverage(tx: Tx, organizationId: string, assetId: string, failureDate: Date) {
  const candidates = await tx.coverage.findMany({
    where: { organizationId, assetId, status: "ACTIVE", kind: { in: [...REPAIR_KINDS] }, startsOn: { lte: failureDate }, endsOn: { gte: failureDate } },
  });
  return candidates.sort((a, b) => REPAIR_KINDS.indexOf(a.kind as (typeof REPAIR_KINDS)[number]) - REPAIR_KINDS.indexOf(b.kind as (typeof REPAIR_KINDS)[number]))[0] ?? null;
}

export type InterventionInput = { assetId: string; title: string; description?: string | null; failureDate: string; estimatedCost?: number | null };

export async function createIntervention(ctx: TenantCtx, input: InterventionInput) {
  return withTenant(ctx, "intervention.create", async (tx) => {
    const asset = await tx.asset.findFirst({ where: { id: input.assetId, organizationId: ctx.organizationId } });
    if (!asset) throw notFound("That equipment no longer exists.");
    if (asset.status === "RETIRED" || asset.status === "DRAFT" || asset.status === "PENDING_REVIEW") {
      throw ruleViolation("R9", "Only equipment in service can get an intervention request.");
    }
    const org = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { timeZone: true } });
    const failureDate = toDate(input.failureDate);
    if (failureDate.getTime() > todayIn(org.timeZone).getTime()) throw ruleViolation("R6", "The failure date can't be in the future.");
    const id = randomUUID();
    let descriptionEnc: Uint8Array<ArrayBuffer> | null = null;
    let keyVersion: number | null = null;
    if (input.description?.trim()) {
      const key = await keyring(tx, ctx.organizationId).current();
      descriptionEnc = new Uint8Array(sealV2(key.key, key.version, Buffer.from(input.description.trim(), "utf8"), recordAad("intervention", ctx.organizationId, id, "description")));
      keyVersion = key.version;
    }
    const req = await tx.interventionRequest.create({
      data: {
        id,
        organizationId: ctx.organizationId,
        assetId: asset.id,
        requesterId: ctx.userId,
        title: input.title.trim(),
        descriptionEnc,
        keyVersion,
        failureDate,
        estimatedCost: input.estimatedCost == null ? null : new Prisma.Decimal(input.estimatedCost),
      },
    });
    await recordEvent(tx, ctx, { action: "intervention.create", entity: "intervention", entityId: id, after: { assetId: asset.id, title: req.title, status: req.status } });
    return req;
  });
}

export async function getIntervention(ctx: TenantCtx, id: string) {
  return withTenant(ctx, "asset.read", async (tx) => {
    const r = await tx.interventionRequest.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        asset: { select: { id: true, name: true, status: true, reference: true } },
        requester: { select: { id: true, name: true } },
        coveredBy: true,
        documents: { where: { deletedAt: null }, select: { id: true, kind: true, filename: true, size: true, mimeType: true, createdAt: true } },
      },
    });
    if (!r) return null;
    const description = r.descriptionEnc && r.keyVersion
      ? openV2(await keyring(tx, ctx.organizationId).version(r.keyVersion), r.descriptionEnc, recordAad("intervention", ctx.organizationId, r.id, "description")).toString("utf8")
      : "";
    const history = await tx.auditEvent.findMany({ where: { organizationId: ctx.organizationId, entity: "intervention", entityId: id }, orderBy: { at: "asc" } });
    return { ...r, descriptionEnc: undefined, description, history };
  });
}

export async function listInterventions(ctx: TenantCtx, opts: { open?: boolean } = {}) {
  return withTenant(ctx, "asset.read", (tx) =>
    tx.interventionRequest.findMany({
      where: { organizationId: ctx.organizationId, ...(opts.open ? { status: { notIn: ["CLOSED", "REJECTED"] } } : {}) },
      include: { asset: { select: { name: true } }, requester: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  );
}

export type InterventionMove =
  | { action: "submit" }
  | { action: "approve"; note?: string }
  | { action: "reject"; note: string }
  | { action: "dispatch" }
  | { action: "resolve" }
  | { action: "close"; actualCost: number; outcome: "IN_SERVICE" | "RETIRED" };

async function auditRefusal(ctx: TenantCtx, id: string, action: string, error: unknown) {
  if (!(error instanceof DomainError)) return;
  await withTenant(ctx, "asset.read", (tx) => recordEvent(tx, ctx, { action: "intervention.refused", entity: "intervention", entityId: id, after: { attempted: action, code: error.code, rule: error.rule ?? null } })).catch(() => undefined);
}

export async function moveIntervention(ctx: TenantCtx, id: string, move: InterventionMove) {
  try {
    return await withTenant(ctx, "asset.read", async (tx) => {
      const req = await lock(tx, ctx, id);
      const now = new Date();

      if (move.action === "submit") {
        if (req.requesterId !== ctx.userId) assertCan(ctx, "intervention.decide");
        const org = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { approvalThreshold: true } });
        // R6: decided once, now, and frozen in the request.
        const coverage = await applicableCoverage(tx, ctx.organizationId, req.assetId, req.failureDate);
        const underThreshold = req.estimatedCost !== null && req.estimatedCost.lte(org.approvalThreshold);
        const auto = coverage !== null || underThreshold;
        const t = findTransition(INTERVENTION_TRANSITIONS, "request", req.status, auto ? "auto_approve" : "submit");
        assertCan(ctx, t.permission);
        const updated = await tx.interventionRequest.update({
          where: { id },
          data: { status: t.to, coveredById: coverage?.id ?? null, underCoverage: coverage !== null, autoApproved: auto, submittedAt: now, decidedAt: auto ? now : null },
        });
        const asset = await tx.asset.findFirstOrThrow({ where: { id: req.assetId, organizationId: ctx.organizationId } });
        if (asset.status === "IN_SERVICE") await moveAsset(tx, ctx, req.assetId, "break", `Request ${req.title}`);
        await recordEvent(tx, ctx, {
          action: auto ? "intervention.auto_approve" : "intervention.submit",
          entity: "intervention",
          entityId: id,
          before: { status: req.status },
          after: {
            status: updated.status,
            underCoverage: coverage !== null,
            coverageId: coverage?.id ?? null,
            coverageEndsOn: coverage ? isoDate(coverage.endsOn) : null,
            estimatedCost: req.estimatedCost?.toString() ?? null,
            threshold: org.approvalThreshold.toString(),
            reason: coverage ? "under coverage" : underThreshold ? "under threshold" : "needs approval",
          },
        });
        return updated;
      }

      const t = findTransition(INTERVENTION_TRANSITIONS, "request", req.status, move.action as InterventionAction);
      assertCan(ctx, t.permission);
      const data: Prisma.InterventionRequestUpdateInput = { status: t.to };

      if (move.action === "approve" || move.action === "reject") {
        // R7: four eyes. The person who asked never approves their own request.
        if (req.requesterId === ctx.userId) throw ruleViolation("R7", "Another manager must decide on a request you made.");
        if (move.action === "reject" && !move.note?.trim()) throw ruleViolation("R7", "Say why the request is rejected.");
        Object.assign(data, { decidedById: ctx.userId, decidedAt: now, decisionNote: move.note?.trim() || null });
        if (move.action === "reject") {
          const asset = await tx.asset.findFirstOrThrow({ where: { id: req.assetId, organizationId: ctx.organizationId } });
          if (asset.status === "BROKEN") await moveAsset(tx, ctx, req.assetId, "restore", "Request rejected");
        }
      }
      if (move.action === "dispatch") {
        const asset = await tx.asset.findFirstOrThrow({ where: { id: req.assetId, organizationId: ctx.organizationId } });
        if (asset.status === "BROKEN") await moveAsset(tx, ctx, req.assetId, "repair", `Request ${req.title}`);
      }
      if (move.action === "close") {
        // R8: a real cost and at least one document (report or invoice).
        if (!(move.actualCost >= 0)) throw ruleViolation("R8", "Enter the real cost (0 if nothing was paid).");
        const docs = await tx.document.count({ where: { interventionId: id, organizationId: ctx.organizationId, deletedAt: null } });
        if (docs === 0) throw ruleViolation("R8", "Attach the vendor's report or invoice before closing.");
        Object.assign(data, { actualCost: new Prisma.Decimal(move.actualCost), closedAt: now });
        await moveAsset(tx, ctx, req.assetId, move.outcome === "RETIRED" ? "retire" : "restore", `Request ${req.title} closed`);
      }

      const updated = await tx.interventionRequest.update({ where: { id }, data });
      await recordEvent(tx, ctx, {
        action: `intervention.${move.action}`,
        entity: "intervention",
        entityId: id,
        before: { status: req.status },
        after: { status: updated.status, ...(move.action === "close" ? { actualCost: String(move.actualCost), outcome: move.outcome } : {}), ...("note" in move && move.note ? { note: move.note } : {}) },
      });
      return updated;
    });
  } catch (e) {
    await auditRefusal(ctx, id, move.action, e);
    throw e;
  }
}

// ── documents ────────────────────────────────────────────────────────────────

export async function uploadDocument(
  ctx: TenantCtx,
  input: { interventionId?: string; assetId?: string; kind: DocumentKind; filename: string; bytes: Uint8Array },
) {
  if (!input.interventionId === !input.assetId) throw ruleViolation("R8", "A document belongs to one request or one piece of equipment.");
  if (input.bytes.byteLength === 0) throw ruleViolation("R8", "That file is empty.");
  if (input.bytes.byteLength > MAX_DOCUMENT_BYTES) throw ruleViolation("R8", "Files are limited to 5 MB.");
  const mimeType = sniffMime(input.bytes);
  if (!mimeType) throw ruleViolation("R8", "Only PDF, PNG, JPEG and WebP files are accepted.");
  return withTenant(ctx, "document.upload", async (tx) => {
    let assetId = input.assetId ?? null;
    if (input.interventionId) {
      const req = await tx.interventionRequest.findFirst({ where: { id: input.interventionId, organizationId: ctx.organizationId } });
      if (!req) throw notFound("That request no longer exists.");
      if (req.status === "CLOSED") throw ruleViolation("R9", "This request is closed.");
      assetId = null;
    } else if (!(await tx.asset.findFirst({ where: { id: assetId!, organizationId: ctx.organizationId } }))) {
      throw notFound("That equipment no longer exists.");
    }
    const id = randomUUID();
    const key = await keyring(tx, ctx.organizationId).current();
    const doc = await tx.document.create({
      data: {
        id,
        organizationId: ctx.organizationId,
        interventionId: input.interventionId ?? null,
        assetId,
        kind: input.kind,
        filename: input.filename.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 200) || "document",
        mimeType,
        size: input.bytes.byteLength,
        contentEnc: new Uint8Array(sealV2(key.key, key.version, Buffer.from(input.bytes), recordAad("document", ctx.organizationId, id, "content"))),
        keyVersion: key.version,
        uploadedById: ctx.userId,
      },
      select: { id: true, filename: true, mimeType: true, size: true },
    });
    await recordEvent(tx, ctx, { action: "document.upload", entity: input.interventionId ? "intervention" : "asset", entityId: input.interventionId ?? assetId!, after: { documentId: id, kind: input.kind, size: doc.size, mimeType } });
    return doc;
  });
}

export async function readDocument(ctx: TenantCtx, id: string) {
  return withTenant(ctx, "asset.read", async (tx) => {
    const d = await tx.document.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null } });
    if (!d) return null;
    const bytes = openV2(await keyring(tx, ctx.organizationId).version(d.keyVersion), d.contentEnc, recordAad("document", ctx.organizationId, d.id, "content"));
    await recordEvent(tx, ctx, { action: "document.read", entity: "document", entityId: id });
    return { filename: d.filename, mimeType: d.mimeType, bytes };
  });
}

export async function deleteDocument(ctx: TenantCtx, id: string) {
  return withTenant(ctx, "document.upload", async (tx) => {
    const d = await tx.document.findFirst({ where: { id, organizationId: ctx.organizationId, deletedAt: null }, include: { intervention: { select: { status: true } } } });
    if (!d) throw notFound();
    if (d.intervention?.status === "CLOSED") throw ruleViolation("R8", "A closed request keeps its documents.");
    if (d.uploadedById !== ctx.userId) assertCan(ctx, "intervention.close");
    await tx.document.update({ where: { id }, data: { deletedAt: new Date() } });
    await recordEvent(tx, ctx, { action: "document.delete", entity: "document", entityId: id });
  });
}


