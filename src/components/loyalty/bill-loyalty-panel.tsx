"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Gift, X } from "lucide-react";
import { applyCodeOnBill, applyRewardOnBill, redeemPointsOnBill, removeFromBill } from "@/actions/loyalty-bill";
import type { BillLoyalty } from "@/lib/loyalty/bill";
import { Badge, Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

/**
 * Loyalty & offers on a sales invoice (Phase 0 C — src/lib/loyalty/bill.ts): the customer's points, and on a draft,
 * points to redeem, a code to apply and rewards to give — each taken off before tax. Once the bill is paid, the points
 * it earned.
 */
export function BillLoyaltyPanel({ documentId, view, canRedeem }: { documentId: string; view: BillLoyalty; canRedeem: boolean }) {
  const router = useRouter();
  const [points, setPoints] = useState(view.redeemable ? String(view.redeemable) : "");
  const [code, setCode] = useState("");
  const [reward, setReward] = useState(view.rewards[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const open = !view.closed && canRedeem;

  function run(work: () => Promise<{ ok: true } | { ok: false; error: string }>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await work();
      if (!result.ok) return setError(result.error);
      after?.();
      router.refresh();
    });
  }

  const worth = Number(points) > 0 ? inr(Math.round(Number(points) * view.pointValue * 100) / 100) : null;

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-text">
        <span className="flex items-center gap-2">
          <Gift className="h-4 w-4 text-brand" aria-hidden /> Loyalty & offers
        </span>
        <span className="flex items-center gap-2 text-xs font-normal text-muted">
          <Badge tone="brand">{view.customer.balance.toLocaleString("en-IN")} points</Badge>
          <Link href={`/loyalty/members/${view.customer.companyId}`} className="underline-offset-2 hover:underline">
            Customer&apos;s points
          </Link>
        </span>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {view.applied.length > 0 && (
          <ul className="space-y-1.5">
            {view.applied.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 rounded-md bg-surface-sunken px-3 py-1.5">
                <span className="text-text">{a.label}</span>
                <span className="flex items-center gap-2 tabular-nums text-success">
                  −{inr(a.amount)}
                  {open && (
                    <button
                      type="button"
                      aria-label={`Take ${a.label} off the bill`}
                      className="rounded p-0.5 text-muted hover:bg-surface hover:text-danger"
                      disabled={pending}
                      onClick={() => run(() => removeFromBill({ documentId, applicationId: a.id }))}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {view.applied.length > 0 && <p className="text-xs text-muted">Taken off before tax, spread over the lines as a discount.</p>}

        {view.earned != null && <p className="text-success">This bill earned {view.earned.toLocaleString("en-IN")} points when it was paid.</p>}
        {view.closed && view.applied.length === 0 && view.earned == null && <p className="text-muted">{view.closed}</p>}
        {!view.closed && !canRedeem && <p className="text-muted">Somebody who can take points and offers off a bill can redeem them here.</p>}

        {open && (
          <div className="grid gap-3 @2xl:grid-cols-3">
            <form
              className="space-y-1"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => redeemPointsOnBill({ documentId, points: Number(points) }));
              }}
            >
              <label className="text-xs text-muted" htmlFor="loyalty-points">
                Redeem points {view.redeemable ? `(up to ${view.redeemable.toLocaleString("en-IN")})` : `(at least ${view.minRedeemPoints})`}
              </label>
              <div className="flex gap-2">
                <Input id="loyalty-points" type="number" min={1} step={1} value={points} onChange={(e) => setPoints(e.target.value)} className="h-8" />
                <Button type="submit" size="sm" variant="secondary" disabled={pending || !(Number(points) > 0)}>
                  Redeem
                </Button>
              </div>
              {worth && <p className="text-xs text-muted">{worth} off</p>}
            </form>
            <form
              className="space-y-1"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => applyCodeOnBill({ documentId, code }), () => setCode(""));
              }}
            >
              <label className="text-xs text-muted" htmlFor="loyalty-code">
                Coupon or personal code
              </label>
              <div className="flex gap-2">
                <Input id="loyalty-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="WELCOME10" className="h-8 uppercase" />
                <Button type="submit" size="sm" variant="secondary" disabled={pending || !code.trim()}>
                  Apply
                </Button>
              </div>
            </form>
            {view.rewards.length > 0 && (
              <form
                className="space-y-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(() => applyRewardOnBill({ documentId, offerId: reward }));
                }}
              >
                <label className="text-xs text-muted" htmlFor="loyalty-reward">
                  A reward for their points
                </label>
                <div className="flex gap-2">
                  <Select id="loyalty-reward" value={reward} onChange={(e) => setReward(e.target.value)} className="h-8">
                    {view.rewards.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} — {r.pointsCost} points
                      </option>
                    ))}
                  </Select>
                  <Button type="submit" size="sm" variant="secondary" disabled={pending || !reward}>
                    Give
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
