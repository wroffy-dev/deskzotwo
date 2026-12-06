"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Mail, MapPin, Phone } from "lucide-react";
import { moveOrder } from "@/actions/site-orders";
import { Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { toast } from "@/components/ui/toast";
import { rupees } from "@/lib/sites/studio/data";
import { ORDER_MOVE_WORDS, ORDER_STATUS_WORDS, orderMoves, PAY_STATUS_WORDS, PAY_WORDS, type OrderStatus } from "@/lib/sites/order-words";
import type { SiteOrderRow } from "@/lib/sites/site-orders-admin";

/**
 * Website › Orders' list (roadmap Phase 1, 6 Dec 2026): each order with what was bought, how it's paid, where it goes or
 * when it's collected, and the buttons that move it on. Moving one on may message the customer (src/lib/sites/
 * site-orders-admin.ts); the toast says whether it did.
 */

const when = (d: Date) => d.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

const STATUS_TONE: Record<string, "green" | "blue" | "amber" | "red" | "default" | "brand"> = { new: "brand", confirmed: "blue", ready: "amber", completed: "green", cancelled: "default" };
const PAY_TONE: Record<string, "green" | "amber" | "red" | "default"> = { later: "default", awaiting: "amber", paid: "green", none: "red" };

export function OrderList({ siteKey, rows }: { siteKey: string; rows: SiteOrderRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);

  const move = (row: SiteOrderRow, to: OrderStatus) =>
    start(async () => {
      if (to === "cancelled") {
        const yes = await confirmAction({
          title: `Cancel order ${row.reference}?`,
          message: row.payStatus === "paid" ? "It was paid online: the money stays on the customer's account as a deposit, to refund from there." : "The customer isn't told by the website: call them if they need to know.",
          confirmLabel: "Cancel order",
          cancelLabel: "Keep it",
          danger: true,
        });
        if (!yes) return;
      }
      setBusy(row.id);
      const r = await moveOrder(siteKey, row.id, to);
      setBusy(null);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${row.reference}: ${ORDER_STATUS_WORDS[to].toLowerCase()}.${r.data.told ? ` ${r.data.told}` : ""}`);
      router.refresh();
    });

  return (
    <ul className="divide-y divide-line rounded-lg border border-line">
      {rows.map((r) => {
        const moves = orderMoves(r.status, r.kind);
        return (
          <li key={r.id} className="space-y-3 p-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="font-medium text-text">
                  <span className="font-mono">{r.reference}</span> · {r.name}
                  <span className="ml-2 font-normal text-subtle">{when(r.createdAt)}</span>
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
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={STATUS_TONE[r.status] ?? "default"}>{ORDER_STATUS_WORDS[r.status as OrderStatus] ?? r.status}</Badge>
                <Badge tone={PAY_TONE[r.payStatus] ?? "default"}>{r.payStatus === "later" ? (PAY_WORDS[r.pay] ?? "Pays later") : (PAY_STATUS_WORDS[r.payStatus] ?? r.payStatus)}</Badge>
              </div>
            </div>

            <p className="flex items-start gap-1.5 text-text">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
              {r.kind === "pickup" ? (r.pickupAt ? `Collects ${when(r.pickupAt)}` : "To collect") : `${r.methodLabel ?? "Delivery"} to ${r.address ?? "—"}`}
            </p>

            <table className="w-full max-w-xl text-sm">
              <caption className="sr-only">What {r.name} ordered</caption>
              <tbody>
                {r.lines.map((l, i) => (
                  <tr key={i}>
                    <td className="py-0.5 pr-3 align-top">
                      {l.qty} × {l.name}
                      {l.summary && <span className="text-muted"> · {l.summary}</span>}
                    </td>
                    <td className="py-0.5 text-right align-top tabular-nums">{rupees(l.total)}</td>
                  </tr>
                ))}
                {r.delivery > 0 && (
                  <tr>
                    <td className="py-0.5 pr-3 text-muted">Delivery</td>
                    <td className="py-0.5 text-right tabular-nums">{rupees(r.delivery)}</td>
                  </tr>
                )}
                <tr className="border-t border-line font-medium">
                  <td className="pt-1 pr-3">Total</td>
                  <td className="pt-1 text-right tabular-nums">{rupees(r.total)}</td>
                </tr>
              </tbody>
            </table>

            {r.note && <p className="text-muted">Note: “{r.note}”</p>}
            {r.updates && <p className="text-xs text-subtle">Asked for updates on WhatsApp.</p>}

            {moves.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {moves.map((to) => (
                  <Button key={to} size="sm" variant={to === "cancelled" ? "ghost" : to === moves[0] ? "primary" : "secondary"} disabled={pending} aria-busy={busy === r.id || undefined} onClick={() => move(r, to)}>
                    {ORDER_MOVE_WORDS[to]}
                  </Button>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
