import { audit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { exportNotes } from "@/lib/dal/notes";
import { resolveContext } from "@/lib/dal/orgs";
import { db } from "@/lib/db";
import { isoDate } from "@/lib/dates";
import { env } from "@/lib/env";
import { errorFields, log } from "@/lib/logger";
import { clientIp, isSameOrigin, requestId } from "@/lib/request";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!isSameOrigin(req, env.BETTER_AUTH_URL)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const user = await db.user.findUnique({ where: { id: session.user.id }, select: { lastOrganizationId: true } });
    const ctx = await resolveContext(session.user.id, session.user.name, user?.lastOrganizationId);
    const data = await exportNotes(ctx);
    await audit(session.user.id, "EXPORT", { ip: clientIp(req.headers), userAgent: req.headers.get("user-agent") });
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="filrouge-export-${isoDate(new Date())}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    log("error", "export.failed", { requestId: requestId(req.headers), ...errorFields(e) });
    return Response.json({ error: "Export failed. Please try again." }, { status: 500 });
  }
}
