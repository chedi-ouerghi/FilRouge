import { describe, expect, it } from "vitest";
import { assertCan, assignableRoles, can, PERMISSIONS } from "@/lib/authz";

const active = (role: "OWNER" | "ADMIN" | "MANAGER" | "MEMBER" | "VIEWER") => ({ role, orgStatus: "ACTIVE" as const });

describe("permission matrix", () => {
  it("gives the owner everything", () => {
    for (const p of PERMISSIONS) expect(can(active("OWNER"), p)).toBe(true);
  });

  it("keeps billing-level powers with the owner", () => {
    expect(can(active("ADMIN"), "org.delete")).toBe(false);
    expect(can(active("ADMIN"), "org.keys.rotate")).toBe(false);
    expect(can(active("ADMIN"), "member.manage")).toBe(true);
  });

  it("lets managers run the workflow but not the team", () => {
    expect(can(active("MANAGER"), "asset.validate")).toBe(true);
    expect(can(active("MANAGER"), "intervention.decide")).toBe(true);
    expect(can(active("MANAGER"), "member.invite")).toBe(false);
  });

  it("lets members draft and request, nothing more", () => {
    expect(can(active("MEMBER"), "asset.draft")).toBe(true);
    expect(can(active("MEMBER"), "intervention.create")).toBe(true);
    expect(can(active("MEMBER"), "asset.validate")).toBe(false);
    expect(can(active("MEMBER"), "intervention.decide")).toBe(false);
    expect(can(active("MEMBER"), "audit.read")).toBe(false);
  });

  it("never lets a viewer change anything", () => {
    const writes = PERMISSIONS.filter((p) => !["note.read", "data.export", "member.read", "asset.read", "audit.read"].includes(p));
    for (const p of writes) expect(can(active("VIEWER"), p)).toBe(false);
    expect(can(active("VIEWER"), "data.export")).toBe(true);
    expect(can(active("VIEWER"), "audit.read")).toBe(true);
  });

  it("makes a suspended or deleting organization read-only, export included (R14)", () => {
    for (const orgStatus of ["SUSPENDED", "PENDING_DELETION"] as const) {
      expect(can({ role: "OWNER", orgStatus }, "note.write")).toBe(false);
      expect(can({ role: "OWNER", orgStatus }, "data.export")).toBe(true);
      expect(() => assertCan({ role: "OWNER", orgStatus }, "asset.validate")).toThrow("read-only");
    }
  });

  it("stops admins from creating owners", () => {
    expect(assignableRoles("ADMIN")).not.toContain("OWNER");
    expect(assignableRoles("OWNER")).toContain("OWNER");
    expect(assignableRoles("MANAGER")).toEqual([]);
  });
});
