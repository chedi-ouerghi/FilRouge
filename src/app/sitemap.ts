import type { MetadataRoute } from "next";
import { env } from "@/lib/env";

// Built per request so the URLs always match the runtime BETTER_AUTH_URL.
export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/sign-up", "/sign-in", "/privacy", "/terms"].map((path) => ({
    url: new URL(path, env.BETTER_AUTH_URL).toString(),
    changeFrequency: path === "/" ? "weekly" : "yearly",
    priority: path === "/" ? 1 : 0.5,
  }));
}
