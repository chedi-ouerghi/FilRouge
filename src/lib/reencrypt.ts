import "server-only";
import { decryptField, openV2, recordAad, sealV2 } from "@/lib/crypto";
import { currentOrgKey, getUserDataKey, keyring } from "@/lib/keys";
import { log } from "@/lib/logger";
import { withSystem } from "@/lib/tenancy";

/**
 * Moves every note to its organization's current key and the v2 AAD (note:<org>:<note>:<field>).
 * Two cases: legacy notes (keyVersion null, sealed with the author's key and note:<user>:<field>) and
 * notes sealed with a retired organization key. Batches commit one by one, so the job can stop and
 * resume anywhere; each row is updated only if its keyVersion is still the one we read (no lost writes
 * against a concurrent edit). Old keys are kept: retired rows stay readable until this finishes.
 */
export async function reencryptNotes(opts: { batch?: number; maxBatches?: number } = {}) {
  const size = opts.batch ?? 200;
  let moved = 0;
  let skipped = 0;
  for (let i = 0; i < (opts.maxBatches ?? Infinity); i++) {
    const done = await withSystem(async (tx) => {
      const stale = await tx.$queryRaw<{ id: string }[]>`
        SELECT n."id" FROM "Note" n
        WHERE n."keyVersion" IS NULL
           OR n."keyVersion" < (SELECT max(k."version") FROM "OrganizationKey" k WHERE k."organizationId" = n."organizationId")
        ORDER BY n."id" LIMIT ${size} FOR UPDATE SKIP LOCKED`;
      if (stale.length === 0) return true;
      const rows = await tx.note.findMany({ where: { id: { in: stale.map((s) => s.id) } } });
      for (const row of rows) {
        let body: string;
        let meta: string;
        if (row.keyVersion === null) {
          if (!row.createdById) {
            skipped++;
            log("warn", "reencrypt.orphan_legacy_note", { noteId: row.id });
            continue;
          }
          const legacy = await getUserDataKey(row.createdById);
          body = decryptField(legacy, row.createdById, "body", row.bodyEnc);
          meta = decryptField(legacy, row.createdById, "meta", row.metaEnc);
        } else {
          const old = await keyring(tx, row.organizationId).version(row.keyVersion);
          body = openV2(old, row.bodyEnc, recordAad("note", row.organizationId, row.id, "body")).toString("utf8");
          meta = openV2(old, row.metaEnc, recordAad("note", row.organizationId, row.id, "meta")).toString("utf8");
        }
        const key = await currentOrgKey(tx, row.organizationId);
        const res = await tx.note.updateMany({
          where: { id: row.id, keyVersion: row.keyVersion },
          data: {
            bodyEnc: new Uint8Array(sealV2(key.key, key.version, Buffer.from(body, "utf8"), recordAad("note", row.organizationId, row.id, "body"))),
            metaEnc: new Uint8Array(sealV2(key.key, key.version, Buffer.from(meta, "utf8"), recordAad("note", row.organizationId, row.id, "meta"))),
            keyVersion: key.version,
          },
        });
        moved += res.count;
      }
      return false;
    }, { timeout: 120_000 });
    if (done) break;
  }
  const left = await withSystem((tx) => tx.note.count({ where: { keyVersion: null, createdById: { not: null } } }));
  return { moved, skipped, legacyLeft: left };
}
