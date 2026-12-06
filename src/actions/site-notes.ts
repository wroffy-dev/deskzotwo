"use server";

import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { moduleAccessFor, requireModuleAccess } from "@/lib/modules-access";
import { notifyUser } from "@/lib/notify";
import { siteInPlan } from "@/lib/sites/workspace-sites";
import { readStudioSite } from "@/lib/sites/studio/store";
import type { SiteResult } from "@/lib/sites/content";
import {
  cleanNoteBody,
  findNote,
  noteLink,
  NOTES_NOT_READY,
  notesNotReady,
  placeNote,
  placeWords,
  readSiteNotes,
  removeNote,
  threadPeople,
  whoIsTold,
  type NotePerson,
  type NoteThread,
  type Told,
} from "@/lib/sites/notes";

/**
 * Notes on the canvas in the studio editor (owner, 6 Dec 2026 — src/lib/sites/notes.ts): list, write, reply, resolve
 * or reopen, and delete your own. Anybody who may open the editor (`site.edit` or `site.publish`, with the Website
 * module open to them) may use them, on a website in the plan, as src/actions/site-studio.ts checks.
 *
 * Whoever a note @mentions is told, and on a reply the note's author and whoever replied before; never the writer. The
 * notice (CHAT_MENTION, the bell's kind for "somebody @mentions me") says who and where, never the words, and opens the
 * editor at the note.
 */

const NOT_ALLOWED = "You can't use notes on this website.";
const NOT_IN_PLAN = "This website isn't in your plan. Reload the Website page.";
const GONE = "That note was deleted. Reload the notes.";

async function person() {
  const user = await requireModuleAccess("site");
  return (await can(user.id, "site.edit")) || (await can(user.id, "site.publish")) ? user : null;
}

const toId = (v: unknown): string | null => (typeof v === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(v) ? v : null);

function failed(err: unknown, what: string): { ok: false; error: string } {
  if (notesNotReady(err)) return { ok: false, error: NOTES_NOT_READY };
  console.error(`site notes: ${what} failed`, err);
  return { ok: false, error: `The note couldn't be ${what}. Please try again.` };
}

/**
 * Who may open the editor, and so be mentioned: active people with the Website module open to them and `site.edit`
 * or `site.publish`. Each person's permissions are resolved as everywhere else, a few at a time.
 */
async function editorPeople(): Promise<NotePerson[]> {
  const users = await db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, take: 500, select: { id: true, name: true } });
  const out: NotePerson[] = [];
  for (let i = 0; i < users.length; i += 8) {
    const batch = users.slice(i, i + 8);
    const ok = await Promise.all(batch.map(async (u) => (await moduleAccessFor(u.id, "site")) === "available" && ((await can(u.id, "site.edit")) || (await can(u.id, "site.publish")))));
    batch.forEach((u, j) => {
      if (ok[j] && u.name.trim()) out.push({ id: u.id, name: u.name.trim() });
    });
  }
  return out;
}

/** `people` is null when it wasn't asked for: the editor's half-minute reads keep the list they have. */
export type SiteNotesView = { threads: NoteThread[]; people: NotePerson[] | null; me: string };

/**
 * One website's notes, who is asking, and the people a note can mention unless `withPeople` is false (working that out
 * resolves every active person's permissions, so the editor asks as it opens, not on every half minute).
 */
export async function loadSiteNotes(siteKey?: unknown, withPeople: unknown = true): Promise<SiteResult<SiteNotesView>> {
  const user = await person();
  if (!user) return { ok: false, error: NOT_ALLOWED };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  try {
    const threads = await readSiteNotes(db, key, user.id);
    return { ok: true, data: { threads, people: withPeople === false ? null : await editorPeople(), me: user.id } };
  } catch (err) {
    return failed(err, "loaded");
  }
}

/** Tells whoever a new note or reply should tell (src/lib/sites/notes.ts `whoIsTold`). */
async function tell(told: Told[], writer: string, siteKey: string, noteId: string, where: string) {
  const link = noteLink(siteKey, noteId);
  for (const t of told) {
    const title = t.why === "mentioned" ? `${writer} mentioned you in a note on the website` : t.why === "author" ? `${writer} replied to your note on the website` : `${writer} replied to a note you replied to on the website`;
    await notifyUser({ userId: t.userId, type: "CHAT_MENTION", title: title.slice(0, 200), message: where.slice(0, 300), link });
  }
}

/** Where a note is, for its notice and the audit log: the website's name, the page and the section, from the saved draft. */
async function whereIs(siteKey: string, note: { pageId: string; sectionId: string | null }): Promise<string> {
  const site = await readStudioSite(db, siteKey);
  if (!site) return "The website";
  return `${site.name || site.doc.name || "The website"}: ${placeWords(placeNote(site.doc, note))}`;
}

/**
 * Writes a note on a page of the draft (`{ pageId, sectionId, body }`; no `sectionId`: the whole page). The page and
 * section are the editor's own ids, which may not be saved yet a moment after they are added; a note on one never
 * saved shows as on a section removed.
 */
export async function addSiteNote(input: unknown, siteKey?: unknown): Promise<SiteResult<{ threads: NoteThread[]; id: string }>> {
  const user = await person();
  if (!user) return { ok: false, error: NOT_ALLOWED };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const r = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const pageId = toId(r.pageId);
  const sectionId = r.sectionId === null || r.sectionId === undefined ? null : toId(r.sectionId);
  if (!pageId || (r.sectionId && !sectionId)) return { ok: false, error: "Choose a section or the page for the note." };
  const body = cleanNoteBody(r.body);
  if (!body.ok) return body;
  try {
    const made = await db.siteNote.create({ data: { siteKey: key, pageId, sectionId, body: body.body, authorId: user.id }, select: { id: true } });
    const where = await whereIs(key, { pageId, sectionId });
    await recordAudit({ userId: user.id, action: "CREATE", entityType: "SiteNote", entityId: made.id, entityLabel: `Website note: ${where}`.slice(0, 300) });
    await tell(whoIsTold({ writerId: user.id, body: body.body, people: await editorPeople() }), user.name || "Somebody", key, made.id, where);
    return { ok: true, data: { threads: await readSiteNotes(db, key, user.id), id: made.id } };
  } catch (err) {
    return failed(err, "added");
  }
}

/** Replies to a note. A resolved note takes no replies until it is reopened. */
export async function replyToSiteNote(noteId: unknown, text: unknown, siteKey?: unknown): Promise<SiteResult<{ threads: NoteThread[] }>> {
  const user = await person();
  if (!user) return { ok: false, error: NOT_ALLOWED };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const id = toId(noteId);
  if (!id) return { ok: false, error: GONE };
  const body = cleanNoteBody(text);
  if (!body.ok) return body;
  try {
    const note = await findNote(db, key, id);
    if (!note || note.parentId) return { ok: false, error: GONE };
    if (note.resolvedAt) return { ok: false, error: "This note is resolved. Reopen it to reply." };
    const thread = await threadPeople(db, note);
    const made = await db.siteNote.create({ data: { siteKey: key, pageId: note.pageId, sectionId: note.sectionId, body: body.body, authorId: user.id, parentId: note.id }, select: { id: true } });
    const where = await whereIs(key, note);
    await recordAudit({ userId: user.id, action: "CREATE", entityType: "SiteNote", entityId: made.id, entityLabel: `Reply to a website note: ${where}`.slice(0, 300) });
    await tell(whoIsTold({ writerId: user.id, body: body.body, people: await editorPeople(), thread }), user.name || "Somebody", key, note.id, where);
    return { ok: true, data: { threads: await readSiteNotes(db, key, user.id) } };
  } catch (err) {
    return failed(err, "sent");
  }
}

/** Resolves a note (`resolved` true) or reopens it. Anybody who may use notes may. */
export async function resolveSiteNote(noteId: unknown, resolved: unknown, siteKey?: unknown): Promise<SiteResult<{ threads: NoteThread[] }>> {
  const user = await person();
  if (!user) return { ok: false, error: NOT_ALLOWED };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const id = toId(noteId);
  if (!id || typeof resolved !== "boolean") return { ok: false, error: GONE };
  try {
    const note = await findNote(db, key, id);
    if (!note || note.parentId) return { ok: false, error: GONE };
    if (!!note.resolvedAt !== resolved) {
      await db.siteNote.update({ where: { id: note.id }, data: resolved ? { resolvedAt: new Date(), resolvedById: user.id } : { resolvedAt: null, resolvedById: null } });
      await recordAudit({ userId: user.id, action: "UPDATE", entityType: "SiteNote", entityId: note.id, entityLabel: `Website note ${resolved ? "resolved" : "reopened"}` });
    }
    return { ok: true, data: { threads: await readSiteNotes(db, key, user.id) } };
  } catch (err) {
    return failed(err, resolved ? "resolved" : "reopened");
  }
}

/** Deletes your own note, with its replies, or your own reply. */
export async function deleteSiteNote(noteId: unknown, siteKey?: unknown): Promise<SiteResult<{ threads: NoteThread[] }>> {
  const user = await person();
  if (!user) return { ok: false, error: NOT_ALLOWED };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const id = toId(noteId);
  if (!id) return { ok: false, error: GONE };
  try {
    const note = await findNote(db, key, id);
    if (!note) return { ok: false, error: GONE };
    if (note.authorId !== user.id) return { ok: false, error: "You can delete only your own notes." };
    const count = await removeNote(db, key, note);
    await recordAudit({ userId: user.id, action: "DELETE", entityType: "SiteNote", entityId: note.id, entityLabel: note.parentId ? "Reply to a website note deleted" : `Website note deleted${count > 1 ? `, with ${count - 1} repl${count === 2 ? "y" : "ies"}` : ""}` });
    return { ok: true, data: { threads: await readSiteNotes(db, key, user.id) } };
  } catch (err) {
    return failed(err, "deleted");
  }
}
