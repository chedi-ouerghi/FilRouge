import { describe, expect, it } from "vitest";
import { proposeAsset } from "@/lib/asset-capture";
import { ASSET_TRANSITIONS, availableActions, findTransition, INTERVENTION_TRANSITIONS } from "@/lib/workflow";

const ASSET_STATES = ["DRAFT", "PENDING_REVIEW", "IN_SERVICE", "BROKEN", "IN_REPAIR", "RETIRED"] as const;
const REQUEST_STATES = ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "AT_VENDOR", "RESOLVED", "CLOSED"] as const;

describe("asset state machine (R9)", () => {
  it("allows exactly the listed moves and refuses every other one", () => {
    const allowed = new Set(ASSET_TRANSITIONS.flatMap((t) => t.from.map((f) => `${f}:${t.action}`)));
    for (const from of ASSET_STATES) {
      for (const t of ASSET_TRANSITIONS) {
        const key = `${from}:${t.action}`;
        if (allowed.has(key)) expect(findTransition(ASSET_TRANSITIONS, "equipment", from, t.action).to).toBe(t.to);
        else expect(() => findTransition(ASSET_TRANSITIONS, "equipment", from, t.action)).toThrow("can't be");
      }
    }
  });

  it("makes retirement final", () => {
    expect(availableActions(ASSET_TRANSITIONS, "RETIRED")).toEqual([]);
  });

  it("never offers system moves to a user", () => {
    expect(availableActions(ASSET_TRANSITIONS, "IN_SERVICE").map((t) => t.action)).toEqual(["retire"]);
  });
});

describe("intervention state machine (R9)", () => {
  it("refuses every move that isn't in the table", () => {
    const allowed = new Set(INTERVENTION_TRANSITIONS.flatMap((t) => t.from.map((f) => `${f}:${t.action}`)));
    let refused = 0;
    for (const from of REQUEST_STATES) {
      for (const t of INTERVENTION_TRANSITIONS) {
        if (allowed.has(`${from}:${t.action}`)) continue;
        expect(() => findTransition(INTERVENTION_TRANSITIONS, "request", from, t.action)).toThrow();
        refused++;
      }
    }
    expect(refused).toBeGreaterThan(30);
  });

  it("has two terminal states", () => {
    expect(availableActions(INTERVENTION_TRANSITIONS, "CLOSED")).toEqual([]);
    expect(availableActions(INTERVENTION_TRANSITIONS, "REJECTED")).toEqual([]);
  });
});

describe("equipment capture", () => {
  const now = new Date("2026-12-28T10:00:00Z");

  it("reads an invoice line in English", () => {
    expect(proposeAsset("Autoclave Melag 23V bought from Medisoft on 12/03/2026, warranty 2 years, S/N MLG-88231", now)).toMatchObject({
      serialNumber: "MLG-88231",
      supplier: "Medisoft",
      purchaseDate: "2026-03-12",
      coverage: { kind: "WARRANTY", startsOn: "2026-03-12", endsOn: "2028-03-12" },
    });
  });

  it("reads a French maintenance contract with its notice period", () => {
    expect(proposeAsset("Contrat d'entretien ascenseur Schindler réf CT-2026-14, 12 mois, préavis 60 jours", now)).toMatchObject({
      reference: "CT-2026-14",
      coverage: { kind: "MAINTENANCE", noticeDays: 60, provider: "Schindler", endsOn: "2027-12-28" },
    });
  });

  it("recognises insurance and mandatory inspections", () => {
    expect(proposeAsset("Assurance flotte véhicules AX-55190 12 mois", now).coverage?.kind).toBe("INSURANCE");
    expect(proposeAsset("Extincteurs contrôle annuel chez Sécurité Plus", now).coverage).toMatchObject({ kind: "INSPECTION", endsOn: "2027-12-28" });
  });

  it("proposes no coverage when the text names none", () => {
    expect(proposeAsset("Imprimante HP LaserJet salle 2", now).coverage).toBeUndefined();
  });
});
