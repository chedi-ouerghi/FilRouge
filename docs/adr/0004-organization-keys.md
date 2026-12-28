# ADR 0004 — One data key per organization, versioned, with a resumable re-encryption

- Status: accepted
- Date: 2026-12-28

## Context

The MVP encrypts each note with a per-user key and the AAD `note:<userId>:<field>`. Two members of a team can't read
each other's notes with per-user keys, and the AAD lets a blob copied between two notes of the same owner decrypt.

## Decision

- `OrganizationKey(organizationId, version)` holds the organization's data key wrapped with `ENCRYPTION_KEY`
  (AAD `orgdek:<org>:<version>`). Version 1 is created on first use, race-safe.
- Sealed format v2: `[2][keyVersion u32][iv][tag][ciphertext]`, AAD `<entity>:<orgId>:<rowId>:<field>`
  (`note`, `asset`, `intervention`, `document`). A blob moved to another row, field or organization fails.
- Legacy notes (`keyVersion` null) stay readable with the author's old key, so the app works during migration.
  `pnpm db:reencrypt` (`src/lib/reencrypt.ts`) moves notes in batches, row by row with an optimistic check on
  `keyVersion`, and can be stopped and resumed.
- Rotation (owner only): a new version becomes current, older ones are retired but kept until the job has moved every
  row.
- Deleting an organization deletes its keys: backups of its ciphertext become unreadable (crypto-erasure, R14).

## Consequences

- The promise changes from "one reader" to "your team": shared data is readable by the organization's members. Health
  and People never enter an organization (ADR 0001).
- `ENCRYPTION_KEY` still only wraps keys. Losing it loses everything: keep it in a KMS or vault with an offline copy.
- Not done yet: re-encrypting assets, interventions and documents after a rotation (they stay readable with their
  version; the job only moves notes today).
