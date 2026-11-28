// Runs once when the server boots: fail fast on missing or malformed secrets.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./lib/env");
}
