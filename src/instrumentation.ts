// Runs once when the server boots: fail fast on missing or malformed secrets, and warn loudly if the
// database role would bypass row-level security (the second tenant-isolation barrier).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  await import("./lib/env");
  try {
    const { db } = await import("./lib/db");
    const [role] = await db.$queryRaw<{ rolsuper: boolean; rolbypassrls: boolean }[]>`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
    if (role?.rolsuper || role?.rolbypassrls) {
      const { log } = await import("./lib/logger");
      log("error", "db.rls_bypassed", { hint: "Connect as a role without SUPERUSER or BYPASSRLS: row-level security is not protecting tenants." });
    }
  } catch {
    // The database may not be up yet at boot; the first query will report it.
  }
}
