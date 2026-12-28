# FilRouge Pro — business rules and where they live

Each rule is enforced in code (an explicit refusal with the rule id in `DomainError.rule`) and proven by a test.
"DB" means PostgreSQL enforces it too.

| # | Rule | Code | Database | Tests |
|---|---|---|---|---|
| R1 | Every row belongs to one organization; no query reads or writes without the session's organization | `withTenant` + `organizationId` filter in every DAL function (`src/lib/tenancy.ts`, `src/lib/dal/*`) | RLS `tenant_isolation` on 10 tables (migration `b2b_rls`) | `tests/integration/authorization.test.ts`, the cross-organization block of `workflow.test.ts`, `e2e/b2b.spec.ts` |
| R2 | Equipment goes into service only with a site and a responsible member | `transitionAsset("activate")`, `updateAsset` | FK `Asset.siteId`, `Asset.ownerId` | `workflow.test.ts` › needs a site and a responsible member |
| R3 | A coverage starts before it ends; a parser's coverage stays proposed and plans nothing | `checkCoverage`, `createAsset` (status PROPOSED) | `Coverage_dates_check`, `Coverage_notice_check` | `workflow.test.ts` › is born as a draft…, › refuses a coverage that ends before it starts |
| R4 | One reminder per (deadline, offset, recipient); SENT only after the provider confirmed | `src/lib/reminders.ts` (outbox) | unique `(deadlineId, offsetDays, recipientId)`, `(noteId, fireAt, recipientId)` | `reminders.test.ts` (overlap, retry, crash before and after the send), `workflow.test.ts` (unique) |
| R5 | Reminder times in the organization's time zone, stored in UTC | `reminderFireAt`, `todayIn` (`src/lib/schedule.ts`) | — | `tests/unit/dates-schedule.test.ts` › organization time zones |
| R6 | "Under coverage" only if an active coverage includes the failure date; decided once, at submission | `applicableCoverage`, `moveIntervention("submit")` | `coveredById`, `underCoverage` stored | `workflow.test.ts` › freezes the coverage decision |
| R7 | Outside coverage and above the threshold: approval required, never by the requester | `moveIntervention("approve"/"reject")` | — | `workflow.test.ts` › needs another manager…, › auto-approves small repairs… |
| R8 | A request closes only with a real cost and at least one document | `moveIntervention("close")`, `uploadDocument` (type sniffing, 5 MB) | `Intervention_closed_cost_check`, `Document_size_check` | `workflow.test.ts` › runs the whole flow…, › refuses … fake files |
| R9 | Only transitions in the table are allowed; others are refused and audited | `ASSET_TRANSITIONS`, `INTERVENTION_TRANSITIONS` (`src/lib/workflow.ts`), `auditRefusal` | — | `tests/unit/workflow.test.ts` (every pair), `workflow.test.ts` › refuses and audits a move… |
| R10 | Retiring stops future reminders, keeps history; no physical delete of business data | `transitionAsset("retire")`, `moveAsset` | `Asset ← InterventionRequest` is NO ACTION | `workflow.test.ts` › retiring cancels…, › can close by retiring… |
| R11 | Removing a member needs a new owner for their equipment and open requests; access ends at once | `removeMember`, `leaveOrganization`, `resolveContext` | `Note.createdById` SET NULL, `AuditEvent.actorId` without FK | `members.test.ts` › removing a member |
| R12 | An organization always keeps an owner | `changeRole`, `removeMember` (row lock), `orgsBlockingAccountDeletion` | — | `members.test.ts` › roles |
| R13 | The audit trail is append-only, for everyone, and survives member removal | `recordEvent` in the same transaction as the change | triggers refuse UPDATE, DELETE, TRUNCATE (except the purge) | `members.test.ts` › audit trail |
| R14 | Deleting an organization: 30 days read-only with export, then purge and key destruction | `scheduleOrganizationDeletion`, `purgeDueOrganizations` (hourly cron), `exportRegistry` | cascade from `Organization`, keys deleted | `members.test.ts` › organization deletion, `workflow.test.ts` › exports the registry |

## Roles

| Role | Can |
|---|---|
| Owner | Everything, plus deleting the organization and rotating its key |
| Admin | Invite, remove, change roles (not owners), settings, sites |
| Manager | Validate equipment, coverages, deadlines, approve/reject/close requests, sites, audit trail |
| Member | Notes, equipment drafts, intervention requests, documents |
| Viewer (accountant, auditor) | Read, export, audit trail; changes nothing |

The matrix is `src/lib/authz.ts`; a suspended or deleting organization is read-only for everyone (export included).

## State machines

Equipment: `DRAFT → PENDING_REVIEW → IN_SERVICE`, `DRAFT → IN_SERVICE`, `PENDING_REVIEW → DRAFT`,
`IN_SERVICE → BROKEN` (a request is submitted), `BROKEN → IN_REPAIR` (sent to the vendor),
`BROKEN | IN_REPAIR → IN_SERVICE`, any → `RETIRED` (final).

Requests: `DRAFT → SUBMITTED | APPROVED (automatic)`, `SUBMITTED → APPROVED | REJECTED`, `APPROVED → AT_VENDOR`,
`AT_VENDOR → RESOLVED`, `RESOLVED → CLOSED`. `CLOSED` and `REJECTED` are final.

Deadlines: `PLANNED → HANDLED` (renewed: a new coverage and new deadlines), `PLANNED → POSTPONED` (a new deadline
on the new date, with the reason), `PLANNED → EXPIRED` (with the reason), `PLANNED → CANCELLED` (equipment retired).
