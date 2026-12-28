# Changelog

## B2B — FilRouge Pro (branch `b2b`, December 2026)

Follows the plan "FilRouge : plan pour passer en B2B". Each phase leaves a working, tested app.

### Clean-up before the work
- CI was red on `main`: `eslint.config.mjs` was an empty file, so ESLint crashed. Restored the flat config.
- Took the safe Dependabot updates (actions/checkout 7, setup-node 7, upload-artifact 7, pnpm/action-setup 6, patch
  updates of @types/node, @types/react, tsx). Closed the major upgrades (Next 16, eslint-config-next 16, Prisma 7,
  TypeScript 6) to redo them on purpose after the B2B work.

### Phase 1 — multi-organization foundation
- `Organization`, `Member` (roles OWNER, ADMIN, MANAGER, MEMBER, VIEWER), `Invitation` (hashed tokens, 7 days, one live
  per address, email-bound), `AuditEvent`.
- Migration `b2b_tenancy`: one personal organization per existing account (owner), notes and reminders moved into it,
  nothing deleted. Notes keep their author (`createdById`, SET NULL when the account goes).
- Data layer takes a tenant context (`requireMember`), one permission matrix (`src/lib/authz.ts`), and runs every
  tenant query through `withTenant`. Health and People notes are refused outside the personal space.
- PostgreSQL row-level security (FORCE) on every tenant table (`b2b_rls`); a non-superuser app role in
  docker-compose and CI; a test and a boot check fail loudly otherwise.
- R11 (reassign before removal), R12 (always an owner, under a row lock), account deletion refused for the last
  owner of an organization; the personal space is purged with the account.
- R13: `AuditEvent` append-only by trigger. R14: 30-day read-only grace, hourly purge, keys deleted.

### Phase 2 — business model and state machine
- `Site`, `Asset`, `Coverage`, `Deadline`, `InterventionRequest`, `Document` (`b2b_registry`), with CHECK constraints
  for coverage dates, costs and document sizes.
- `src/lib/workflow.ts`: transition tables for equipment and requests; refused moves are audited (R9).
- Equipment capture (`src/lib/asset-capture.ts`): English/French invoice and contract lines → draft + proposed
  coverage (warranty, maintenance, insurance, inspection), serial number, supplier, notice period (R3).
- Things notes of an organization can become equipment drafts.

### Phase 3 — B2B reminders
- Reminder outbox: PENDING → SENDING → SENT, backoff retries, FAILED after 5, stale-claim recovery after a crash,
  provider idempotency key, five sends in parallel, health metrics (`reminder.outbox_lagging`).
- 08:00 in the organization's IANA time zone (default Africa/Tunis), DST-safe, no dependency.
- Deadline plan: J-30, J-7 to the responsible; J0 to responsible and managers; J+7 escalation to admins.

### Phase 4 — intervention requests and approvals
- Coverage decision frozen at submission (R6); auto-approval under coverage or under the threshold, otherwise
  another manager decides (R7); closure needs a real cost and a document (R8); closing can retire the equipment (R10).
- Documents: PDF/PNG/JPEG/WebP checked by magic bytes, 5 MB, encrypted, downloaded as attachments only.

### Phase 5 — per-organization encryption (core)
- `OrganizationKey` with versions, sealed format v2 binding organization, row and field; rotation by the owner;
  resumable re-encryption job (`pnpm db:reencrypt`) for legacy and rotated notes; crypto-erasure on purge.

### Pages
- Space switcher; Organization (settings, members, invitations, sites, key rotation, deletion); Equipment dashboard
  (90 days, uncovered equipment, open requests, repair spend) and list; equipment detail; requests; audit trail;
  invitation page; registry export (JSON v2).

### Tests
- Vitest: 155 tests (unit: crypto v2, time zones, permission matrix, every state-machine pair, capture parser;
  integration on PostgreSQL with RLS: tenancy, members, reminders outbox, re-encryption, the full workflow and
  cross-organization attacks on every registry function).
- Playwright `e2e/b2b.spec.ts`: cross-organization reads by id, tampered organization preference, role-based pages,
  document download protections, invitation tokens.

### Not done yet (plan phases 5–7)
- Blind index for encrypted note search; re-encrypting registry rows after a rotation.
- CSV/Excel fleet import, onboarding assistant, audit/insurer report, billing (TND, Konnect), admin console, Sentry,
  B2B legal pages and INPDP formalities, 2FA required per organization, email per workflow transition.
