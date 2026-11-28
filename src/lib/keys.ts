import "server-only";
import { Prisma } from "@prisma/client";
import { newDataKey, unwrapDataKey, wrapDataKey } from "@/lib/crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

const master = Buffer.from(env.ENCRYPTION_KEY, "base64");

/** Returns the user's data key, creating (and wrapping) it on first use. */
export async function getUserDataKey(userId: string): Promise<Buffer> {
  const row = await db.userKey.findUnique({ where: { userId } });
  if (row) return unwrapDataKey(master, row.wrappedDek, userId);

  const dek = newDataKey();
  try {
    await db.userKey.create({ data: { userId, wrappedDek: new Uint8Array(wrapDataKey(master, dek, userId)) } });
    return dek;
  } catch (e) {
    // Two first requests raced: use the key that won.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const winner = await db.userKey.findUniqueOrThrow({ where: { userId } });
      return unwrapDataKey(master, winner.wrappedDek, userId);
    }
    throw e;
  }
}
