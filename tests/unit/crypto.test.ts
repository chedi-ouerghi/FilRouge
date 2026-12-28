import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptField, encryptField, newDataKey, open, openV2, recordAad, seal, sealedKeyVersion, sealV2, unwrapDataKey, unwrapOrgKey, wrapDataKey, wrapOrgKey } from "@/lib/crypto";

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

describe("v2 format: organization keys with versions", () => {
  const aad = recordAad("note", "org-a", "note-1", "body");

  it("round-trips and records the key version in the blob", () => {
    const key = newDataKey();
    const sealed = sealV2(key, 3, Buffer.from("Boiler contract AX-1"), aad);
    expect(sealedKeyVersion(sealed)).toBe(3);
    expect(openV2(key, sealed, aad).toString()).toBe("Boiler contract AX-1");
    expect(sealed.includes(Buffer.from("AX-1"))).toBe(false);
  });

  it("binds a blob to its organization, its row and its field", () => {
    const key = newDataKey();
    const sealed = sealV2(key, 1, Buffer.from("secret"), aad);
    // The v1 weakness: a blob copied between two notes of the same owner used to decrypt.
    expect(() => openV2(key, sealed, recordAad("note", "org-a", "note-2", "body"))).toThrow();
    expect(() => openV2(key, sealed, recordAad("note", "org-b", "note-1", "body"))).toThrow();
    expect(() => openV2(key, sealed, recordAad("note", "org-a", "note-1", "meta"))).toThrow();
    expect(() => openV2(key, sealed, recordAad("asset", "org-a", "note-1", "body"))).toThrow();
  });

  it("refuses a tampered version byte (it is authenticated through the key it selects)", () => {
    const key = newDataKey();
    const sealed = sealV2(key, 1, Buffer.from("x"), aad);
    expect(() => openV2(newDataKey(), sealed, aad)).toThrow();
    expect(sealedKeyVersion(seal(key, Buffer.from("x"), "a"))).toBeNull();
    expect(() => sealV2(key, 0, Buffer.from("x"), aad)).toThrow("Invalid key version");
  });

  it("wraps organization keys per organization and version", () => {
    const dek = newDataKey();
    const wrapped = wrapOrgKey(master, dek, "org-a", 2);
    expect(unwrapOrgKey(master, wrapped, "org-a", 2).equals(dek)).toBe(true);
    expect(() => unwrapOrgKey(master, wrapped, "org-a", 1)).toThrow();
    expect(() => unwrapOrgKey(master, wrapped, "org-b", 2)).toThrow();
  });
});
