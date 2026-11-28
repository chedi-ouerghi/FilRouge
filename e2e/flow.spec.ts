import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";

const db = new PrismaClient();

test.afterAll(async () => {
  await db.user.deleteMany({ where: { email: { startsWith: "e2e-flow-" } } });
  await db.$disconnect();
});

test("sign up → capture → Radar → handover", async ({ page }) => {
  const email = `e2e-flow-${Date.now()}@example.com`;
  const password = `thread-${crypto.randomUUID()}`;

  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Alex Martin");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create my vault" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();

  // The confirmation email goes to the dev outbox (server log); confirm the address directly.
  await db.user.update({ where: { email }, data: { emailVerified: true } });

  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/app");

  // First sign-in seeds the demo notes.
  await expect(page.getByRole("heading", { name: "On your radar" })).toBeVisible();
  await expect(page.getByText("Dishwasher Bosch SMS4").first()).toBeVisible();

  // Smart capture: parsed live, editable chips, Enter saves.
  const capture = page.getByLabel("Capture a note");
  await capture.fill("Car insurance renewed with Axa, contract AX-55190, ends in 12 months");
  await expect(page.getByLabel("Pillar", { exact: true })).toHaveValue("THINGS");
  await expect(page.getByLabel("Ref", { exact: true })).toHaveValue("AX-55190");
  await capture.press("Enter");
  await expect(page.getByText("Saved to Things & Contracts.")).toBeVisible();
  await expect(capture).toHaveValue("");

  // The note lives in its pillar and opens in the drawer.
  await page.goto("/app/things");
  await page.getByRole("button", { name: "Car insurance renewed with Axa", exact: true }).click();
  await expect(page.getByLabel("Reference / model")).toHaveValue("AX-55190");
  await page.keyboard.press("Escape");

  // Handover sheet includes Things & People by default.
  await page.goto("/app/handover");
  const sheet = page.getByRole("article", { name: "Handover sheet preview" });
  await expect(sheet.getByText("AX-55190", { exact: true })).toBeVisible();
  await expect(sheet.getByText("Mum", { exact: true })).toBeVisible();
  await page.getByLabel(/^Title/).fill("The apartment, explained");
  await expect(sheet.getByRole("heading", { name: "The apartment, explained" })).toBeVisible();
});

test("protected pages redirect to sign-in", async ({ page }) => {
  await page.goto("/app/settings");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp%2Fsettings/);
});
