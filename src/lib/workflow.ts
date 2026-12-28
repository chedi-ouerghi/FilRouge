import type { AssetStatus, InterventionStatus } from "@prisma/client";
import type { Permission } from "@/lib/authz";
import { DomainError } from "@/lib/errors";

// The state machines (R9). These tables are the only source of allowed transitions: the services in
// src/lib/dal/assets.ts and src/lib/dal/interventions.ts look every move up here before touching a row,
// and a move that isn't listed is refused (and the refusal is written to the audit trail).

export type Transition<S extends string, A extends string> = {
  action: A;
  from: readonly S[];
  to: S;
  /** Permission the actor needs, checked on top of the state. */
  permission: Permission;
  /** Moves the system makes on its own (an intervention moving its asset). Never offered to a user. */
  system?: boolean;
};

export type AssetAction = "submit" | "send_back" | "activate" | "break" | "repair" | "restore" | "retire";

export const ASSET_TRANSITIONS: readonly Transition<AssetStatus, AssetAction>[] = [
  { action: "submit", from: ["DRAFT"], to: "PENDING_REVIEW", permission: "asset.draft" },
  { action: "send_back", from: ["PENDING_REVIEW"], to: "DRAFT", permission: "asset.validate" },
  // R2 and R3 are checked by the service: site, responsible member, confirmed coverages.
  { action: "activate", from: ["DRAFT", "PENDING_REVIEW"], to: "IN_SERVICE", permission: "asset.validate" },
  { action: "break", from: ["IN_SERVICE"], to: "BROKEN", permission: "intervention.create", system: true },
  { action: "repair", from: ["BROKEN"], to: "IN_REPAIR", permission: "intervention.dispatch", system: true },
  { action: "restore", from: ["BROKEN", "IN_REPAIR"], to: "IN_SERVICE", permission: "asset.validate" },
  // R10: retiring cancels future reminders and keeps the whole history.
  { action: "retire", from: ["DRAFT", "PENDING_REVIEW", "IN_SERVICE", "BROKEN", "IN_REPAIR"], to: "RETIRED", permission: "asset.retire" },
];

export type InterventionAction = "submit" | "auto_approve" | "approve" | "reject" | "dispatch" | "resolve" | "close";

export const INTERVENTION_TRANSITIONS: readonly Transition<InterventionStatus, InterventionAction>[] = [
  { action: "submit", from: ["DRAFT"], to: "SUBMITTED", permission: "intervention.create" },
  // R7: under coverage, or out of coverage but under the organization's threshold.
  { action: "auto_approve", from: ["DRAFT"], to: "APPROVED", permission: "intervention.create", system: true },
  { action: "approve", from: ["SUBMITTED"], to: "APPROVED", permission: "intervention.decide" },
  { action: "reject", from: ["SUBMITTED"], to: "REJECTED", permission: "intervention.decide" },
  { action: "dispatch", from: ["APPROVED"], to: "AT_VENDOR", permission: "intervention.dispatch" },
  { action: "resolve", from: ["AT_VENDOR"], to: "RESOLVED", permission: "intervention.dispatch" },
  // R8: real cost and at least one document, checked by the service.
  { action: "close", from: ["RESOLVED"], to: "CLOSED", permission: "intervention.close" },
];

export function findTransition<S extends string, A extends string>(
  table: readonly Transition<S, A>[],
  entity: string,
  from: S,
  action: A,
): Transition<S, A> {
  const t = table.find((x) => x.action === action && x.from.includes(from));
  if (!t) throw new DomainError("INVALID_TRANSITION", `A ${entity} that is ${label(from)} can't be ${pastTense(action)}.`, "R9");
  return t;
}

/** Actions a user could take from a state (UI helper: the service still re-checks everything). */
export function availableActions<S extends string, A extends string>(table: readonly Transition<S, A>[], from: S): Transition<S, A>[] {
  return table.filter((t) => !t.system && t.from.includes(from));
}

export const isOpenIntervention = (s: InterventionStatus) => s !== "CLOSED" && s !== "REJECTED";

const label = (s: string) => s.toLowerCase().replaceAll("_", " ");
const pastTense = (a: string) =>
  ({ submit: "submitted", send_back: "sent back", activate: "put in service", break: "marked broken", repair: "sent for repair", restore: "put back in service", retire: "retired", auto_approve: "approved", approve: "approved", reject: "rejected", dispatch: "sent to the vendor", resolve: "marked resolved", close: "closed" })[a] ?? a;

export const ASSET_STATUS_LABEL: Record<AssetStatus, string> = {
  DRAFT: "Draft",
  PENDING_REVIEW: "To review",
  IN_SERVICE: "In service",
  BROKEN: "Broken",
  IN_REPAIR: "In repair",
  RETIRED: "Retired",
};

export const INTERVENTION_STATUS_LABEL: Record<InterventionStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Waiting for approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  AT_VENDOR: "At the vendor",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};
