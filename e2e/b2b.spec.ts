// B2B attack suite: two organizations on the running production build. Every request is a real HTTP
// request with a real session cookie; the data is planted directly in the database.
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { hashPassword } from "better-auth/crypto";

const db = new PrismaClient();
const PREFIX = "e2e-b2b-";
type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/** The test database has row-level security on: plant tenant rows as the system would. */
const asSystem = <T>(fn: (tx: Tx) => Promise<T>) =>
  db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.rls_bypass', 'on', true)`;
    return fn(tx);
  });

type Actor = { id: string; email: string; password: string };

async function createUser(): Promise<Actor> {
  const id = randomUUID();
  const actor = { id, email: `${PREFIX}${id}@example.com`, password: `thread-${randomUUID()}` };
  await db.user.create({
    data: { id, name: "B2B Test", email: actor.email, emailVerified: true, accounts: { create: { id: randomUUID(), accountId: id, providerId: "credential", password: await hashPassword(actor.password) } } },
  });
  return actor;
}

async function org(name: string, members: [Actor, "OWNER" | "ADMIN" | "MANAGER" | "MEMBER" | "VIEWER"][]) {
  const o = await db.organization.create({ data: { name: `${PREFIX}${name}`, members: { create: members.map(([u, role]) => ({ userId: u.id, role })) } } });
  return o.id;
}

/**
 * /app streams behind a loading boundary, so a page that calls notFound() answers 200 with the
 * not-found screen. What matters is that the screen is the not-found one and nothing leaks.
 */
async function expectNotFound(request: APIRequestContext, path: string, secrets: string[] = []) {
  const res = await request.get(path);
  expect([200, 404]).toContain(res.status());
  const html = await res.text();
  expect(html).toContain("This thread leads nowhere.");
  for (const s of secrets) expect(html).not.toContain(s);
}

/** Signs in through the API; the request context keeps the session cookie. */
async function signedIn(request: APIRequestContext, a: Actor, baseURL: string, organizationId: string) {
  await db.user.update({ where: { id: a.id }, data: { lastOrganizationId: organizationId } });
  const res = await request.post("/api/auth/sign-in/email", { data: { email: a.email, password: a.password }, headers: { origin: baseURL } });
  expect(res.status()).toBe(200);
}

let alice: Actor; // manager in A
let tech: Actor; // member in A
let viewer: Actor; // viewer in A
let bob: Actor; // owner of B
let orgA = "";
let orgB = "";
let assetB = "";
let requestB = "";
let documentB = "";
let assetA = "";

test.beforeAll(async () => {
  [alice, tech, viewer, bob] = await Promise.all([createUser(), createUser(), createUser(), createUser()]);
  orgA = await org("A", [[alice, "MANAGER"], [tech, "MEMBER"], [viewer, "VIEWER"]]);
  orgB = await org("B", [[bob, "OWNER"]]);
  await asSystem(async (tx) => {
    assetA = (await tx.asset.create({ data: { organizationId: orgA, name: "Autoclave A", status: "DRAFT", reference: "A-REF-1" } })).id;
    assetB = (await tx.asset.create({ data: { organizationId: orgB, name: "Secret scanner B", status: "IN_SERVICE", reference: "B-SECRET-9" } })).id;
    requestB = (await tx.interventionRequest.create({ data: { organizationId: orgB, assetId: assetB, title: "B confidential breakdown", failureDate: new Date() } })).id;
    documentB = (await tx.document.create({ data: { organizationId: orgB, assetId: assetB, kind: "INVOICE", filename: "b.pdf", mimeType: "application/pdf", size: 4, contentEnc: new Uint8Array([2, 0, 0, 0, 1]), keyVersion: 1 } })).id;
  });
});

test.beforeEach(async () => {
  await db.rateLimit.deleteMany();
});

test.afterAll(async () => {
  await db.rateLimit.deleteMany();
  for (const id of [orgA, orgB]) {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.rls_bypass', 'on', true)`;
      await tx.$executeRaw`SELECT set_config('app.org_purge', 'on', true)`;
      await tx.organization.deleteMany({ where: { id } });
    });
  }
  await db.user.deleteMany({ where: { email: { startsWith: PREFIX } } });
  await db.$disconnect();
});

test("a member of A can't read B's equipment, request or document by id", async ({ request, baseURL }) => {
  await signedIn(request, alice, baseURL!, orgA);
  for (const path of [`/app/assets/${assetB}`, `/app/requests/${requestB}`]) {
    await expectNotFound(request, path, ["Secret scanner B", "B confidential breakdown", "B-SECRET-9"]);
  }
  expect((await request.get(`/api/documents/${documentB}`, { headers: { origin: baseURL! } })).status()).toBe(404);
  expect((await request.get(`/app/assets?q=${encodeURIComponent("B-SECRET")}`)).ok()).toBe(true);
  expect(await (await request.get(`/app/assets?q=${encodeURIComponent("B-SECRET")}`)).text()).not.toContain("Secret scanner B");
});

test("pointing lastOrganizationId at a foreign organization falls back to the personal space", async ({ request, baseURL }) => {
  // Even if the stored preference is tampered with, there is no Member row, so no access.
  await signedIn(request, alice, baseURL!, orgB);
  const html = await (await request.get("/app/assets")).text();
  expect(html).not.toContain("Secret scanner B");
  expect(html).toContain("Create organization");
});

test("the audit trail is for managers and auditors, never members", async ({ request, baseURL }) => {
  await signedIn(request, tech, baseURL!, orgA);
  await expectNotFound(request, "/app/audit", ["asset.create"]);
  const own = await (await request.get(`/app/assets/${assetA}`)).text();
  expect(own).toContain("Autoclave A");
  // A member sees the draft but not the manager's action.
  expect(own).not.toContain("Put in service");
});

test("a viewer reads, exports and is offered no action", async ({ request, baseURL }) => {
  await signedIn(request, viewer, baseURL!, orgA);
  const page = await (await request.get(`/app/assets/${assetA}`)).text();
  expect(page).toContain("Autoclave A");
  for (const label of ["Put in service", "Submit for review", "Save draft", "Add a coverage", "Attach"]) expect(page).not.toContain(label);
  expect((await request.get("/app/audit")).status()).toBe(200);
  const exp = await request.get("/api/export", { headers: { origin: baseURL! } });
  expect(exp.status()).toBe(200);
});

test("documents can't be fetched cross-site or anonymously", async ({ request, baseURL }) => {
  expect((await request.get(`/api/documents/${documentB}`)).status()).toBe(401);
  await signedIn(request, bob, baseURL!, orgB);
  expect((await request.get(`/api/documents/${documentB}`, { headers: { origin: "https://evil.example" } })).status()).toBe(403);
});

test("an unknown invitation token reveals nothing", async ({ request }) => {
  const html = await (await request.get(`/invite?token=${randomUUID()}`)).text();
  expect(html).toContain("no longer valid");
});
