"use server";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { failure, type ActionResult } from "@/lib/action-result";
import { auditRequest } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { clearDemoNotes, importNotes } from "@/lib/dal/notes";
import { db } from "@/lib/db";
import { log } from "@/lib/logger";
import { throttle } from "@/lib/rate-limit";
import { requestId } from "@/lib/request";
import { deleteAccountInput, exportFile, notificationPrefs, profileInput, themeInput } from "@/lib/schemas";
import { requireUser } from "@/lib/session";

const THEME_COOKIE = "fr-theme";
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export async function saveThemeAction(raw: unknown): Promise<ActionResult> {
  try {
    const { user } = await requireUser();
    const theme = themeInput.parse(raw);
    await db.user.update({ where: { id: user.id }, data: { theme } });
    (await cookies()).set(THEME_COOKIE, theme.toLowerCase(), { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
    return { ok: true, data: null };
  } catch (e) {
    return failure(e, "settings.theme");
  }
}

export async function saveProfileAction(raw: unknown): Promise<ActionResult> {
  try {
    const { user } = await requireUser();
    const input = profileInput.safeParse(raw);
    if (!input.success) return { ok: false, error: input.error.issues[0]?.message ?? "Check your name." };
    await db.user.update({ where: { id: user.id }, data: { name: input.data.name } });
    revalidatePath("/app", "layout");
    return { ok: true, data: null };
  } catch (e) {
    return failure(e, "settings.profile");
  }
}

export async function saveNotificationsAction(raw: unknown): Promise<ActionResult> {
  try {
    const { user } = await requireUser();
    const input = notificationPrefs.parse(raw);
    await db.user.update({
      where: { id: user.id },
      data: { emailReminders: input.emailReminders, reminderLeadDays: input.reminderLeadDays },
    });
    return { ok: true, data: null };
  } catch (e) {
    return failure(e, "settings.notifications");
  }
}

export async function clearDemoAction(): Promise<ActionResult<number>> {
  try {
    const { user } = await requireUser();
    const count = await clearDemoNotes(user.id);
    await auditRequest(user.id, "DEMO_CLEARED");
    revalidatePath("/app", "layout");
    return { ok: true, data: count };
  } catch (e) {
    return failure(e, "settings.clear_demo");
  }
}

export async function importAction(formData: FormData): Promise<ActionResult<number>> {
  try {
    const { user } = await requireUser();
    if (!(await throttle(`import:${user.id}`, 5, 3_600_000))) {
      return { ok: false, error: "Too many imports in the last hour. Please try again later." };
    }
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a FilRouge JSON export." };
    if (file.size > MAX_IMPORT_BYTES) return { ok: false, error: "That file is larger than 5 MB." };
    let json: unknown;
    try {
      json = JSON.parse(await file.text());
    } catch {
      return { ok: false, error: "That file isn't valid JSON." };
    }
    const parsed = exportFile.safeParse(json);
    if (!parsed.success) return { ok: false, error: "This doesn't look like a FilRouge export (version 1)." };
    const count = await importNotes(user.id, parsed.data);
    await auditRequest(user.id, "IMPORT");
    revalidatePath("/app", "layout");
    return { ok: true, data: count };
  } catch (e) {
    return failure(e, "data.import");
  }
}

/** Hard-deletes the account and every row that belongs to it (FK cascades, one transaction). */
export async function deleteAccountAction(raw: unknown): Promise<ActionResult> {
  try {
    const { user, session } = await requireUser();
    const input = deleteAccountInput.safeParse(raw);
    if (!input.success) return { ok: false, error: "Type DELETE to confirm." };
    const h = await headers();

    const hasPassword = await db.account.count({ where: { userId: user.id, providerId: "credential", password: { not: null } } });
    if (hasPassword) {
      if (!input.data.password) return { ok: false, error: "Enter your password to confirm." };
      const valid = await auth.api
        .verifyPassword({ body: { password: input.data.password }, headers: h })
        .then(() => true)
        .catch(() => false);
      if (!valid) return { ok: false, error: "That password isn't right." };
    } else if (Date.now() - new Date(session.createdAt).getTime() > 15 * 60_000) {
      return { ok: false, error: "For your safety, sign in again and delete your account within 15 minutes." };
    }

    await auth.api.signOut({ headers: h });
    await db.$transaction([
      db.loginGuard.deleteMany({ where: { email: user.email } }),
      db.user.delete({ where: { id: user.id } }),
    ]);
    log("info", "account.deleted", { requestId: requestId(h) });
  } catch (e) {
    return failure(e, "account.delete");
  }
  redirect("/?deleted=1");
}
