// Attack suite: each test plays an attacker against the running production build.
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import { hashPassword } from "better-auth/crypto";

const db = new PrismaClient();
const PREFIX = "e2e-sec-";
type TestUser = { id: string; email: string; password: string };

async function createUser(): Promise<TestUser> {
  const id = randomUUID();
  const user = { id, email: `${PREFIX}${id}@example.com`, password: `thread-${randomUUID()}` };
  await db.user.create({
    data: {
      id,
      name: "Sec Test",
      email: user.email,
      emailVerified: true,
      accounts: { create: { id: randomUUID(), accountId: id, providerId: "credential", password: await hashPassword(user.password) } },
    },
  });
  return user;
}

/** The test database has row-level security on: read tenant rows as the system would. */
async function asSystem<T>(fn: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.rls_bypass', 'on', true)`;
    return fn(tx);
  });
}

async function signIn(page: Page, user: TestUser, origin: string) {
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: user.email, password: user.password }, headers: { origin } });
  expect(res.status()).toBe(200);
}

// Each test starts with a clean per-IP budget; the rate limit has its own test below.
test.beforeEach(async () => {
  await db.rateLimit.deleteMany();
});

test.afterAll(async () => {
  await db.rateLimit.deleteMany();
  await db.user.deleteMany({ where: { email: { startsWith: PREFIX } } });
  await db.$disconnect();
});

test("pages send a per-request nonce CSP and hardening headers", async ({ request }) => {
  const nonces = new Set<string>();
  for (const path of ["/", "/sign-in", "/sign-up"]) {
    const h = (await request.get(path)).headers();
    const csp = h["content-security-policy"] ?? "";
    const scriptSrc = csp.split(";").find((d) => d.trim().startsWith("script-src")) ?? "";
    expect(scriptSrc).toMatch(/'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(scriptSrc).not.toMatch(/unsafe-inline|unsafe-eval/);
    for (const d of ["object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"]) expect(csp).toContain(d);
    expect(h["strict-transport-security"]).toContain("max-age=63072000");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["cross-origin-resource-policy"]).toBe("same-origin");
    expect(h["x-powered-by"]).toBeUndefined();
    nonces.add(/'nonce-([^']+)'/.exec(scriptSrc)![1]);
  }
  expect(nonces.size).toBe(3);
});

test("anonymous and forged-session callers get nothing", async ({ request }) => {
  expect((await request.get("/api/export")).status()).toBe(401);

  const secret = process.env.CRON_SECRET ?? "";
  for (const authorization of [undefined, "Bearer wrong", `Bearer ${secret}x`, `bearer ${secret}`, secret]) {
    const res = await request.get("/api/cron/reminders", { headers: authorization ? { authorization } : {} });
    expect(res.status()).toBe(401);
  }

  const anon = await request.get("/app/settings");
  expect(anon.url()).toMatch(/\/sign-in\?next=%2Fapp%2Fsettings$/);

  // A made-up cookie passes the middleware's presence check but not the real session check.
  const forged = await request.get("/app/settings", { headers: { cookie: "better-auth.session_token=forged.c2lnbmF0dXJl" } });
  expect(forged.url()).toMatch(/\/sign-in/);
  expect(await forged.text()).not.toContain("Security activity");
});

test("session cookie is HttpOnly, SameSite=Lax and invisible to scripts", async ({ page, baseURL }) => {
  await signIn(page, await createUser(), baseURL!);
  const session = (await page.context().cookies()).find((c) => c.name.endsWith("session_token"));
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe("Lax");
  await page.goto("/app");
  expect(await page.evaluate(() => document.cookie)).not.toContain("session_token");
});

test("export refuses cross-site requests", async ({ page, baseURL }) => {
  await signIn(page, await createUser(), baseURL!);
  await page.goto("/app"); // first visit seeds the 8 demo notes

  expect((await page.request.get("/api/export", { headers: { origin: "https://evil.example" } })).status()).toBe(403);
  expect((await page.request.get("/api/export", { headers: { "sec-fetch-site": "cross-site" } })).status()).toBe(403);

  const ok = await page.request.get("/api/export", { headers: { origin: baseURL! } });
  expect(ok.status()).toBe(200);
  expect(ok.headers()["cache-control"]).toBe("no-store");
  const body = await ok.json();
  expect(body.version).toBe(1);
  expect(body.notes).toHaveLength(8);
});

test("sign-in never redirects off-site", async ({ page, baseURL }) => {
  await signIn(page, await createUser(), baseURL!);
  for (const next of ["//evil.example", "/\t/evil.example", "/\\evil.example", "https://evil.example", "javascript:alert(1)"]) {
    await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
    await expect(page).toHaveURL(`${baseURL}/app`);
  }
});

test("hostile text renders as text, never as markup", async ({ page, baseURL }) => {
  const dialogs: string[] = [];
  page.on("dialog", async (d) => {
    dialogs.push(d.message());
    await d.dismiss();
  });
  await signIn(page, await createUser(), baseURL!);
  await page.goto("/app");

  const capture = page.getByLabel("Capture a note");
  await capture.fill(`Bought <img src=x onerror="alert(document.cookie)"><script>alert(1)</script> warranty 2 years`);
  await capture.press("Enter");
  await expect(page.getByText(/^Saved to /)).toBeVisible();

  // Stored: the note shows up in search results as plain text.
  await page.goto(`/app/search?q=${encodeURIComponent("onerror")}`);
  await expect(page.getByText(/onerror/).first()).toBeVisible();
  expect(await page.locator('img[src="x"]').count()).toBe(0);

  // Reflected: the query string is echoed back escaped.
  await page.goto(`/app/search?q=${encodeURIComponent('"><svg onload=alert(1)>')}`);
  expect(await page.locator("svg[onload]").count()).toBe(0);
  expect(dialogs).toEqual([]);
});

test("five wrong passwords lock the account, even against the right password", async ({ request, baseURL }) => {
  const user = await createUser();
  const attempt = (password: string) => request.post("/api/auth/sign-in/email", { data: { email: user.email, password }, headers: { origin: baseURL! } });
  for (let i = 0; i < 5; i++) expect((await attempt(`wrong-${randomUUID()}`)).status()).toBe(401);

  const locked = await attempt(user.password);
  expect(locked.status()).toBe(429);
  expect(await locked.text()).toContain("paused for 15 minutes");
  expect(await db.auditLog.count({ where: { userId: user.id, action: "SIGN_IN_LOCKED" } })).toBe(1);
});

test("password spraying from one address hits the rate limit", async ({ request, baseURL }) => {
  const statuses: number[] = [];
  for (let i = 0; i < 12; i++) {
    const res = await request.post("/api/auth/sign-in/email", {
      data: { email: `${PREFIX}spray-${i}-${randomUUID()}@example.com`, password: "Spray-password-1234" },
      headers: { origin: baseURL! },
    });
    statuses.push(res.status());
  }
  expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
  expect(statuses.slice(10)).toEqual([429, 429]);
});

test("sign-up and password reset don't reveal which emails have accounts", async ({ request, baseURL }) => {
  const user = await createUser();
  const headers = { origin: baseURL! };

  const reset = (email: string) => request.post("/api/auth/request-password-reset", { data: { email, redirectTo: "/reset" }, headers });
  const known = await reset(user.email);
  const unknown = await reset(`${PREFIX}stranger-${randomUUID()}@example.com`);
  expect(known.status()).toBe(unknown.status());
  expect(await known.json()).toEqual(await unknown.json());

  const signUp = (email: string) => request.post("/api/auth/sign-up/email", { data: { email, password: `Quiet-harbour-${randomUUID()}`, name: "Probe" }, headers });
  const taken = await signUp(user.email);
  const fresh = await signUp(`${PREFIX}new-${randomUUID()}@example.com`);
  expect(taken.status()).toBe(200);
  expect(fresh.status()).toBe(200);
  const shape = (b: { token: unknown; user: Record<string, unknown> }) => ({ token: b.token, keys: Object.keys(b.user).sort(), verified: b.user.emailVerified });
  expect(shape(await taken.json())).toEqual(shape(await fresh.json()));
});

test("import rejects hostile files and leaves the vault untouched", async ({ page, baseURL }) => {
  const user = await createUser();
  await signIn(page, user, baseURL!);
  await page.goto("/app/settings");
  const file = page.getByRole("region", { name: "Your data" }).locator('input[type="file"]');

  const cases: [string, Buffer, string][] = [
    ["garbage.json", Buffer.from("{not json"), "That file isn't valid JSON."],
    [
      "polluted.json",
      Buffer.from(`{"version":1,"exportedAt":"${new Date().toISOString()}","notes":[],"__proto__":{"isAdmin":true}}`),
      "This doesn't look like a FilRouge export (version 1).",
    ],
    ["huge.json", Buffer.alloc(5 * 1024 * 1024 + 1, " "), "That file is larger than 5 MB."],
  ];
  for (const [name, buffer, message] of cases) {
    await file.setInputFiles({ name, mimeType: "application/json", buffer });
    await expect(page.getByText(message)).toBeVisible();
  }
  expect(await asSystem((tx) => tx.note.count({ where: { createdById: user.id } }))).toBe(8);
  expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
});
