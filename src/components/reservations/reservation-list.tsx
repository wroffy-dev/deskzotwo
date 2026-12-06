"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { DayResource, ReservationListPage } from "@/actions/reservations";
import type { ReservationView } from "@/lib/reservations/server";
import { RESERVATION_STATES, stateLabel } from "@/lib/reservations/rules";
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { ReservationSheet } from "@/components/reservations/reservation-day";
import { ReservationForm } from "@/components/reservations/reservation-form";

const TONE = { BOOKED: "brand", WAITLIST: "amber", SEATED: "green", COMPLETED: "default", NO_SHOW: "red", CANCELLED: "default" } as const;
const SOURCE = { ONLINE: "Online", STAFF: "Staff", WALK_IN: "Walk-in" } as const;

/** Every reservation, by search and filter, newest first — with the covers for the days asked (src/actions/reservations.ts). */
export function ReservationList({
  list,
  filters,
  covers,
  resources,
  zone,
  today,
}: {
  list: ReservationListPage;
  filters: { from: string; to: string; status: string; q: string };
  covers: { day: string; covers: number; parties: number }[];
  resources: DayResource[];
  zone: string;
  today: string;
}) {
  const router = useRouter();
  const [f, setF] = useState(filters);
  const [open, setOpen] = useState<ReservationView | null>(null);
  const [editing, setEditing] = useState<ReservationView | null>(null);
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const href = (over: Partial<typeof f> & { page?: number }) => {
    const p = new URLSearchParams();
    const all = { ...f, ...over };
    for (const k of ["from", "to", "status", "q"] as const) if (all[k]) p.set(k, all[k]);
    if (over.page && over.page > 1) p.set("page", String(over.page));
    return `/reservations/list${p.size ? `?${p}` : ""}`;
  };
  const total = covers.reduce((n, c) => n + c.covers, 0);
  const parties = covers.reduce((n, c) => n + c.parties, 0);
  const dayWords = (key: string) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`));

  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          router.push(href({}));
        }}
      >
        <Input aria-label="Search" placeholder="Guest, phone or R-12" className="w-56" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <Input aria-label="From" type="date" className="w-40" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <Input aria-label="To" type="date" className="w-40" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        <Select aria-label="Status" className="w-40" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="">Every status</option>
          {RESERVATION_STATES.map((s) => (
            <option key={s} value={s}>
              {stateLabel(s)}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="secondary">
          Show
        </Button>
      </form>

      <Card className="px-4 py-3">
        <p className="text-xs font-medium text-muted">
          Covers {filters.from || filters.to ? `${dayWords(filters.from || today)}${(filters.to || filters.from) !== (filters.from || today) ? ` – ${dayWords(filters.to || filters.from)}` : ""}` : "today"}
        </p>
        <p className="text-2xl font-semibold tabular-nums text-text">
          {total} <span className="text-sm font-normal text-muted">people seated · {parties} {parties === 1 ? "party" : "parties"}</span>
        </p>
        {covers.length > 1 && (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {covers.map((c) => (
              <span key={c.day}>
                {dayWords(c.day)}: <span className="font-medium tabular-nums text-text">{c.covers}</span>
              </span>
            ))}
          </div>
        )}
      </Card>

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[44rem] text-sm">
          <thead className="bg-surface-sunken text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">
            <tr>
              <th className="px-3 py-2">Ref</th>
              <th className="px-3 py-2">When</th>
              <th className="px-3 py-2">Guest</th>
              <th className="px-3 py-2">Guests</th>
              <th className="px-3 py-2">Table / room</th>
              <th className="px-3 py-2">Through</th>
              <th className="px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {list.rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted">
                  No reservations match.
                </td>
              </tr>
            ) : (
              list.rows.map((r) => (
                <tr key={r.id} className="cursor-pointer border-t border-line/70 hover:bg-surface-sunken" onClick={() => setOpen(r)}>
                  <td className="px-3 py-2 tabular-nums text-muted">{r.ref}</td>
                  <td className="px-3 py-2 text-text">{r.when}</td>
                  <td className="px-3 py-2 text-text">
                    {r.guestName}
                    {r.guestPhone && <span className="block text-xs text-muted">{r.guestPhone}</span>}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{r.partySize}</td>
                  <td className="px-3 py-2">{r.resource ?? "—"}</td>
                  <td className="px-3 py-2 text-muted">{SOURCE[r.source]}</td>
                  <td className="px-3 py-2">
                    <Badge tone={TONE[r.status]}>{r.statusLabel}</Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      {pages > 1 && (
        <div className="flex items-center justify-between text-sm text-muted">
          <span>
            {list.total} reservations · page {list.page} of {pages}
          </span>
          <div className="flex gap-2">
            {list.page > 1 && (
              <Link className="text-brand hover:underline" href={href({ page: list.page - 1 })}>
                Newer
              </Link>
            )}
            {list.page < pages && (
              <Link className="text-brand hover:underline" href={href({ page: list.page + 1 })}>
                Older
              </Link>
            )}
          </div>
        </div>
      )}

      {open && (
        <ReservationSheet
          r={open}
          day={{ resources, canManage: list.canManage }}
          onClose={() => setOpen(null)}
          onEdit={() => {
            setEditing(open);
            setOpen(null);
          }}
        />
      )}
      {editing && <ReservationForm resources={resources} zone={zone} day={today} editing={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
