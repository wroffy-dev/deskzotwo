"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, Sparkles } from "lucide-react";
import { askKabirForGuide, discardTicketGuide, saveTicketGuide, sendTicketGuideForApproval, type TicketGuideView } from "@/actions/ticket-guides";
import type { GuideNote } from "@/lib/tickets/guide";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Ago } from "@/components/ui/ago";

/**
 * Guides from solved tickets (owner, 29 Nov 2026 — Kabir on tickets, phase 5; src/lib/tickets/guide.ts). Kabir writes it,
 * a person checks it; only whoever may manage AI Knowledge saves it there, and anybody else sends it to them.
 */

const TAKEN_OUT = "Names, email addresses, phone numbers, amounts, GSTINs and PANs are taken out before Kabir reads the ticket.";

/** A guide being checked: its file name and text, editable, and what this person may do with it. */
export function GuideEditor({ note, maySave, onDone }: { note: GuideNote; maySave: boolean; onDone?: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(note.name);
  const [content, setContent] = useState(note.markdown);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, message: string) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) return setError(r.error);
      setDone(message);
      onDone?.();
      router.refresh();
    });
  if (done) return <p className="text-sm text-muted">{done}</p>;
  const mine = !maySave && note.state === "draft";
  return (
    <div className="space-y-2">
      <label className="block text-xs text-muted">
        File name in AI Knowledge
        <Input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 font-mono text-xs" />
      </label>
      <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={14} className="font-mono text-xs" aria-label="The guide" />
      {error && <p className="text-xs text-danger">{error}</p>}
      <div className="flex flex-wrap gap-1.5">
        {maySave && (
          <Button type="button" size="sm" disabled={pending} onClick={() => run(() => saveTicketGuide({ noteId: note.id, name, content }), `Saved to AI Knowledge as ${name} — team only until somebody ticks "Website chat may use this".`)}>
            Save to AI Knowledge
          </Button>
        )}
        {mine && (
          <Button type="button" size="sm" disabled={pending} onClick={() => run(() => sendTicketGuideForApproval({ noteId: note.id, name, content }), "Sent for approval — whoever manages AI Knowledge will check it and save it.")}>
            Send for approval
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => run(() => discardTicketGuide(note.id), "Discarded.")}>
          Discard
        </Button>
      </div>
      <p className="text-[11px] text-subtle">Written by AI from the ticket — check every step before saving. {TAKEN_OUT}</p>
    </div>
  );
}

/** On a resolved or closed ticket: write a guide from its fix, check it, save it or send it for approval. */
export function TicketGuideCard({ ticketId, view }: { ticketId: string; view: TicketGuideView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { guide, maySave, mayWrite, offWhy, solved } = view;
  if (!solved && !guide) return null;
  if (!guide && !mayWrite && !offWhy) return null;
  const write = () =>
    start(async () => {
      setError(null);
      const r = await askKabirForGuide(ticketId);
      if (!r.ok) setError(r.error);
      router.refresh();
    });
  return (
    <section className="rounded-xl border border-line bg-surface px-4 py-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-medium text-text">
          <BookOpen className="h-4 w-4 text-brand" aria-hidden />
          Guide from this ticket
          {guide && (
            <span className="text-xs font-normal text-subtle">
              · {guide.by} · <Ago at={guide.at} />
            </span>
          )}
        </h2>
        {mayWrite && guide?.state !== "saved" && guide?.state !== "waiting" && (
          <Button type="button" size="sm" variant={guide ? "ghost" : "secondary"} onClick={write} disabled={pending}>
            <Sparkles className="mr-1 h-3.5 w-3.5" aria-hidden />
            {pending ? "Writing…" : guide ? "Write again" : "Write a guide from this"}
          </Button>
        )}
      </header>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
      {!guide && (
        <p className="mt-1.5 text-sm text-muted">
          {mayWrite ? `Kabir turns this fix into a short guide — symptoms, cause, steps — for AI Knowledge, so the next person finds it without this ticket. You check it before it's saved. ${TAKEN_OUT}` : offWhy}
        </p>
      )}
      {guide?.state === "saved" && (
        <p className="mt-1.5 text-sm text-muted">
          Saved to AI Knowledge{guide.savedAs ? <> as <span className="font-mono text-xs text-text">{guide.savedAs}</span></> : " (since removed)"}.
          {maySave && guide.savedAs && (
            <>
              {" "}
              <Link href="/settings/ai-knowledge" className="text-brand hover:underline">
                Open AI Knowledge
              </Link>
            </>
          )}
        </p>
      )}
      {guide?.state === "waiting" && !maySave && <p className="mt-1.5 text-sm text-muted">Sent for approval as {guide.name} — waiting for whoever manages AI Knowledge.</p>}
      {guide && guide.state !== "saved" && (maySave || guide.state === "draft") && (
        <div className="mt-2">
          {guide.state === "waiting" && <p className="mb-1.5 text-xs text-muted">{guide.by} sent this for approval.</p>}
          <GuideEditor key={guide.id} note={guide} maySave={maySave} />
        </div>
      )}
    </section>
  );
}
