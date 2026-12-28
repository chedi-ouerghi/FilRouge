// Runs against the real database (docker compose up -d && pnpm db:deploy).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as dal from "@/lib/dal/notes";
import { decryptField, openV2, recordAad } from "@/lib/crypto";
import { db } from "@/lib/db";
import { getUserDataKey, keyring } from "@/lib/keys";
import { withSystem, withTenant, type TenantCtx } from "@/lib/tenancy";
import { addMember, cleanup, ctxIn, makeOrg, makeUser, personal, type TestUser } from "../helpers";

let alice: TestUser;
let bob: TestUser;
let aliceCtx: TenantCtx;
let bobCtx: TenantCtx;
let noteId = "";

beforeAll(async () => {
  alice = await makeUser("Alice");
  bob = await makeUser("Bob");
  aliceCtx = await personal(alice);
  bobCtx = await personal(bob);
  const note = await dal.createNote(aliceCtx, { title: "Spare key", body: "With Mr. Haddad, flat 3B", meta: { category: "THINGS", reference: "KEY-001" } });
  noteId = note.id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("authorization: user B can never touch user A's notes", () => {
  it("cannot read", async () => {
    expect(await dal.getNote(bobCtx, noteId)).toBeNull();
    expect(await dal.listNotes(bobCtx)).toEqual([]);
    expect(await dal.searchNotes(bobCtx, "Haddad")).toEqual([]);
  });

  it("cannot edit, pin, archive or review", async () => {
    expect(await dal.updateNote(bobCtx, noteId, { title: "Hacked", meta: { category: "THINGS" } })).toBeNull();
    expect(await dal.setPinned(bobCtx, noteId, true)).toBe(false);
    expect(await dal.setArchived(bobCtx, noteId, true)).toBe(false);
    expect(await dal.reviewDecision(bobCtx, noteId, "GOOD")).toBeNull();
  });

  it("cannot delete", async () => {
    expect(await dal.deleteNote(bobCtx, noteId)).toBe(false);
  });

  it("cannot export", async () => {
    const file = await dal.exportNotes(bobCtx);
    expect(file.notes).toEqual([]);
  });

  it("cannot forge a context for an organization they don't belong to", async () => {
    // resolveContext ignores an organization without a Member row and falls back to the caller's own space.
    const forged = await ctxIn(aliceCtx.organizationId, bob);
    expect(forged.organizationId).toBe(bobCtx.organizationId);
    expect(await dal.getNote(forged, noteId)).toBeNull();
  });

  it("leaves the owner's note untouched", async () => {
    const mine = await dal.getNote(aliceCtx, noteId);
    expect(mine).toMatchObject({ title: "Spare key", body: "With Mr. Haddad, flat 3B", pinned: false, archivedAt: null });
  });

  it("imports only into the importing space, with fresh ids", async () => {
    const file = await dal.exportNotes(aliceCtx);
    expect(await dal.importNotes(bobCtx, file)).toBe(1);
    const bobs = await dal.listNotes(bobCtx);
    expect(bobs).toHaveLength(1);
    expect(bobs[0]!.id).not.toBe(noteId);
    expect(await dal.listNotes(aliceCtx)).toHaveLength(1);
  });
});

describe("row-level security: the second barrier", () => {
  it("runs as a role that RLS applies to (a superuser would bypass every policy)", async () => {
    const [me] = await db.$queryRaw<{ rolsuper: boolean; rolbypassrls: boolean }[]>`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
    expect(me).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it("hides every tenant row from a query that has no organization", async () => {
    // A query outside withTenant/withSystem (a forgotten wrapper) sees nothing at all.
    expect(await db.note.count()).toBe(0);
    expect(await db.reminder.count()).toBe(0);
  });

  it("hides other organizations even when the filter is forgotten", async () => {
    const visible = await withTenant(bobCtx, "note.read", (tx) => tx.note.findMany({ select: { organizationId: true } }));
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.every((n) => n.organizationId === bobCtx.organizationId)).toBe(true);
  });

  it("refuses to write a row into another organization", async () => {
    await expect(
      withTenant(bobCtx, "note.write", (tx) =>
        tx.note.update({ where: { id: noteId }, data: { title: "Moved" } }),
      ),
    ).rejects.toThrow();
    const row = await withSystem((tx) => tx.note.findUniqueOrThrow({ where: { id: noteId } }));
    expect(row.title).toBe("Spare key");
  });
});

describe("organizations", () => {
  let orgId = "";
  let carolCtx: TenantCtx;
  let viewerCtx: TenantCtx;
  let sharedId = "";

  beforeAll(async () => {
    orgId = await makeOrg(alice, "Clinique El Amen");
    const carol = await makeUser("Carol");
    const victor = await makeUser("Victor");
    carolCtx = await addMember(orgId, carol, "MEMBER");
    viewerCtx = await addMember(orgId, victor, "VIEWER");
    const aliceOrg = await ctxIn(orgId, alice);
    sharedId = (await dal.createNote(aliceOrg, { title: "Boiler service contract", body: "Call Ali, 98 000 000", meta: { category: "THINGS", reference: "CH-77" } })).id;
  });

  it("lets two members read the same note (organization key, not a personal one)", async () => {
    const seen = await dal.getNote(carolCtx, sharedId);
    expect(seen).toMatchObject({ title: "Boiler service contract", body: "Call Ali, 98 000 000" });
  });

  it("never shows an organization's notes in a member's personal space, or the reverse", async () => {
    const aliceOrg = await ctxIn(orgId, alice);
    expect((await dal.listNotes(aliceOrg)).map((n) => n.id)).not.toContain(noteId);
    expect((await dal.listNotes(aliceCtx)).map((n) => n.id)).not.toContain(sharedId);
  });

  it("lets a viewer read and export, and nothing else", async () => {
    expect(await dal.getNote(viewerCtx, sharedId)).not.toBeNull();
    expect((await dal.exportNotes(viewerCtx)).notes).toHaveLength(1);
    await expect(dal.updateNote(viewerCtx, sharedId, { title: "x", meta: { category: "THINGS" } })).rejects.toThrow("role");
    await expect(dal.setPinned(viewerCtx, sharedId, true)).rejects.toThrow("role");
    await expect(dal.deleteNote(viewerCtx, sharedId)).rejects.toThrow("role");
    await expect(dal.createNote(viewerCtx, { title: "x", meta: { category: "THINGS" } })).rejects.toThrow("role");
  });

  it("keeps Health and People notes out of an organization", async () => {
    await expect(dal.createNote(carolCtx, { title: "My migraine plan", meta: { category: "HEALTH" } })).rejects.toThrow("personal space");
    await expect(dal.createNote(carolCtx, { title: "Mum", meta: { category: "PEOPLE", person: "Mum" } })).rejects.toThrow("personal space");
    const file = await dal.exportNotes(aliceCtx);
    file.notes.push({ ...file.notes[0]!, category: "HEALTH", meta: { category: "HEALTH", area: "other" } });
    await expect(dal.importNotes(carolCtx, file)).rejects.toThrow("personal space");
  });

  it("writes an audit event for each change in an organization", async () => {
    const events = await withTenant(await ctxIn(orgId, alice), "audit.read", (tx) => tx.auditEvent.findMany({ where: { organizationId: orgId }, orderBy: { at: "asc" } }));
    expect(events.map((e) => e.action)).toEqual(expect.arrayContaining(["org.create", "note.create"]));
  });
});

describe("encryption at rest", () => {
  it("stores body and meta as ciphertext bound to the organization and the note", async () => {
    const row = await withSystem((tx) => tx.note.findUniqueOrThrow({ where: { id: noteId } }));
    expect(Buffer.from(row.bodyEnc).includes(Buffer.from("Haddad"))).toBe(false);
    expect(Buffer.from(row.metaEnc).includes(Buffer.from("KEY-001"))).toBe(false);
    expect(row.keyVersion).toBe(1);
    const [aliceKey, bobKey] = await withSystem(async (tx) => [await keyring(tx, aliceCtx.organizationId).version(1), await keyring(tx, bobCtx.organizationId).version(1)]);
    expect(openV2(aliceKey, row.bodyEnc, recordAad("note", aliceCtx.organizationId, noteId, "body")).toString()).toBe("With Mr. Haddad, flat 3B");
    expect(() => openV2(bobKey, row.bodyEnc, recordAad("note", bobCtx.organizationId, noteId, "body"))).toThrow();
    // The legacy per-user key can't read new notes either.
    expect(() => decryptField(Buffer.alloc(32), alice.id, "body", row.bodyEnc)).toThrow();
    await getUserDataKey(alice.id); // still available for legacy rows
  });
});
