// Re-encrypts every note with its organization's current key. Safe to stop and run again.
// Run after `pnpm db:deploy` on the B2B migrations, and after every key rotation: pnpm db:reencrypt
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

async function main() {
  const { db } = await import("../src/lib/db");
  const { reencryptNotes } = await import("../src/lib/reencrypt");
  try {
    const result = await reencryptNotes();
    console.log(JSON.stringify(result));
    if (result.legacyLeft > 0) process.exitCode = 2;
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
