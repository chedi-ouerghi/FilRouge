# ADR 0003 — Two barriers between tenants: the data layer and PostgreSQL row-level security

- Status: accepted
- Date: 2026-12-28

## Context

The most expensive failure of a B2B product is one client seeing another's data. The MVP already authorizes in the
data layer (every query filtered by the owner). One forgotten filter would be enough to leak.

## Decision

1. **Data layer.** Every tenant function takes a `TenantCtx` built on the server from the session and a `Member` row
   (never from client input) and runs inside `withTenant(ctx, permission, fn)` (`src/lib/tenancy.ts`), which checks
   the permission matrix and filters on `ctx.organizationId`.
2. **Row-level security.** `withTenant` opens a transaction and sets `app.org_id` with `set_config(..., true)`
   (transaction-local, so pooled connections never leak it). Every tenant table (`Note`, `Reminder`, `AuditEvent`,
   `OrganizationKey`, `Site`, `Asset`, `Coverage`, `Deadline`, `InterventionRequest`, `Document`) has
   `ENABLE` + `FORCE ROW LEVEL SECURITY` and one policy: visible if `organizationId = app.org_id`, or if the system
   bypass `app.rls_bypass = 'on'` is set by `withSystem` (reminder worker, purge, re-encryption). Outside both, a
   query sees **nothing**.
3. `Organization`, `Member` and `Invitation` are not behind RLS (they decide the tenant); every query on them
   filters by hand.

## Consequences

- The application's database role **must not** be a superuser or have `BYPASSRLS`. docker-compose and CI create a
  normal role `filrouge`; a test fails if the tests run as a superuser, and the server logs `db.rls_bypassed` at boot.
- Every tenant query costs one short transaction. Acceptable at SME scale.
- Migrations that update tenant data must `SET app.rls_bypass = 'on'` first.
- Referential actions (cascades, `SET NULL`) are not subject to RLS, which is what we want for deletions.
