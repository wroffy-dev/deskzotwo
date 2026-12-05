"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { BedDouble, CalendarCheck, ChevronLeft, ChevronRight, Clock, Minus, Plus, Users } from "lucide-react";
import { makeReservation, reservationTimes } from "@/actions/reservations-public";
import type { PublicReservationPage, Reserved } from "@/lib/reservations/server";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Shell } from "@/components/booking/booking-widget";

/**
 * The public side of a reservation page (src/lib/reservations), at /reserve/<slug>: how many are coming, then a day and
 * a time free for that many (or, for rooms, a check-in day and how many nights), then who they are — and the
 * confirmation, with the guest's own link to change or cancel it. When nothing is free and the page keeps a waitlist, the
 * guest can ask to be told if a table comes free.
 *
 * Times are the business's: a table is booked where the restaurant is, so they are shown on its clock (`page.zone`).
 * A field no person sees, and how long the page was open, are sent so a robot is thanked and dropped
 * (src/actions/reservations-public.ts). In a website's frame (`embedded`, session D's booking block) it tells the page
 * its height (as booking pages do) and, once made, `{ type: "deskzo-reservation-done", ref, status }`.
 */

const PER_ROW = 5;

export function ReserveWidget({ initial, embedded = false, prefill }: { initial: PublicReservationPage; embedded?: boolean; prefill?: { day?: string } }) {
  const opened = useRef<number | null>(null);
  const [page, setPage] = useState(initial);
  const [loading, load] = useTransition();
  const [isPending, startTransition] = useTransition();
  const [day, setDay] = useState<string | null>(prefill?.day ?? null);
  const [slot, setSlot] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [step, setStep] = useState<"when" | "who">("when");
  const [form, setForm] = useState({ name: "", phone: "", email: "", notes: "", whatsapp: false, marketing: false, website: "" });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Reserved | null>(null);

  useEffect(() => {
    opened.current = Date.now();
  }, []);

  const nightsMode = page.mode === "NIGHTS";
  const zone = page.zone;
  const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...o, timeZone: zone });
  const time = (iso: string) => fmt({ hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const dayWords = (key: string) => new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`));
  const dayParts = (key: string) => {
    const at = new Date(`${key}T00:00:00Z`);
    const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...o, timeZone: "UTC" }).format(at);
    return { weekday: f({ weekday: "short" }), date: f({ day: "numeric" }), month: f({ month: "short" }) };
  };

  const days = waiting ? page.waitDays : page.days;
  const dayKeys = nightsMode ? page.checkInDays : days.map((d) => d.day);
  const current = (day && dayKeys.includes(day) ? day : null) ?? dayKeys[0] ?? null;
  const slots = useMemo(() => (nightsMode ? [] : (days.find((d) => d.day === current)?.slots ?? [])), [days, current, nightsMode]);
  const [from, setFrom] = useState(() => {
    const i = prefill?.day ? dayKeys.indexOf(prefill.day) : -1;
    return i > 0 ? Math.floor(i / PER_ROW) * PER_ROW : 0;
  });
  const shown = dayKeys.slice(from, from + PER_ROW);

  /** Asks again for the times free for this many people (and nights). */
  function refetch(party: number, nights: number) {
    setSlot(null);
    setError(null);
    load(async () => {
      const next = await reservationTimes(page.slug, party, nights);
      if (next) setPage(next);
    });
  }

  function reserve() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await makeReservation(page.slug, {
          ...(nightsMode ? { day: current ?? undefined, nights: page.nights } : { start: slot ?? undefined }),
          party: page.party,
          name: form.name,
          phone: form.phone,
          email: form.email,
          notes: form.notes,
          whatsapp: form.whatsapp,
          marketing: form.marketing,
          waitlist: waiting,
          website: form.website,
          elapsedMs: opened.current === null ? undefined : Date.now() - opened.current,
        });
        if (!result.ok) return void setError(result.error);
        setDone(result.data);
        if (embedded) {
          try {
            window.parent.postMessage({ type: "deskzo-reservation-done", ref: result.data.ref, status: result.data.status }, "*");
          } catch {
            /* not in a frame after all */
          }
        }
      } catch {
        setError("That didn't go through — try again.");
      }
    });
  }

  if (done) {
    return (
      <Shell embedded={embedded}>
        <Confirmation done={done} page={page} />
      </Shell>
    );
  }

  const chosen = nightsMode ? (current ? `${dayWords(current)} · ${page.nights} night${page.nights === 1 ? "" : "s"}` : null) : slot ? `${current ? dayWords(current) : ""} · ${time(slot)}` : null;
  const nothingFree = nightsMode ? page.checkInDays.length === 0 : page.days.length === 0;

  return (
    <Shell embedded={embedded}>
      <header className="space-y-1.5">
        {page.ourName && <p className="text-sm font-medium text-muted">{page.ourName}</p>}
        <h1 className="text-xl font-semibold tracking-tight text-text sm:text-2xl">{step === "who" ? "Your details" : page.title}</h1>
        {step === "when" && page.description && <p className="line-clamp-3 whitespace-pre-line text-sm text-muted">{page.description}</p>}
        {!nightsMode && (
          <p className="inline-flex items-center gap-1.5 text-sm text-muted">
            <Clock className="h-4 w-4" aria-hidden="true" />
            We keep the {page.what} for {page.durationMinutes >= 60 ? `${+(page.durationMinutes / 60).toFixed(1)} hour${page.durationMinutes === 60 ? "" : "s"}` : `${page.durationMinutes} min`}
          </p>
        )}
      </header>

      {step === "when" ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Counter
              label="Guests"
              icon={<Users className="h-4 w-4" aria-hidden="true" />}
              value={page.party}
              min={1}
              max={page.maxPartySize}
              disabled={loading}
              onChange={(v) => refetch(v, page.nights)}
            />
            {nightsMode && (
              <Counter
                label="Nights"
                icon={<BedDouble className="h-4 w-4" aria-hidden="true" />}
                value={page.nights}
                min={1}
                max={page.maxNights}
                disabled={loading}
                onChange={(v) => refetch(page.party, v)}
              />
            )}
          </div>
          <p className="text-xs text-muted">More than {page.maxPartySize}? Call us and we&apos;ll set it up.</p>

          {waiting && (
            <p className="rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">
              Waitlist: pick the time you&apos;d like. We&apos;ll call or message you if a {page.what} comes free.{" "}
              <button type="button" className="font-medium underline" onClick={() => setWaiting(false)}>
                Back to free times
              </button>
            </p>
          )}

          {dayKeys.length === 0 ? (
            <div className="space-y-3 rounded-md bg-surface-sunken px-3 py-4 text-sm text-muted">
              <p>{loading ? "Looking…" : nightsMode ? `No ${page.what}s are free for ${page.nights} night${page.nights === 1 ? "" : "s"} just now.` : `Nothing is free for ${page.party} just now.`}</p>
              {!loading && !nightsMode && page.waitlist && !waiting && page.waitDays.length > 0 && (
                <Button type="button" variant="secondary" size="sm" onClick={() => setWaiting(true)}>
                  Join the waitlist
                </Button>
              )}
            </div>
          ) : (
            <div className={`space-y-3.5 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
              <h2 className="text-base font-semibold text-text">{nightsMode ? "Check in on" : "Pick a day"}</h2>
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Earlier days" disabled={from === 0} onClick={() => setFrom(Math.max(0, from - PER_ROW))} className="rounded-full p-1.5 text-muted hover:bg-surface-sunken disabled:opacity-30">
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <div className="grid flex-1 grid-cols-5 gap-2">
                  {shown.map((d) => {
                    const on = d === current;
                    const p = dayParts(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                          setDay(d);
                          setSlot(null);
                        }}
                        className={`flex flex-col items-center rounded-lg border px-1 py-1.5 text-center ${on ? "border-brand bg-brand text-white" : "border-line bg-surface text-text hover:border-brand"}`}
                      >
                        <span className={`text-xs ${on ? "text-white/80" : "text-muted"}`}>{p.weekday}</span>
                        <span className="text-base font-semibold leading-tight">{p.date}</span>
                        <span className={`text-xs ${on ? "text-white/80" : "text-muted"}`}>{p.month}</span>
                      </button>
                    );
                  })}
                </div>
                <button type="button" aria-label="Later days" disabled={from + PER_ROW >= dayKeys.length} onClick={() => setFrom(from + PER_ROW)} className="rounded-full p-1.5 text-muted hover:bg-surface-sunken disabled:opacity-30">
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>

              {nightsMode ? (
                current && (
                  <p className="text-sm text-muted">
                    Check in {dayWords(current)} from {page.checkInTime}; check out at {page.checkOutTime} after {page.nights} night{page.nights === 1 ? "" : "s"}.
                  </p>
                )
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {slots.map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={s === slot}
                      onClick={() => setSlot(s)}
                      className={`rounded-lg border px-2 py-2 text-sm tabular-nums ${s === slot ? "border-brand bg-brand-subtle font-medium text-brand" : "border-line bg-surface text-text hover:border-brand hover:text-brand"}`}
                    >
                      {time(s)}
                    </button>
                  ))}
                </div>
              )}

              {!nightsMode && page.waitlist && !waiting && !nothingFree && page.waitDays.length > 0 && (
                <p className="text-xs text-muted">
                  The time you want isn&apos;t here?{" "}
                  <button type="button" className="font-medium text-brand hover:underline" onClick={() => setWaiting(true)}>
                    Join the waitlist
                  </button>
                </p>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <Button type="button" disabled={loading || (nightsMode ? !current : !slot)} onClick={() => setStep("who")}>
              Continue
              <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            reserve();
          }}
        >
          <div className="flex items-center justify-between gap-3 rounded-lg bg-brand-subtle px-4 py-3">
            <div>
              <p className="text-sm font-medium text-brand">
                {waiting ? "Waitlist · " : ""}
                {page.party} {page.party === 1 ? "guest" : "guests"}
              </p>
              <p className="text-sm text-text">{chosen}</p>
            </div>
            <button type="button" onClick={() => setStep("when")} className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Change
            </button>
          </div>
          {error && (
            <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="reserve-name">Your name *</Label>
              <Input id="reserve-name" required maxLength={120} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reserve-phone">Mobile number *</Label>
              <PhoneInput id="reserve-phone" required value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="reserve-email">Email</Label>
              <Input id="reserve-email" type="email" maxLength={254} autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reserve-notes">Anything we should know? (an occasion, a high chair, allergies)</Label>
            <Textarea id="reserve-notes" rows={2} maxLength={500} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <fieldset className="space-y-2 text-sm text-text">
            <legend className="sr-only">Messages</legend>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.checked })} />
              <span>Send the confirmation and a reminder on WhatsApp</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={form.marketing} onChange={(e) => setForm({ ...form, marketing: e.target.checked })} />
              <span>Send me offers and news now and then</span>
            </label>
          </fieldset>
          {page.depositPerPerson && !waiting && (
            <p className="rounded-md bg-surface-sunken px-3 py-2 text-sm text-muted">
              A deposit of ₹{(page.depositPerPerson * page.party).toLocaleString("en-IN")} (₹{page.depositPerPerson.toLocaleString("en-IN")} a guest) holds the booking. You&apos;ll pay it on the next page.
            </p>
          )}
          {page.policy && <p className="whitespace-pre-line text-xs text-muted">{page.policy}</p>}
          {/* Left empty by people, who never see it. */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label htmlFor="reserve-website">Website</label>
            <input id="reserve-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={isPending || !form.name.trim() || !form.phone.trim()}>
              {isPending ? "Reserving…" : waiting ? "Join the waitlist" : "Reserve"}
            </Button>
          </div>
        </form>
      )}
    </Shell>
  );
}

function Counter({ label, icon, value, min, max, disabled, onChange }: { label: string; icon: React.ReactNode; value: number; min: number; max: number; disabled?: boolean; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-3">
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-text">
        {icon}
        {label}
      </span>
      <div className="inline-flex items-center rounded-lg border border-line">
        <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} disabled={disabled || value <= min} onClick={() => onChange(value - 1)} className="p-2 text-muted hover:text-text disabled:opacity-30">
          <Minus className="h-4 w-4" />
        </button>
        <span className="min-w-8 text-center text-sm font-semibold tabular-nums text-text" aria-live="polite">
          {value}
        </span>
        <button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={disabled || value >= max} onClick={() => onChange(value + 1)} className="p-2 text-muted hover:text-text disabled:opacity-30">
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function Confirmation({ done, page }: { done: Reserved; page: PublicReservationPage }) {
  const waitlisted = done.status === "WAITLIST";
  const manage = done.manage ? `/reserve/manage/${done.manage}` : null;
  return (
    <div className="space-y-4 text-center">
      <CalendarCheck className="mx-auto h-10 w-10 text-brand" aria-hidden="true" />
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-text">{waitlisted ? "You're on the waitlist" : "You're booked"}</h1>
        <p className="text-sm text-muted">
          {done.when}
          {done.party ? ` · ${done.party} ${done.party === 1 ? "guest" : "guests"}` : ""}
          {done.resource ? ` · ${done.resource}` : ""}
        </p>
        {done.ref && <p className="text-xs text-muted">Reference {done.ref}</p>}
      </div>
      {waitlisted && <p className="text-sm text-text">We&apos;ll call or message you if a {page.what} comes free. Nothing is held for you yet.</p>}
      {done.payUrl && done.deposit && (
        <a href={done.payUrl} className="inline-flex h-9 items-center rounded-md bg-brand px-3.5 text-sm font-medium text-brand-contrast shadow-sm hover:brightness-110">
          Pay the ₹{done.deposit.toLocaleString("en-IN")} deposit
        </a>
      )}
      {manage && (
        <p className="text-sm text-muted">
          Keep this link to change or cancel it:{" "}
          <a href={manage} className="font-medium text-brand hover:underline">
            your reservation
          </a>
        </p>
      )}
    </div>
  );
}
