import "server-only";
import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((v) => (v ? v : undefined));

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.string().url(),
    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
    BETTER_AUTH_URL: z.string().url(),
    ENCRYPTION_KEY: z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, "ENCRYPTION_KEY must be 32 bytes, base64-encoded"),
    CRON_SECRET: z.string().min(24, "CRON_SECRET must be at least 24 characters"),
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,
    EMAIL_TRANSPORT: z.enum(["resend", "log"]).default("resend"),
    RESEND_API_KEY: optional,
    EMAIL_FROM: z.string().min(3).default("FilRouge <no-reply@localhost>"),
    SUPPORT_EMAIL: z.email().default("support@filrouge.local"),
  })
  .superRefine((v, ctx) => {
    if (v.EMAIL_TRANSPORT === "resend" && !v.RESEND_API_KEY) {
      ctx.addIssue({ code: "custom", path: ["RESEND_API_KEY"], message: "required when EMAIL_TRANSPORT=resend" });
    }
    // A public production deploy must use https (Secure cookies, passkeys) and real email:
    // the log transport would write sign-in and reset links into the logs.
    const host = new URL(v.BETTER_AUTH_URL).hostname;
    const local = host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");
    if (v.NODE_ENV === "production" && !local) {
      if (!v.BETTER_AUTH_URL.startsWith("https://")) {
        ctx.addIssue({ code: "custom", path: ["BETTER_AUTH_URL"], message: "must be https:// in production" });
      }
      if (v.EMAIL_TRANSPORT === "log") {
        ctx.addIssue({ code: "custom", path: ["EMAIL_TRANSPORT"], message: "must be resend in production" });
      }
      if (v.SUPPORT_EMAIL.endsWith(".local")) {
        ctx.addIssue({ code: "custom", path: ["SUPPORT_EMAIL"], message: "set a real contact address in production" });
      }
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Names only — never print values.
  const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n  ");
  throw new Error(`Invalid environment configuration:\n  ${problems}`);
}

export const env = parsed.data;
export const googleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
