"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AtSign, SendHorizontal, SmilePlus } from "lucide-react";
import { addLeadNote, toggleNoteReaction } from "@/actions/lead-preview";
import { Ago } from "@/components/ui/ago";
import { initialsOf } from "@/components/ui/avatar";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

/**
 * The team's notes on a lead (owner, 29 Nov 2026 — kept from the side preview, on the lead's own page and so in the
 * split view): the newest first, each with a reaction or three, and a box to write one — @ offers the team by name, and
 * a note mentioning somebody tells them (src/actions/lead-preview.ts). Calls, emails and meetings stay on the timeline.
 */

export type LeadNote = { id: string; by: string; at: string; text: string; reactions: { emoji: string; count: number; mine: boolean }[] };
const EMOJIS = ["👍", "🎉", "👀"] as const;
/** The newest few; the timeline has them all. */
const SHOWN = 5;

function Person({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-subtle text-[10px] font-semibold text-brand">
      {initialsOf(name)}
    </span>
  );
}

/** "@Priya Sharma" in a note, drawn as a mention. */
function withMentions(text: string, people: { name: string }[]) {
  const names = [...people].sort((a, b) => b.name.length - a.name.length).map((p) => p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!names.length) return text;
  const parts = text.split(new RegExp(`(@(?:${names.join("|")}))`, "gi"));
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="font-medium text-brand">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

export function LeadNotes({ leadId, notes, people }: { leadId: string; notes: LeadNote[]; people: { id: string; name: string }[] }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [picking, setPicking] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const shown = all ? notes : notes.slice(0, SHOWN);

  // "@pri" just typed: the people whose names have it.
  const suggestions = useMemo(() => (picking === null ? [] : people.filter((p) => p.name.toLowerCase().includes(picking.toLowerCase())).slice(0, 6)), [picking, people]);

  function onType(value: string) {
    setText(value);
    setError(null);
    const caret = box.current?.selectionStart ?? value.length;
    const m = /(?:^|\s)@([\p{L} ]{0,30})$/u.exec(value.slice(0, caret));
    setPicking(m ? m[1]! : null);
  }

  function mention(name: string) {
    const caret = box.current?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@([\p{L} ]{0,30})$/u, `@${name} `);
    setText(before + text.slice(caret));
    setPicking(null);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(before.length, before.length);
    });
  }

  function send() {
    const note = text.trim();
    if (!note) {
      setError("Write a note first.");
      return;
    }
    start(async () => {
      const result = await addLeadNote({ leadId, notes: note }).catch(() => ({ ok: false as const, error: "Couldn't add it just now. Try again." }));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setText("");
      if (result.data.mentioned) toast.success(`Note added — ${result.data.mentioned === 1 ? "1 person" : `${result.data.mentioned} people`} told.`);
      router.refresh();
    });
  }

  function react(activityId: string, emoji: string) {
    start(async () => {
      const result = await toggleNoteReaction({ activityId, emoji }).catch(() => ({ ok: false as const, error: "Couldn't react just now." }));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        {suggestions.length > 0 && (
          <ul role="listbox" aria-label="Mention somebody" className="absolute left-0 top-full z-10 mt-1 w-56 rounded-lg border border-line bg-surface p-1 shadow-lg">
            {suggestions.map((p) => (
              <li key={p.id}>
                <button type="button" role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()} onClick={() => mention(p.name)} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-surface-sunken">
                  <Person name={p.name} />
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2 rounded-xl border border-line-strong bg-surface px-2 py-1.5 focus-within:border-brand">
          <button type="button" aria-label="Mention somebody" onClick={() => onType(`${text}${text && !text.endsWith(" ") ? " " : ""}@`)} className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-subtle hover:text-text">
            <AtSign aria-hidden="true" className="h-4 w-4" />
          </button>
          <textarea
            ref={box}
            rows={1}
            value={text}
            maxLength={5000}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !suggestions.length) {
                e.preventDefault();
                send();
              }
              if (e.key === "Escape") setPicking(null);
            }}
            placeholder="Add a note… @ to mention"
            aria-label="Add a note"
            aria-invalid={!!error}
            className="max-h-32 min-h-7 flex-1 resize-none bg-transparent py-1 text-sm text-text outline-none placeholder:text-subtle"
          />
          <button type="button" onClick={send} disabled={pending} aria-label="Add the note" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand text-white disabled:opacity-60">
            <SendHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        </div>
        {error && <p className="mt-1 text-xs text-danger">{error}</p>}
      </div>

      {notes.length === 0 ? (
        <p className="text-sm text-subtle">No notes yet. Write the first one above.</p>
      ) : (
        <div className="space-y-3 text-sm">
          {shown.map((n) => {
            const left = EMOJIS.filter((e) => !n.reactions.some((r) => r.emoji === e));
            return (
              <div key={n.id} className="flex gap-2">
                <Person name={n.by} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs">
                    <span className="font-medium text-text">{n.by}</span>{" "}
                    <span className="text-subtle">
                      · <Ago at={n.at} />
                    </span>
                  </p>
                  <p className="whitespace-pre-wrap break-words text-muted">{withMentions(n.text, people)}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {n.reactions.map((r) => (
                      <button
                        key={r.emoji}
                        type="button"
                        disabled={pending}
                        onClick={() => react(n.id, r.emoji)}
                        aria-pressed={r.mine}
                        className={cn("rounded-full border px-1.5 text-xs", r.mine ? "border-brand/50 bg-brand-subtle text-brand" : "border-line text-muted")}
                      >
                        {r.emoji} {r.count}
                      </button>
                    ))}
                    {left.length > 0 && (
                      <span className="group relative inline-flex">
                        <button type="button" aria-label="React" className="grid h-5 w-6 place-items-center rounded text-subtle hover:text-text">
                          <SmilePlus aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                        <span className="invisible absolute left-6 top-0 z-10 flex gap-0.5 rounded-full border border-line bg-surface px-1 shadow-sm group-focus-within:visible group-hover:visible">
                          {left.map((e) => (
                            <button key={e} type="button" disabled={pending} onClick={() => react(n.id, e)} aria-label={`React ${e}`} className="px-0.5 text-sm">
                              {e}
                            </button>
                          ))}
                        </span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {notes.length > SHOWN && (
            <button type="button" onClick={() => setAll((a) => !a)} className="text-xs font-medium text-brand hover:underline">
              {all ? "Show fewer" : `Show all ${notes.length} notes`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
