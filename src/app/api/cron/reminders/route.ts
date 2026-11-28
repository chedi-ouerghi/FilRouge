import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { errorFields, log } from "@/lib/logger";
import { runReminders } from "@/lib/reminders";

export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${env.CRON_SECRET}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function handle(req: Request) {
  if (!authorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const result = await runReminders();
    log("info", "cron.reminders", result);
    return Response.json(result);
  } catch (e) {
    log("error", "cron.reminders_failed", errorFields(e));
    return Response.json({ error: "Reminder run failed" }, { status: 500 });
  }
}

// Vercel Cron calls GET with `Authorization: Bearer $CRON_SECRET`.
export const GET = handle;
export const POST = handle;
