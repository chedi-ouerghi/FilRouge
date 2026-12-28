import type { OrgStatus, Role } from "@prisma/client";
import { forbidden } from "@/lib/errors";

// One matrix for the whole app. The data layer calls assertCan() before every read or write; pages
// only use can() to hide buttons, never as the protection.
export const PERMISSIONS = [
  "note.read",
  "note.write",
  "data.export",
  "data.import",
  "org.update",
  "org.delete",
  "org.keys.rotate",
  "member.read",
  "member.invite",
  "member.manage",
  "site.manage",
  "asset.read",
  "asset.draft",
  "asset.validate",
  "asset.retire",
  "coverage.manage",
  "deadline.handle",
  "intervention.create",
  "intervention.decide",
  "intervention.dispatch",
  "intervention.close",
  "document.upload",
  "audit.read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = new Set<Permission>(PERMISSIONS);
const without = (...p: Permission[]) => new Set([...ALL].filter((x) => !p.includes(x)));

const MATRIX: Record<Role, Set<Permission>> = {
  OWNER: ALL,
  ADMIN: without("org.delete", "org.keys.rotate"),
  MANAGER: new Set<Permission>([
    "note.read", "note.write", "data.export", "member.read", "site.manage",
    "asset.read", "asset.draft", "asset.validate", "asset.retire", "coverage.manage", "deadline.handle",
    "intervention.create", "intervention.decide", "intervention.dispatch", "intervention.close",
    "document.upload", "audit.read",
  ]),
  MEMBER: new Set<Permission>([
    "note.read", "note.write", "data.export", "member.read",
    "asset.read", "asset.draft", "intervention.create", "document.upload",
  ]),
  // Accountant or auditor: reads and exports, changes nothing.
  VIEWER: new Set<Permission>(["note.read", "data.export", "member.read", "asset.read", "audit.read"]),
};

/** Permissions that only read: still allowed while an organization is suspended or being deleted (export stays possible, R14). */
const READ_ONLY = new Set<Permission>(["note.read", "data.export", "member.read", "asset.read", "audit.read"]);

export type AuthzSubject = { role: Role; orgStatus: OrgStatus };

export function can(subject: AuthzSubject, permission: Permission): boolean {
  if (!MATRIX[subject.role].has(permission)) return false;
  if (subject.orgStatus !== "ACTIVE" && !READ_ONLY.has(permission)) return false;
  return true;
}

export function assertCan(subject: AuthzSubject, permission: Permission): void {
  if (!can(subject, permission)) {
    throw forbidden(
      subject.orgStatus !== "ACTIVE" && MATRIX[subject.role].has(permission)
        ? "This organization is read-only right now."
        : "Your role in this organization doesn't allow that.",
    );
  }
}

/** Which roles a given role may hand out (an admin can't create owners). */
export function assignableRoles(role: Role): Role[] {
  if (role === "OWNER") return ["OWNER", "ADMIN", "MANAGER", "MEMBER", "VIEWER"];
  if (role === "ADMIN") return ["ADMIN", "MANAGER", "MEMBER", "VIEWER"];
  return [];
}

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MANAGER: "Manager",
  MEMBER: "Member",
  VIEWER: "Viewer",
};
