type Level = "info" | "warn" | "error";

/** One JSON line per event. Never pass note content, passwords, tokens or raw request bodies. */
export function log(level: Level, msg: string, fields: Record<string, unknown> = {}) {
  const line = JSON.stringify({ level, msg, time: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function errorFields(e: unknown) {
  if (e instanceof Error) return { error: e.name, detail: e.message.slice(0, 500), stack: e.stack?.split("\n").slice(0, 6) };
  return { error: "unknown" };
}
