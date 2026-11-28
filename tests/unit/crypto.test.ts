import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptField, encryptField, newDataKey, open, seal, unwrapDataKey, wrapDataKey } from "@/lib/crypto";

const master = randomBytes(32);

describe("AES-256-GCM envelope encryption", () => {
  it("round-trips a note field", () => {
    const dek = newDataKey();
    const sealed = encryptField(dek, "user-a", "body", "Spare key with Mr. Haddad, 3B");
    expect(decryptField(dek, "user-a", "body", sealed)).toBe("Spare key with Mr. Haddad, 3B");
  });

  it("never stores plaintext and uses a fresh IV each time", () => {
    const dek = newDataKey();
    const a = encryptField(dek, "u", "body", "jasmine tea");
    const b = encryptField(dek, "u", "body", "jasmine tea");
    expect(a.equals(b)).toBe(false);
    expect(a.includes(Buffer.from("jasmine"))).toBe(false);
  });

  it("rejects tampered ciphertext", () => {
    const dek = newDataKey();
    const sealed = encryptField(dek, "u", "body", "hello");
    sealed[sealed.length - 1]! ^= 0x01;
    expect(() => decryptField(dek, "u", "body", sealed)).toThrow();
  });

  it("binds ciphertext to its owner and field (AAD)", () => {
    const dek = newDataKey();
    const sealed = encryptField(dek, "user-a", "body", "secret");
    expect(() => decryptField(dek, "user-b", "body", sealed)).toThrow();
    expect(() => decryptField(dek, "user-a", "meta", sealed)).toThrow();
  });

  it("wraps data keys with the master key", () => {
    const dek = newDataKey();
    const wrapped = wrapDataKey(master, dek, "user-a");
    expect(unwrapDataKey(master, wrapped, "user-a").equals(dek)).toBe(true);
    expect(() => unwrapDataKey(randomBytes(32), wrapped, "user-a")).toThrow();
    expect(() => unwrapDataKey(master, wrapped, "user-b")).toThrow();
  });

  it("rejects malformed input and wrong key sizes", () => {
    expect(() => open(master, Buffer.from([1, 2, 3]), "x")).toThrow("Unsupported ciphertext");
    expect(() => seal(randomBytes(16), Buffer.from("x"), "x")).toThrow();
  });
});
