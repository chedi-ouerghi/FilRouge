import type { MetadataRoute } from "next";
import { env } from "@/lib/env";

// Built per request so the URLs always match the runtime BETTER_AUTH_URL.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/app", "/api", "/verify", "/reset"] },
    sitemap: new URL("/sitemap.xml", env.BETTER_AUTH_URL).toString(),
  };
}
