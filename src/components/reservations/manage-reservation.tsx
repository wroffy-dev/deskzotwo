"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, CalendarX } from "lucide-react";
import { cancelMyReservation, changeMyReservation } from "@/actions/reservations-public";
import type { ManagedReservation } from "@/lib/reservations/manage";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Shell } from "@/components/booking/booking-widget";

/**
 * The guest's own reservation (src/lib/reservations/manage.ts): as it stands, and from it another time (or check-in day
 * and nights), another number of guests, or a cancellation with a reason if they give one. Each change is checked
 * again on the server against what is free now.
 */
export function ManageReservation({ token, reservation: r, start }: { token: string; reservation: ManagedReservation; start: "cancel" | null }) {
  const router = useRouter();
  const [mode, setMode] = useState<"view" | "time" | "party" | "stay" | "cancel">(r.open && start ? start : "view");
  const [day, setDay] = useState<string | null>(r.days[0]?.day ?? null);
  const [slot, setSlot] = useState<string | null>(null);
  const [party, setParty] = useState(r.party);
  const [stayDay, setStayDay] = useState(() => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: r.zone }).format(new Date(r.startsAt)));
  const [nights, setNights] = useState(r.nights ?? 1);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, run] = useTransition();

  const time = (iso: string) => new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: r.zone }).format(new Date(iso));
  const dayWords = (key: string) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`));
  const tone = r.status === "CANCELLED" || r.status === "NO_SHOW" ? "red" : r.status === "WAITLIST" ? "amber" : r.status === "BOOKED" ? "brand" : "default";

  function change(input: { start?: string; day?: string; nights?: number; party?: number }) {
    setError(null);
    run(async () => {
      try {
        const done = await changeMyReservation(token, input);
        if (!done.ok) return void setError(done.error);
        setNotice(`Changed: ${done.data.when}`);
        setMode("view");
        setSlot(null);
        router.refresh();
      } catch {
        setError("That didn't go through — try again.");
      }
    });
  }

  function cancel() {
    setError(null);
    run(async () => {
      try {
        const done = await cancelMyReservation(token, reason);
        if (!done.ok) return void setError(done.error);
        setNotice("Cancelled. Thank you for letting us know.");
        setMode("view");
        router.refresh();
      } catch {
        setError("That didn't go through — try again.");
      }
    });
  }

  return (
    <Shell embedded={false}>
      <header className="space-y-2 text-center">
        {r.status === "CANCELLED" ? <CalendarX className="mx-auto h-9 w-9 text-danger" aria-hidden="true" /> : <CalendarCheck className="mx-auto h-9 w-9 text-brand" aria-hidden="true" />}
        {r.ourName && <p className="text-sm font-medium text-muted">{r.ourName}</p>}
        <h1 className="text-xl font-semibold text-text">{r.title}</h1>
        <p className="text-sm text-text">
          {r.when} · {r.party} {r.party === 1 ? "guest" : "guests"}
        </p>
        <p className="flex items-center justify-center gap-2 text-xs text-muted">
          <Badge tone={tone}>{r.statusLabel}</Badge>
          <span>
            {r.guestName} · {r.ref}
          </span>
        </p>
      </header>

      {notice && <p className="rounded-md bg-success-bg px-3 py-2 text-center text-sm text-success">{notice}</p>}
      {error && (
        <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      {r.deposit && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-surface-sunken px-4 py-3 text-sm">
          <span className="text-text">
            Deposit ₹{r.deposit.due.toLocaleString("en-IN")} · {r.deposit.paid ? "paid" : "not paid yet"}
          </span>
          {!r.deposit.paid && r.deposit.payUrl && (
            <a href={r.deposit.payUrl} className="inline-flex h-8 items-center rounded-md bg-brand px-3 text-[13px] font-medium text-brand-contrast">
              Pay now
            </a>
          )}
        </div>
      )}

      {mode === "view" && r.open && (
        <div className="flex flex-wrap justify-center gap-2">
          {r.mode === "SLOT" && r.status === "BOOKED" && r.days.length > 0 && (
            <Button variant="secondary" onClick={() => setMode("time")}>
              Change the time
            </Button>
          )}
          {r.mode === "NIGHTS" && (
            <Button variant="secondary" onClick={() => setMode("stay")}>
              Change the dates
            </Button>
          )}
          <Button variant="secondary" onClick={() => setMode("party")}>
            Change guests
          </Button>
          <Button variant="ghost" onClick={() => setMode("cancel")}>
            Cancel reservation
          </Button>
        </div>
      )}
      {mode === "view" && !r.open && r.status !== "CANCELLED" && <p className="text-center text-sm text-muted">To change it now, call us.</p>}

      {mode === "time" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {r.days.slice(0, 14).map((d) => (
              <button
                key={d.day}
                type="button"
                aria-pressed={d.day === day}
                onClick={() => {
                  setDay(d.day);
                  setSlot(null);
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-sm ${d.day === day ? "border-brand bg-brand text-white" : "border-line bg-surface text-text hover:border-brand"}`}
              >
                {dayWords(d.day)}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {(r.days.find((d) => d.day === day)?.slots ?? []).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={s === slot}
                onClick={() => setSlot(s)}
                className={`rounded-lg border px-2 py-2 text-sm tabular-nums ${s === slot ? "border-brand bg-brand-subtle font-medium text-brand" : "border-line bg-surface text-text hover:border-brand"}`}
              >
                {time(s)}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMode("view")}>
              Back
            </Button>
            <Button disabled={!slot || pending} onClick={() => slot && change({ start: slot })}>
              {pending ? "Saving…" : "Move it here"}
            </Button>
          </div>
        </div>
      )}

      {mode === "party" && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="manage-party">How many are coming?</Label>
            <Select id="manage-party" value={party} onChange={(e) => setParty(Number(e.target.value))}>
              {Array.from({ length: r.maxPartySize }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
            <p className="text-xs text-muted">The same time, if there&apos;s room for {party}.</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMode("view")}>
              Back
            </Button>
            <Button disabled={party === r.party || pending} onClick={() => change({ party })}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      )}

      {mode === "stay" && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="manage-day">Check in</Label>
              <Input id="manage-day" type="date" value={stayDay} onChange={(e) => setStayDay(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manage-nights">Nights</Label>
              <Select id="manage-nights" value={nights} onChange={(e) => setNights(Number(e.target.value))}>
                {Array.from({ length: r.maxNights }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted">
            Check in from {r.checkInTime}, check out by {r.checkOutTime}.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMode("view")}>
              Back
            </Button>
            <Button disabled={pending || !stayDay} onClick={() => change({ day: stayDay, nights })}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      )}

      {mode === "cancel" && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="manage-reason">Anything you&apos;d like to tell us? (optional)</Label>
            <Textarea id="manage-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {r.policy && <p className="whitespace-pre-line text-xs text-muted">{r.policy}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMode("view")}>
              Keep it
            </Button>
            <Button variant="danger" disabled={pending} onClick={cancel}>
              {pending ? "Cancelling…" : "Cancel reservation"}
            </Button>
          </div>
        </div>
      )}
    </Shell>
  );
}
