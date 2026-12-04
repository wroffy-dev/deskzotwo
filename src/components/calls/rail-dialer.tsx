"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Delete, Phone, PhoneIncoming, PhoneMissed, Plus, UserRound } from "lucide-react";
import { dialerCard, dialerLookup, dialerQueue, type DialerCallback, type DialerLookup, type DialerQueue } from "@/actions/dialer";
import { completeFollowUp } from "@/actions/call";
import { CallDialog } from "@/components/calls/call-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Ago } from "@/components/ui/ago";
import { callOutcomeLabels } from "@/lib/calls";
import { cn } from "@/lib/utils";

/**
 * The dialer on the right-hand rail (owner, 3 Dec 2026 — "phone dialer on workspace itself"; src/actions/dialer.ts): type a
 * number or a name, see who it is before calling, and work through the callbacks owed today — "Call next" after each one
 * logged. The call is the Call button's own dialog (CallDialog): through the business line, by ringing the person's phone
 * with the Deskzo app, or dialled by hand and timed — so the dialer places nothing the Call button couldn't. It stays open
 * beside whatever page is open, as every rail tool does.
 */

type Card = NonNullable<Extract<DialerLookup, { kind: "number" }>["card"]>;
type Calling = {
  companyId: string;
  companyName: string;
  contact?: { id: string; name: string; phone: string | null };
  leadId?: string;
  /** A callback being made: marked done once this call is logged. */
  callbackId?: string;
};

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "+", "0", "#"];

export function RailDialer() {
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<DialerLookup>({ kind: "none" });
  const [card, setCard] = useState<Card | null>(null);
  const [queue, setQueue] = useState<DialerQueue | null>(null);
  const [calling, setCalling] = useState<Calling | null>(null);
  const [next, setNext] = useState<DialerCallback | null>(null);
  const [looking, startLooking] = useTransition();
  const [pending, start] = useTransition();
  const asked = useRef(0);

  const refresh = useCallback(() => {
    void dialerQueue().then(setQueue, () => {});
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  // Who it is, a moment after typing stops.
  useEffect(() => {
    const text = typed.trim();
    if (text.length < 2) return;
    const ticket = ++asked.current;
    const timer = setTimeout(() => {
      startLooking(async () => {
        const answer = await dialerLookup(text).catch(() => ({ kind: "none" }) as DialerLookup);
        if (ticket === asked.current) setFound(answer);
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [typed]);

  // Under two characters there is nothing to look up: what was found before is not shown.
  const result: DialerLookup = typed.trim().length >= 2 ? found : { kind: "none" };
  const shownCard = card ?? (result.kind === "number" ? result.card : null);

  const callCard = (c: Card) =>
    setCalling({ companyId: c.company.id, companyName: c.company.name, contact: { id: c.contact.id, name: c.contact.name, phone: c.phone }, leadId: c.leads[0]?.id });

  const callBack = (cb: DialerCallback) =>
    setCalling({
      companyId: cb.company.id,
      companyName: cb.company.name,
      contact: cb.contact ?? undefined,
      leadId: cb.leadId ?? undefined,
      callbackId: cb.id,
    });

  function onLogged() {
    const done = calling;
    if (done?.callbackId) {
      void completeFollowUp(done.callbackId).finally(refresh);
      // The next one owed, offered at once.
      const rest = (queue?.callbacks ?? []).filter((c) => c.id !== done.callbackId);
      setNext(rest[0] ?? null);
    } else refresh();
  }

  function markDone(id: string) {
    start(async () => {
      await completeFollowUp(id).catch(() => null);
      refresh();
    });
  }

  const unknownNumber = result.kind === "number" && !result.card && !result.capped && !card;
  const digits = typed.replace(/[^\d+]/g, "");

  return (
    <div className="space-y-4 text-sm">
      {/* Who: a number or a name. */}
      <div className="space-y-2">
        <Input
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setCard(null);
          }}
          placeholder="Number, or a name or company"
          aria-label="Number, name or company to call"
          inputMode="text"
        />
        <div className="grid grid-cols-3 gap-1.5">
          {KEYS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setTyped((t) => t + k);
                setCard(null);
              }}
              className="h-9 rounded-base border border-line text-base text-text hover:bg-surface-sunken"
            >
              {k}
            </button>
          ))}
        </div>
        {typed && (
          <button type="button" onClick={() => setTyped((t) => t.slice(0, -1))} className="inline-flex items-center gap-1 text-xs text-muted hover:text-text">
            <Delete className="h-3.5 w-3.5" aria-hidden="true" /> Delete a digit
          </button>
        )}
      </div>

      {looking && <p className="text-xs text-subtle">Looking…</p>}

      {/* Who it is. */}
      {shownCard && (
        <div className="space-y-2 rounded-lg border border-line p-3">
          <div>
            <p className="font-medium text-text">{shownCard.contact.name || "A contact"}</p>
            <p className="text-xs text-muted">
              {shownCard.company.name}
              {shownCard.phone ? ` · ${shownCard.phone}` : ""}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-1.5 text-xs">
            <div className="rounded-base bg-surface-sunken px-2 py-1.5">
              <dt className="text-subtle">Open leads</dt>
              <dd className="truncate text-text">{shownCard.leads.length ? shownCard.leads[0]!.title : "None"}</dd>
            </div>
            <div className="rounded-base bg-surface-sunken px-2 py-1.5">
              <dt className="text-subtle">Last call</dt>
              <dd className="text-text">{shownCard.last_call?.at ? <>{callOutcomeLabels[shownCard.last_call.outcome]} · <Ago at={shownCard.last_call.at} /></> : "Never"}</dd>
            </div>
          </dl>
          {shownCard.callback_due && (
            <p className="text-xs text-warning">
              Callback owed <Ago at={shownCard.callback_due} />
            </p>
          )}
          <Button type="button" className="w-full" onClick={() => callCard(shownCard)}>
            <Phone className="h-4 w-4" /> Call
          </Button>
        </div>
      )}

      {result.kind === "number" && result.capped && <p className="text-xs text-warning">Too many numbers looked up today that matched nobody — try again tomorrow, or open the record and call from there.</p>}

      {unknownNumber && result.kind === "number" && (
        <div className="space-y-2 rounded-lg border border-dashed border-line-strong p-3">
          <p className="text-xs text-muted">{result.number} isn&apos;t on any record you can see.</p>
          <div className="flex flex-wrap gap-1.5">
            <a href={`tel:${digits}`} className="inline-flex h-8 items-center gap-1.5 rounded-base border border-line px-2.5 text-xs text-text hover:bg-surface-sunken">
              <Phone className="h-3.5 w-3.5" aria-hidden="true" /> Call from this device
            </a>
            <Link href={`/leads/new?phone=${encodeURIComponent(digits)}`} className="inline-flex h-8 items-center gap-1.5 rounded-base border border-line px-2.5 text-xs text-text hover:bg-surface-sunken">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Make a lead
            </Link>
          </div>
        </div>
      )}

      {!card && result.kind === "names" && (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {result.hits.length === 0 && <li className="px-3 py-2 text-xs text-subtle">Nobody by that name you can see.</li>}
          {result.hits.map((h) => (
            <li key={h.contact.id}>
              <button
                type="button"
                className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-surface-sunken"
                onClick={() => startLooking(async () => setCard(await dialerCard(h.contact.id).catch(() => null)))}
              >
                <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate text-text">{h.contact.name}</span>
                  <span className="block truncate text-xs text-muted">
                    {h.company.name}
                    {h.contact.phone ? ` · ${h.contact.phone}` : " · no number"}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* The next one owed, right after a callback is logged. */}
      {next && !calling && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-brand/30 bg-brand-subtle/40 px-3 py-2">
          <span className="min-w-0 text-xs">
            <span className="text-subtle">Next · </span>
            <span className="text-text">{next.contact?.name || next.company.name}</span>
          </span>
          <span className="flex shrink-0 gap-1">
            <Button type="button" size="sm" onClick={() => {
                callBack(next);
                setNext(null);
              }}>
              Call next
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setNext(null)}>
              Not now
            </Button>
          </span>
        </div>
      )}

      {/* Callbacks owed today. */}
      <section>
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium uppercase tracking-wide text-subtle">Callbacks today</h3>
          {queue && queue.callbacks.length > 0 && (
            <Button type="button" size="sm" variant="secondary" onClick={() => callBack(queue.callbacks[0]!)}>
              Call next
            </Button>
          )}
        </div>
        {!queue ? (
          <p className="mt-2 text-xs text-subtle">Loading…</p>
        ) : queue.callbacks.length === 0 ? (
          <p className="mt-2 text-xs text-subtle">None owed today.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {queue.callbacks.map((cb) => (
              <li key={cb.id} className="rounded-base border border-line px-2.5 py-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate text-text">{cb.contact?.name || cb.number || cb.company.name}</span>
                    <span className="block truncate text-xs text-muted">{cb.company.name}</span>
                  </span>
                  <span className={cn("shrink-0 text-xs", cb.overdue ? "text-danger" : "text-subtle")}>
                    <Ago at={cb.dueAt} />
                  </span>
                </div>
                {cb.missed && (
                  <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-warning">
                    <PhoneMissed className="h-3 w-3" aria-hidden="true" /> They called — missed
                  </p>
                )}
                {cb.notes && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{cb.notes}</p>}
                <div className="mt-1.5 flex gap-1">
                  <Button type="button" size="sm" onClick={() => callBack(cb)}>
                    <Phone className="h-3.5 w-3.5" /> Call
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => markDone(cb.id)}>
                    Done
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Calling activities waiting for this person: worked on their own page. */}
      {queue && queue.activities.length > 0 && (
        <section>
          <h3 className="text-xs font-medium uppercase tracking-wide text-subtle">Calling activities</h3>
          <ul className="mt-2 space-y-1">
            {queue.activities.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-text">{a.name}</span>
                <Link href={`/smart-lists/${a.id}/call`} className="shrink-0 text-xs text-brand hover:underline">
                  {a.waiting} to call
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Calls in nobody took. */}
      {queue && queue.missed.length > 0 && (
        <section>
          <h3 className="text-xs font-medium uppercase tracking-wide text-subtle">Missed</h3>
          <ul className="mt-2 space-y-1.5">
            {queue.missed.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="flex items-center gap-1 truncate text-text">
                    <PhoneIncoming className="h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />
                    {m.who || m.number}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {m.company.name} · <Ago at={m.at} />
                  </span>
                </span>
                <Button type="button" size="sm" variant="secondary" onClick={() => setCalling({ companyId: m.company.id, companyName: m.company.name })}>
                  Call back
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {calling && (
        <CallDialog
          companyId={calling.companyId}
          companyName={calling.companyName}
          leadId={calling.leadId}
          presetContact={calling.contact}
          onLogged={onLogged}
          onClose={() => {
            setCalling(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
