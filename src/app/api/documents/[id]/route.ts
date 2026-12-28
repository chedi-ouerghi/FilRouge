import { readDocument } from "@/lib/dal/interventions";
import { resolveContext } from "@/lib/dal/orgs";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { errorFields, log } from "@/lib/logger";
import { isSameOrigin, requestId } from "@/lib/request";

export const dynamic = "force-dynamic";

/** Decrypts a document for a member of its organization. Unknown, foreign and deleted ids all answer 404. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req, env.BETTER_AUTH_URL)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { id } = await params;
    const user = await db.user.findUnique({ where: { id: session.user.id }, select: { lastOrganizationId: true } });
    const ctx = await resolveContext(session.user.id, session.user.name, user?.lastOrganizationId);
    const doc = await readDocument(ctx, id.slice(0, 64));
    if (!doc) return Response.json({ error: "Not found" }, { status: 404 });
    return new Response(new Uint8Array(doc.bytes), {
      headers: {
        "Content-Type": doc.mimeType,
        // Always a download: an uploaded file never renders in our origin.
        "Content-Disposition": `attachment; filename="${doc.filename.replace(/"/g, "")}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    log("error", "document.read_failed", { requestId: requestId(req.headers), ...errorFields(e) });
    return Response.json({ error: "Could not open the document." }, { status: 500 });
  }
}
