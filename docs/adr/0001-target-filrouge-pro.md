# ADR 0001 — Target: FilRouge Pro, the equipment and deadline registry of an SME

- Status: accepted (to validate with five SME interviews, phase 0 of the plan)
- Date: 2026-12-28

## Context

The MVP is a private vault for one person, with four pillars (Things, Health, Decisions, People). Of these, only
Things (references, purchase dates, warranties, notice periods) is useful to a team. Clinics, hotels, restaurants,
workshops and offices of 10 to 200 people lose warranties, forget maintenance contracts and discover mandatory
inspections late.

## Decision

Build FilRouge Pro on top of the vault, without breaking it:

- A **registry** per organization: sites, equipment (assets), coverages (warranty, maintenance contract, insurance,
  mandatory inspection), deadlines and reminders, intervention requests with approval, encrypted documents.
- **Health and People stay personal.** They only exist in the personal space that every account owns, never in an
  organization, and the migration keeps them there.
- Decisions and Things notes still work inside an organization (shared notes), and a Things note can be turned into
  an equipment draft.

## Consequences

- One account can be in its personal space and in several organizations; the sidebar switches between them.
- Out of scope until a first paying client: client portal (option 2 of the plan), OCR, mobile app, billing.
