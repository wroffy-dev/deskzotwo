"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AtSign, Check, CornerDownRight, Loader2, MapPin, RotateCcw, Trash2 } from "lucide-react";
import { Ago } from "@/components/ui/ago";
import { confirmAction } from "@/components/ui/confirm";
import { toast } from "@/components/ui/toast";
import { addSiteNote, deleteSiteNote, loadSiteNotes, replyToSiteNote, resolveSiteNote } from "@/actions/site-notes";
import { insertMention, mentionAt, NOTE_MAX, noteParts, openBySection, openCount, peopleMatching, placeNote, type NotePerson, type NotePlace, type NoteThread } from "@/lib/sites/notes";
import type { DocPage, SiteDoc } from "@/lib/sites/studio/schema";
import type { Selection } from "@/components/sites/studio/editor/state";

/**
 * Notes in the editor's panel (owner, 6 Dec 2026 — src/lib/sites/notes.ts, after Elementor's Notes): the team's notes
 * on the draft, for the page on the canvas or every page, open or resolved. Each says what it is pinned to — a section,
 * the whole page, or a section removed since — who wrote it and when, with its replies; anybody may reply, resolve or
 * reopen, and delete what they wrote. A new note goes on the section selected on the canvas, or the page, and "@" offers
 * the people who may open the editor, who are told. "Show on the canvas" goes to the note's page and selects its
 * section. Notes stay in the editor: never on the live site or the preview.
 */

const POLL_MS = 30_000;
const OFFLINE = "Couldn't reach Deskzo. Try again in a moment.";

type NotesData = { status: "loading" | "ready" | "off"; error: string; threads: NoteThread[]; people: NotePerson[]; me: string; bySection: Record<string, number>; open: number };

export type SiteNotes = NotesData & {
  /** Puts the list an action returned in place of what is shown. */
  replace: (threads: NoteThread[]) => void;
};

const withThreads = (threads: NoteThread[]) => ({ threads, bySection: openBySection(threads), open: openCount(threads) });

/**
 * One website's notes for the editor: read when it opens (for the count in the top bar and the markers on the canvas),
 * again whenever the Notes panel opens, and every half minute while it is open, so others' notes and replies appear.
 */
export function useSiteNotes(siteKey: string, panelOpen: boolean): SiteNotes {
  const [data, setData] = useState<NotesData>({ status: "loading", error: "", people: [], me: "", ...withThreads([]) });
  // Only the newest answer counts: a slow read never undoes what an action just returned.
  const asked = useRef(0);
  const loaded = useRef(false);

  useEffect(() => {
    if (!panelOpen && loaded.current) return;
    let live = true;
    // The people a note can mention are read as the editor or the panel opens, not on every half minute.
    const read = (withPeople: boolean) => {
      const n = ++asked.current;
      void loadSiteNotes(siteKey, withPeople).then(
        (out) => {
          if (!live || n !== asked.current) return;
          loaded.current = true;
          setData((d) => (out.ok ? { status: "ready", error: "", people: out.data.people ?? d.people, me: out.data.me, ...withThreads(out.data.threads) } : { status: "off", error: out.error, people: [], me: "", ...withThreads([]) }));
        },
        () => {
          // Offline: what is shown stays; the first read says so.
          if (live && n === asked.current && !loaded.current) setData((d) => ({ ...d, status: "off", error: OFFLINE }));
        },
      );
    };
    read(true);
    const timer = panelOpen ? window.setInterval(() => read(false), POLL_MS) : null;
    return () => {
      live = false;
      if (timer) window.clearInterval(timer);
    };
  }, [siteKey, panelOpen]);

  return {
    ...data,
    replace: (threads) => {
      asked.current += 1;
      setData((d) => ({ ...d, ...withThreads(threads) }));
    },
  };
}

type Placed = { thread: NoteThread; place: NotePlace };

/** The notes a notice's link has opened the panel at already: closing and opening the panel again doesn't go back. */
const followed = new Set<string>();

export function NotesPanel({
  siteKey,
  doc,
  page,
  selection,
  notes,
  onJump,
  focusNote = null,
}: {
  /** Which of the workspace's websites (src/lib/sites/keys.ts). */
  siteKey: string;
  doc: SiteDoc;
  /** The page on the canvas. */
  page: DocPage;
  selection: Selection;
  notes: SiteNotes;
  /** Shows a page on the canvas and selects a section on it (null: none). */
  onJump: (pageId: string, sectionId: string | null) => void;
  /** A note to open at, from a notice's link. */
  focusNote?: string | null;
}) {
  const id = useId();
  const [show, setShow] = useState<"open" | "resolved">("open");
  const [scope, setScope] = useState<"page" | "all">("page");
  const [text, setText] = useState("");
  const [pinPage, setPinPage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [working, setWorking] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [highlight, setHighlight] = useState<string | null>(null);

  const section = selection.section ? page.sections.find((s) => s.id === selection.section) : undefined;
  const sectionPlace = section ? placeNote(doc, { pageId: page.id, sectionId: section.id }) : null;
  const onSection = !!section && !pinPage;
  // A new section selected: the note goes on it again.
  const [lastSel, setLastSel] = useState(selection.section);
  if (lastSel !== selection.section) {
    setLastSel(selection.section);
    setPinPage(false);
  }

  // Opened from a notice: that note, in the list that holds it.
  const [focusSeen, setFocusSeen] = useState(false);
  const [focusMissing, setFocusMissing] = useState(false);
  if (!focusSeen && focusNote && !followed.has(focusNote) && notes.status === "ready") {
    setFocusSeen(true);
    const t = notes.threads.find((x) => x.id === focusNote);
    if (t) {
      setHighlight(t.id);
      if (t.resolved) setShow("resolved");
      if (placeNote(doc, t).state === "page-removed") setScope("all");
    } else setFocusMissing(true);
  }
  useEffect(() => {
    if (focusSeen && focusNote) followed.add(focusNote);
  }, [focusSeen, focusNote]);
  const jumped = useRef<string | null>(null);
  useEffect(() => {
    if (!highlight || jumped.current === highlight) return;
    const t = notes.threads.find((x) => x.id === highlight);
    if (!t) return;
    jumped.current = highlight;
    const place = placeNote(doc, t);
    if (place.state !== "page-removed") onJump(place.pageId, place.state === "section" ? place.sectionId : null);
    window.requestAnimationFrame(() => document.getElementById(`${id}-note-${t.id}`)?.scrollIntoView({ block: "nearest" }));
  }, [highlight, notes.threads, doc, onJump, id]);

  const others = notes.people.filter((p) => p.id !== notes.me);
  const pageOrder = new Map(doc.pages.map((p, i) => [p.id, i]));
  const sectionOrder = new Map(doc.pages.flatMap((p) => p.sections.map((s, i) => [s.id, i] as const)));
  const rank = (pl: NotePlace) => (pageOrder.get(pl.pageId) ?? 9_999) * 10_000 + (pl.state === "page" ? -1 : pl.state === "section" ? (sectionOrder.get(pl.sectionId ?? "") ?? 0) : 9_998);
  const placed: Placed[] = notes.threads.map((thread) => ({ thread, place: placeNote(doc, thread) }));
  const inScope = scope === "page" ? placed.filter((p) => p.place.pageId === page.id) : placed;
  const openHere = inScope.filter((p) => !p.thread.resolved).length;
  const resolvedHere = inScope.length - openHere;
  const onSelected = (p: Placed) => !!selection.section && p.place.state === "section" && p.place.sectionId === selection.section;
  // The selected section's notes first, then down the page (or the pages), newest first on one section.
  const listed = inScope
    .filter((p) => (show === "open" ? !p.thread.resolved : !!p.thread.resolved))
    .map((p, i) => ({ ...p, i }))
    .sort((a, b) => Number(onSelected(b)) - Number(onSelected(a)) || rank(a.place) - rank(b.place) || a.i - b.i);

  async function add() {
    if (busy || !text.trim()) return;
    setBusy(true);
    const out = await addSiteNote({ pageId: page.id, sectionId: onSection ? section!.id : null, body: text }, siteKey).catch(() => ({ ok: false as const, error: OFFLINE }));
    setBusy(false);
    if (!out.ok) {
      toast.error(out.error);
      return;
    }
    notes.replace(out.data.threads);
    setText("");
    setShow("open");
    setHighlight(out.data.id);
    jumped.current = out.data.id;
    setSaid(onSection ? "Note added to the section." : "Note added to the page.");
  }

  async function reply(thread: NoteThread) {
    if (working || !replyText.trim()) return;
    setWorking(thread.id);
    const out = await replyToSiteNote(thread.id, replyText, siteKey).catch(() => ({ ok: false as const, error: OFFLINE }));
    setWorking(null);
    if (!out.ok) {
      toast.error(out.error);
      return;
    }
    notes.replace(out.data.threads);
    setReplyTo(null);
    setReplyText("");
    setSaid("Reply sent.");
  }

  async function resolve(thread: NoteThread, resolved: boolean) {
    if (working) return;
    setWorking(thread.id);
    const out = await resolveSiteNote(thread.id, resolved, siteKey).catch(() => ({ ok: false as const, error: OFFLINE }));
    setWorking(null);
    if (!out.ok) {
      toast.error(out.error);
      return;
    }
    notes.replace(out.data.threads);
    if (replyTo === thread.id) setReplyTo(null);
    setSaid(resolved ? "Note resolved. It is under Resolved." : "Note reopened.");
  }

  async function remove(noteId: string, isReply: boolean) {
    if (working) return;
    if (!(await confirmAction(isReply ? "Delete your reply? It can't be brought back." : "Delete your note? Its replies are deleted too, and it can't be brought back."))) return;
    setWorking(noteId);
    const out = await deleteSiteNote(noteId, siteKey).catch(() => ({ ok: false as const, error: OFFLINE }));
    setWorking(null);
    if (!out.ok) {
      toast.error(out.error);
      return;
    }
    notes.replace(out.data.threads);
    setSaid(isReply ? "Reply deleted." : "Note deleted.");
  }

  if (notes.status === "off") {
    return (
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4 text-[13px]">
        <p className="font-medium text-text">{notes.error}</p>
        <p className="text-muted">The editor works as usual without them.</p>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>
      <div className="space-y-4 p-3">
        {focusMissing && <p className="rounded-md bg-surface-sunken px-3 py-2 text-[13px] text-muted">The note you followed has been deleted.</p>}
        <section aria-labelledby={`${id}-new`} className="space-y-2">
          <h3 id={`${id}-new`} className="text-xs font-semibold uppercase tracking-wide text-muted">
            New note
          </h3>
          <div className="space-y-1">
            <label htmlFor={`${id}-pin`} className="text-[13px] font-medium text-text">
              Pinned to
            </label>
            <select id={`${id}-pin`} value={onSection ? "section" : "page"} onChange={(e) => setPinPage(e.target.value === "page")} className="h-8 w-full rounded-md border border-line-strong bg-surface px-2 text-[13px] text-text">
              {sectionPlace && <option value="section">This section: {sectionPlace.sectionLabel}</option>}
              <option value="page">The whole page: {page.title || "Untitled"}</option>
            </select>
            {!section && <p className="text-xs text-muted">Click a section on the canvas to pin a note to it.</p>}
          </div>
          <NoteBox id={`${id}-text`} label="Note" value={text} onChange={setText} people={others} busy={busy} submitLabel="Add note" onSubmit={() => void add()} placeholder={others.length ? "Write a note. Type @ to mention somebody." : "Write a note."} />
        </section>

        <section aria-labelledby={`${id}-list`} className="space-y-2 border-t border-line pt-3">
          <h3 id={`${id}-list`} className="sr-only">
            Notes
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Show" className="inline-flex rounded-md border border-line-strong bg-surface p-0.5">
              {(["open", "resolved"] as const).map((w) => (
                <button key={w} type="button" aria-pressed={show === w} onClick={() => setShow(w)} className={`h-7 rounded px-2.5 text-xs font-medium ${show === w ? "bg-brand text-brand-contrast" : "text-muted hover:text-text"}`}>
                  {w === "open" ? `Open (${openHere})` : `Resolved (${resolvedHere})`}
                </button>
              ))}
            </div>
            <label htmlFor={`${id}-scope`} className="sr-only">
              Which pages
            </label>
            <select id={`${id}-scope`} value={scope} onChange={(e) => setScope(e.target.value === "all" ? "all" : "page")} className="h-8 min-w-28 flex-1 rounded-md border border-line-strong bg-surface px-2 text-[13px] text-text">
              <option value="page">This page</option>
              <option value="all">All pages</option>
            </select>
          </div>

          {notes.status === "loading" ? (
            <p className="flex items-center gap-2 py-2 text-[13px] text-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading notes…
            </p>
          ) : listed.length === 0 ? (
            <p className="py-2 text-[13px] text-muted">
              {show === "open" ? "No open notes" : "No resolved notes"} {scope === "page" ? "on this page." : "on this website."}
            </p>
          ) : (
            <ul className="space-y-2">
              {listed.map(({ thread: t, place }) => (
                <li key={t.id} id={`${id}-note-${t.id}`} className={`rounded-lg border bg-surface p-3 ${highlight === t.id ? "border-brand ring-2 ring-brand/30" : onSelected({ thread: t, place }) ? "border-brand/50" : "border-line"}`}>
                  <article aria-label={`Note by ${t.author?.name ?? "somebody"}`}>
                    <button
                      type="button"
                      disabled={place.state === "page-removed"}
                      onClick={() => {
                        setHighlight(t.id);
                        jumped.current = t.id;
                        onJump(place.pageId, place.state === "section" ? place.sectionId : null);
                      }}
                      title={place.state === "page-removed" ? undefined : "Show it on the canvas"}
                      className="flex w-full items-start gap-1.5 rounded text-left text-xs font-medium text-muted hover:text-brand disabled:hover:text-muted"
                    >
                      <MapPin className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="min-w-0">
                        {scope === "all" && place.state !== "page-removed" && <span className="text-text">{place.pageTitle} › </span>}
                        {place.state === "section" ? (
                          place.sectionLabel
                        ) : place.state === "page" ? (
                          "The whole page"
                        ) : (
                          <span className="rounded bg-amber-100 px-1 py-px font-semibold text-amber-900">{place.state === "section-removed" ? "Section removed" : "Page removed"}</span>
                        )}
                        {place.state !== "page-removed" && <span className="sr-only">. Show it on the canvas</span>}
                      </span>
                    </button>
                    <p className="mt-2 flex flex-wrap items-baseline gap-x-1.5 text-xs">
                      <span className="font-semibold text-text">{t.author?.name ?? "Somebody"}</span>
                      <span className="text-muted">
                        <Ago at={t.at} />
                      </span>
                    </p>
                    <NoteText body={t.body} people={notes.people} />

                    {t.replies.length > 0 && (
                      <ul aria-label={`${t.replies.length} ${t.replies.length === 1 ? "reply" : "replies"}`} className="mt-2 space-y-2 border-l-2 border-line pl-3">
                        {t.replies.map((r) => (
                          <li key={r.id}>
                            <p className="flex items-center gap-1.5 text-xs">
                              <span className="font-semibold text-text">{r.author?.name ?? "Somebody"}</span>
                              <span className="text-muted">
                                <Ago at={r.at} />
                              </span>
                              {r.mine && (
                                <button type="button" title="Delete your reply" aria-label="Delete your reply" disabled={!!working} onClick={() => void remove(r.id, true)} className="ml-auto inline-flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-danger-bg hover:text-danger disabled:opacity-40">
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </p>
                            <NoteText body={r.body} people={notes.people} />
                          </li>
                        ))}
                      </ul>
                    )}

                    {t.resolved && (
                      <p className="mt-2 flex flex-wrap items-baseline gap-x-1 text-xs text-muted">
                        <Check className="h-3 w-3 self-center text-success" aria-hidden="true" /> Resolved by {t.resolved.by?.name ?? "somebody"}, <Ago at={t.resolved.at} />
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {!t.resolved && (
                        <SmallButton
                          onClick={() => {
                            setReplyTo(replyTo === t.id ? null : t.id);
                            setReplyText("");
                          }}
                          pressed={replyTo === t.id}
                        >
                          <CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" /> Reply
                        </SmallButton>
                      )}
                      <SmallButton disabled={!!working} onClick={() => void resolve(t, !t.resolved)}>
                        {working === t.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : t.resolved ? <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                        {t.resolved ? "Reopen" : "Resolve"}
                      </SmallButton>
                      {t.mine && (
                        <SmallButton disabled={!!working} onClick={() => void remove(t.id, false)} danger>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete
                        </SmallButton>
                      )}
                    </div>

                    {replyTo === t.id && !t.resolved && (
                      <div className="mt-2">
                        <NoteBox
                          id={`${id}-reply-${t.id}`}
                          label={`Reply to ${t.author?.name ?? "this note"}`}
                          hideLabel
                          value={replyText}
                          onChange={setReplyText}
                          people={others}
                          busy={working === t.id}
                          submitLabel="Reply"
                          onSubmit={() => void reply(t)}
                          onCancel={() => {
                            setReplyTo(null);
                            setReplyText("");
                          }}
                          placeholder="Write a reply."
                          autoFocus
                        />
                      </div>
                    )}
                  </article>
                </li>
              ))}
            </ul>
          )}
          <p className="pt-1 text-xs text-muted">Notes are for your team. They stay in the editor and never show on the website or its preview.</p>
        </section>
      </div>
    </div>
  );
}

/** A note's words, its @mentions marked. */
function NoteText({ body, people }: { body: string; people: readonly NotePerson[] }) {
  return (
    <p className="mt-1 whitespace-pre-wrap break-words text-[13px] text-text">
      {noteParts(body, people).map((part, i) =>
        part.mention ? (
          <span key={i} className="rounded bg-brand/10 px-0.5 font-medium text-brand">
            {part.text}
          </span>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </p>
  );
}

function SmallButton({ onClick, disabled, pressed, danger, children }: { onClick: () => void; disabled?: boolean; pressed?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={pressed} className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium disabled:opacity-40 ${danger ? "text-danger hover:bg-danger-bg" : pressed ? "bg-brand/10 text-brand" : "text-muted hover:bg-surface-sunken hover:text-text"}`}>
      {children}
    </button>
  );
}

/**
 * A box to write a note or a reply in. "@" and the start of a name — or the @ button — offers the people who may open
 * the editor: arrows choose, Enter or Tab puts "@Full Name" in, Escape closes the list. Ctrl+Enter sends.
 */
function NoteBox({
  id,
  label,
  hideLabel,
  value,
  onChange,
  people,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
  placeholder,
  autoFocus,
}: {
  id: string;
  label: string;
  hideLabel?: boolean;
  value: string;
  onChange: (v: string) => void;
  people: readonly NotePerson[];
  busy: boolean;
  submitLabel: string;
  onSubmit: () => void;
  onCancel?: () => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  // Escape closes the list for the "@" it was open for.
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const at = mentionAt(value, caret);
  const matches = at && at.start !== closedAt ? peopleMatching(at.query, people) : [];
  const open = matches.length > 0;
  const current = Math.min(active, Math.max(0, matches.length - 1));
  const left = NOTE_MAX - value.length;

  // The reply box opens because Reply was pressed: the caret goes in it.
  useEffect(() => {
    if (autoFocus) box.current?.focus();
  }, [autoFocus]);

  function putCaret(to: number) {
    setCaret(to);
    window.requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(to, to);
    });
  }

  function pick(p: NotePerson) {
    if (!at) return;
    const out = insertMention(value, at.start, caret, p.name);
    onChange(out.text);
    setActive(0);
    putCaret(out.caret);
  }

  function startMention() {
    const pos = box.current?.selectionStart ?? value.length;
    const pad = pos > 0 && !/\s/.test(value[pos - 1] ?? "") ? " " : "";
    onChange(`${value.slice(0, pos)}${pad}@${value.slice(pos)}`);
    setClosedAt(null);
    setActive(0);
    putCaret(pos + pad.length + 1);
  }

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={hideLabel ? "sr-only" : "text-[13px] font-medium text-text"}>
        {label}
      </label>
      <div className="relative">
        <textarea
          id={id}
          ref={box}
          value={value}
          rows={3}
          maxLength={NOTE_MAX}
          disabled={busy}
          placeholder={placeholder}
          aria-autocomplete="list"
          aria-controls={open ? `${id}-people` : undefined}
          aria-activedescendant={open ? `${id}-person-${current}` : undefined}
          aria-describedby={`${id}-help`}
          onChange={(e) => {
            onChange(e.target.value);
            setCaret(e.target.selectionStart);
            setActive(0);
            setClosedAt(null);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => {
            if (open && at) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive((current + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
                return;
              }
              if ((e.key === "Enter" || e.key === "Tab") && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                pick(matches[current]!);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setClosedAt(at.start);
                return;
              }
            }
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              onSubmit();
            } else if (e.key === "Escape" && onCancel) {
              e.preventDefault();
              e.stopPropagation();
              onCancel();
            }
          }}
          className="w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-[13px] text-text placeholder:text-subtle focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:opacity-60"
        />
        {open && (
          <ul id={`${id}-people`} role="listbox" aria-label="People to mention" className="absolute inset-x-0 top-full z-20 mt-1 max-h-52 overflow-y-auto rounded-md border border-line bg-surface py-1 shadow-lg">
            {matches.map((p, i) => (
              <li
                key={p.id}
                id={`${id}-person-${i}`}
                role="option"
                aria-selected={i === current}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(p);
                }}
                onMouseEnter={() => setActive(i)}
                className={`cursor-pointer truncate px-3 py-1.5 text-[13px] ${i === current ? "bg-brand/10 text-brand" : "text-text"}`}
              >
                {p.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p id={`${id}-help`} className="sr-only">
        {people.length ? "Type @ and a name to mention somebody; they are told. " : ""}Ctrl+Enter sends.
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {open ? `${matches.length} ${matches.length === 1 ? "person matches" : "people match"}. Up and down arrows choose, Enter mentions.` : ""}
      </p>
      <div className="flex items-center gap-1.5">
        {people.length > 0 && (
          <button type="button" onClick={startMention} disabled={busy} title="Mention somebody" aria-label="Mention somebody" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-surface-sunken hover:text-text disabled:opacity-40">
            <AtSign className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <span className={`min-w-0 flex-1 text-xs ${left < 0 ? "text-danger" : "text-muted"}`}>
          {left <= 100 ? `${left} characters left` : ""}
        </span>
        {onCancel && (
          <button type="button" onClick={onCancel} className="inline-flex h-8 items-center rounded-md px-2.5 text-[13px] font-medium text-muted hover:bg-surface-sunken hover:text-text">
            Cancel
          </button>
        )}
        <button type="button" onClick={onSubmit} disabled={busy || !value.trim()} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-brand px-3 text-[13px] font-semibold text-brand-contrast disabled:opacity-50">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {submitLabel}
        </button>
      </div>
    </div>
  );
}
