"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Send, SkipForward, OctagonX } from "lucide-react";
import { sendQuoteFollowUpNow, skipQuoteFollowUpNow, stopQuoteFollowUpsNow } from "@/actions/email-followups";
import type { QuoteFollowUpCard as QuoteFollowUpCardData } from "@/lib/email-followups/quotes";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";

type Result = { ok: true; data?: unknown } | { ok: false; error: string };

/**
 * A quote's follow-ups (owner, 27 Nov 2026 — email follow-ups, src/lib/email-followups/quotes.ts): the one drafted and
 * waiting — its salesperson changes anything, unticks people, and sends it as a reply in the quote's thread, or sets it
 * aside — what went before, and what comes next. Anybody who may change the quote can stop them.
 */
export function QuoteFollowUpCard({ data }: { data: QuoteFollowUpCardData }) {
  const router = useRouter();
  const open = data.open;
  const [subject, setSubject] = useState(open?.subject ?? "");
  const [body, setBody] = useState(open?.body ?? "");
  const [ticked, setTicked] = useState<Set<string>>(new Set(open?.recipients.filter((r) => r.ticked).map((r) => r.id) ?? []));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();

  const act = (key: string, fn: () => Promise<Result>, done: string) =>
    start(async () => {
      setBusy(key);
      setError(null);
      setNotice(null);
      const r = await fn();
      setBusy(null);
      if (!r.ok) return setError(r.error);
      setNotice(done);
      router.refresh();
    });

  const toggle = (id: string) =>
    setTicked((was) => {
      const next = new Set(was);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Card id="follow-up" className="mt-4 scroll-mt-20">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-text">
          <CalendarClock className="h-4 w-4 text-brand" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-text">Follow-ups</h2>
          {open && <Badge tone="brand">{open.label} — waiting</Badge>}
          {!open && data.stopped && <Badge>Stopped</Badge>}
        </div>
        {data.mayManage && !data.stopped && (open || data.on) && (
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => act("stop", () => stopQuoteFollowUpsNow(data.documentId), "Stopped — no more follow-ups for this quote.")}>
            <OctagonX className="mr-1.5 h-3.5 w-3.5" />
            {busy === "stop" ? "Stopping…" : "Stop follow-ups"}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {open &&
          (data.isOwner ? (
            <div className="space-y-2 rounded-base border border-brand/30 bg-brand-subtle/40 p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-subtle">Check it, change anything, then send — it goes from you, as a reply to the quote&apos;s email</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {open.recipients.map((r) => (
                  <label key={r.id} className={`flex items-center gap-1.5 text-xs ${r.canReceive ? "text-text" : "text-subtle line-through"}`}>
                    <input type="checkbox" checked={ticked.has(r.id)} disabled={!r.canReceive} onChange={() => toggle(r.id)} />
                    {r.name}
                    {r.email && <span className="text-subtle">&lt;{r.email}&gt;</span>}
                  </label>
                ))}
              </div>
              <Input aria-label="Subject" value={subject} onChange={(ev) => setSubject(ev.target.value)} />
              <Textarea aria-label="Email" rows={Math.min(14, body.split("\n").length + 2)} value={body} onChange={(ev) => setBody(ev.target.value)} className="text-sm" />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={busy !== null || ticked.size === 0}
                  onClick={() => act("send", () => sendQuoteFollowUpNow({ id: open.id, subject, body, contactIds: [...ticked] }), "Sent — it's on the quote's email log.")}
                >
                  <Send className="mr-1.5 h-3.5 w-3.5" />
                  {busy === "send" ? "Sending…" : "Send"}
                </Button>
                <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => act("skip", () => skipQuoteFollowUpNow(open.id), "Set aside — the next one is still drafted when its day comes.")}>
                  <SkipForward className="mr-1.5 h-3.5 w-3.5" />
                  Don&apos;t send
                </Button>
              </div>
              {open.error && <p className="text-xs text-danger">Last try: {open.error}</p>}
            </div>
          ) : (
            <div className="space-y-1 rounded-base border border-line bg-surface-sunken p-3 text-xs">
              <p className="text-text">
                The {open.label.toLowerCase()} is drafted and waits for {data.ownerName ?? "the quote's salesperson"} to send.
              </p>
              <p className="text-muted">
                <span className="text-subtle">Subject:</span> {open.subject}
              </p>
              {data.mayManage && (
                <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => act("skip", () => skipQuoteFollowUpNow(open.id), "Set aside.")}>
                  Don&apos;t send this one
                </Button>
              )}
            </div>
          ))}
        {data.history.length > 0 && (
          <ul className="divide-y divide-line rounded-base border border-line">
            {data.history.map((h) => (
              <li key={h.id} className="px-3 py-2 text-xs">
                <span className="font-medium text-text">{h.label}</span> — <span className={h.status === "SENT" ? "text-success" : "text-muted"}>{h.statusLabel}</span>{" "}
                <span className="text-subtle">{h.at}</span>
                {h.note && <span className="block text-muted">{h.note}</span>}
              </li>
            ))}
          </ul>
        )}
        {data.note && <p className="text-xs text-muted">{data.note}</p>}
        {notice && <p className="text-xs text-success">{notice}</p>}
        {error && <p className="text-xs text-danger">{error}</p>}
      </CardContent>
    </Card>
  );
}
