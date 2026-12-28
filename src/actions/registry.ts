"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { proposeAsset } from "@/lib/asset-capture";
import * as assets from "@/lib/dal/assets";
import * as iv from "@/lib/dal/interventions";
import { getNote } from "@/lib/dal/notes";
import { isoDate } from "@/lib/dates";
import { DomainError } from "@/lib/errors";
import { runForm, str, type FormState } from "@/lib/form-state";
import { throttle } from "@/lib/rate-limit";
import { thingExpiry } from "@/lib/schedule";
import { requireMember } from "@/lib/session";

const id = z.string().min(1).max(64);
const date = z.iso.date("Enter a date.");
const optDate = z.union([z.literal(""), z.iso.date()]).transform((v) => v || null);
const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).transform((v) => v || null);
const KIND = z.enum(["WARRANTY", "MAINTENANCE", "INSURANCE", "INSPECTION"]);
const money = z.coerce.number().min(0, "A cost can't be negative.").max(1e9);
const optMoney = z.union([z.literal(""), money]).transform((v) => (v === "" ? null : v));

const assetInput = (fd: FormData) => ({
  name: text(200).min(1, "Give the equipment a name.").parse(str(fd, "name")),
  reference: optText(80).parse(str(fd, "reference")),
  serialNumber: optText(80).parse(str(fd, "serialNumber")),
  supplier: optText(120).parse(str(fd, "supplier")),
  purchaseDate: optDate.parse(str(fd, "purchaseDate")),
  siteId: optText(64).parse(str(fd, "siteId")),
  ownerId: optText(64).parse(str(fd, "ownerId")),
  notes: optText(5000).parse(str(fd, "notes")),
});

const coverageInput = (fd: FormData, prefix = "") => {
  const kind = str(fd, `${prefix}kind`);
  if (!kind) return undefined;
  return {
    kind: KIND.parse(kind),
    provider: optText(120).parse(str(fd, `${prefix}provider`)),
    contractRef: optText(80).parse(str(fd, `${prefix}contractRef`)),
    startsOn: date.parse(str(fd, `${prefix}startsOn`)),
    endsOn: date.parse(str(fd, `${prefix}endsOn`)),
    noticeDays: z.coerce.number().int().min(0).max(365).parse(str(fd, `${prefix}noticeDays`) || "0"),
  };
};

/** Paste a sentence, get a proposal back (nothing is saved). */
export async function proposeAssetAction(_: FormState, fd: FormData): Promise<FormState & { proposal?: ReturnType<typeof proposeAsset> }> {
  await requireMember();
  const sentence = text(1000).parse(str(fd, "sentence"));
  if (!sentence) return { ok: false, error: "Paste the text of an invoice or a warranty card." };
  return { ok: true, message: "Check the proposal, then save the draft.", proposal: proposeAsset(sentence) };
}

export async function createAssetAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  let createdId = "";
  const r = await runForm("asset.create", async () => {
    if (!(await throttle(`asset:${ctx.userId}`, 120, 3_600_000))) throw new DomainError("CONFLICT", "Too many items in a short time. Try again in a while.");
    const cov = coverageInput(fd, "coverage.");
    const a = await assets.createAsset(ctx, assetInput(fd), cov ? { ...cov, fromParser: str(fd, "fromParser") === "1" } : undefined);
    createdId = a.id;
  });
  if (r?.ok) {
    revalidatePath("/app/assets");
    redirect(`/app/assets/${createdId}`);
  }
  return r;
}

export async function updateAssetAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("asset.update", async () => {
    const assetId = id.parse(str(fd, "assetId"));
    await assets.updateAsset(ctx, assetId, assetInput(fd));
    revalidatePath(`/app/assets/${assetId}`);
    return "Equipment updated.";
  });
}

const ASSET_ACTION = z.enum(["submit", "send_back", "activate", "restore", "retire"]);

export async function transitionAssetAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("asset.transition", async () => {
    const assetId = id.parse(str(fd, "assetId"));
    const action = ASSET_ACTION.parse(str(fd, "action"));
    await assets.transitionAsset(ctx, assetId, action, { reason: text(500).parse(str(fd, "reason")) || undefined });
    revalidatePath(`/app/assets/${assetId}`);
    revalidatePath("/app/assets");
    return "Done.";
  });
}

export async function addCoverageAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("coverage.add", async () => {
    const assetId = id.parse(str(fd, "assetId"));
    const cov = coverageInput(fd);
    if (!cov) throw new DomainError("RULE", "Choose the kind of coverage.");
    await assets.addCoverage(ctx, assetId, cov);
    revalidatePath(`/app/assets/${assetId}`);
    return "Coverage added.";
  });
}

export async function removeProposedCoverageAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("coverage.remove", async () => {
    await assets.removeProposedCoverage(ctx, id.parse(str(fd, "coverageId")));
    revalidatePath(`/app/assets/${str(fd, "assetId")}`);
    return "Proposal removed.";
  });
}

export async function handleDeadlineAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("deadline.handle", async () => {
    const deadlineId = id.parse(str(fd, "deadlineId"));
    const kind = z.enum(["renew", "postpone", "expire"]).parse(str(fd, "decision"));
    const reason = text(500).parse(str(fd, "reason"));
    const decision: assets.DeadlineDecision =
      kind === "renew" ? { kind, endsOn: date.parse(str(fd, "endsOn")) } : kind === "postpone" ? { kind, dueOn: date.parse(str(fd, "dueOn")), reason } : { kind, reason };
    await assets.handleDeadline(ctx, deadlineId, decision);
    revalidatePath("/app/assets", "layout");
    return kind === "renew" ? "Renewed: new deadlines are planned." : kind === "postpone" ? "Postponed." : "Marked as expired.";
  });
}

export async function createSiteAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("site.create", async () => {
    await assets.createSite(ctx, { name: text(120).min(1, "Name the site.").parse(str(fd, "name")), address: optText(300).parse(str(fd, "address")) });
    revalidatePath("/app/org");
    revalidatePath("/app/assets", "layout");
    return "Site added.";
  });
}

export async function archiveSiteAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("site.archive", async () => {
    await assets.archiveSite(ctx, id.parse(str(fd, "siteId")));
    revalidatePath("/app/org");
    return "Site archived.";
  });
}

/** Turns a THINGS note of the organization into an equipment draft, its warranty as a proposed coverage. */
export async function convertNoteAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  let createdId = "";
  const r = await runForm("asset.from_note", async () => {
    const note = await getNote(ctx, id.parse(str(fd, "noteId")));
    if (!note || note.meta.category !== "THINGS") throw new DomainError("NOT_FOUND", "That note no longer exists.");
    const m = note.meta;
    const expiry = thingExpiry(m);
    const a = await assets.createAsset(
      ctx,
      { name: note.title, reference: m.reference ?? null, purchaseDate: m.purchaseDate ?? null, notes: note.body || null },
      expiry && m.purchaseDate ? { kind: "WARRANTY", startsOn: m.purchaseDate, endsOn: isoDate(expiry), noticeDays: m.noticeDays ?? 0, fromParser: true } : undefined,
      { sourceNoteId: note.id },
    );
    createdId = a.id;
  });
  if (r?.ok) redirect(`/app/assets/${createdId}`);
  return r;
}

// ── interventions ────────────────────────────────────────────────────────────

export async function createInterventionAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  let createdId = "";
  const r = await runForm("intervention.create", async () => {
    const req = await iv.createIntervention(ctx, {
      assetId: id.parse(str(fd, "assetId")),
      title: text(200).min(1, "Describe the problem in a few words.").parse(str(fd, "title")),
      description: optText(5000).parse(str(fd, "description")),
      failureDate: date.parse(str(fd, "failureDate")),
      estimatedCost: optMoney.parse(str(fd, "estimatedCost")),
    });
    createdId = req.id;
  });
  if (r?.ok) redirect(`/app/requests/${createdId}`);
  return r;
}

const MOVE = z.enum(["submit", "approve", "reject", "dispatch", "resolve", "close"]);

export async function moveInterventionAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("intervention.move", async () => {
    const reqId = id.parse(str(fd, "interventionId"));
    const action = MOVE.parse(str(fd, "action"));
    const note = text(500).parse(str(fd, "note"));
    const move: iv.InterventionMove =
      action === "close"
        ? { action, actualCost: money.parse(str(fd, "actualCost")), outcome: z.enum(["IN_SERVICE", "RETIRED"]).parse(str(fd, "outcome") || "IN_SERVICE") }
        : action === "reject"
          ? { action, note }
          : action === "approve"
            ? { action, note }
            : { action };
    const updated = await iv.moveIntervention(ctx, reqId, move);
    revalidatePath(`/app/requests/${reqId}`);
    revalidatePath("/app/assets", "layout");
    return updated.autoApproved && action === "submit"
      ? updated.underCoverage
        ? "Approved automatically: the equipment was under coverage on the failure date."
        : "Approved automatically: under the organization's approval threshold."
      : "Done.";
  });
}

export async function uploadDocumentAction(_: FormState, fd: FormData): Promise<FormState> {
  const { ctx } = await requireMember();
  return runForm("document.upload", async () => {
    if (!(await throttle(`upload:${ctx.userId}`, 60, 3_600_000))) throw new DomainError("CONFLICT", "Too many uploads in a short time. Try again in a while.");
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new DomainError("RULE", "Choose a file.");
    if (file.size > iv.MAX_DOCUMENT_BYTES) throw new DomainError("RULE", "Files are limited to 5 MB.");
    const interventionId = str(fd, "interventionId") || undefined;
    const assetId = str(fd, "assetId") || undefined;
    await iv.uploadDocument(ctx, {
      interventionId: interventionId && id.parse(interventionId),
      assetId: interventionId ? undefined : assetId && id.parse(assetId),
      kind: z.enum(["INVOICE", "WARRANTY", "REPORT", "OTHER"]).parse(str(fd, "kind") || "OTHER"),
      filename: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
    revalidatePath(interventionId ? `/app/requests/${interventionId}` : `/app/assets/${assetId}`);
    return "File attached (encrypted).";
  });
}
