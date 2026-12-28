import "server-only";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { DomainError } from "@/lib/errors";
import { errorFields, log } from "@/lib/logger";
import { requestId } from "@/lib/request";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };

/** Generic message for the user; details (with a request id) for the server log. Lets redirects through. */
export async function failure(e: unknown, op: string): Promise<{ ok: false; error: string }> {
  unstable_rethrow(e);
  // Business refusals (role, rule, state) are meant for the user and carry their own wording.
  if (e instanceof DomainError) {
    if (e.code === "FORBIDDEN") log("warn", "action.forbidden", { op, rule: e.rule });
    return { ok: false, error: e.message };
  }
  if (e instanceof z.ZodError) return { ok: false, error: "Some fields need another look." };
  const rid = requestId(await headers());
  log("error", "action.failed", { op, requestId: rid, ...errorFields(e) });
  return { ok: false, error: `Something went wrong. Please try again. (ref ${rid.slice(0, 8)})` };
}
