import { auth } from "@/lib/auth";
import { exportRegistry } from "@/lib/dal/assets";
import { resolveContext } from "@/lib/dal/orgs";
import { db } from "@/lib/db";
import { isoDate } from "@/lib/dates";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/errors";
import { errorFields, log } from "@/lib/logger";
import { isSameOrigin, requestId } from "@/lib/request";

export const dynamic = "force-dynamic";

/** The organization's registry as JSON (version 2). Works while the organization is being deleted (R14). */
export async function GET(req: Request) {
  if (!isSameOrigin(req, env.BETTER_AUTH_URL)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const user = await db.user.findUnique({ where: { id: session.user.id }, select: { lastOrganizationId: true } });
    const ctx = await resolveContext(session.user.id, session.user.name, user?.lastOrganizationId);
    if (ctx.personal) return Response.json({ error: "Open an organization first." }, { status: 400 });
    const data = await exportRegistry(ctx);
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="filrouge-registry-${isoDate(new Date())}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof DomainError) return Response.json({ error: e.message }, { status: 403 });
    log("error", "export.registry_failed", { requestId: requestId(req.headers), ...errorFields(e) });
    return Response.json({ error: "Export failed. Please try again." }, { status: 500 });
  }
}
