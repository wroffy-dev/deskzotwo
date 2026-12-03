"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { refundPayment, refundSetup, type RefundSetup } from "@/actions/refund";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";
import { formatCalendarDay } from "@/lib/time/zone";
import { paymentMethodLabels } from "@/lib/gst";

/**
 * Refund (owner, 29 Nov 2026 — src/lib/receivables/refunds.ts): money paid back to the customer out of what's left of a
 * payment. One that came in through a Razorpay pay-now link can be sent back through Razorpay; anything else is paid
 * back by bank, UPI or cash and recorded here.
 */
export function RefundPaymentButton({ paymentId, companyName }: { paymentId: string; companyName: string }) {
  const router = useRouter();
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [setup, setSetup] = useState<RefundSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [saving, startSaving] = useTransition();
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState("");
  const [method, setMethod] = useState("BANK_TRANSFER");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [throughRazorpay, setThroughRazorpay] = useState(true);

  function openDialog() {
    setOpen(true);
    setError(null);
    setDone(null);
    startLoading(async () => {
      const r = await refundSetup(paymentId);
      if (!r.ok) return setError(r.error);
      setSetup(r.data);
      setAmount(r.data.left > 0 ? String(r.data.left) : "");
      setOn(r.data.today);
      setThroughRazorpay(r.data.razorpay);
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startSaving(async () => {
      const r = await refundPayment({ paymentId, amount: Number(amount), refundedOn: on, method, reference, reason, throughRazorpay: !!setup?.razorpay && throughRazorpay });
      if (!r.ok) return setError(r.error);
      setDone(
        r.data.status === "DONE"
          ? "Refund recorded."
          : r.data.status === "PROCESSED"
            ? "Razorpay has refunded it."
            : (r.data.note ?? "Razorpay has the refund."),
      );
      router.refresh();
    });
  }

  const viaRazorpay = !!setup?.razorpay && throughRazorpay;
  const currency = setup?.currency;

  return (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={openDialog}>
        Refund
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Refund — ${companyName}`}>
        {loading && <p className="text-sm text-subtle">Loading…</p>}
        {!loading && setup && (
          <div className="space-y-3">
            <p className="text-sm text-muted">
              Payment #{setup.paymentSeq} of {formatCurrency(String(setup.amount), currency)} ·{" "}
              <span className="text-text">{formatCurrency(String(setup.left), currency)} left on it</span> to refund. Money set against an invoice
              has to come off it first — or settle the invoice with a credit note.
            </p>

            {setup.refunds.length > 0 && (
              <ul className="space-y-1 rounded-base border border-line p-2 text-xs">
                {setup.refunds.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2">
                    <span>
                      {formatCalendarDay(r.refundedOn)} · {formatCurrency(String(r.amount), r.currency)} — {r.reason}
                      {r.failureReason ? <span className="text-danger"> ({r.failureReason})</span> : null}
                    </span>
                    <Badge tone={r.status === "FAILED" ? "red" : r.status === "PENDING" ? "amber" : "green"}>
                      {r.status === "DONE" ? "Paid back" : r.status === "PROCESSED" ? "Refunded by Razorpay" : r.status === "PENDING" ? "With Razorpay" : "Failed"}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}

            {done ? (
              <div className="space-y-3">
                <p className="text-sm text-success">{done}</p>
                <div className="flex justify-end">
                  <Button type="button" size="sm" onClick={() => setOpen(false)}>
                    Close
                  </Button>
                </div>
              </div>
            ) : setup.left < 0.01 ? (
              <p className="text-sm text-subtle">Nothing is left on this payment to refund.</p>
            ) : (
              <form onSubmit={submit} className="space-y-2">
                {setup.razorpay && (
                  <label className="flex cursor-pointer items-start gap-2 rounded-base border border-line bg-surface-sunken px-3 py-2 text-sm">
                    <input type="checkbox" className="mt-1" checked={throughRazorpay} onChange={(e) => setThroughRazorpay(e.target.checked)} />
                    <span>
                      Send it back through Razorpay
                      <span className="block text-xs text-muted">
                        It came in by a Razorpay pay-now link. Razorpay returns it to the card, UPI or bank it came from, usually in 5–7 working days, and
                        takes it from your Razorpay balance or next settlement.
                      </span>
                    </span>
                  </label>
                )}
                {setup.otherGateway && (
                  <p className="text-xs text-muted">
                    It came in through {setup.otherGateway}. Refund it there first, then record it here.
                  </p>
                )}
                {error && <p className="text-xs text-danger">{error}</p>}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs" htmlFor={`${fieldId}-amount`}>Amount ({currency})</Label>
                    <Input id={`${fieldId}-amount`} type="number" min={0.01} step="0.01" max={setup.left} value={amount} onChange={(e) => setAmount(e.target.value)} />
                  </div>
                  {!viaRazorpay && (
                    <div className="space-y-1">
                      <Label className="text-xs" htmlFor={`${fieldId}-on`}>Paid back on</Label>
                      <Input id={`${fieldId}-on`} type="date" max={setup.today} value={on} onChange={(e) => setOn(e.target.value)} />
                    </div>
                  )}
                </div>
                {!viaRazorpay && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs" htmlFor={`${fieldId}-method`}>How</Label>
                      <Select id={`${fieldId}-method`} value={method} onChange={(e) => setMethod(e.target.value)}>
                        {Object.entries(paymentMethodLabels).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs" htmlFor={`${fieldId}-ref`}>Reference (optional)</Label>
                      <Input id={`${fieldId}-ref`} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR, cheque number" />
                    </div>
                  </div>
                )}
                <div className="space-y-1">
                  <Label className="text-xs" htmlFor={`${fieldId}-reason`}>Why</Label>
                  <Textarea id={`${fieldId}-reason`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Paid twice; order cancelled; paid more than the invoice" />
                </div>
                <p className="text-xs text-subtle">
                  Posted to the books as money back to the customer from the bank the payment went into. It stays on the customer&apos;s statement.
                </p>
                <div className="flex justify-end gap-2 pt-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={saving || !(Number(amount) > 0) || reason.trim().length < 3}>
                    {saving ? "Refunding…" : viaRazorpay ? "Refund through Razorpay" : "Record refund"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
        {!loading && !setup && error && <p className="text-sm text-danger">{error}</p>}
      </Dialog>
    </>
  );
}
