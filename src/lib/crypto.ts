import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Two sealed formats, both AES-256-GCM:
//   v1 (legacy, per-user key): [1][iv:12][tag:16][ciphertext]
//   v2 (per-organization key):  [2][keyVersion:4, big endian][iv:12][tag:16][ciphertext]
// The AAD binds a ciphertext to its organization, its row and its field, so a blob copied into another
// row, another column or another organization fails authentication.
const IV_LEN = 12;
const TAG_LEN = 16;
const V1_HEADER = 1 + IV_LEN + TAG_LEN;
const V2_HEADER = 1 + 4 + IV_LEN + TAG_LEN;

function gcmSeal(key: Buffer, plaintext: Buffer, aad: string) {
  if (key.length !== 32) throw new Error("AES-256 key must be 32 bytes");
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LEN });
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), ciphertext };
}

function gcmOpen(key: Buffer, iv: Buffer, tag: Buffer, ciphertext: Buffer, aad: string) {
  const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LEN });
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

// ── v1 (kept for key wrapping and for reading notes that are not re-encrypted yet) ─────────

export function seal(key: Buffer, plaintext: Buffer, aad: string): Buffer {
  const { iv, tag, ciphertext } = gcmSeal(key, plaintext, aad);
  return Buffer.concat([Buffer.from([1]), iv, tag, ciphertext]);
}

export function open(key: Buffer, sealed: Uint8Array, aad: string): Buffer {
  const buf = Buffer.from(sealed);
  if (buf.length < V1_HEADER || buf[0] !== 1) throw new Error("Unsupported ciphertext");
  return gcmOpen(key, buf.subarray(1, 1 + IV_LEN), buf.subarray(1 + IV_LEN, V1_HEADER), buf.subarray(V1_HEADER), aad);
}

export const newDataKey = () => randomBytes(32);

export const wrapDataKey = (master: Buffer, dek: Buffer, userId: string) => seal(master, dek, `dek:${userId}`);

export const unwrapDataKey = (master: Buffer, wrapped: Uint8Array, userId: string) => open(master, wrapped, `dek:${userId}`);

/** Legacy note fields: AAD note:<userId>:<field>. Read-only path since the B2B migration. */
export const encryptField = (dek: Buffer, userId: string, field: string, value: string) =>
  seal(dek, Buffer.from(value, "utf8"), `note:${userId}:${field}`);

export const decryptField = (dek: Buffer, userId: string, field: string, sealed: Uint8Array) =>
  open(dek, sealed, `note:${userId}:${field}`).toString("utf8");

// ── v2: organization keys ──────────────────────────────────────────────────

export const wrapOrgKey = (master: Buffer, dek: Buffer, organizationId: string, version: number) =>
  seal(master, dek, `orgdek:${organizationId}:${version}`);

export const unwrapOrgKey = (master: Buffer, wrapped: Uint8Array, organizationId: string, version: number) =>
  open(master, wrapped, `orgdek:${organizationId}:${version}`);

/** AAD for a field of a tenant row: <entity>:<organizationId>:<rowId>:<field>. */
export const recordAad = (entity: string, organizationId: string, rowId: string, field: string) =>
  `${entity}:${organizationId}:${rowId}:${field}`;

export function sealV2(key: Buffer, version: number, plaintext: Buffer, aad: string): Buffer {
  if (!Number.isInteger(version) || version < 1 || version > 0xffffffff) throw new Error("Invalid key version");
  const { iv, tag, ciphertext } = gcmSeal(key, plaintext, aad);
  const head = Buffer.alloc(5);
  head[0] = 2;
  head.writeUInt32BE(version, 1);
  return Buffer.concat([head, iv, tag, ciphertext]);
}

/** The key version a v2 blob was sealed with (null for v1 blobs). */
export function sealedKeyVersion(sealed: Uint8Array): number | null {
  const buf = Buffer.from(sealed);
  if (buf[0] === 1) return null;
  if (buf[0] === 2 && buf.length >= V2_HEADER) return buf.readUInt32BE(1);
  throw new Error("Unsupported ciphertext");
}

export function openV2(key: Buffer, sealed: Uint8Array, aad: string): Buffer {
  const buf = Buffer.from(sealed);
  if (buf.length < V2_HEADER || buf[0] !== 2) throw new Error("Unsupported ciphertext");
  const o = 5;
  return gcmOpen(key, buf.subarray(o, o + IV_LEN), buf.subarray(o + IV_LEN, V2_HEADER), buf.subarray(V2_HEADER), aad);
}
