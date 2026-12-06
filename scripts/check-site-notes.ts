/**
 * check:site-notes — notes on the canvas in the website editor (owner, 6 Dec 2026: "build the remaining ones too";
 * docs/notes/sites-elementor-gaps.md, after Elementor's Notes; src/lib/sites/notes.ts):
 *
 *   · a note is kept with plain line breaks, no control characters or hidden direction marks, trimmed; an empty one,
 *     or one over 1,000 characters, is refused with words a person can act on;
 *   · "@Full Name" mentions somebody who may open the editor: in any case, as a whole name, the longest name first,
 *     never inside an email address; the @ picker finds names as they are typed and writes them in whole;
 *   · who is told: the people mentioned; on a reply also the note's author and earlier repliers; never the writer;
 *     each once; nobody who can't open the editor;
 *   · where a note is: its section, the whole page, a section removed since ("Section removed"), a page removed;
 *     a section moved to another page takes its notes with it;
 *   · notes listed with their replies, newest first, replies in order; open counts and the markers' counts; the
 *     notice's link opens the right website's editor at the note; a workspace not migrated yet is recognised;
 *   · the pieces are wired: the migration is idempotent, the action file is classified for the Website module, the
 *     model is a record for a reset and archived for an export, and nothing of notes reaches the site's renderer.
 *
 * Nothing to set up: no database.
 *
 *   npm run check:site-notes
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  cleanNoteBody,
  insertMention,
  mentionAt,
  mentionedIn,
  NOTE_MAX,
  noteLink,
  noteParts,
  notesNotReady,
  openBySection,
  openCount,
  peopleMatching,
  placeNote,
  placeWords,
  threadsOf,
  whoIsTold,
  type NoteRow,
} from "../src/lib/sites/notes";
import { STUDIO_TEMPLATES } from "../src/lib/sites/templates/studio";
import type { SiteDoc } from "../src/lib/sites/studio/schema";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);
const read = (file: string) => readFileSync(path.join(__dirname, "..", file), "utf8");

const PRIYA = { id: "u-priya", name: "Priya Sharma" };
const PRIYA_K = { id: "u-priya-k", name: "Priya" };
const RAVI = { id: "u-ravi", name: "Ravi" };
const ANU = { id: "u-anu", name: "Anu Mehta" };
const TWIN = { id: "u-anu-2", name: "anu mehta" };
const PEOPLE = [PRIYA, PRIYA_K, RAVI, ANU];

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
section("A note's words");

{
  const c = cleanNoteBody("  Swap this photo\r\nfor the new one.   \r\n\r\n\r\n\r\nThanks\t!  ");
  ok("line breaks become plain, spaces at line ends go, at most one empty line, trimmed", c.ok && c.body === "Swap this photo\nfor the new one.\n\nThanks !", c);
  const hidden = cleanNoteBody("Price‮01‬ is wrong\u0007​﻿");
  ok("control characters and hidden direction marks are taken out", hidden.ok && hidden.body === "Price01 is wrong", hidden);
  const hindi = cleanNoteBody("कृपया ‍बदलें 👩‍🍳");
  ok("joiners stay: Hindi and emoji need them", hindi.ok && hindi.body === "कृपया ‍बदलें 👩‍🍳", hindi);
  const empty = cleanNoteBody(" \n\t ​ ");
  ok("an empty note is refused", !empty.ok && empty.error === "Write a note first.", empty);
  ok("…and so is one that isn't words", !cleanNoteBody(42).ok && !cleanNoteBody(null).ok);
  ok("1,000 characters is allowed", cleanNoteBody("a".repeat(NOTE_MAX)).ok);
  const long = cleanNoteBody("a".repeat(NOTE_MAX + 1));
  ok("1,001 is refused, saying how long it may be and how long it is", !long.ok && long.error.includes("1,000") && long.error.includes("1,001"), long);
  ok("…counted after cleaning, so trailing spaces don't count", cleanNoteBody(`${"a".repeat(NOTE_MAX)}      `).ok);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
section("Mentions");

{
  ok("a full name after @ mentions that person", isDeepStrictEqual(mentionedIn("@Priya Sharma can you check?", PEOPLE), [PRIYA.id]));
  ok("…the longest name wins: @Priya Sharma isn't also @Priya", isDeepStrictEqual(mentionedIn("@Priya Sharma, look", PEOPLE), [PRIYA.id]));
  ok("…and both are found when both are written", isDeepStrictEqual(mentionedIn("@Priya and @Priya Sharma", PEOPLE), [PRIYA.id, PRIYA_K.id]));
  ok("in any case", isDeepStrictEqual(mentionedIn("thanks @RAVI", PEOPLE), [RAVI.id]));
  ok("only as a whole name: @Ravindra isn't @Ravi", mentionedIn("ask @Ravindra", PEOPLE).length === 0);
  ok("…but punctuation after the name is fine", isDeepStrictEqual(mentionedIn("over to @Ravi.", PEOPLE), [RAVI.id]) && isDeepStrictEqual(mentionedIn("@Ravi's call", PEOPLE), [RAVI.id]));
  ok("an email address isn't a mention", mentionedIn("write to anu@ravi or ravi@Priya Sharma", PEOPLE).length === 0);
  ok("@@Ravi isn't one either", mentionedIn("@@Ravi", PEOPLE).length === 0);
  ok("each person once, in the list's order", isDeepStrictEqual(mentionedIn("@Ravi @Anu Mehta @ravi", PEOPLE), [RAVI.id, ANU.id]));
  ok("somebody not on the list isn't mentioned", mentionedIn("@Kiran please", PEOPLE).length === 0);
  ok("two people with the same name are both meant", isDeepStrictEqual(mentionedIn("@Anu Mehta hi", [...PEOPLE, TWIN]), [ANU.id, TWIN.id]));
  ok("shown with the mention marked", isDeepStrictEqual(noteParts("Hi @Ravi, see this", PEOPLE), [{ text: "Hi ", mention: false }, { text: "@Ravi", mention: true }, { text: ", see this", mention: false }]));
  ok("…and a note with none is one plain part", isDeepStrictEqual(noteParts("No one", PEOPLE), [{ text: "No one", mention: false }]));

  ok("the picker opens on @ at the start", isDeepStrictEqual(mentionAt("@", 1), { start: 0, query: "" }));
  ok("…and after a space, with what has been typed", isDeepStrictEqual(mentionAt("Ask @pri", 8), { start: 4, query: "pri" }));
  ok("…with a space inside a name", isDeepStrictEqual(mentionAt("Ask @Priya S", 12), { start: 4, query: "Priya S" }));
  ok("…not inside an email address", mentionAt("anu@ra", 6) === null);
  ok("…not when a space follows the @", mentionAt("Ask @ now", 6) === null);
  ok("…only up to the caret", mentionAt("Ask @pri and more", 3) === null && isDeepStrictEqual(mentionAt("Ask @pri and more", 8), { start: 4, query: "pri" }));
  ok("names starting with what was typed come first", isDeepStrictEqual(peopleMatching("pri", PEOPLE).map((p) => p.id), [PRIYA.id, PRIYA_K.id]));
  ok("…then a surname that starts so", isDeepStrictEqual(peopleMatching("meh", PEOPLE).map((p) => p.id), [ANU.id]));
  ok("…nothing typed yet offers everybody, a few at a time", peopleMatching("", PEOPLE, 3).length === 3);
  ok("…a whole name and more words offers nobody, so the list closes", peopleMatching("Priya Sharma please", PEOPLE).length === 0);
  const put = insertMention("Ask @pri now", 4, 8, "Priya Sharma");
  ok("picking writes the whole name and a space, the caret after it", put.text === "Ask @Priya Sharma now" && put.caret === "Ask @Priya Sharma ".length, put);
  ok("…which is then a mention", isDeepStrictEqual(mentionedIn(put.text, PEOPLE), [PRIYA.id]));
  ok("…and the picker stays closed after it", mentionAt(put.text, put.caret) === null || peopleMatching(mentionAt(put.text, put.caret)!.query, PEOPLE).length === 0);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
section("Who is told");

{
  const may = [...PEOPLE, { id: "u-writer", name: "Wanda" }, { id: "u-author", name: "Asha" }, { id: "u-r1", name: "Rohan" }];
  const note = whoIsTold({ writerId: "u-writer", body: "@Ravi @Anu Mehta look at this", people: may });
  ok("a new note tells the people it mentions", isDeepStrictEqual(note, [{ userId: RAVI.id, why: "mentioned" }, { userId: ANU.id, why: "mentioned" }]), note);
  ok("…and nobody else", whoIsTold({ writerId: "u-writer", body: "Just a thought", people: may }).length === 0);
  ok("never the writer, even mentioning themself", whoIsTold({ writerId: "u-writer", body: "@Wanda remember", people: may }).length === 0);
  const reply = whoIsTold({ writerId: "u-writer", body: "Done.", people: may, thread: { authorId: "u-author", replierIds: ["u-r1", "u-writer", null] } });
  ok("a reply tells the note's author and whoever replied before", isDeepStrictEqual(reply, [{ userId: "u-author", why: "author" }, { userId: "u-r1", why: "replied" }]), reply);
  const both = whoIsTold({ writerId: "u-writer", body: "@Asha see @Rohan", people: may, thread: { authorId: "u-author", replierIds: ["u-r1"] } });
  ok("each once, a mention first", isDeepStrictEqual(both, [{ userId: "u-author", why: "mentioned" }, { userId: "u-r1", why: "mentioned" }]), both);
  const own = whoIsTold({ writerId: "u-author", body: "Thanks", people: may, thread: { authorId: "u-author", replierIds: ["u-r1"] } });
  ok("the author replying to their own note tells the others, not themself", isDeepStrictEqual(own, [{ userId: "u-r1", why: "replied" }]), own);
  const gone = whoIsTold({ writerId: "u-writer", body: "Done", people: may, thread: { authorId: "u-left", replierIds: ["u-r1"] } });
  ok("somebody who can't open the editor any more isn't told", isDeepStrictEqual(gone, [{ userId: "u-r1", why: "replied" }]), gone);
  ok("the notice opens the editor at the note", noteLink("site", "n1") === "/site/editor?note=n1");
  ok("…of the right website", noteLink("shop", "n1") === "/site/editor?site=shop&note=n1");
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
section("Where a note is");

{
  const doc = structuredClone(STUDIO_TEMPLATES.find((t) => t.doc.vertical === "bakery")!.doc) as SiteDoc;
  const home = doc.pages[0]!;
  const other = doc.pages[1]!;
  const first = home.sections[0]!;
  const onSection = placeNote(doc, { pageId: home.id, sectionId: first.id });
  ok("a note on a section names the section", onSection.state === "section" && onSection.pageId === home.id && !!onSection.sectionLabel, onSection);
  ok("…in words", placeWords(onSection) === `${home.title} › ${onSection.sectionLabel}`, placeWords(onSection));
  const onPage = placeNote(doc, { pageId: home.id, sectionId: null });
  ok("a note on the page is on the whole page", onPage.state === "page" && placeWords(onPage) === `${home.title} (the whole page)`, onPage);

  const without = structuredClone(doc);
  without.pages[0]!.sections = without.pages[0]!.sections.filter((s) => s.id !== first.id);
  const removed = placeNote(without, { pageId: home.id, sectionId: first.id });
  ok("a section deleted since leaves its note, marked as removed", removed.state === "section-removed" && removed.pageId === home.id && removed.sectionLabel === null, removed);
  ok("…in words", placeWords(removed) === `${home.title} › a section removed since`);

  const moved = structuredClone(doc);
  const [taken] = moved.pages[0]!.sections.splice(0, 1);
  moved.pages[1]!.sections.push(taken!);
  const followed = placeNote(moved, { pageId: home.id, sectionId: first.id });
  ok("a section moved to another page takes its notes there", followed.state === "section" && followed.pageId === other.id, followed);

  const noPage = placeNote(doc, { pageId: "gone-page", sectionId: null });
  ok("a page deleted since is said so", noPage.state === "page-removed" && placeWords(noPage) === "A page removed since", noPage);
  const noPageNoSection = placeNote(doc, { pageId: "gone-page", sectionId: "gone-section" });
  ok("…with its section too", noPageNoSection.state === "page-removed", noPageNoSection);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
section("Notes and their replies");

{
  const at = (m: number) => new Date(Date.UTC(2026, 11, 6, 10, m));
  const row = (r: Partial<NoteRow> & { id: string }): NoteRow => ({ pageId: "p1", sectionId: "s1", body: "x", authorId: "u-me", parentId: null, resolvedAt: null, resolvedById: null, createdAt: at(0), ...r });
  const rows = [
    row({ id: "a", createdAt: at(1) }),
    row({ id: "b", createdAt: at(5), authorId: "u-ravi", sectionId: "s2" }),
    row({ id: "c", createdAt: at(3), sectionId: null, resolvedAt: at(9), resolvedById: "u-ravi" }),
    row({ id: "a2", parentId: "a", createdAt: at(7), authorId: "u-ravi" }),
    row({ id: "a1", parentId: "a", createdAt: at(2), authorId: "u-me" }),
    row({ id: "orphan", parentId: "zz", createdAt: at(4) }),
    row({ id: "d", createdAt: at(6), authorId: "u-left" }),
  ];
  const names = new Map([
    ["u-me", "Me"],
    ["u-ravi", "Ravi"],
  ]);
  const threads = threadsOf(rows, names, "u-me");
  ok("newest note first, replies not listed as notes", isDeepStrictEqual(threads.map((t) => t.id), ["d", "b", "c", "a"]), threads.map((t) => t.id));
  ok("replies under their note, in the order written", isDeepStrictEqual(threads.find((t) => t.id === "a")!.replies.map((r) => r.id), ["a1", "a2"]));
  ok("a reply without its note is left out", !JSON.stringify(threads).includes("orphan"));
  ok("what is yours is marked so", threads.find((t) => t.id === "a")!.mine && !threads.find((t) => t.id === "b")!.mine && threads.find((t) => t.id === "a")!.replies[0]!.mine);
  ok("authors are named; somebody gone is said so", threads.find((t) => t.id === "b")!.author?.name === "Ravi" && threads.find((t) => t.id === "d")!.author?.name === "Somebody who left");
  const resolved = threads.find((t) => t.id === "c")!.resolved;
  ok("a resolved note says who resolved it and when", resolved?.by?.name === "Ravi" && resolved.at === at(9).toISOString(), resolved);
  ok("open notes are counted", openCount(threads) === 3);
  ok("the canvas's markers count open notes on each section, not the page's or resolved ones", isDeepStrictEqual(openBySection(threads), { s1: 2, s2: 1 }), openBySection(threads));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
section("A workspace not migrated yet");

{
  ok("a missing table is recognised", notesNotReady(Object.assign(new Error("The table `public.site_notes` does not exist in the current database."), { code: "P2021" })));
  ok("…from Postgres's own words too", notesNotReady(new Error('relation "site_notes" does not exist')));
  ok("…and anything else isn't taken for it", !notesNotReady(new Error("Connection refused")) && !notesNotReady(null));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
section("Wired in");

{
  const sql = read("prisma/migrations/20261236400000_site_notes/migration.sql");
  ok("the migration can run twice", /CREATE TABLE IF NOT EXISTS "site_notes"/.test(sql) && (sql.match(/CREATE INDEX IF NOT EXISTS/g) ?? []).length === 2 && !/CREATE (?:UNIQUE )?INDEX (?!IF NOT EXISTS)/.test(sql));
  const schema = read("prisma/schema.prisma");
  ok("the model has its indexes", /model SiteNote \{[\s\S]*?@@index\(\[siteKey, resolvedAt\]\)[\s\S]*?@@index\(\[parentId\]\)[\s\S]*?@@map\("site_notes"\)/.test(schema));
  ok("the action file is classified for the Website module", /"site-notes\.ts":\s*\["site"\]/.test(read("src/lib/module-actions.ts")));
  const actions = read("src/actions/site-notes.ts");
  ok("every action asks who may use notes first", (actions.match(/^export async function/gm) ?? []).length === 5 && (actions.match(/const user = await person\(\);/g) ?? []).length === 5);
  ok("…and the notice says who and where, never the words", /notifyUser\(\{ userId: t\.userId, type: "CHAT_MENTION", title: title\.slice\(0, 200\), message: where\.slice\(0, 300\), link \}\)/.test(actions));
  ok("a reset treats notes as records", read("src/lib/reset-classes.ts").includes('"SiteNote"'));
  ok("an export archives them", /SiteNote: \{ disposition: "archive"/.test(read("src/lib/portability/entities.ts")));
  const renderer = read("src/components/sites/studio/site.tsx");
  ok("nothing of notes reaches the site's renderer, so never the live site or the preview", !/editor\/notes|sites\/notes|site-notes|SiteNote/.test(renderer));
  const editor = read("src/components/sites/studio/editor/editor.tsx");
  ok("the editor has its Notes button, panel and canvas markers", editor.includes("useSiteNotes(siteKey") && editor.includes("<NotesPanel") && editor.includes("notes={aiPreview ? undefined : notes.bySection}"));
}

console.log(`\n${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
