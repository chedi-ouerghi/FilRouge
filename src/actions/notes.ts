"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { failure, type ActionResult } from "@/lib/action-result";
import {
  createNote,
  deleteNote,
  reviewDecision,
  setArchived,
  setPinned,
  updateNote,
} from "@/lib/dal/notes";
import type { NoteView } from "@/lib/note-view";
import { throttle } from "@/lib/rate-limit";
import { clientIp } from "@/lib/request";
import { noteId, noteInput, RATINGS } from "@/lib/schemas";
import { requireUser } from "@/lib/session";

const NOT_FOUND = { ok: false, error: "That note no longer exists." } as const;

const refresh = () => revalidatePath("/app", "layout");

export async function createNoteAction(raw: unknown): Promise<ActionResult<NoteView>> {
  try {
    const { user } = await requireUser();
    const ip = clientIp(await headers());
    if (!(await throttle(`capture:${user.id}`, 60, 60_000)) || !(await throttle(`capture-ip:${ip}`, 120, 60_000))) {
      return { ok: false, error: "You're saving very quickly. Give it a few seconds." };
    }
    const input = noteInput.safeParse(raw);
    if (!input.success) return { ok: false, error: input.error.issues[0]?.message ?? "Some fields need another look." };
    const note = await createNote(user.id, input.data);
    refresh();
    return { ok: true, data: note };
  } catch (e) {
    return failure(e, "note.create");
  }
}

export async function updateNoteAction(id: unknown, raw: unknown): Promise<ActionResult<NoteView>> {
  try {
    const { user } = await requireUser();
    const input = noteInput.safeParse(raw);
    if (!input.success) return { ok: false, error: input.error.issues[0]?.message ?? "Some fields need another look." };
    const note = await updateNote(user.id, noteId.parse(id), input.data);
    if (!note) return NOT_FOUND;
    refresh();
    return { ok: true, data: note };
  } catch (e) {
    return failure(e, "note.update");
  }
}

export async function setPinnedAction(id: unknown, pinned: unknown): Promise<ActionResult> {
  try {
    const { user } = await requireUser();
    if (!(await setPinned(user.id, noteId.parse(id), z.boolean().parse(pinned)))) return NOT_FOUND;
    refresh();
    return { ok: true, data: null };
  } catch (e) {
    return failure(e, "note.pin");
  }
}

export async function setArchivedAction(id: unknown, archived: unknown): Promise<ActionResult> {
  try {
    const { user } = await requireUser();
    if (!(await setArchived(user.id, noteId.parse(id), z.boolean().parse(archived)))) return NOT_FOUND;
    refresh();
    return { ok: true, data: null };
  } catch (e) {
    return failure(e, "note.archive");
  }
}

export async function deleteNoteAction(id: unknown): Promise<ActionResult> {
  try {
    const { user } = await requireUser();
    if (!(await deleteNote(user.id, noteId.parse(id)))) return NOT_FOUND;
    refresh();
    return { ok: true, data: null };
  } catch (e) {
    return failure(e, "note.delete");
  }
}

export async function reviewDecisionAction(id: unknown, rating: unknown): Promise<ActionResult<NoteView>> {
  try {
    const { user } = await requireUser();
    const note = await reviewDecision(user.id, noteId.parse(id), z.enum(RATINGS).parse(rating));
    if (!note) return NOT_FOUND;
    refresh();
    return { ok: true, data: note };
  } catch (e) {
    return failure(e, "note.review");
  }
}
