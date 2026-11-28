/** First hop of x-forwarded-for (set by the platform's proxy), else x-real-ip. */
export function clientIp(h: Headers): string {
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

export function requestId(h: Headers): string {
  return h.get("x-request-id") ?? crypto.randomUUID();
}

/** CSRF guard for custom route handlers: the request must come from our own origin. */
export function isSameOrigin(req: Request, appUrl: string): boolean {
  const origin = req.headers.get("origin");
  if (origin) return origin === new URL(appUrl).origin;
  const site = req.headers.get("sec-fetch-site");
  return site === null || site === "same-origin" || site === "none";
}

/**
 * Only allow in-app redirects into the vault ("/app/…"). Browsers strip tabs/newlines and treat "\" as "/",
 * so "/\t/evil.com" or "/\\evil.com" would leave the site: parse it like a browser and keep only the path.
 */
export function safeNext(next: string | null | undefined, fallback = "/app"): string {
  if (!next || next.length > 512 || !next.startsWith("/")) return fallback;
  const base = "http://filrouge.invalid";
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return fallback;
  }
  if (url.origin !== base || !(url.pathname === "/app" || url.pathname.startsWith("/app/"))) return fallback;
  return url.pathname + url.search + url.hash;
}
