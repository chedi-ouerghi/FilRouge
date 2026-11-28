<p align="center">
  <img src="./docs/media/filrouge-mvp-poster.png" alt="FilRouge — Note it once. Recall it when it matters." width="100%" />
</p>

<h1 align="center">FilRouge</h1>

<p align="center"><strong>Note it once. Recall it when it matters.</strong></p>

<p align="center">
  FilRouge is a private, smart everyday vault for the details worth remembering: warranties, remedies that work,
  spare-part references, important dates, and gift ideas.
</p>

<p align="center">
  <video controls playsinline width="420" poster="./docs/media/filrouge-mvp-poster.png">
    <source src="./docs/media/filrouge-mvp-45s-1x1.mp4" type="video/mp4">
    Your browser does not support embedded video.
  </video>
</p>

<p align="center">
  <a href="./docs/media/filrouge-mvp-45s-1x1.mp4">Open or download the 45-second demo</a>
</p>

Next.js 15 (App Router, Server Actions) · TypeScript strict · Tailwind CSS 4 · PostgreSQL + Prisma 6 · Better Auth
(email + password, passkeys, TOTP 2FA, Google) · Zod 4 · Resend · Vitest · Playwright.

---

## Quick start

Requirements: Node 20+ (tested on 24), pnpm 10, Docker.

```bash
pnpm install
cp .env.example .env          # then fill BETTER_AUTH_SECRET, ENCRYPTION_KEY, CRON_SECRET (see below)
docker compose up -d          # Postgres 17 on localhost:5433
pnpm db:deploy                # apply migrations
pnpm db:seed                  # optional: demo@filrouge.local with 8 demo notes
pnpm dev                      # http://localhost:3000
```

Generate secrets:

```bash
openssl rand -base64 32       # BETTER_AUTH_SECRET
openssl rand -base64 32       # ENCRYPTION_KEY (must decode to exactly 32 bytes)
openssl rand -hex 24          # CRON_SECRET
```

With `EMAIL_TRANSPORT="log"` (development), emails — including verification and reset links — are written to the
server log instead of being sent. Every variable is validated at boot (`src/lib/env.ts`); the server refuses to start
with a missing or malformed secret.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` / `pnpm build` / `pnpm start` | Next.js |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint (`next/core-web-vitals`, `next/typescript`) |
| `pnpm test` | Vitest: parser, dates, crypto, views **and** DB-backed authorization tests (needs the database up) |
| `pnpm e2e` | Playwright: builds, starts on :3100, runs the user journey (sign up → capture → Radar → handover) and the attack suite `e2e/security.spec.ts` (needs the database; sign-up checks HIBP online) |
| `pnpm db:migrate` | Create a new migration in development |
| `pnpm db:deploy` | Apply migrations (CI / production) |
| `pnpm db:seed` | Seed a verified demo account |

First Playwright run: `pnpm exec playwright install chromium`.

## Deploying (Vercel + managed Postgres)

1. Create a Postgres database (Neon, Supabase, RDS…) and set `DATABASE_URL`.
2. Set every variable from `.env.example` in the project settings. In production use `EMAIL_TRANSPORT="resend"` with
   `RESEND_API_KEY` and a verified `EMAIL_FROM` domain, and a real `SUPPORT_EMAIL` (shown on /privacy, /terms and
   security.txt). `BETTER_AUTH_URL` must be the public `https://` origin (it also sets the passkey RP ID). The server
   refuses to boot in production with http, the log mail transport or a placeholder contact.
3. Build command: `pnpm db:deploy && pnpm build`.
4. `vercel.json` registers the hourly cron on `/api/cron/reminders`; Vercel sends `Authorization: Bearer $CRON_SECRET`.
   Elsewhere, call it hourly yourself: `curl -H "Authorization: Bearer $CRON_SECRET" https://your-app/api/cron/reminders`.
5. Optional Google sign-in: create an OAuth client with redirect URI `https://your-app/api/auth/callback/google`.
6. Client IPs (rate limits, audit log) come from `x-forwarded-for`. Vercel overwrites that header, so it can't be
   spoofed there. Behind another proxy, make sure it **replaces** the header (or set Better Auth's
   `advanced.ipAddress.ipAddressHeaders`, e.g. `["cf-connecting-ip"]`); never expose `next start` directly.

CI (`.github/workflows/ci.yml`) runs audit, migrations, lint, typecheck, Vitest and Playwright on every push and PR
with throwaway secrets; Dependabot opens weekly update PRs. The launch plan and channel copy are in
[`founder/launch.md`](founder/launch.md).

## How it works

- **Smart capture** (`src/lib/parser.ts`): pure, client-side, debounced 120 ms. Weighted English/French keywords pick
  the pillar; it extracts dates (`27/11`, `27/11/2026`, `Nov 27`, `3 décembre`), durations (`in 6 months`,
  `dans 1 an`, `2-year warranty`), references (`ref X42`, `model SMS4HVI33E`, bare model numbers), effectiveness,
  people, allergies, sizes, gift ideas and the "why" of a decision. Every detected value is an editable chip; Enter saves.
  A duration only counts after a temporal preposition ("in 6 months"), so "a 4-day week" schedules nothing.
- **Scheduling** (`src/lib/schedule.ts`) is the server-side source of truth: warranty expiry = purchase + months,
  notice periods, decision reviews (default +6 months, cleared once reviewed), yearly key dates for people, reminders
  `leadDays` before the due date (never in the past).
- **Reminders** (`src/lib/reminders.ts`): the hourly job claims due rows with a single
  `UPDATE … WHERE "sentAt" IS NULL … FOR UPDATE SKIP LOCKED RETURNING`, so overlapping or retried runs never
  double-send; `(noteId, fireAt)` is unique. A failed send releases its claim for the next run. People's dates roll to
  the next year once they pass, and next year's reminder is queued right after sending.
- **Demo data**: on first sign-in, 8 notes are created in one transaction (`ensureDemoSeeded`), removable from
  Settings → Data.

## Security

| Requirement | Where |
|---|---|
| Authorization on every query | `src/lib/dal/notes.ts` — every function takes the session user id and filters `where: { id, userId }`; another user's note is indistinguishable from a missing one. Proven in `tests/integration/authorization.test.ts` (read, edit, pin, archive, review, delete, export, import). |
| Sessions | Better Auth: HttpOnly, `SameSite=Lax`, `Secure` on https; new session per sign-in; enabling/disabling 2FA rotates the session; "Sign out everywhere"; 30-day trusted-device cookie for 2FA. |
| Passwords | 12–128 characters, Better Auth scrypt, Have I Been Pwned k-anonymity range check on sign-up / reset / change (fails closed if HIBP is unreachable), no hints. |
| Brute force | Per-IP limits in Postgres (Better Auth `rateLimit`, `storage: "database"`) on sign-in, sign-up, reset, 2FA, password checks; per-account limits on sign-up/reset; **5 failed password sign-ins → 15-minute lock + email** (`LoginGuard`); 5 failed 2FA codes → 15-minute lock; capture throttled per user and per IP; import 5/hour. |
| Encryption at rest | `bodyEnc` and `metaEnc` are AES-256-GCM with a per-user 256-bit data key; the key is wrapped (AES-256-GCM) with `ENCRYPTION_KEY` and stored in `UserKey`. Ciphertexts carry AAD `note:<userId>:<field>` so a blob copied to another user or column fails to decrypt. |
| Validation / mass assignment | Zod on every Server Action, route and import; strict objects reject unknown keys; the DAL writes explicit field picks only. Meta is validated by a discriminated union **before** encryption and again after decryption. |
| JSON import | ≤ 5 MB, `version: 1`, strict schema, fresh ids, current user only, one transaction. |
| Headers | Nonce-based CSP with `strict-dynamic`, `frame-ancestors 'none'`, HSTS (2 years, preload), `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, COOP. |
| CSRF | Server Actions' built-in origin check + `SameSite=Lax`; `/api/export` verifies `Origin`/`Sec-Fetch-Site`; the cron route takes a bearer secret (constant-time compare). |
| Secrets & errors | Env validated at boot (names only are printed). Users see generic messages with a short reference; details go to one-line JSON logs with the request id. Note content is never logged. |
| Privacy | No analytics or third-party scripts. Export everything as JSON. Delete account = re-authenticate (password, or a sign-in within 15 minutes for passwordless accounts), then one transaction hard-deletes the user; every table cascades from `User`. |
| Audit log | Sign-ins, lockouts, 2FA on/off, password reset, passkey added, sessions revoked, export, import, demo cleared — visible in Settings → Security activity. |

### Security testing

| Tool | What it covers | How to rerun |
|---|---|---|
| `e2e/security.spec.ts` (part of `pnpm e2e`) | Attacks the production build: CSP/headers, anonymous and forged-session access, cron secret, CSRF on export, open redirect (`//`, `/\t/`, `/\`), stored and reflected XSS, 5-failure lockout, per-IP spraying limit, account enumeration on sign-up and reset, hostile imports (bad JSON, `__proto__`, > 5 MB) | `pnpm e2e` |
| `tests/integration/authorization.test.ts` | IDOR on every DAL function, ciphertext at rest, double-send under concurrent cron runs | `pnpm test` |
| `pnpm audit` | Known CVEs in dependencies (CI fails on high) | `pnpm audit` |
| Semgrep (`p/typescript`, `p/react`, `p/nextjs`, `p/secrets`, `p/owasp-top-ten`) | Static analysis | `docker run --rm -v "$PWD:/src" semgrep/semgrep semgrep scan --config p/owasp-top-ten --config p/nextjs --config p/secrets /src` |
| OWASP ZAP full scan | Spider + active attacks (injection, XSS, path traversal, header checks) on the running app | `docker run --rm -v "$PWD/zap:/zap/wrk" ghcr.io/zaproxy/zaproxy:stable zap-full-scan.py -t http://host.docker.internal:3000 -r zap.html` |

### Trade-off: search over encrypted notes

Titles and tags stay in plain text so lists can be sorted and filtered cheaply. Bodies and pillar fields are encrypted,
so **full-content search decrypts the signed-in user's own notes on the server and filters in memory**
(`searchNotes`). That is fast at personal scale (hundreds to a few thousand notes) and keeps the database free of
plaintext; it would not scale to very large vaults, where you'd add a blind index or client-side search.

### Key rotation

`ENCRYPTION_KEY` only wraps data keys. To rotate it, unwrap each `UserKey.wrappedDek` with the old key and re-wrap
with the new one (notes don't need re-encrypting).

## Known limits

- Reminder emails go out at 08:00 UTC on the reminder day; there is no per-user timezone yet.
- "Days until" is computed on calendar days in UTC, so a date can flip a few hours early or late outside UTC.
- A reminder whose send succeeds but whose process crashes before returning is not retried (at-most-once by design).

## Project structure

```
prisma/              schema, migrations, seed
src/middleware.ts    CSP nonce, request id, /app gate
src/lib/             env, db, crypto, keys, auth, parser, schedule, radar, handover, reminders, rate-limit, dal/
src/actions/         Server Actions (notes, account)
src/app/             landing, (auth) pages, /app shell + Radar, pillars, archive, search, handover, settings, api/
src/components/      UI (capture bar, drawer, shell, settings panels…)
tests/               Vitest unit + integration
e2e/                 Playwright
```
