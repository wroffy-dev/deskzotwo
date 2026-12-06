import type { TenantDb } from "@/lib/db";
import { siteQuery } from "@/lib/sites/keys";
import { sectionDef, sectionTitle, type SiteDoc } from "@/lib/sites/studio/schema";

/**
 * Notes on the canvas (owner, 6 Dec 2026 — docs/notes/sites-elementor-gaps.md, after Elementor's Notes): the business's
 * team leaves a note on a website's draft, pinned to a section of a page or to the whole page; others reply, anybody
 * who may open the editor resolves or reopens it, and whoever a note @mentions is told.
 *
 *   · A note is about the draft only. Nothing here reaches the live site or the preview: the editor's canvas draws
 *     its markers over the site, never in it.
 *   · A section deleted since keeps its notes, marked "Section removed"; a section moved to another page takes its
 *     notes with it.
 *   · A mention is "@Full Name" of somebody who may open the editor, as the editor's @ picker writes it. Those people
 *     are told, and on a reply so are the note's author and whoever replied before; never the writer. The notice says
 *     who and where, never the words (src/actions/site-notes.ts).
 *   · A workspace whose database hasn't the table yet gets "Notes aren't ready on this workspace yet", and the editor
 *     carries on without them.
 *
 * The rules are plain functions, so the editor and `npm run check:site-notes` share them; the reads and writes take
 * the workspace's database as an argument. Only type imports from the database, so the editor can import this file.
 */

/** The longest note or reply, in characters. */
export const NOTE_MAX = 1000;
/** Notes listed for one website at most, with their replies. */
export const NOTES_LISTED = 500;
export const NOTES_NOT_READY = "Notes aren't ready on this workspace yet.";

export type NotePerson = { id: string; name: string };

// ─── Writing ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A note as kept: line breaks as "\n", no control characters or hidden direction marks, no spaces at line ends, at most
 * one empty line in a row, trimmed. Refused when there is nothing left, or it is longer than NOTE_MAX.
 */
export function cleanNoteBody(raw: unknown): { ok: true; body: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: "Write a note first." };
  const body = raw
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    // Control characters, the byte-order mark, and the marks that reorder text where it is shown. Joiners stay:
    // Hindi and emoji need them.
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f​‎‏‪-‮⁦-⁩﻿]/g, "")
    .replace(/[  ]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!body) return { ok: false, error: "Write a note first." };
  if (body.length > NOTE_MAX) return { ok: false, error: `A note can be up to 1,000 characters. This one has ${body.length.toLocaleString("en-IN")}.` };
  return { ok: true, body };
}

const WORD_CHAR = /[\p{L}\p{N}\p{M}_]/u;

type Range = { start: number; end: number; ids: string[] };

/**
 * Where a note @mentions people: "@Full Name" of somebody on the list, in any case, as a whole name ("@Ravindra" isn't
 * "@Ravi", "anu@ravi" isn't a mention), the longest names first ("@Priya Sharma" isn't "@Priya"). Two people with the
 * same name are both meant.
 */
function mentionRanges(body: string, people: readonly NotePerson[]): Range[] {
  const lower = body.toLowerCase();
  const byName = new Map<string, string[]>();
  for (const p of people) {
    const name = p.name.trim().toLowerCase();
    if (name) byName.set(name, [...(byName.get(name) ?? []), p.id]);
  }
  const taken = new Array<boolean>(lower.length).fill(false);
  const ranges: Range[] = [];
  for (const [name, ids] of [...byName].sort((a, b) => b[0].length - a[0].length)) {
    const token = `@${name}`;
    for (let at = lower.indexOf(token); at !== -1; at = lower.indexOf(token, at + 1)) {
      const end = at + token.length;
      const before = at > 0 ? lower[at - 1]! : "";
      const after = lower[end] ?? "";
      if ((before && (WORD_CHAR.test(before) || before === "@")) || (after && WORD_CHAR.test(after))) continue;
      if (taken.slice(at, end).some(Boolean)) continue;
      for (let i = at; i < end; i++) taken[i] = true;
      ranges.push({ start: at, end, ids });
    }
  }
  return ranges.sort((a, b) => a.start - b.start);
}

/** The people a note @mentions, each once, in the list's order. */
export function mentionedIn(body: string, people: readonly NotePerson[]): string[] {
  const found = new Set(mentionRanges(body, people).flatMap((r) => r.ids));
  return [...new Set(people.map((p) => p.id))].filter((id) => found.has(id));
}

/** A note split for showing, its mentions marked. */
export function noteParts(body: string, people: readonly NotePerson[]): { text: string; mention: boolean }[] {
  // A letter whose lower case is longer (rare) would shift the places: shown plain then.
  if (body.toLowerCase().length !== body.length) return [{ text: body, mention: false }];
  const parts: { text: string; mention: boolean }[] = [];
  let from = 0;
  for (const r of mentionRanges(body, people)) {
    if (r.start > from) parts.push({ text: body.slice(from, r.start), mention: false });
    parts.push({ text: body.slice(r.start, r.end), mention: true });
    from = r.end;
  }
  if (from < body.length || parts.length === 0) parts.push({ text: body.slice(from), mention: false });
  return parts;
}

/** The "@name" being typed just before the caret: where its "@" is and what follows it; null when there is none. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const m = /(?:^|[^\p{L}\p{N}\p{M}_@])@([^@\n]{0,40})$/u.exec(before);
  if (!m) return null;
  const query = m[1]!;
  if (/^\s|\s\s/.test(query)) return null;
  return { start: before.length - query.length - 1, query };
}

/** Who the @ picker offers for what was typed: names starting with it, then names with a word starting with it. */
export function peopleMatching(query: string, people: readonly NotePerson[], max = 6): NotePerson[] {
  const q = query.toLowerCase();
  if (!q.trim()) return people.slice(0, max);
  const starts = people.filter((p) => p.name.toLowerCase().startsWith(q));
  // "@sha" finds Priya Sharma too; "@priya s" only names that start so.
  const words = /\s/.test(q) ? [] : people.filter((p) => !starts.includes(p) && p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)));
  return [...starts, ...words].slice(0, max);
}

/** The text with "@query" (from `start` to the caret) replaced by "@Full Name ", and where the caret goes. */
export function insertMention(text: string, start: number, caret: number, name: string): { text: string; caret: number } {
  const head = `${text.slice(0, start)}@${name} `;
  return { text: head + text.slice(caret).replace(/^ /, ""), caret: head.length };
}

/** Why somebody is told of a note: it mentions them, it replies to their note, or to one they replied to. */
export type Told = { userId: string; why: "mentioned" | "author" | "replied" };

/**
 * Who a new note or reply tells: everyone it @mentions; and, on a reply, the note's author and everyone who replied
 * before. Never the writer; each person once, a mention first; only people who may open the editor now (`people`).
 */
export function whoIsTold(input: { writerId: string; body: string; people: readonly NotePerson[]; thread?: { authorId: string | null; replierIds: readonly (string | null)[] } | null }): Told[] {
  const may = new Set(input.people.map((p) => p.id));
  const told = new Map<string, Told["why"]>();
  const add = (id: string | null | undefined, why: Told["why"]) => {
    if (id && id !== input.writerId && may.has(id) && !told.has(id)) told.set(id, why);
  };
  for (const id of mentionedIn(input.body, input.people)) add(id, "mentioned");
  if (input.thread) {
    add(input.thread.authorId, "author");
    for (const id of input.thread.replierIds) add(id, "replied");
  }
  return [...told].map(([userId, why]) => ({ userId, why }));
}

/** Where a notice about a note opens: the editor of that website, with the note. */
export function noteLink(siteKey: string, noteId: string): string {
  const q = siteQuery(siteKey);
  return `/site/editor${q}${q ? "&" : "?"}note=${encodeURIComponent(noteId)}`;
}

// ─── Where a note is ─────────────────────────────────────────────────────────────────────────────────────

export type NotePlace = {
  /** The page it is on now: its section's, if the section moved to another page. */
  pageId: string;
  pageTitle: string;
  sectionId: string | null;
  /** "Hero: Fresh bread every morning"; null for the whole page or a section removed since. */
  sectionLabel: string | null;
  state: "page" | "section" | "section-removed" | "page-removed";
};

/** Where a note is in the draft as it is now: on a section, on the page, or on something removed since. */
export function placeNote(doc: SiteDoc, note: { pageId: string; sectionId: string | null }): NotePlace {
  if (note.sectionId) {
    for (const p of doc.pages) {
      const s = p.sections.find((x) => x.id === note.sectionId);
      if (!s) continue;
      const kind = sectionDef(s.type).label;
      const title = sectionTitle(s);
      return { pageId: p.id, pageTitle: p.title || "Untitled", sectionId: s.id, sectionLabel: title === kind ? kind : `${kind}: ${title}`, state: "section" };
    }
  }
  const page = doc.pages.find((p) => p.id === note.pageId);
  if (!page) return { pageId: note.pageId, pageTitle: "A page removed since", sectionId: note.sectionId, sectionLabel: null, state: "page-removed" };
  return { pageId: page.id, pageTitle: page.title || "Untitled", sectionId: note.sectionId, sectionLabel: null, state: note.sectionId ? "section-removed" : "page" };
}

/** Where a note is, in words: "Home › Hero: Fresh bread", "Home (the whole page)", "Home › a section removed since". */
export function placeWords(place: NotePlace): string {
  if (place.state === "section") return `${place.pageTitle} › ${place.sectionLabel}`;
  if (place.state === "section-removed") return `${place.pageTitle} › a section removed since`;
  if (place.state === "page-removed") return "A page removed since";
  return `${place.pageTitle} (the whole page)`;
}

// ─── Threads ─────────────────────────────────────────────────────────────────────────────────────────────

export type NoteRow = {
  id: string;
  pageId: string;
  sectionId: string | null;
  body: string;
  authorId: string | null;
  parentId: string | null;
  resolvedAt: Date | null;
  resolvedById: string | null;
  createdAt: Date;
};

export type NoteReply = { id: string; body: string; author: NotePerson | null; mine: boolean; at: string };

export type NoteThread = {
  id: string;
  pageId: string;
  sectionId: string | null;
  body: string;
  author: NotePerson | null;
  mine: boolean;
  at: string;
  resolved: { at: string; by: NotePerson | null } | null;
  replies: NoteReply[];
};

/** Rows as notes with their replies: newest note first, replies in the order written. A reply without its note is left out. */
export function threadsOf(rows: readonly NoteRow[], names: ReadonlyMap<string, string>, viewerId: string): NoteThread[] {
  const who = (id: string | null): NotePerson | null => (id ? { id, name: names.get(id) ?? "Somebody who left" } : null);
  const replies = new Map<string, NoteRow[]>();
  for (const r of rows) if (r.parentId) replies.set(r.parentId, [...(replies.get(r.parentId) ?? []), r]);
  return rows
    .filter((r) => !r.parentId)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
    .map((r) => ({
      id: r.id,
      pageId: r.pageId,
      sectionId: r.sectionId,
      body: r.body,
      author: who(r.authorId),
      mine: !!r.authorId && r.authorId === viewerId,
      at: r.createdAt.toISOString(),
      resolved: r.resolvedAt ? { at: r.resolvedAt.toISOString(), by: who(r.resolvedById) } : null,
      replies: (replies.get(r.id) ?? [])
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .map((x) => ({ id: x.id, body: x.body, author: who(x.authorId), mine: !!x.authorId && x.authorId === viewerId, at: x.createdAt.toISOString() })),
    }));
}

/** How many notes are open. */
export function openCount(threads: readonly NoteThread[]): number {
  return threads.filter((t) => !t.resolved).length;
}

/** Open notes by the section they are pinned to, for the markers on the canvas. */
export function openBySection(threads: readonly NoteThread[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of threads) if (!t.resolved && t.sectionId) out[t.sectionId] = (out[t.sectionId] ?? 0) + 1;
  return out;
}

// ─── The database ────────────────────────────────────────────────────────────────────────────────────────

export type NotesDb = Pick<TenantDb, "siteNote" | "user">;

/**
 * The table isn't in this workspace's database yet: its migration hasn't reached it. The same test as
 * src/lib/not-migrated.ts, without importing Prisma, so the editor can import this file.
 */
export function notesNotReady(err: unknown): boolean {
  const code = err && typeof err === "object" ? (err as { code?: unknown }).code : undefined;
  if (code === "P2021" || code === "P2022") return true;
  const message = err instanceof Error ? err.message : String(err);
  return /relation "[A-Za-z0-9_]+" does not exist|column "?[A-Za-z0-9_.]+"? does not exist|42P01|42703/.test(message);
}

const ROW = { id: true, pageId: true, sectionId: true, body: true, authorId: true, parentId: true, resolvedAt: true, resolvedById: true, createdAt: true } as const;

/** One website's notes with their replies, for this person. Throws what the database throws (see `notesNotReady`). */
export async function readSiteNotes(client: NotesDb, siteKey: string, viewerId: string): Promise<NoteThread[]> {
  const notes = await client.siteNote.findMany({ where: { siteKey, parentId: null }, orderBy: { createdAt: "desc" }, take: NOTES_LISTED, select: ROW });
  const replies = notes.length ? await client.siteNote.findMany({ where: { siteKey, parentId: { in: notes.map((n) => n.id) } }, orderBy: { createdAt: "asc" }, select: ROW }) : [];
  const ids = new Set<string>();
  for (const r of [...notes, ...replies]) for (const id of [r.authorId, r.resolvedById]) if (id) ids.add(id);
  // By id, so somebody who has left is still named.
  const users = ids.size ? await client.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true } }) : [];
  return threadsOf([...notes, ...replies], new Map(users.map((u) => [u.id, u.name])), viewerId);
}

/** A note or a reply on this website, or null. */
export async function findNote(client: NotesDb, siteKey: string, id: string) {
  return client.siteNote.findFirst({ where: { id, siteKey }, select: ROW });
}

/** Whoever wrote the note and its replies so far: who a new reply tells. */
export async function threadPeople(client: NotesDb, note: { id: string; authorId: string | null }): Promise<{ authorId: string | null; replierIds: string[] }> {
  const rows = await client.siteNote.findMany({ where: { parentId: note.id }, orderBy: { createdAt: "asc" }, select: { authorId: true } });
  return { authorId: note.authorId, replierIds: [...new Set(rows.map((r) => r.authorId).filter((id): id is string => !!id))] };
}

/** Deletes a note and its replies, or one reply. */
export async function removeNote(client: NotesDb, siteKey: string, note: { id: string; parentId: string | null }): Promise<number> {
  const out = await client.siteNote.deleteMany({ where: note.parentId ? { id: note.id, siteKey } : { siteKey, OR: [{ id: note.id }, { parentId: note.id }] } });
  return out.count;
}
