"use client";

import { useState, useTransition } from "react";
import { MailCheck } from "lucide-react";
import { saveEmailFollowUpSettings, type EmailFollowUpSettingsView } from "@/actions/email-followups";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

/**
 * Settings › Deskzo AI: email follow-ups (owner, 27 Nov 2026 — src/lib/email-followups). Three switches, each off until an
 * admin turns it on: customers' emails waiting for a reply, bounces and contacts who have left (both reading the mailboxes
 * the "Follow-ups" reader may read, below), and follow-ups to emailed quotes. The last 30 days under each.
 */
export function EmailFollowUpsSettings({ settings }: { settings: EmailFollowUpSettingsView }) {
  const [view, setView] = useState(settings);
  const [unansweredOn, setUnansweredOn] = useState(settings.unansweredOn);
  const [nudge, setNudge] = useState(String(settings.nudgeAfterHours));
  const [escalate, setEscalate] = useState(String(settings.escalateAfterHours));
  const [bouncesOn, setBouncesOn] = useState(settings.bouncesOn);
  const [quotesOn, setQuotesOn] = useState(settings.quotesOn);
  const [first, setFirst] = useState(String(settings.quoteFirstDays));
  const [second, setSecond] = useState(String(settings.quoteSecondDays));
  const [expiry, setExpiry] = useState(String(settings.quoteExpiryDays));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      setError(null);
      setSaved(false);
      const result = await saveEmailFollowUpSettings({
        unansweredOn,
        nudgeAfterHours: Number(nudge),
        escalateAfterHours: Number(escalate),
        bouncesOn,
        quotesOn,
        quoteFirstDays: Number(first),
        quoteSecondDays: Number(second),
        quoteExpiryDays: Number(expiry),
      });
      if (!result.ok) return setError(result.error);
      setView(result.data);
      setSaved(true);
    });

  const readingNote = !view.readingOn
    ? "Mailbox reading is off for the workspace — switch it on under “Reading mailboxes” below, then tick “Follow-ups” for the mailboxes to watch."
    : view.readers === 0
      ? "No mailbox may be read for follow-ups yet — tick “Follow-ups” for the people to watch, under “Reading mailboxes” below."
      : `${view.readers} ${view.readers === 1 ? "mailbox is" : "mailboxes are"} read for follow-ups.`;

  const stats = (items: [string, number][]) => (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(([label, n]) => (
        <div key={label} className="rounded-base bg-surface-sunken px-2 py-2 text-center">
          <div className="text-base font-semibold tabular-nums text-text">{n}</div>
          <div className="text-[11px] text-muted">{label}</div>
        </div>
      ))}
    </div>
  );

  return (
    <Card>
      <CardHeader className="flex items-center gap-2 text-sm font-medium text-text">
        <MailCheck className="h-4 w-4 text-brand" aria-hidden="true" />
        Email follow-ups
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <p className="text-muted">
          Nothing slips: customer emails nobody has answered, addresses that stopped working, and quotes nobody followed up. No AI writes or sends anything here —
          reminders go to your people, and quote follow-ups wait for the salesperson to send.
        </p>

        <section className="space-y-2">
          <label className="flex items-center gap-2 font-medium text-text">
            <input type="checkbox" checked={unansweredOn} onChange={(e) => setUnansweredOn(e.target.checked)} />
            Remind people about customer emails waiting for their reply
          </label>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <span className="text-muted">Remind them after</span>
            <Input aria-label="Hours before the reminder" type="number" min={2} max={168} value={nudge} onChange={(e) => setNudge(e.target.value)} className="w-20" />
            <span className="text-muted">hours; tell their manager after</span>
            <Input aria-label="Hours before their manager is told" type="number" min={0} max={336} value={escalate} onChange={(e) => setEscalate(e.target.value)} className="w-20" />
            <span className="text-muted">hours (0 for never).</span>
          </div>
          <ul className="list-disc space-y-0.5 pl-11 text-xs text-subtle">
            <li>Only emails from customers and prospects addressed to the person — not vendors, colleagues, automated mail, or a plain &ldquo;thanks&rdquo;.</li>
            <li>A reply about it from any mailbox Deskzo reads, an email or document sent to them from Deskzo, or a call that got through counts as answered.</li>
            <li>Reminders come in working hours, once each. Their manager hears who wrote and when — never the subject. A week on, it&apos;s let go.</li>
          </ul>
          {view.unansweredOn &&
            stats([
              ["Waiting now", view.unanswered.waitingNow],
              ["Reminders (30 days)", view.unanswered.nudged],
              ["Answered after one", view.unanswered.answeredAfter],
              ["Managers told", view.unanswered.escalated],
            ])}
        </section>

        <section className="space-y-2">
          <label className="flex items-center gap-2 font-medium text-text">
            <input type="checkbox" checked={bouncesOn} onChange={(e) => setBouncesOn(e.target.checked)} />
            Catch bounced addresses and contacts who have left
          </label>
          <ul className="list-disc space-y-0.5 pl-11 text-xs text-subtle">
            <li>An email that comes back undelivered because the address doesn&apos;t exist marks that contact&apos;s address as not working — documents, reminders and campaigns leave it out until somebody fixes it. Delays, full mailboxes and spam refusals are left alone.</li>
            <li>An auto-reply saying somebody has left tells their account manager, with any other address it gives. Marking them as left stays yours to decide.</li>
          </ul>
          {view.bouncesOn &&
            stats([
              ["Addresses marked (30 days)", view.bounced],
              ["“Has left” replies", view.left],
            ])}
        </section>

        <p className={`rounded-base border px-3 py-2 text-xs ${view.readingOn && view.readers > 0 ? "border-line text-muted" : "border-warning/40 bg-warning-bg text-warning"}`}>
          Both of these read mailboxes. {readingNote}
        </p>

        <section className="space-y-2">
          <label className="flex items-center gap-2 font-medium text-text">
            <input type="checkbox" checked={quotesOn} onChange={(e) => setQuotesOn(e.target.checked)} />
            Draft follow-ups to quotes that were emailed
          </label>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <span className="text-muted">On day</span>
            <Input aria-label="Days for the first follow-up" type="number" min={0} max={30} value={first} onChange={(e) => setFirst(e.target.value)} className="w-16" />
            <span className="text-muted">and day</span>
            <Input aria-label="Days for the second follow-up" type="number" min={0} max={30} value={second} onChange={(e) => setSecond(e.target.value)} className="w-16" />
            <span className="text-muted">after it went, and</span>
            <Input aria-label="Days before it expires" type="number" min={0} max={14} value={expiry} onChange={(e) => setExpiry(e.target.value)} className="w-16" />
            <span className="text-muted">days before it expires (0 for none).</span>
          </div>
          <ul className="list-disc space-y-0.5 pl-11 text-xs text-subtle">
            <li>Each waits on the quote for its salesperson to change and send — as a reply in the quote&apos;s own email thread, to the people it went to.</li>
            <li>Not once the quote is accepted, rejected, cancelled or expired, or the customer has replied about it by email.</li>
          </ul>
          {view.quotesOn &&
            stats([
              ["Waiting now", view.quotes.waitingNow],
              ["Drafted (30 days)", view.quotes.drafted],
              ["Sent", view.quotes.sent],
              ["Not sent", view.quotes.setAside],
            ])}
        </section>

        <div className="flex items-center gap-3">
          <Button size="sm" onClick={save} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
          {saved && <span className="text-xs text-success">Saved.</span>}
          {error && <span className="text-xs text-danger">{error}</span>}
        </div>
      </CardContent>
    </Card>
  );
}
