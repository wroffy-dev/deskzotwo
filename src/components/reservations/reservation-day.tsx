"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, DoorOpen, Plus, Users } from "lucide-react";
import { markReservation, type ReservationDay as Day } from "@/actions/reservations";
import type { ReservationView } from "@/lib/reservations/server";
import { movesFrom, stateLabel, type ReservationState } from "@/lib/reservations/rules";
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Label, Select, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { ReservationForm } from "@/components/reservations/reservation-form";
import { companyPath } from "@/lib/record-links";

/**
 * The desk's day (src/actions/reservations.ts `reservationDay`): every table and room down the side, the day's hours
 * across, each reservation where it sits — and the waitlist, the covers so far, and the day as a list for a phone. A
 * reservation opens to seat, mark a no-show, finish, cancel or change it.
 */

const TONE: Record<ReservationState, "default" | "green" | "blue" | "red" | "amber" | "brand"> = {
  BOOKED: "brand",
  WAITLIST: "amber",
  SEATED: "green",
  COMPLETED: "default",
  NO_SHOW: "red",
  CANCELLED: "default",
};

const BLOCK: Record<ReservationState, string> = {
  BOOKED: "border-brand bg-brand-subtle text-brand",
  WAITLIST: "border-warning bg-warning-bg text-warning",
  SEATED: "border-success bg-success-bg text-success",
  COMPLETED: "border-line bg-surface-sunken text-muted",
  NO_SHOW: "border-danger bg-danger-bg text-danger",
  CANCELLED: "border-line bg-surface-sunken text-subtle line-through",
};

const ACTION_WORDS: Partial<Record<ReservationState, string>> = { SEATED: "Seat", COMPLETED: "Finish", NO_SHOW: "No-show", CANCELLED: "Cancel", BOOKED: "Back to booked" };

function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

export function ReservationDayView({ data }: { data: Day }) {
  const router = useRouter();
  const [open, setOpen] = useState<ReservationView | null>(null);
  const [form, setForm] = useState<{ kind: "new" | "walkin" | "edit"; editing?: ReservationView; preset?: { resourceId?: string; at?: string } } | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);

  const span = data.range.to - data.range.from;
  const hours = useMemo(() => Array.from({ length: Math.floor(span / 60) + 1 }, (_, i) => data.range.from + i * 60), [data.range.from, span]);
  // A label for every hour while they fit; every second or third on a long day (a walk-in seated after midnight stretches
  // it to the whole day), so they don't run into each other. The lines stay hourly.
  const labelEvery = span > 16 * 60 ? 3 : span > 12 * 60 ? 2 : 1;
  const minutesOf = (iso: string) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: data.zone })
        .formatToParts(new Date(iso))
        .map((x) => [x.type, x.value]),
    );
    const key = `${p.year}-${p.month}-${p.day}`;
    if (key < data.day) return 0;
    if (key > data.day) return 24 * 60;
    return Number(p.hour) * 60 + Number(p.minute);
  };
  const pct = (m: number) => `${(Math.min(Math.max(m - data.range.from, 0), span) / span) * 100}%`;
  const hourLabel = (m: number) => {
    const h = Math.floor(m / 60) % 24;
    return `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
  };

  const visible = data.reservations.filter((r) => showCancelled || r.status !== "CANCELLED");
  const byResource = new Map<string, ReservationView[]>();
  for (const r of visible) byResource.set(r.resourceId ?? "", [...(byResource.get(r.resourceId ?? "") ?? []), r]);
  const slotResources = data.resources.filter((r) => r.mode === "SLOT");
  const rooms = data.resources.filter((r) => r.mode === "NIGHTS");
  const areas = [...new Set(slotResources.map((r) => r.area ?? ""))];
  const loose = byResource.get("") ?? [];
  const sorted = [...visible].sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={`/reservations?day=${shiftDay(data.day, -1)}`} aria-label="The day before" className="rounded-md p-1.5 text-muted hover:bg-surface-sunken">
            <ChevronLeft className="h-5 w-5" />
          </Link>
          <h2 className="min-w-44 text-center text-base font-semibold text-text">{data.label}</h2>
          <Link href={`/reservations?day=${shiftDay(data.day, 1)}`} aria-label="The day after" className="rounded-md p-1.5 text-muted hover:bg-surface-sunken">
            <ChevronRight className="h-5 w-5" />
          </Link>
          {data.day !== data.today && (
            <Link href="/reservations" className="text-sm font-medium text-brand hover:underline">
              Today
            </Link>
          )}
          <input
            type="date"
            aria-label="Go to a day"
            value={data.day}
            onChange={(e) => e.target.value && router.push(`/reservations?day=${e.target.value}`)}
            className="h-8 rounded-md border border-line bg-surface px-2 text-sm text-text"
          />
        </div>
        {data.canManage && (
          <div className="flex gap-2">
            {data.day === data.today && slotResources.length > 0 && (
              <Button variant="secondary" onClick={() => setForm({ kind: "walkin" })}>
                <DoorOpen className="mr-1.5 h-3.5 w-3.5" />
                Walk-in
              </Button>
            )}
            <Button onClick={() => setForm({ kind: "new" })} disabled={data.resources.length === 0}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              New reservation
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Covers seated" value={data.covers.seated} hint={`${data.covers.parties} ${data.covers.parties === 1 ? "party" : "parties"}`} />
        <Tile label="Still expected" value={data.covers.expected} hint="people booked, not seated" />
        <Tile label="Waitlist" value={data.waitlist.length} hint={`${data.waitlist.reduce((n, w) => n + w.partySize, 0)} people`} />
        <Tile label="No-shows" value={data.covers.noShows} hint="parties" />
      </div>

      {data.resources.length === 0 ? (
        <Card className="px-6 py-10 text-center">
          <p className="text-sm text-text">No tables or rooms yet.</p>
          {data.canSetup ? (
            <Link href="/reservations/setup" className="mt-2 inline-block text-sm font-medium text-brand hover:underline">
              Add your tables
            </Link>
          ) : (
            <p className="mt-1 text-xs text-muted">Somebody who sets up reservations adds them.</p>
          )}
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_18rem]">
          <div className="space-y-4">
            {slotResources.length > 0 && (
              <Card className="overflow-x-auto p-0">
                <div className="min-w-[44rem]">
                  <div className="flex border-b border-line bg-surface-sunken text-[11px] font-medium text-muted">
                    <div className="w-36 shrink-0 px-3 py-2">Table</div>
                    <div className="relative h-8 flex-1">
                      {hours.filter((_, i) => i % labelEvery === 0).map((m) => (
                        <span key={m} className="absolute top-2 -translate-x-1/2" style={{ left: pct(m) }}>
                          {hourLabel(m)}
                        </span>
                      ))}
                    </div>
                  </div>
                  {areas.map((area) => (
                    <div key={area || "none"}>
                      {areas.length > 1 && <div className="border-b border-line/70 bg-surface px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{area || "Other"}</div>}
                      {slotResources
                        .filter((r) => (r.area ?? "") === area)
                        .map((res) => (
                          <div key={res.id} className="flex border-b border-line/70 last:border-b-0">
                            <div className="w-36 shrink-0 px-3 py-2">
                              <p className="truncate text-sm font-medium text-text">{res.name}</p>
                              <p className="inline-flex items-center gap-1 text-[11px] text-muted">
                                <Users className="h-3 w-3" aria-hidden="true" />
                                {res.capacity}
                              </p>
                            </div>
                            <div className="relative h-14 flex-1">
                              {hours.map((m) => (
                                <span key={m} className="absolute inset-y-0 border-l border-line/50" style={{ left: pct(m) }} aria-hidden="true" />
                              ))}
                              {data.canManage && (
                                <button
                                  type="button"
                                  className="absolute inset-0"
                                  aria-label={`Reserve ${res.name}`}
                                  onClick={(e) => {
                                    const box = e.currentTarget.getBoundingClientRect();
                                    const m = data.range.from + Math.round((((e.clientX - box.left) / box.width) * span) / 15) * 15;
                                    const hh = String(Math.floor(m / 60) % 24).padStart(2, "0");
                                    const mm = String(m % 60).padStart(2, "0");
                                    setForm({ kind: "new", preset: { resourceId: res.id, at: `${data.day}T${hh}:${mm}` } });
                                  }}
                                />
                              )}
                              {(byResource.get(res.id) ?? []).map((r) => {
                                const a = minutesOf(r.startsAt);
                                const b = minutesOf(r.endsAt);
                                return (
                                  <button
                                    key={r.id}
                                    type="button"
                                    onClick={() => setOpen(r)}
                                    title={`${r.time} · ${r.guestName} · ${r.partySize}`}
                                    className={`absolute top-1.5 bottom-1.5 z-10 overflow-hidden rounded-md border px-1.5 text-left text-[11px] leading-tight ${BLOCK[r.status]} ${r.late ? "ring-2 ring-warning" : ""}`}
                                    style={{ left: pct(a), width: `max(2.5rem, calc(${pct(b)} - ${pct(a)}))` }}
                                  >
                                    <span className="block truncate font-semibold">{r.guestName}</span>
                                    <span className="block truncate">
                                      {r.partySize} · {r.time}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {rooms.length > 0 && (
              <Card className="p-0">
                <div className="border-b border-line bg-surface-sunken px-3 py-2 text-[11px] font-medium text-muted">Rooms tonight</div>
                <ul className="divide-y divide-line/70">
                  {rooms.map((room) => {
                    const stays = byResource.get(room.id) ?? [];
                    return (
                      <li key={room.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                        <span className="w-32 text-sm font-medium text-text">{room.name}</span>
                        {stays.length === 0 ? (
                          <span className="text-xs text-subtle">Free</span>
                        ) : (
                          stays.map((r) => (
                            <button key={r.id} type="button" onClick={() => setOpen(r)} className={`rounded-md border px-2 py-1 text-xs ${BLOCK[r.status]}`}>
                              {r.guestName} · {r.when}
                            </button>
                          ))
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}

            {loose.length > 0 && (
              <Card className="px-3 py-2">
                <p className="mb-1 text-xs font-medium text-muted">No table yet</p>
                <div className="flex flex-wrap gap-2">
                  {loose.map((r) => (
                    <button key={r.id} type="button" onClick={() => setOpen(r)} className={`rounded-md border px-2 py-1 text-xs ${BLOCK[r.status]}`}>
                      {r.time} · {r.guestName} · {r.partySize}
                    </button>
                  ))}
                </div>
              </Card>
            )}

            <Card className="p-0">
              <div className="flex items-center justify-between border-b border-line px-3 py-2">
                <p className="text-sm font-semibold text-text">The day, in order</p>
                <label className="flex items-center gap-1.5 text-xs text-muted">
                  <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} />
                  Show cancelled
                </label>
              </div>
              {sorted.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-muted">Nothing booked for this day yet.</p>
              ) : (
                <ul className="divide-y divide-line/70">
                  {sorted.map((r) => (
                    <li key={r.id}>
                      <button type="button" onClick={() => setOpen(r)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-left hover:bg-surface-sunken">
                        <span className="w-16 text-sm font-semibold tabular-nums text-text">{r.time}</span>
                        <span className="min-w-32 flex-1 text-sm text-text">
                          {r.guestName}
                          {r.notes && <span className="ml-2 text-xs text-muted">“{r.notes}”</span>}
                        </span>
                        <span className="text-xs text-muted">
                          {r.partySize} {r.partySize === 1 ? "guest" : "guests"} · {r.resource ?? "no table"}
                        </span>
                        <Badge tone={TONE[r.status]}>{r.late ? "Late" : r.statusLabel}</Badge>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card className="h-fit p-0">
            <div className="border-b border-line px-3 py-2">
              <p className="text-sm font-semibold text-text">Waitlist</p>
              <p className="text-xs text-muted">Asked for this day when nothing was free.</p>
            </div>
            {data.waitlist.length === 0 ? (
              <p className="px-3 py-4 text-sm text-muted">Nobody waiting.</p>
            ) : (
              <ul className="divide-y divide-line/70">
                {data.waitlist.map((w) => (
                  <li key={w.id}>
                    <button type="button" onClick={() => setOpen(w)} className="w-full px-3 py-2 text-left hover:bg-surface-sunken">
                      <p className="text-sm font-medium text-text">
                        {w.guestName} · {w.partySize}
                      </p>
                      <p className="text-xs text-muted">
                        {w.time}
                        {w.guestPhone ? ` · ${w.guestPhone}` : ""}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {open && (
        <ReservationSheet
          r={open}
          day={data}
          onClose={() => setOpen(null)}
          onEdit={() => {
            setForm({ kind: "edit", editing: open });
            setOpen(null);
          }}
        />
      )}
      {form && (
        <ReservationForm
          resources={data.resources}
          zone={data.zone}
          day={data.day}
          editing={form.kind === "edit" ? form.editing : null}
          walkIn={form.kind === "walkin"}
          preset={form.preset}
          onClose={() => setForm(null)}
        />
      )}
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="text-2xl font-semibold tabular-nums text-text">{value}</p>
      <p className="text-[11px] text-subtle">{hint}</p>
    </Card>
  );
}

/** One reservation, opened: who, when, what they said, and what can be done with it now. */
export function ReservationSheet({ r, day, onClose, onEdit }: { r: ReservationView; day: Pick<Day, "resources" | "canManage">; onClose: () => void; onEdit: () => void }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [asking, setAsking] = useState<ReservationState | null>(null);
  const [reason, setReason] = useState("");
  const [resourceId, setResourceId] = useState(r.resourceId ?? "");
  const moves = movesFrom(r.status);
  const fits = day.resources.filter((x) => x.mode === r.mode && x.capacity >= r.partySize);

  function mark(to: ReservationState) {
    const needsTable = r.status === "WAITLIST" && (to === "BOOKED" || to === "SEATED");
    if ((to === "CANCELLED" || needsTable) && asking !== to) return void setAsking(to);
    run(async () => {
      try {
        const done = await markReservation(r.id, to, { reason: to === "CANCELLED" ? reason : undefined, resourceId: needsTable ? resourceId || null : undefined });
        if (!done.ok) return void toast.error(done.error);
        toast.success(`${r.guestName}: ${stateLabel(to, r.mode).toLowerCase()}`);
        onClose();
        router.refresh();
      } catch {
        toast.error("That didn't go through — try again.");
      }
    });
  }

  return (
    <Dialog open onClose={onClose} title={`${r.guestName} · ${r.ref}`}>
      <div className="space-y-4">
        <div className="space-y-1 text-sm">
          <p className="flex items-center gap-2">
            <Badge tone={TONE[r.status]}>{r.statusLabel}</Badge>
            {r.late && <Badge tone="amber">Late</Badge>}
            <span className="text-xs text-muted">{r.source === "ONLINE" ? `Online${r.page ? ` · ${r.page}` : ""}` : r.source === "WALK_IN" ? "Walk-in" : "Taken by staff"}</span>
          </p>
          <p className="text-text">{r.when}</p>
          <p className="text-text">
            {r.partySize} {r.partySize === 1 ? "guest" : "guests"} · {r.resource ?? "no table yet"}
            {r.area ? ` · ${r.area}` : ""}
          </p>
          {r.guestPhone && (
            <p>
              <a href={`tel:${r.guestPhone.replace(/\s/g, "")}`} className="text-brand hover:underline">
                {r.guestPhone}
              </a>
              {r.guestEmail ? <span className="text-muted"> · {r.guestEmail}</span> : null}
            </p>
          )}
          {r.companySeq !== null && (
            <p>
              <Link href={companyPath(r.companySeq)} className="text-xs text-brand hover:underline">
                Open the customer
              </Link>
            </p>
          )}
          {r.notes && <p className="rounded-md bg-surface-sunken px-2 py-1 text-text">“{r.notes}”</p>}
          {r.staffNotes && <p className="text-xs text-muted">Team: {r.staffNotes}</p>}
          {r.deposit && (
            <p className="text-xs text-muted">
              Deposit ₹{r.deposit.due.toLocaleString("en-IN")} · {r.deposit.paid ? "paid" : "not paid"}
            </p>
          )}
          {r.cancelReason && <p className="text-xs text-muted">Reason: {r.cancelReason}</p>}
        </div>

        {asking === "CANCELLED" && (
          <div className="space-y-1.5">
            <Label htmlFor="resv-cancel-reason">Why? (optional)</Label>
            <Textarea id="resv-cancel-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
        {(asking === "BOOKED" || asking === "SEATED") && (
          <div className="space-y-1.5">
            <Label htmlFor="resv-table">{r.mode === "NIGHTS" ? "Room" : "Table"}</Label>
            <Select id="resv-table" value={resourceId} onChange={(e) => setResourceId(e.target.value)}>
              <option value="">Choose…</option>
              {fits.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} · {x.capacity} seats
                </option>
              ))}
            </Select>
          </div>
        )}

        {day.canManage && (
          <div className="flex flex-wrap justify-end gap-2">
            {(r.status === "BOOKED" || r.status === "WAITLIST") && (
              <Button variant="ghost" onClick={onEdit}>
                Change
              </Button>
            )}
            {moves.map((to) => (
              <Button
                key={to}
                variant={to === "CANCELLED" || to === "NO_SHOW" ? (asking === to ? "danger" : "secondary") : to === "SEATED" ? "primary" : "secondary"}
                disabled={pending || ((asking === "BOOKED" || asking === "SEATED") && asking === to && !resourceId)}
                onClick={() => mark(to)}
              >
                {asking === to ? (to === "CANCELLED" ? "Cancel it" : "Confirm") : to === "BOOKED" && r.status === "WAITLIST" ? "Book a table" : (ACTION_WORDS[to] ?? stateLabel(to, r.mode))}
              </Button>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
