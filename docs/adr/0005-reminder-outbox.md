# ADR 0005 — Reminders as an outbox: at-least-once delivery, exactly-once effect

- Status: accepted
- Date: 2026-12-28

## Context

The MVP set `sentAt` before sending (at most once): a crash after the claim lost the reminder.

## Decision

`Reminder` is an outbox row per (subject, offset, recipient) with `status` PENDING → SENDING → SENT, or back to
PENDING with exponential backoff (5, 10, 20, 40 min) and FAILED after 5 attempts, or CANCELLED when it no longer
applies (note archived, deadline handled, equipment retired, recipient no longer a member or opted out).

- Claim: one `UPDATE … FOR UPDATE SKIP LOCKED RETURNING` (overlapping runs never take the same row), which also
  re-claims rows stuck in SENDING for more than 15 minutes (a crashed worker).
- A row becomes SENT only after the provider answered OK, and only by the run that holds the claim.
- The provider call carries `Idempotency-Key: reminder-<id>`, so the re-send after a crash between the send and the
  update can be dropped by the provider (Resend documents this header; check its retention window before relying on it).
- Unique keys: `(noteId, fireAt, recipientId)` and `(deadlineId, offsetDays, recipientId)` (R4).
- Times: 08:00 in the organization's IANA time zone (default `Africa/Tunis`), stored in UTC (R5).
- Deadline plan: J-30 and J-7 to the responsible member, J0 to the responsible and the managers, J+7 to the admins
  (escalation) while unhandled. Sends run five at a time.
- `outboxHealth()` reports due rows, failed rows and the age of the oldest due row; the cron logs
  `reminder.outbox_lagging` when it is late.

## Consequences

- A duplicate is possible only if the re-send happens after the provider has forgotten the idempotency key.
- Postponing a deadline closes it as POSTPONED and creates a new deadline, so its reminders are fresh rows.
