import { describe, expect, it } from "vitest";
import { clientIp, isSameOrigin, safeNext } from "@/lib/request";

describe("safeNext (open-redirect guard)", () => {
  it("keeps in-vault paths with their query and hash", () => {
    expect(safeNext("/app")).toBe("/app");
    expect(safeNext("/app/things?note=abc#x")).toBe("/app/things?note=abc#x");
  });

  it.each([
    null,
    "",
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/%2F%2Fevil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "/sign-in",
    "/application",
    "/app/../sign-in",
    `/app/${"a".repeat(600)}`,
  ])("rejects %j", (input) => {
    expect(safeNext(input)).toBe("/app");
  });
});

describe("isSameOrigin (CSRF guard for route handlers)", () => {
  const app = "https://filrouge.example";
  const req = (headers: Record<string, string>) => new Request(`${app}/api/export`, { headers });

  it("accepts our origin and same-origin fetches", () => {
    expect(isSameOrigin(req({ origin: app }), app)).toBe(true);
    expect(isSameOrigin(req({ "sec-fetch-site": "same-origin" }), app)).toBe(true);
  });

  it("rejects foreign origins and cross-site fetches", () => {
    expect(isSameOrigin(req({ origin: "https://evil.example" }), app)).toBe(false);
    expect(isSameOrigin(req({ origin: "null" }), app)).toBe(false);
    expect(isSameOrigin(req({ "sec-fetch-site": "cross-site" }), app)).toBe(false);
    expect(isSameOrigin(req({ "sec-fetch-site": "same-site" }), app)).toBe(false);
  });
});

describe("clientIp", () => {
  it("reads the first forwarded hop, then x-real-ip", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.8" }))).toBe("203.0.113.8");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
