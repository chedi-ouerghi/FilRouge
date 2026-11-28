import "server-only";
import { env } from "@/lib/env";
import { log } from "@/lib/logger";

export const appUrl = (path: string) => new URL(path, env.BETTER_AUTH_URL).toString();

/** Transactional email. Plain text on purpose: calm, readable everywhere, nothing to render or track. */
export async function sendEmail(msg: { to: string; subject: string; text: string }): Promise<void> {
  if (env.EMAIL_TRANSPORT === "log") {
    // Development outbox: the message (including verification links) goes to the local server log only.
    log("info", "email.dev_outbox", { to: msg.to, subject: msg.subject, text: msg.text });
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [msg.to], subject: msg.subject, text: msg.text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Email provider responded ${res.status}`);
}

const signature = "\n\n— FilRouge\nNote it once. Recall it when it matters.";

export const emails = {
  verify: (url: string) => ({
    subject: "Confirm your FilRouge email",
    text: `Welcome to FilRouge.\n\nConfirm your email to open your vault:\n${url}\n\nThis link expires in one hour. If you didn't create an account, you can ignore this message.${signature}`,
  }),
  reset: (url: string) => ({
    subject: "Reset your FilRouge password",
    text: `Someone asked to reset the password for this account.\n\nChoose a new password here:\n${url}\n\nThe link expires in one hour. If it wasn't you, ignore this email — your password stays the same.${signature}`,
  }),
  locked: () => ({
    subject: "Sign-in to FilRouge paused for 15 minutes",
    text: `We noticed 5 unsuccessful sign-in attempts on your account, so we paused password sign-in for 15 minutes.\n\nIf this was you, wait a moment and try again, or reset your password:\n${appUrl("/reset")}\n\nIf it wasn't you, your notes are safe. Consider adding a passkey or two-step verification in Settings.${signature}`,
  }),
  reminder: (sentence: string, url: string) => ({
    subject: sentence,
    text: `${sentence}\n\nOpen the note:\n${url}\n\nYou can change reminder emails in Settings → Notifications.${signature}`,
  }),
};
