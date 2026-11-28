import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Sealed format: [version:1][iv:12][tag:16][ciphertext]. AAD binds a ciphertext to its owner and field,
// so a blob copied into another user's row (or another column) fails authentication.
const VERSION = 1;
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER = 1 + IV_LEN + TAG_LEN;

export function seal(key: Buffer, plaintext: Buffer, aad: string): Buffer {
  if (key.length !== 32) throw new Error("AES-256 key must be 32 bytes");
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LEN });
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), ciphertext]);
}

export function open(key: Buffer, sealed: Uint8Array, aad: string): Buffer {
  const buf = Buffer.from(sealed);
  if (buf.length < HEADER || buf[0] !== VERSION) throw new Error("Unsupported ciphertext");
  const decipher = createDecipheriv("aes-256-gcm", key, buf.subarray(1, 1 + IV_LEN), { authTagLength: TAG_LEN });
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(buf.subarray(1 + IV_LEN, HEADER));
  return Buffer.concat([decipher.update(buf.subarray(HEADER)), decipher.final()]);
}

export const newDataKey = () => randomBytes(32);

export const wrapDataKey = (master: Buffer, dek: Buffer, userId: string) => seal(master, dek, `dek:${userId}`);

export const unwrapDataKey = (master: Buffer, wrapped: Uint8Array, userId: string) =>
  open(master, wrapped, `dek:${userId}`);

export const encryptField = (dek: Buffer, userId: string, field: string, value: string) =>
  seal(dek, Buffer.from(value, "utf8"), `note:${userId}:${field}`);

export const decryptField = (dek: Buffer, userId: string, field: string, sealed: Uint8Array) =>
  open(dek, sealed, `note:${userId}:${field}`).toString("utf8");
