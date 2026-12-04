"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PhoneIncoming, PhoneMissed, Plus, X } from "lucide-react";
import { incomingCall, type IncomingCall } from "@/actions/call-popup";
import { useChatLive } from "@/components/chat/chat-live";
import { deskzoInBackground, showDesktopAlert } from "@/components/notifications/desktop-alerts";
import { Ago } from "@/components/ui/ago";
import { callOutcomeLabels } from "@/lib/calls";
import { cn } from "@/lib/utils";

/**
 * A customer's call ringing on the business line, as it rings (owner, 3 Dec 2026 — src/lib/telephony/live.ts): who it is —
 * their company, open lead, last call, a callback owed — with their record a click away, or "Make a lead" for a number
 * on nobody. In the corner, over whatever page is open; a desktop alert too while Deskzo is in the background. Over: it
 * says so for a few seconds and goes.
 */

const GONE_AFTER_MS = 10_000;
const MAX_SHOWN = 2;

export function IncomingCallPopup() {
  const live = useChatLive();
  const [calls, setCalls] = useState<IncomingCall[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    if (!live) return;
    const running = timers.current;
    const unsubscribe = live.subscribe((event) => {
      if (event.type !== "call") return;
      void incomingCall(event.callId).then(
        (call) => {
          if (!call) return;
          setCalls((now) => [call, ...now.filter((c) => c.id !== call.id)].slice(0, MAX_SHOWN));
          if (call.state === "LIVE" && deskzoInBackground()) {
            showDesktopAlert({
              title: `Incoming call — ${call.card?.contact.name || call.number}`,
              body: call.card ? call.card.company.name : "Not on any record",
              tag: `deskzo-call-${call.id}`,
              silent: false,
              onOpen: () => window.focus(),
            });
          }
          if (call.state === "ENDED" && !running.has(call.id)) {
            running.set(
              call.id,
              setTimeout(() => {
                running.delete(call.id);
                setCalls((now) => now.filter((c) => c.id !== call.id));
              }, GONE_AFTER_MS),
            );
          }
        },
        () => {},
      );
    });
    return () => {
      unsubscribe();
      for (const t of running.values()) clearTimeout(t);
      running.clear();
    };
  }, [live]);

  if (!calls.length) return null;
  const dismiss = (id: string) => setCalls((now) => now.filter((c) => c.id !== id));

  return (
    <div className="pointer-events-none fixed bottom-4 left-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="assertive">
      {calls.map((call) => {
        const ringing = call.state === "LIVE";
        const missed = !ringing && !call.answered;
        const card = call.card;
        const digits = call.number.replace(/[^\d+]/g, "");
        return (
          <div key={call.id} role="alert" className="pointer-events-auto rounded-xl border border-line bg-surface p-3 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", ringing ? "text-success" : missed ? "text-danger" : "text-muted")}>
                {missed ? <PhoneMissed className="h-3.5 w-3.5" aria-hidden="true" /> : <PhoneIncoming className={cn("h-3.5 w-3.5", ringing && "animate-pulse")} aria-hidden="true" />}
                {ringing ? "Incoming call" : missed ? "Missed call" : "Call ended"}
                <span className="font-normal text-subtle">
                  · <Ago at={call.startedAt} />
                </span>
              </span>
              <button type="button" onClick={() => dismiss(call.id)} aria-label="Close" className="rounded-base p-1 text-subtle hover:bg-surface-sunken hover:text-text">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {card ? (
              <>
                <p className="mt-1.5 font-medium text-text">{card.contact.name || "A contact"}</p>
                <p className="text-xs text-muted">
                  {card.company.name}
                  {call.number ? ` · ${call.number}` : ""}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
                  <div className="rounded-base bg-surface-sunken px-2 py-1.5">
                    <dt className="text-subtle">Open lead</dt>
                    <dd className="truncate text-text">{card.leads[0]?.title ?? "None"}</dd>
                  </div>
                  <div className="rounded-base bg-surface-sunken px-2 py-1.5">
                    <dt className="text-subtle">Last call</dt>
                    <dd className="text-text">{card.last_call?.at ? <>{callOutcomeLabels[card.last_call.outcome]} · <Ago at={card.last_call.at} /></> : "Never"}</dd>
                  </div>
                </dl>
                {card.callback_due && (
                  <p className="mt-1.5 text-xs text-warning">
                    A callback was owed <Ago at={card.callback_due} />
                  </p>
                )}
                {card.company.ref && (
                  <Link href={`/companies/${card.company.ref}`} className="mt-2 inline-flex h-8 w-full items-center justify-center rounded-base bg-brand text-sm font-medium text-white hover:opacity-90">
                    Open record
                  </Link>
                )}
              </>
            ) : (
              <>
                <p className="mt-1.5 font-medium text-text">{call.number}</p>
                <p className="text-xs text-muted">Not on any record you can see.</p>
                <Link href={`/leads/new?phone=${encodeURIComponent(digits)}`} className="mt-2 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-base border border-line text-sm text-text hover:bg-surface-sunken">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Make a lead
                </Link>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
