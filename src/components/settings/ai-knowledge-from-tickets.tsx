"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { askKabirForGuide, type GuidesFromTickets } from "@/actions/ticket-guides";
import { GuideEditor } from "@/components/tickets/ticket-guide";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Ago } from "@/components/ui/ago";
import { ticketPath } from "@/lib/record-links";
import { formatTicketId } from "@/lib/tickets";

/**
 * Settings › AI Knowledge › From tickets (owner, 29 Nov 2026 — Kabir on tickets, phase 5; src/lib/tickets/guide.ts):
 * the guides agents sent for approval, and problems the team keeps solving that no guide covers yet — one click has
 * Kabir write one from the latest of them.
 */
export function AiKnowledgeFromTickets({ data }: { data: GuidesFromTickets }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [writing, setWriting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const { waiting, worth, mayWrite } = data;
  if (!waiting.length && !worth?.length) return null;

  const write = (key: string, ticketId: string) =>
    start(async () => {
      setError(null);
      setWriting(key);
      const r = await askKabirForGuide(ticketId);
      setWriting(null);
      if (!r.ok) return setError(r.error);
      setOpen(r.data.noteId);
      router.refresh();
    });

  return (
    <Card>
      <CardHeader className="text-sm font-medium text-text">From tickets</CardHeader>
      <CardContent className="space-y-5">
        {waiting.length > 0 && (
          <div>
            <h3 className="text-xs font-medium uppercase tracking-wide text-subtle">To check ({waiting.length})</h3>
            <ul className="mt-2 divide-y divide-line rounded-base border border-line">
              {waiting.map((g) => (
                <li key={g.id} className="px-3 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm">
                      <span className="font-mono text-xs text-text">{g.name}</span>
                      <span className="text-xs text-subtle">
                        {" "}
                        · {g.state === "waiting" ? `sent by ${g.by}` : "your draft"} · <Ago at={g.at} /> · from{" "}
                        <a href={ticketPath(g.seq)} className="hover:underline">
                          {formatTicketId(g.seq)}
                        </a>
                      </span>
                    </p>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(open === g.id ? null : g.id)}>
                      {open === g.id ? "Close" : "Check it"}
                    </Button>
                  </div>
                  {open === g.id && (
                    <div className="mt-2">
                      <GuideEditor key={g.id} note={g} maySave onDone={() => setOpen(null)} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {worth && worth.length > 0 && (
          <div>
            <h3 className="text-xs font-medium uppercase tracking-wide text-subtle">Worth writing</h3>
            <p className="mt-1 text-xs text-muted">Problems your team solved three times or more in the last six months that no file here covers yet — found by the words their titles share.</p>
            <ul className="mt-2 divide-y divide-line rounded-base border border-line">
              {worth.map((w) => {
                const key = w.words.join(" ");
                return (
                  <li key={key} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-text">
                        {w.words.join(", ")} <span className="text-xs font-normal text-subtle">· solved {w.count} times</span>
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted">
                        {w.tickets.map((t, i) => (
                          <span key={t.id}>
                            {i > 0 && " · "}
                            <a href={ticketPath(t.seq)} className="hover:underline" title={t.title}>
                              {formatTicketId(t.seq)}
                            </a>
                          </span>
                        ))}
                      </p>
                    </div>
                    {mayWrite && w.tickets[0] && (
                      <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => write(key, w.tickets[0]!.id)}>
                        <Sparkles className="mr-1 h-3.5 w-3.5" aria-hidden />
                        {writing === key ? "Writing…" : "Write a guide"}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {error && <p className="text-xs text-danger">{error}</p>}
      </CardContent>
    </Card>
  );
}
