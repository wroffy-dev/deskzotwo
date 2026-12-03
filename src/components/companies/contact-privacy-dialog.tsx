"use client";

import { useEffect, useState, useTransition } from "react";
import type { MarketingTopic } from "@prisma/client";
import { getContactPrivacy, recordContactConsent, withdrawContactConsent } from "@/actions/privacy";
import type { ContactPrivacy } from "@/lib/privacy/consents";
import { TOPICS } from "@/lib/marketing/topics";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { ActionNotice } from "@/components/ui/action-notice";
import { useClock } from "@/components/time/clock-provider";

const STATUS_WORDS: Record<string, string> = { SUBSCRIBED: "Agreed", UNSUBSCRIBED: "Withdrawn", PENDING: "Not yet confirmed" };
const NOTICE_WORDS: Record<string, string> = { WAITING: "on its way", SENT: "sent", FAILED: "failed", SKIPPED: "passed over" };

/**
 * One contact's privacy record (owner, 28 Nov 2026 — the DPDP toolkit, src/lib/privacy): what they agreed to hear about,
 * how and on what evidence, what they withdrew, and the privacy notices owed and sent to them — with consent recorded, or
 * withdrawn, by hand as they asked.
 */
export function ContactPrivacyDialog({ contactId, name, open, onClose }: { contactId: string; name: string; open: boolean; onClose: () => void }) {
  const clock = useClock();
  const [data, setData] = useState<ContactPrivacy | null | "refused">(null);
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [mode, setMode] = useState<"view" | "record" | "withdraw">("view");
  const [topics, setTopics] = useState<MarketingTopic[]>([]);
  const [source, setSource] = useState<"VERBAL" | "CONTRACT" | "FORM">("VERBAL");
  const [text, setText] = useState("");

  const load = () => getContactPrivacy(contactId).then((d) => setData(d ?? "refused"));
  useEffect(() => {
    if (!open) return;
    let live = true;
    getContactPrivacy(contactId).then((d) => live && setData(d ?? "refused"));
    return () => {
      live = false;
    };
  }, [open, contactId]);

  const act = (work: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) =>
    start(async () => {
      setNotice(null);
      const r = await work();
      if (!r.ok) return setNotice({ tone: "error", message: r.error });
      setNotice({ tone: "success", message: done });
      setMode("view");
      setTopics([]);
      setText("");
      await load();
    });

  const toggle = (t: MarketingTopic) => setTopics((now) => (now.includes(t) ? now.filter((x) => x !== t) : [...now, t]));

  return (
    <Dialog open={open} onClose={onClose} title={`Privacy — ${name}`}>
      <div className="space-y-3 text-sm">
        {data === null && <p className="text-muted">Loading…</p>}
        {data === "refused" && <p className="text-danger">You can&apos;t see this contact&apos;s privacy record.</p>}
        {data && data !== "refused" && (
          <>
            {data.consents.length === 0 ? (
              <p className="text-muted">No consent on record. Marketing reaches them unless they stop it, or your workspace sends only to people who opted in.</p>
            ) : (
              <ul className="divide-y divide-line rounded-md border border-line">
                {data.consents.map((c) => (
                  <li key={c.id} className="px-3 py-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-text">{c.topicLabel}</span>
                      <span className={c.status === "SUBSCRIBED" ? "text-success" : c.status === "UNSUBSCRIBED" ? "text-danger" : "text-warning"}>
                        {STATUS_WORDS[c.status] ?? c.status}
                        {c.withdrawnAt ? ` ${clock.date(c.withdrawnAt)}` : ""}
                      </span>
                    </div>
                    <div className="text-xs text-muted">
                      {c.sourceLabel}, {clock.date(c.capturedAt)}
                      {c.capturedBy ? ` by ${c.capturedBy}` : ""}
                      {c.evidence ? ` — ${c.evidence}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {data.notices.length > 0 && (
              <p className="text-xs text-muted">
                Privacy notice:{" "}
                {data.notices
                  .map((n) => `version ${n.version} ${NOTICE_WORDS[n.status] ?? n.status}${n.sentAt ? ` ${clock.date(n.sentAt)}` : ""}${n.reason ? ` (${n.reason})` : ""}`)
                  .join("; ")}
              </p>
            )}

            {mode === "view" ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="button" size="sm" variant="secondary" onClick={() => setMode("record")}>
                  Record consent
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setMode("withdraw")}>
                  They want to stop
                </Button>
              </div>
            ) : (
              <div className="space-y-2 rounded-md border border-line bg-surface-sunken/60 px-3 py-2">
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {TOPICS.map((t) => (
                    <label key={t.key} className="flex items-center gap-1.5">
                      <input type="checkbox" checked={topics.includes(t.key)} onChange={() => toggle(t.key)} />
                      {t.label}
                    </label>
                  ))}
                </div>
                {mode === "record" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Label htmlFor="cp-source">How they agreed</Label>
                    <select id="cp-source" className="h-8 rounded-md border border-line bg-surface px-2" value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
                      <option value="VERBAL">They told us</option>
                      <option value="CONTRACT">In our contract</option>
                      <option value="FORM">A form they filled in</option>
                    </select>
                  </div>
                )}
                <Input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={mode === "record" ? "What you can point to — asked on our call of 12 Nov to get offers" : "Why, in their words — asked by phone on 28 Nov"}
                  aria-label={mode === "record" ? "Evidence" : "Why"}
                />
                <div className="flex flex-wrap gap-2">
                  {mode === "record" ? (
                    <Button type="button" size="sm" disabled={pending} onClick={() => act(() => recordContactConsent(contactId, { topics, source, evidence: text }), "Consent recorded.")}>
                      Record it
                    </Button>
                  ) : (
                    <>
                      <Button type="button" size="sm" disabled={pending || topics.length === 0} onClick={() => act(() => withdrawContactConsent(contactId, { topics, why: text }), "Withdrawn for what was ticked.")}>
                        Withdraw what&apos;s ticked
                      </Button>
                      <Button type="button" size="sm" variant="danger" disabled={pending} onClick={() => act(() => withdrawContactConsent(contactId, { topics: "ALL", why: text }), "Withdrawn from everything — their address is held back too.")}>
                        From everything
                      </Button>
                    </>
                  )}
                  <Button type="button" size="sm" variant="ghost" onClick={() => setMode("view")}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
        {notice && <ActionNotice tone={notice.tone}>{notice.message}</ActionNotice>}
      </div>
    </Dialog>
  );
}
