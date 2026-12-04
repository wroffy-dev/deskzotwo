"use client";

import { useState, useTransition } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { invoicePayLink } from "@/actions/payment-collection";
import type { PayLink } from "@/lib/collect/links";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { useClock } from "@/components/time/clock-provider";
import { formatMoney } from "@/lib/currency";
import { GATEWAY_NAMES } from "@/lib/collect/gateway-names";

/**
 * An invoice's pay-now link (owner, 23 Oct 2026 — src/lib/collect/links.ts): the open one, or a button that
 * makes one for its balance. Reminders and the portal hand out the same link.
 *
 * An invoice in another currency (owner, 30 Oct 2026): the link is in that currency where the gateway takes
 * international payments; where none does, `unavailable` says why, in place of the button. `held` is a payment the
 * gateway reported in another currency than asked — not recorded, for a person to check.
 *
 * A proforma (owner, 30 Nov 2026): the link is for what is still to receive on it, and paid, it is the proforma's advance.
 * `chargePercent` is the gateway charge an admin set (src/lib/collect/charges.ts), said beside the button and the link.
 */
export function InvoicePayLink({
  invoiceId,
  initial,
  gateway,
  unavailable = null,
  held = null,
  mayMake,
  chargePercent = 0,
  proforma = false,
}: {
  invoiceId: string;
  initial: PayLink | null;
  gateway: string | null;
  unavailable?: string | null;
  held?: string | null;
  mayMake: boolean;
  chargePercent?: number;
  proforma?: boolean;
}) {
  const clock = useClock();
  const [link, setLink] = useState<PayLink | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  const make = () => {
    setError(null);
    startTransition(async () => {
      const result = await invoicePayLink(invoiceId);
      if (!result.ok) return setError(result.error);
      setLink(result.data);
    });
  };
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy it — select the link and copy it instead.");
    }
  };

  return (
    <Card>
      <CardHeader className="text-sm font-medium text-text">Pay online</CardHeader>
      <CardContent className="space-y-3 text-sm">
        {held && (
          <p role="status" className="text-danger">
            {held}
          </p>
        )}
        {link ? (
          <>
            <p className="text-muted">
              A pay-now link for {formatMoney(link.amount, link.currency)} through {GATEWAY_NAMES[link.provider]}
              {link.expiresAt ? `, open until ${clock.date(link.expiresAt)}` : ""}.
              {link.charge > 0 && ` It includes ${formatMoney(link.charge, link.currency)} of gateway charges and GST, raised as a debit note once paid.`}{" "}
              {proforma ? "Paid, it's recorded as this proforma's advance by itself." : "Paid, it's recorded against this invoice by itself."}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 max-w-full truncate rounded-base border border-line bg-surface-sunken px-2 py-1 font-mono text-xs text-text">{link.url}</span>
              <Button type="button" variant="secondary" size="sm" onClick={copy}>
                <Copy className="size-4" aria-hidden="true" />
                {copied ? "Copied" : "Copy"}
              </Button>
              <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-brand hover:underline">
                Open <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            </div>
          </>
        ) : unavailable || !gateway ? (
          <p className="text-muted">{unavailable ?? "No payment gateway is connected."}</p>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Accounts make the links; sales see the one made (owner, 2 Dec 2026 — src/lib/collect/link-rights.ts). */}
            <p className="text-muted">
              {!mayMake
                ? "No pay-now link yet. Accounts make them — ask them to make one, and it shows here for you to share."
                : proforma
                  ? "No pay-now link yet. Make one to send with the proforma; what's paid is its advance."
                  : "No pay-now link yet. Reminders make one when they go; you can make it now to send yourself."}
              {mayMake && chargePercent > 0 && ` It adds ${chargePercent}% gateway charges, with GST on them.`}
            </p>
            {mayMake && (
              <Button type="button" size="sm" onClick={make} disabled={pending}>
                {pending ? "Making it…" : "Make a pay-now link"}
              </Button>
            )}
          </div>
        )}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </CardContent>
    </Card>
  );
}
