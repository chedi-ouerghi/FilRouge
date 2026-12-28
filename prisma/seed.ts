// Creates a verified local account with the 8 demo notes. Run: pnpm db:seed
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

async function main() {
  // Imported after the env is loaded: these modules validate it on import.
  const { hashPassword } = await import("better-auth/crypto");
  const { db } = await import("../src/lib/db");
  const { ensureDemoSeeded } = await import("../src/lib/dal/notes");
  const { resolveContext } = await import("../src/lib/dal/orgs");

  const email = (process.env.SEED_EMAIL || "demo@filrouge.local").trim().toLowerCase();
  const password = process.env.SEED_PASSWORD || randomBytes(15).toString("base64url");
  try {
    if (await db.user.findUnique({ where: { email } })) {
      console.log(`Seed account ${email} already exists. Nothing to do.`);
      return;
    }
    const id = randomUUID();
    await db.user.create({
      data: {
        id,
        name: "Alex Martin",
        email,
        emailVerified: true,
        accounts: { create: { id: randomUUID(), accountId: id, providerId: "credential", password: await hashPassword(password) } },
      },
    });
    await ensureDemoSeeded(await resolveContext(id, "Alex Martin"));
    console.log(`Seeded ${email} with 8 demo notes.`);
    if (!process.env.SEED_PASSWORD) console.log(`Generated password (shown once): ${password}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
