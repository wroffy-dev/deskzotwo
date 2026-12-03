"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { acceptKabirTriage, askKabirToDraft, askKabirToSummarise, dismissKabirTriage, settleKabirNote, type KabirView, type TriageView } from "@/actions/ticket-kabir";
import type { SolvedBefore } from "@/lib/tickets/similar";
import type { KnowledgeHit } from "@/lib/ai-knowledge/search";
import { Button } from "@/components/ui/button";
import { Ago } from "@/components/ui/ago";
import { cn } from "@/lib/utils";
import { ticketPath } from "@/lib/record-links";

/**
 * Kabir on a ticket (owner, 29 Nov 2026 — src/lib/tickets/kabir.ts). Never sent to anybody by himself: the summary is
 * the team's, and a draft goes into the reply box only when an agent puts it there.
 */

const SUMMARY_FROM = 5;

/** The thread so far, for whoever picks it up — at five messages and more, or when asked. */
export function KabirSummary({ ticketId, kabir }: { ticketId: string; kabir: KabirView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { summary, length, mayAsk } = kabir;
  if (!summary && (length < SUMMARY_FROM || !mayAsk)) return null;
  const again = () =>
    start(async () => {
      setError(null);
      const r = await askKabirToSummarise(ticketId);
      if (!r.ok) setError(r.error);
      router.refresh();
    });
  return (
    <section className="rounded-xl border border-brand/25 bg-brand-subtle/40 px-4 py-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-medium text-text">
          <Sparkles className="h-4 w-4 text-brand" aria-hidden />
          Kabir&apos;s summary
          {summary && (
            <span className="text-xs font-normal text-subtle">
              · <Ago at={summary.at} />
              {summary.behind > 0 ? ` · ${summary.behind} new message${summary.behind === 1 ? "" : "s"} since` : ""}
            </span>
          )}
        </h2>
        {mayAsk && (
          <Button type="button" size="sm" variant="ghost" onClick={again} disabled={pending}>
            {pending ? "Summing up…" : summary ? "Sum up again" : "Sum it up"}
          </Button>
        )}
      </header>
      {summary ? <p className="mt-1.5 whitespace-pre-wrap text-sm text-text">{summary.text}</p> : <p className="mt-1.5 text-sm text-muted">A long thread — Kabir can sum it up for you.</p>}
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
      <p className="mt-1.5 text-[11px] text-subtle">Written by AI from this ticket&apos;s messages and comments — check before relying on it.</p>
    </section>
  );
}

/** Kabir's draft for the customer's waiting message, above the reply box: put it in, ask again, or wave it away. */
export function KabirDraft({ ticketId, kabir, onInsert }: { ticketId: string; kabir: KabirView; onInsert: (text: string) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const draft = kabir.draft && kabir.draft.current && !gone ? kabir.draft : null;
  if (!draft && !(kabir.waiting && kabir.mayAsk)) return null;

  const ask = () =>
    start(async () => {
      setError(null);
      setGone(false);
      const r = await askKabirToDraft(ticketId);
      if (!r.ok) setError(r.error);
      router.refresh();
    });
  const insert = () => {
    if (!draft) return;
    onInsert(draft.text);
    void settleKabirNote(draft.id, "used");
    setGone(true);
  };
  const dismiss = () => {
    if (!draft) return;
    void settleKabirNote(draft.id, "dismissed");
    setGone(true);
  };

  return (
    <div className={cn("rounded-lg border px-3 py-2.5", draft ? "border-brand/30 bg-brand-subtle/40" : "border-dashed border-line-strong")}>
      <p className="flex items-center gap-1.5 text-xs font-medium text-text">
        <Sparkles className="h-3.5 w-3.5 text-brand" aria-hidden />
        {draft ? (
          <>
            Kabir&apos;s draft — not sent
            <span className="font-normal text-subtle">
              · <Ago at={draft.at} />
            </span>
          </>
        ) : (
          "The customer is waiting for an answer"
        )}
      </p>
      {draft && <p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap text-sm text-text">{draft.text}</p>}
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {draft && (
          <Button type="button" size="sm" onClick={insert}>
            Insert into reply
          </Button>
        )}
        {kabir.mayAsk && (
          <Button type="button" size="sm" variant={draft ? "ghost" : "secondary"} onClick={ask} disabled={pending}>
            {pending ? "Writing…" : draft ? "Write again" : "Draft a reply with Kabir"}
          </Button>
        )}
        {draft && (
          <Button type="button" size="sm" variant="ghost" onClick={dismiss}>
            Not useful
          </Button>
        )}
      </div>
      {!kabir.mayAsk && kabir.offWhy && !draft && <p className="mt-1 text-xs text-subtle">{kabir.offWhy}</p>}
    </div>
  );
}

type TriageInput = Omit<Parameters<typeof acceptKabirTriage>[0], "ticketId">;

const PRIORITY_WORDS: Record<string, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" };
const TYPE_WORDS: Record<string, string> = { PRODUCT_SUPPORT: "Product support", DEMO: "Demo", INSTALLATION: "Installation", TRAINING: "Training", OTHER: "Other" };

/**
 * Kabir's triage (owner, 29 Nov 2026 — phase 3): the priority and type the ticket's words suggest, and who should take it,
 * each with why — accepted all at once or one by one, or waved away. Rules and history, no AI.
 */
export function KabirTriage({ ticketId, triage }: { ticketId: string; triage: TriageView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const items = [
    triage.priority && triage.mayChange ? { key: "priority", label: `${PRIORITY_WORDS[triage.priority.value]} priority`, why: triage.priority.why, input: { priority: triage.priority.value } } : null,
    triage.type && triage.mayChange ? { key: "type", label: TYPE_WORDS[triage.type.value] ?? triage.type.value, why: triage.type.why, input: { type: triage.type.value } } : null,
    triage.agent && triage.mayAssign ? { key: "agent", label: `Assign to ${triage.agent.name}`, why: triage.agent.why, input: { agentId: triage.agent.id } } : null,
  ].filter((i): i is NonNullable<typeof i> => !!i);
  if (!items.length) return null;
  const accept = (input: TriageInput) =>
    start(async () => {
      setError(null);
      const r = await acceptKabirTriage({ ticketId, ...input });
      if (!r.ok) setError(r.error);
      router.refresh();
    });
  const dismiss = () =>
    start(async () => {
      const r = await dismissKabirTriage(ticketId);
      if (!r.ok) setError(r.error);
      router.refresh();
    });
  return (
    <section className="rounded-xl border border-line bg-surface px-4 py-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-medium text-text">
          <Sparkles className="h-4 w-4 text-brand" aria-hidden />
          Kabir suggests
        </h2>
        <span className="flex gap-1">
          {items.length > 1 && (
            <Button type="button" size="sm" onClick={() => accept(Object.assign({}, ...items.map((i) => i.input)))} disabled={pending}>
              Accept all
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={dismiss} disabled={pending}>
            Not now
          </Button>
        </span>
      </header>
      <ul className="mt-2 space-y-1.5">
        {items.map((i) => (
          <li key={i.key} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              <span className="font-medium text-text">{i.label}</span>
              <span className="text-muted"> — {i.why}</span>
            </span>
            <Button type="button" size="sm" variant="secondary" onClick={() => accept(i.input)} disabled={pending}>
              Accept
            </Button>
          </li>
        ))}
      </ul>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
      <p className="mt-1.5 text-[11px] text-subtle">From this ticket&apos;s words and your team&apos;s past tickets — no AI, nothing sent anywhere.</p>
    </section>
  );
}

/** "Solved before" (phase 4): the closed tickets most like this one, and the answer that closed each. */
export function SolvedBeforeCard({ rows, guide = null }: { rows: SolvedBefore[]; guide?: KnowledgeHit | null }) {
  if (!rows.length && !guide) return null;
  return (
    <section className="rounded-xl border border-line bg-surface">
      <h2 className="border-b border-line px-4 py-3 text-sm font-medium text-text">Solved before</h2>
      {/* A guide on AI Knowledge that covers it comes first (phase 5): the fix written down. */}
      {guide && (
        <div className="border-b border-line bg-brand-subtle/30 px-4 py-3">
          <p className="text-xs font-medium text-text">
            Guide: <span className="font-mono">{guide.file}</span>
            {guide.heading ? <span className="font-normal text-subtle"> › {guide.heading}</span> : null}
          </p>
          <p className="mt-1 line-clamp-6 whitespace-pre-wrap text-xs text-muted">{guide.text}</p>
        </div>
      )}
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id} className="px-4 py-3">
            <a href={ticketPath(r.seq)} className="text-sm font-medium text-text hover:underline">
              {r.title}
            </a>
            <p className="text-xs text-subtle">
              {r.company}
              {r.by ? ` · ${r.by}` : ""}
              {r.resolvedAt ? ` · ` : ""}
              {r.resolvedAt && <Ago at={r.resolvedAt} />}
            </p>
            {r.answer && <p className="mt-1 line-clamp-4 whitespace-pre-wrap border-l-2 border-line pl-2 text-xs text-muted">{r.answer}</p>}
            {r.shared.length > 0 && <p className="mt-1 text-[11px] text-subtle">In common: {r.shared.join(", ")}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
