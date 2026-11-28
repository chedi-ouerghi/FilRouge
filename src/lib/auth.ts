import "server-only";
import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { haveIBeenPwned, twoFactor } from "better-auth/plugins";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { emails, sendEmail } from "@/lib/email";
import { env, googleEnabled } from "@/lib/env";
import { errorFields, log } from "@/lib/logger";
import { MIN_PASSWORD } from "@/lib/password-strength";
import { clearSignInFailures, isSignInLocked, recordSignInFailure, throttle } from "@/lib/rate-limit";
import { clientIp } from "@/lib/request";

const baseURL = new URL(env.BETTER_AUTH_URL);
const secure = baseURL.protocol === "https:";
const LOCK_MESSAGE = "Too many failed attempts. Sign-in is paused for 15 minutes and we've emailed you.";
const SIGN_IN_PATHS = ["/sign-in/email", "/two-factor/verify-totp", "/two-factor/verify-backup-code", "/passkey/verify-authentication", "/callback/", "/verify-email"];

const bodyEmail = (body: unknown) =>
  body && typeof body === "object" && "email" in body && typeof body.email === "string" ? body.email.trim().toLowerCase() : undefined;

export const auth = betterAuth({
  appName: "FilRouge",
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: "postgresql" }),
  telemetry: { enabled: false },

  emailAndPassword: {
    enabled: true,
    minPasswordLength: MIN_PASSWORD,
    maxPasswordLength: 128,
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
    resetPasswordTokenExpiresIn: 3600,
    sendResetPassword: async ({ user, url }) => sendEmail({ to: user.email, ...emails.reset(url) }),
    onPasswordReset: async ({ user }) => audit(user.id, "PASSWORD_RESET"),
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    expiresIn: 3600,
    sendVerificationEmail: async ({ user, url }) => sendEmail({ to: user.email, ...emails.verify(url) }),
  },
  socialProviders: googleEnabled
    ? { google: { clientId: env.GOOGLE_CLIENT_ID!, clientSecret: env.GOOGLE_CLIENT_SECRET! } }
    : undefined,

  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    // Sensitive actions (delete account without a password) need a sign-in from the last 15 minutes.
    freshAge: 60 * 15,
  },
  advanced: {
    useSecureCookies: secure,
    defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure },
  },

  // Per-IP limits, stored in Postgres so they hold across instances.
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 10 },
      "/sign-up/email": { window: 3600, max: 10 },
      "/request-password-reset": { window: 3600, max: 10 },
      "/reset-password": { window: 600, max: 10 },
      "/two-factor/verify-totp": { window: 60, max: 10 },
      "/two-factor/verify-backup-code": { window: 60, max: 10 },
      "/two-factor/enable": { window: 600, max: 10 },
      "/two-factor/disable": { window: 600, max: 10 },
      "/verify-password": { window: 600, max: 10 },
    },
  },

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      const email = bodyEmail(ctx.body);
      if (!email) return;
      if (ctx.path === "/sign-in/email" && (await isSignInLocked(email))) {
        throw new APIError("TOO_MANY_REQUESTS", { message: LOCK_MESSAGE });
      }
      // Per-account limits on top of the per-IP ones.
      if (ctx.path === "/sign-up/email" || ctx.path === "/request-password-reset") {
        if (!(await throttle(`acct:${ctx.path}:${email}`, 5, 3_600_000))) {
          throw new APIError("TOO_MANY_REQUESTS", { message: "Too many attempts. Please try again in an hour." });
        }
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      try {
        const returned = ctx.context.returned;
        if (ctx.path === "/sign-in/email") {
          const email = bodyEmail(ctx.body);
          if (email && isAPIError(returned) && returned.statusCode === 401 && (await recordSignInFailure(email))) {
            const user = await db.user.findUnique({ where: { email }, select: { id: true, email: true } });
            if (user) {
              await audit(user.id, "SIGN_IN_LOCKED", { ip: ctx.request ? clientIp(ctx.request.headers) : null });
              await sendEmail({ to: user.email, ...emails.locked() });
            }
          } else if (email && !isAPIError(returned)) {
            await clearSignInFailures(email);
          }
        }
        const actor = ctx.context.session;
        if (actor && !isAPIError(returned)) {
          const meta = { ip: actor.session.ipAddress, userAgent: actor.session.userAgent };
          if (ctx.path === "/passkey/verify-registration") await audit(actor.user.id, "PASSKEY_ADDED", meta);
          if (ctx.path === "/revoke-sessions" || ctx.path === "/revoke-other-sessions") await audit(actor.user.id, "SESSIONS_REVOKED", meta);
        }
        const created = ctx.context.newSession;
        if (created && SIGN_IN_PATHS.some((p) => ctx.path.startsWith(p))) {
          await audit(created.user.id, "SIGN_IN", { ip: created.session.ipAddress, userAgent: created.session.userAgent });
        }
      } catch (e) {
        log("error", "auth.after_hook_failed", { path: ctx.path, ...errorFields(e) });
      }
    }),
  },

  databaseHooks: {
    user: {
      update: {
        after: async (user, ctx) => {
          if (ctx?.path === "/two-factor/disable") await audit(user.id, "TWO_FACTOR_DISABLED");
          else if (ctx?.path?.startsWith("/two-factor/") && user.twoFactorEnabled === true) await audit(user.id, "TWO_FACTOR_ENABLED");
        },
      },
    },
  },

  plugins: [
    twoFactor({
      issuer: "FilRouge",
      // Passkey- or Google-only accounts can still add an authenticator app.
      allowPasswordless: true,
      trustDeviceMaxAge: 30 * 24 * 60 * 60,
      accountLockout: { enabled: true, maxFailedAttempts: 5, durationSeconds: 15 * 60 },
    }),
    passkey({ rpID: baseURL.hostname, rpName: "FilRouge", origin: baseURL.origin }),
    haveIBeenPwned({
      customPasswordCompromisedMessage: "This password appears in a known data breach. Please choose another one.",
    }),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
