import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

// RFC 9116. Expires must be under a year away; a rolling 180 days keeps it valid without redeploys.
export function GET() {
  const expires = new Date(Date.now() + 180 * 86_400_000).toISOString();
  const body = [
    `Contact: mailto:${env.SUPPORT_EMAIL}`,
    `Expires: ${expires}`,
    "Preferred-Languages: en, fr",
    `Policy: ${new URL("/privacy", env.BETTER_AUTH_URL)}`,
    `Canonical: ${new URL("/.well-known/security.txt", env.BETTER_AUTH_URL)}`,
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
