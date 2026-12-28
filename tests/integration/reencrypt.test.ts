import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encryptField } from "@/lib/crypto";
import * as dal from "@/lib/dal/notes";
import { db } from "@/lib/db";
import { getUserDataKey, rotateOrgKey } from "@/lib/keys";
import { reencryptNotes } from "@/lib/reencrypt";
import { withSystem, type TenantCtx } from "@/lib/tenancy";
import { cleanup, makeUser, personal, type TestUser } from "../helpers";

let user: TestUser;
let ctx: TenantCtx;
const legacyId = randomUUID();

beforeAll(async () => {
  user = await makeUser("Legacy");
  ctx = await personal(user);
  // A note exactly as the MVP wrote it: the author's key and the note:<userId>:<field> AAD, no keyVersion.
  const key = await getUserDataKey(user.id);
  await withSystem((tx) =>
    tx.note.create({
      data: {
        id: legacyId,
        organizationId: ctx.organizationId,
        createdById: user.id,
        category: "THINGS",
        title: "Washing machine",
        bodyEnc: new Uint8Array(encryptField(key, user.id, "body", "Receipt in the blue folder")),
        metaEnc: new Uint8Array(encryptField(key, user.id, "meta", JSON.stringify({ category: "THINGS", reference: "WM-2020" }))),
      },
    }),
  );
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("re-encryption to organization keys", () => {
  it("still reads a legacy note before the job runs (no downtime)", async () => {
    expect(await dal.getNote(ctx, legacyId)).toMatchObject({ body: "Receipt in the blue folder", meta: { reference: "WM-2020" } });
  });

  it("moves legacy notes to the organization key, and is idempotent", async () => {
    const first = await reencryptNotes({ batch: 50 });
    expect(first.moved).toBeGreaterThanOrEqual(1);
    const row = await withSystem((tx) => tx.note.findUniqueOrThrow({ where: { id: legacyId } }));
    expect(row.keyVersion).toBe(1);
    expect(await dal.getNote(ctx, legacyId)).toMatchObject({ body: "Receipt in the blue folder" });
    const again = await reencryptNotes({ batch: 50 });
    expect(again.moved).toBe(0);
  });

  it("rotates a key without downtime: old rows readable, the job moves them", async () => {
    const fresh = await dal.createNote(ctx, { title: "Alarm code card", body: "In the safe", meta: { category: "THINGS" } });
    await withSystem((tx) => rotateOrgKey(tx, ctx.organizationId));
    expect(await dal.getNote(ctx, fresh.id)).toMatchObject({ body: "In the safe" });
    const after = await dal.createNote(ctx, { title: "New one", meta: { category: "THINGS" } });
    expect((await withSystem((tx) => tx.note.findUniqueOrThrow({ where: { id: after.id } }))).keyVersion).toBe(2);
    await reencryptNotes({ batch: 1 });
    const rows = await withSystem((tx) => tx.note.findMany({ where: { organizationId: ctx.organizationId } }));
    expect(rows.every((r) => r.keyVersion === 2)).toBe(true);
    expect(await dal.getNote(ctx, legacyId)).toMatchObject({ body: "Receipt in the blue folder" });
  });
});
