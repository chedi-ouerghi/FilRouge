import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/lib/auth";
import { ensureDemoSeeded } from "@/lib/dal/notes";

export const getSession = cache(async () => auth.api.getSession({ headers: await headers() }));

/** Every protected page and server action starts here; the returned user id scopes every query. */
export async function requireUser() {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  return session;
}

/** For /app pages: the layout and the page render in parallel, so both await the same (cached) first-sign-in seed. */
export const requireVaultUser = cache(async () => {
  const session = await requireUser();
  await ensureDemoSeeded(session.user.id);
  return session;
});
