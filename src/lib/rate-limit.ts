import "server-only";
import { db } from "@/lib/db";

/**
 * Fixed-window counter in Postgres (works across serverless instances).
 * Returns true while the caller is within `limit` requests per window.
 */
export async function throttle(key: string, limit: number, windowMs: number): Promise<boolean> {
  const secs = windowMs / 1000;
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "Throttle" ("key", "count", "windowStart") VALUES (${key}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "Throttle"."windowStart" < now() - make_interval(secs => ${secs}::double precision)
                THEN 1 ELSE "Throttle"."count" + 1 END,
      "windowStart" = CASE WHEN "Throttle"."windowStart" < now() - make_interval(secs => ${secs}::double precision)
                THEN now() ELSE "Throttle"."windowStart" END
    RETURNING "count"`;
  return (rows[0]?.count ?? 0) <= limit;
}

const LOCK_AFTER = 5;

/** Records a failed password sign-in. Returns true when this failure triggered a new 15-minute lock. */
export async function recordSignInFailure(email: string): Promise<boolean> {
  const rows = await db.$queryRaw<{ failures: number }[]>`
    INSERT INTO "LoginGuard" ("email", "failures", "updatedAt") VALUES (${email}, 1, now())
    ON CONFLICT ("email") DO UPDATE SET
      "failures" = CASE WHEN "LoginGuard"."updatedAt" < now() - interval '15 minutes'
                   THEN 1 ELSE "LoginGuard"."failures" + 1 END,
      "updatedAt" = now()
    RETURNING "failures"`;
  if ((rows[0]?.failures ?? 0) < LOCK_AFTER) return false;
  const locked = await db.$executeRaw`
    UPDATE "LoginGuard" SET "lockedUntil" = now() + interval '15 minutes', "failures" = 0
    WHERE "email" = ${email}`;
  return locked > 0;
}

export async function isSignInLocked(email: string): Promise<boolean> {
  const guard = await db.loginGuard.findUnique({ where: { email } });
  return Boolean(guard?.lockedUntil && guard.lockedUntil > new Date());
}

export async function clearSignInFailures(email: string) {
  await db.loginGuard.deleteMany({ where: { email } });
}

/** Housekeeping, run by the hourly cron. */
export async function pruneThrottles() {
  await db.$executeRaw`DELETE FROM "Throttle" WHERE "windowStart" < now() - interval '1 day'`;
  await db.$executeRaw`DELETE FROM "LoginGuard" WHERE "updatedAt" < now() - interval '1 day'
    AND ("lockedUntil" IS NULL OR "lockedUntil" < now())`;
  // Data minimisation: Better Auth's per-IP counters, dead sessions and used-up tokens keep IPs and emails around.
  await db.$executeRaw`DELETE FROM "RateLimit" WHERE "lastRequest" < (extract(epoch from now()) * 1000 - 86400000)::bigint`;
  await db.$executeRaw`DELETE FROM "Session" WHERE "expiresAt" < now()`;
  await db.$executeRaw`DELETE FROM "Verification" WHERE "expiresAt" < now() - interval '1 day'`;
}
