"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Mail, Phone } from "lucide-react";
import { moveBooking } from "@/actions/site-orders";
import { Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { toast } from "@/components/ui/toast";
import { BOOKING_MOVE_WORDS, BOOKING_STATUS_WORDS, bookingMoves, type BookingStatus } from "@/lib/sites/order-words";
import type { SiteBookingRow } from "@/lib/sites/site-orders-admin";

/**
 * Website › Bookings' list (roadmap Phase 1, 6 Dec 2026): each appointment request with the treatment, who it's with,
 * when, and the patient — to confirm or decline, and a confirmed one to cancel. Doing so may message the patient
 * (src/lib/sites/site-orders-admin.ts); the toast says whether it did.
 */

const when = (d: Date) => d.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const DONE_WORDS: Record<BookingStatus, string> = { requested: "requested", confirmed: "confirmed", declined: "declined", cancelled: "cancelled" };
const TONE: Record<string, "green" | "amber" | "default" | "red"> = { requested: "amber", confirmed: "green", declined: "default", cancelled: "default" };

export function BookingList({ siteKey, rows }: { siteKey: string; rows: SiteBookingRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);

  const move = (row: SiteBookingRow, to: BookingStatus) =>
    start(async () => {
      if (to === "declined" || to === "cancelled") {
        const yes = await confirmAction({
          title: `${to === "declined" ? "Decline" : "Cancel"} ${row.reference} for ${row.name}?`,
          message: row.updates ? "They asked for updates, so they're sent a WhatsApp where an admin has switched cancellations on." : "They didn't ask for updates: call them to let them know.",
          confirmLabel: to === "declined" ? "Decline" : "Cancel appointment",
          cancelLabel: "Keep it",
          danger: true,
        });
        if (!yes) return;
      }
      setBusy(row.id);
      const r = await moveBooking(siteKey, row.id, to);
      setBusy(null);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${row.reference}: ${DONE_WORDS[to]}.${r.data.told ? ` ${r.data.told}` : ""}`);
      router.refresh();
    });

  return (
    <ul className="divide-y divide-line rounded-lg border border-line">
      {rows.map((r) => {
        const moves = bookingMoves(r.status);
        return (
          <li key={r.id} className="flex flex-col gap-3 p-4 text-sm sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="font-medium text-text">
                {when(r.startsAt)} · {r.serviceName}
              </p>
              <p className="text-muted">
                {r.personName ? `With ${r.personName}` : "Whoever is free"} · about {r.durationMin} min · <span className="font-mono">{r.reference}</span>
              </p>
              <p className="text-text">
                {r.name}
                {r.firstVisit && <span className="text-muted"> · first visit</span>}
              </p>
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-muted">
                <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 hover:text-text hover:underline">
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" /> {r.phone}
                </a>
                {r.email && (
                  <a href={`mailto:${r.email}`} className="inline-flex items-center gap-1 break-all hover:text-text hover:underline">
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" /> {r.email}
                  </a>
                )}
                {r.customer && (
                  <Link href={r.customer.href} className="font-medium text-brand hover:underline">
                    Customer record
                  </Link>
                )}
              </p>
              {r.note && <p className="text-muted">Note: “{r.note}”</p>}
              {r.updates && <p className="text-xs text-subtle">Asked for updates on WhatsApp.</p>}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
              <Badge tone={TONE[r.status] ?? "default"}>{BOOKING_STATUS_WORDS[r.status as BookingStatus] ?? r.status}</Badge>
              {moves.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {moves.map((to) => (
                    <Button key={to} size="sm" variant={to === "confirmed" ? "primary" : "ghost"} disabled={pending} aria-busy={busy === r.id || undefined} onClick={() => move(r, to)}>
                      {BOOKING_MOVE_WORDS[to]}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
