"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Clock, Phone, PhoneMissed, PhoneOff, Plus, Volume2, VolumeX, X } from "lucide-react";
import { incomingCall, type IncomingCall } from "@/actions/call-popup";
import { useChatLive } from "@/components/chat/chat-live";
import { playRing } from "@/components/notifications/chime";
import { deskzoInBackground, showDesktopAlert } from "@/components/notifications/desktop-alerts";
import { Ago } from "@/components/ui/ago";
import { callOutcomeLabels } from "@/lib/calls";
import { cn } from "@/lib/utils";

/**
 * A customer's call ringing on the business line, as it rings (owner, 3 Dec 2026 — src/lib/telephony/live.ts): who it is —
 * their company, open lead, last call, a callback owed — with their record a click away, or "Make a lead" for a number
 * on nobody. In the corner, over whatever page is open; a desktop alert too while Deskzo is in the background.
 *
 * Made hard to miss (owner, 3 Dec 2026: "not recognizable … some sound and make it stand out"): a large card in the
 * brand's colour with rings spreading from the caller's icon, a ring sound every few seconds while it rings (the speaker
 * button mutes it, remembered in this browser), and the tab's title flashing. Missed: red, and it stays until closed.
 * Answered and over: it says so for a few seconds and goes.
 */

const GONE_AFTER_MS = 10_000;
const MAX_SHOWN = 2;
const RING_EVERY_MS = 3_000;
const MUTE_KEY = "deskzo.callRing";

function savedMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === "off";
  } catch {
    return false;
  }
}

function saveMuted(muted: boolean) {
  try {
    if (muted) window.localStorage.setItem(MUTE_KEY, "off");
    else window.localStorage.removeItem(MUTE_KEY);
  } catch {
    // Not kept past this page; the button still works.
  }
}

function nameOf(call: IncomingCall): string {
  return call.card?.contact.name || call.number || "Unknown number";
}

/** How long it has rung, m:ss, ticking. */
function RingingFor({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  return (
    <span className="tabular-nums">
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
    </span>
  );
}

export function IncomingCallPopup() {
  const live = useChatLive();
  const [calls, setCalls] = useState<IncomingCall[]>([]);
  // Read on first render: the pop-up renders nothing until a call arrives, so the server's render never shows it.
  const [muted, setMuted] = useState(() => typeof window !== "undefined" && savedMuted());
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
              title: `Incoming call — ${nameOf(call)}`,
              body: call.card ? call.card.company.name : "Not on any record",
              tag: `deskzo-call-${call.id}`,
              silent: false,
              onOpen: () => window.focus(),
            });
          }
          // Answered and over: goes by itself. Missed: stays until somebody closes it.
          if (call.state === "ENDED" && call.answered && !running.has(call.id)) {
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

  const ringing = calls.find((c) => c.state === "LIVE") ?? null;
  const ringingName = ringing ? nameOf(ringing) : null;

  // The ring, every few seconds while a call rings and the sound is on.
  useEffect(() => {
    if (!ringingName || muted) return;
    playRing();
    const t = setInterval(playRing, RING_EVERY_MS);
    return () => clearInterval(t);
  }, [ringingName, muted]);

  // The tab's title flashes while a call rings, so it shows from another tab too.
  useEffect(() => {
    if (!ringingName) return;
    const original = document.title;
    let flip = false;
    const t = setInterval(() => {
      flip = !flip;
      document.title = flip ? `Incoming call — ${ringingName}` : original;
    }, 1000);
    return () => {
      clearInterval(t);
      document.title = original;
    };
  }, [ringingName]);

  if (!calls.length) return null;
  const dismiss = (id: string) => setCalls((now) => now.filter((c) => c.id !== id));
  const toggleMuted = () =>
    setMuted((m) => {
      saveMuted(!m);
      return !m;
    });

  return (
    <div className="pointer-events-none fixed bottom-4 left-4 z-[200] flex w-[26rem] max-w-[calc(100vw-2rem)] flex-col gap-3" aria-live="assertive">
      {calls.map((call) => {
        const isRinging = call.state === "LIVE";
        const missed = !isRinging && !call.answered;
        const card = call.card;
        const digits = call.number.replace(/[^\d+]/g, "");
        const headTone = isRinging ? "bg-brand text-brand-contrast" : missed ? "bg-danger text-white" : "bg-surface-sunken text-text";
        const iconTone = isRinging ? "text-brand" : missed ? "text-danger" : "text-success";
        return (
          <div
            key={call.id}
            role="alertdialog"
            aria-label={isRinging ? `Incoming call from ${nameOf(call)}` : missed ? `Missed call from ${nameOf(call)}` : `Call with ${nameOf(call)} ended`}
            className={cn(
              "animate-scale-in pointer-events-auto overflow-hidden rounded-2xl bg-surface shadow-2xl",
              isRinging ? "ring-4 ring-brand/25" : missed ? "ring-4 ring-danger/20" : "border border-line",
            )}
          >
            <div className={cn("flex flex-col gap-3 px-4 pt-3.5 pb-4", headTone)}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
                  {isRinging && <span className="h-2 w-2 rounded-full bg-green-300" aria-hidden="true" />}
                  {isRinging ? (
                    <>
                      Incoming call · <RingingFor since={call.startedAt} />
                    </>
                  ) : missed ? (
                    <>
                      Missed call · <Ago at={call.startedAt} />
                    </>
                  ) : (
                    "Call ended"
                  )}
                </span>
                <div className="flex gap-1.5">
                  {isRinging && (
                    <button
                      type="button"
                      onClick={toggleMuted}
                      aria-label={muted ? "Turn the ring on" : "Mute the ring"}
                      aria-pressed={muted}
                      title={muted ? "Ring is off — turn it on" : "Mute the ring"}
                      className="grid h-8 w-8 place-items-center rounded-lg bg-white/20 hover:bg-white/30"
                    >
                      {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => dismiss(call.id)}
                    aria-label="Close"
                    className={cn("grid h-8 w-8 place-items-center rounded-lg", isRinging || missed ? "bg-white/20 hover:bg-white/30" : "hover:bg-surface")}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="relative h-14 w-14 flex-none">
                  {isRinging && (
                    <>
                      <span className="call-ripple absolute inset-0 rounded-full bg-white" aria-hidden="true" />
                      <span className="call-ripple call-ripple-late absolute inset-0 rounded-full bg-white" aria-hidden="true" />
                    </>
                  )}
                  <div className={cn("relative grid h-14 w-14 place-items-center rounded-full", isRinging || missed ? "bg-white" : "bg-success-bg", iconTone)}>
                    {isRinging ? (
                      <Phone className="call-rock h-6 w-6" aria-hidden="true" />
                    ) : missed ? (
                      <PhoneMissed className="h-6 w-6" aria-hidden="true" />
                    ) : (
                      <PhoneOff className="h-6 w-6" aria-hidden="true" />
                    )}
                  </div>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xl leading-tight font-bold">{card ? card.contact.name || "A contact" : call.number}</p>
                  {card ? (
                    <>
                      <p className="truncate text-sm opacity-90">{card.company.name}</p>
                      {call.number && <p className="text-sm font-medium tracking-wide">{call.number}</p>}
                    </>
                  ) : (
                    <p className="text-sm opacity-90">Not on any record you can see</p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 p-4">
              {card && (
                <dl className="grid grid-cols-2 gap-2.5 text-sm">
                  <div className="rounded-xl bg-surface-sunken px-3 py-2">
                    <dt className="text-xs text-subtle">Open lead</dt>
                    <dd className="truncate font-medium text-text">{card.leads[0]?.title ?? "None"}</dd>
                  </div>
                  <div className="rounded-xl bg-surface-sunken px-3 py-2">
                    <dt className="text-xs text-subtle">Last call</dt>
                    <dd className="font-medium text-text">
                      {card.last_call?.at ? (
                        <>
                          {callOutcomeLabels[card.last_call.outcome]} · <Ago at={card.last_call.at} />
                        </>
                      ) : (
                        "Never"
                      )}
                    </dd>
                  </div>
                </dl>
              )}
              {card?.callback_due && (
                <p className="flex items-center gap-2 rounded-xl bg-warning-bg px-3 py-2 text-sm font-medium text-warning">
                  <Clock className="h-4 w-4 flex-none" aria-hidden="true" /> A callback was owed <Ago at={card.callback_due} />
                </p>
              )}
              <div className="grid grid-cols-[2fr_1fr] gap-2.5">
                {card ? (
                  card.company.ref ? (
                    <Link
                      href={`/companies/${card.company.ref}`}
                      className={cn(
                        "inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-white hover:opacity-90",
                        missed ? "bg-danger" : "bg-brand",
                      )}
                    >
                      Open record <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  ) : (
                    <span />
                  )
                ) : (
                  <Link
                    href={`/leads/new?phone=${encodeURIComponent(digits)}`}
                    className={cn(
                      "inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-white hover:opacity-90",
                      missed ? "bg-danger" : "bg-brand",
                    )}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" /> Make a lead
                  </Link>
                )}
                <button type="button" onClick={() => dismiss(call.id)} className="h-11 rounded-xl border border-line text-sm font-medium text-text hover:bg-surface-sunken">
                  {isRinging ? "Later" : "Close"}
                </button>
              </div>
              {isRinging && (
                <p className="text-center text-xs text-subtle">
                  Ringing on your phone{muted ? " · ring muted here" : " · the ring stops when it's picked up"}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
