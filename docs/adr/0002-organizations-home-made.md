# ADR 0002 — Organizations, members and invitations: our own model, not Better Auth's plugin

- Status: accepted
- Date: 2026-12-28

## Context

Better Auth 1.7 has an `organization` plugin. It brings its own tables, string roles, its own invitation flow and an
`activeOrganizationId` on the session.

## Decision

Keep Better Auth for authentication only, and own the tenancy model: `Organization`, `Member` (enum `Role`:
OWNER, ADMIN, MANAGER, MEMBER, VIEWER) and `Invitation` in `prisma/schema.prisma`, with the logic in
`src/lib/dal/orgs.ts`.

Reasons:

1. The business rules need transactions we control: R11 (reassign equipment and open requests before a member
   leaves), R12 (never zero owners, enforced under a row lock), and an audit event in the same transaction.
2. Roles are an enum checked by a single permission matrix (`src/lib/authz.ts`), not free strings.
3. The active organization is a preference (`User.lastOrganizationId`), **re-checked against `Member` on every
   request** (`resolveContext`): removing a member cuts access on their next request, without touching sessions.
4. Invitation tokens are 32 random bytes, emailed once, stored only as SHA-256; one live invitation per address;
   accepted only by the account whose email matches; 7-day expiry; unknown, used, revoked and expired tokens give
   the same answer.

## Consequences

- No dependency on the plugin's schema changes. We write and test the membership code ourselves (`tests/integration/members.test.ts`).
- Making 2FA mandatory per organization is a later addition to `resolveContext` (not done yet).
