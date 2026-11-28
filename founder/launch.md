# FilRouge — Launch plan

Target public launch: **Tuesday 15 December 2026** (Product Hunt day). Soft open: Tuesday 8 December.
Every date below is a deadline; the owner is you, the founder, until someone else joins. Replace `[link]` with your production URL once the domain is bought.

## 0. Positioning in one breath

- **Who:** people who run a household — the one who knows where the boiler manual is, which remedy worked for the kid, when the car insurance ends and what Mum wants for her birthday.
- **Problem:** that knowledge lives in a head, a camera roll and 40 email threads. It surfaces too late: the warranty ran out last month, the gift is bought in a panic.
- **Promise:** *Note it once. Recall it when it matters.* One sentence in, filed in the right pillar, back on your Radar before it matters.
- **Why FilRouge, not Notes / Notion / a reminder app:** no folders or forms (the sentence is parsed live), dates are computed for you (purchase + 2-year warranty → expiry), four pillars instead of a blank page, and a vault you can trust (encrypted at rest, passkeys, 2FA, no trackers, export and delete in two clicks).
- **Never claim:** end-to-end encryption, medical advice, guaranteed deadlines. Titles and tags are not encrypted — say so if asked.

## 1. Test before you spend (8 → 14 December)

The product is live and free, so the test is **activation, then willingness to pay**, before any paid acquisition.

| Test | How | Success line (written before it runs) |
|---|---|---|
| Activation | 30 people from your circle sign up during the soft open | ≥ 60 % save 3+ notes of their own (not the demo) within 7 days |
| Retention | Same cohort | ≥ 40 % come back in week 2 (a session after day 7) |
| Willingness to pay | Founding-member offer on a simple page: lifetime "Founder" plan, paid up front, at a price to test (e.g. €29) | ≥ 5 paid out of the first 100 activated users |

If activation misses, fix onboarding (demo notes, first-capture prompt) before launch day — don't buy traffic. If payment misses, keep FilRouge free and rework the offer (`/founder-offer`).

**Measure without trackers** (the Privacy page promises none). Run these on the production database; they read counts and timestamps only, never note content:

```sql
-- Sign-ups per day
SELECT date_trunc('day', "createdAt") AS day, count(*) FROM "User" GROUP BY 1 ORDER BY 1;

-- Activation: users with 3+ notes of their own in their first 7 days
SELECT count(*) FILTER (WHERE own >= 3) * 100.0 / NULLIF(count(*), 0) AS activation_pct FROM (
  SELECT u.id, count(n.id) AS own FROM "User" u
  LEFT JOIN "Note" n ON n."userId" = u.id AND NOT n."isDemo" AND n."createdAt" < u."createdAt" + interval '7 days'
  WHERE u."createdAt" < now() - interval '7 days' GROUP BY u.id) t;

-- Week-2 return: a session created 7–14 days after sign-up
SELECT count(DISTINCT u.id) * 100.0 / NULLIF((SELECT count(*) FROM "User" WHERE "createdAt" < now() - interval '14 days'), 0) AS week2_pct
FROM "User" u JOIN "Session" s ON s."userId" = u.id
WHERE u."createdAt" < now() - interval '14 days' AND s."createdAt" BETWEEN u."createdAt" + interval '7 days' AND u."createdAt" + interval '14 days';
```

## 2. Countdown

**[CP]** = critical path: if it slips, the launch date slips.

### Week of 30 November — production
- [CP] Buy the domain; create the Vercel project and a managed Postgres in the EU with backups kept ≤ 30 days (the Privacy page says so). — 1 Dec
- [CP] Set every variable from `.env.example`: `EMAIL_TRANSPORT=resend`, a verified sending domain (SPF, DKIM, DMARC), a real `SUPPORT_EMAIL`. The server refuses to boot otherwise. — 2 Dec
- [CP] Deploy with `pnpm db:deploy && pnpm build`. Sign up with a real address, receive the verification email, add a passkey, turn on 2FA, export, delete the account. — 3 Dec
- Google sign-in: OAuth consent screen with the `/privacy` and `/terms` URLs (Google reviews them). — 4 Dec
- Have a lawyer read `/privacy` and `/terms` and add your legal entity and address. — 4 Dec
- Uptime check on `/`; a daily look at Vercel logs for `"level":"error"` during launch weeks. — 4 Dec

### Week of 7 December — soft open
- [CP] Soft open: personally invite 30 people (family, friends, one parents' group). Ask each to capture 3 real things on day 1. — 8 Dec
- Watch 5 of them use it live (screen share). Write down every hesitation. — 8–10 Dec
- Fix the top 3 frictions only. — 11 Dec
- Collect 5 quotes you may publish (first name + one line). — 12 Dec
- Assets: 5 screenshots (Radar, capture with chips, Things drawer, Handover sheet, mobile), a 30-second recording of one sentence becoming a reminder. The social card is already served at `/opengraph-image`. — 12 Dec
- Schedule the Product Hunt page (copy below); line up 10 people who will leave honest comments — never an upvote ring. — 13 Dec

### Week of 14 December — launch
- [CP] Launch day — 15 Dec (run sheet below).
- Show HN — 16 Dec (separate day, technical angle).
- Reddit: one thoughtful post per community, within each sub's self-promotion rules — 17 Dec.

## 3. Launch day run sheet — Tuesday 15 December (CET)

| Time | What |
|---|---|
| 08:50 | Final check in production: sign-up, verification email, capture, Radar. |
| 09:01 | Product Hunt goes live (00:01 PT). Post the maker comment. |
| 09:15 | X thread + LinkedIn post. Email the soft-open cohort: "we're live, an honest comment helps". |
| 10:00–13:00 | Answer every comment within 15 minutes. No asking for upvotes anywhere. |
| 13:00 | Check error logs, Resend dashboard (bounces), sign-ups per hour (SQL above). |
| 17:00 | Second wave: one user quote and the 30-second video. |
| 22:00 | Thank-you post with real numbers (sign-ups, notes captured). |

**If something breaks**
- Emails not arriving → check the Resend domain status. Sign-in resends the verification email automatically.
- 5xx errors → roll back to the previous Vercel deployment (one click), then investigate with the reference shown on the error page.
- Sign-up flood or abuse → per-IP and per-address limits already apply; tighten `/sign-up/email` in `src/lib/auth.ts` and redeploy if needed.
- A security report → thank, acknowledge within 24 h, fix, credit if they want (contact in `/.well-known/security.txt`).

## 4. Channel copy

### Product Hunt
- **Name:** FilRouge
- **Tagline:** Note it once. Recall it when it matters.
- **Description:** Write one sentence — "Bosch dishwasher bought today, 2-year warranty, ref SMS4HVI33E" — and FilRouge files it, computes the expiry and puts it on your Radar before it runs out. Four pillars: Things & Contracts, Health, Decisions, People. Encrypted at rest, passkeys, 2FA, no trackers. Free.
- **Maker comment:**
  > Hi Product Hunt! I built FilRouge because I'm the person in my family who's supposed to remember everything: when the boiler filter needs changing, which syrup actually worked, what my sister's ring size is. That knowledge was scattered across notes, photos and email — and it always came back too late.
  >
  > FilRouge is deliberately small. You type a sentence; it reads dates, durations and references as you type (English and French), and every detected value is an editable chip before you save. The Radar shows what expires in the next 30 days and which decisions are due for review. The Handover sheet turns your Things and People into a printable page for a house-sitter or a partner.
  >
  > It's a vault, not a feed: notes are encrypted at rest with a key per vault, sign-in supports passkeys and two-step verification, there are no ads or trackers, and you can export everything or delete your account in two clicks.
  >
  > What's the one thing you always forget until it's too late?

### X / Threads
1. You bought a dishwasher 22 months ago. The warranty ends in 2 months. You'll find out in 3. FilRouge: write one sentence, it comes back on time.
2. Type like you talk: "Bosch dishwasher bought today, 2-year warranty, ref SMS4HVI33E". Filed under Things, expiry computed, reminder a week before. [video]
3. Four pillars instead of a blank page: Things & Contracts · Health (what worked, for whom) · Decisions (why you chose, reviewed in 6 months) · People (sizes, allergies, gift ideas, birthdays).
4. The Radar: everything that needs you in the next 30 days. Nothing else. [screenshot]
5. A vault, not a feed: encrypted at rest, passkeys + 2FA, no trackers, export or delete anytime. Free → [link]

### LinkedIn
> The most valuable knowledge in a household isn't written anywhere useful: warranty dates, the remedy that worked, the boiler filter reference, the gift idea you heard in March.
>
> I've just launched FilRouge. You write one sentence; it files it in the right place and brings it back before it matters. No folders, no forms, no trackers — free to start.
>
> If you're the person everyone asks "where's the…?", I'd love your feedback: [link]

### Show HN
- **Title:** Show HN: FilRouge – one-sentence notes that come back before they expire
- **Text:** two lines of why, then the technical angle: the client-side EN/FR parser (a duration only counts after a temporal preposition, so "a 4-day week" schedules nothing); per-user AES-256-GCM data keys wrapped by a master key; an idempotent reminder job (`UPDATE … FOR UPDATE SKIP LOCKED RETURNING`); and the honest trade-off — full-content search decrypts the user's own notes in memory, so titles stay unencrypted. Invite criticism of the threat model.

### Launch email (soft-open cohort and personal contacts)
- **Subject:** FilRouge is live — for the thing you forget until it's too late
- **Body:** two lines on why, one link, one ask: "Capture 3 real things today and reply with the one FilRouge got wrong."

## 5. The first 30 days

| Weekly number | Source | Change trigger |
|---|---|---|
| Sign-ups | SQL above | < 50 in the launch week → double down on the channel that brought the most, drop the rest |
| Activation (3+ own notes in 7 days) | SQL above | < 40 % → onboarding work beats acquisition work |
| Week-2 return | SQL above | < 25 % → interview 5 churned users before building anything |
| Reminder emails delivered / bounced | Resend dashboard | bounces > 2 % → check domain authentication |
| Server errors | Vercel logs, `"level":"error"` | any repeated error → fix before new work |

**Reviews**
- **Day 7:** Which channel brought activated users (ask in the welcome reply)? Which sentences did the parser get wrong? Fix those first.
- **Day 14:** Is week-2 return above 25 %? Who are the 10 most active users, and what do they have in common? That is the real target customer.
- **Day 30:** Decide one thing: stay free and grow, or open the paid plan. Base it on the founding-member test, not the launch-day spike.
