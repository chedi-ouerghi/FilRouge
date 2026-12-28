import "server-only";
import { failure } from "@/lib/action-result";

/** State shared by every <ActionForm>: an error to show, or a short confirmation. */
export type FormState = { ok: boolean; message?: string; error?: string } | null;

/** Wraps a form action: domain refusals become their message, anything else a generic error with a ref. */
export async function runForm(op: string, fn: () => Promise<string | void>): Promise<FormState> {
  try {
    const message = await fn();
    return { ok: true, message: message ?? "Saved." };
  } catch (e) {
    const f = await failure(e, op);
    return { ok: false, error: f.error };
  }
}

export const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};
