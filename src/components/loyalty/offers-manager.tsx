"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { saveLoyaltyOffer } from "@/actions/loyalty";
import type { OfferRow } from "@/lib/loyalty/members";
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { ListHeader } from "@/components/ui/list-header";

type Draft = {
  id?: string;
  kind: "COUPON" | "REWARD";
  name: string;
  description: string;
  code: string;
  discountKind: "PERCENT" | "AMOUNT";
  discountValue: string;
  maxDiscount: string;
  minBill: string;
  pointsCost: string;
  validFrom: string;
  validUntil: string;
  usageLimit: string;
  perCustomerLimit: string;
  codeValidDays: string;
  active: boolean;
};

const BLANK: Draft = {
  kind: "COUPON",
  name: "",
  description: "",
  code: "",
  discountKind: "PERCENT",
  discountValue: "10",
  maxDiscount: "",
  minBill: "",
  pointsCost: "",
  validFrom: "",
  validUntil: "",
  usageLimit: "",
  perCustomerLimit: "1",
  codeValidDays: "30",
  active: true,
};

const str = (v: number | string | null) => (v == null ? "" : String(v));
const draftOf = (o: OfferRow): Draft => ({
  id: o.id,
  kind: o.kind,
  name: o.name,
  description: o.description ?? "",
  code: o.code ?? "",
  discountKind: o.discountKind,
  discountValue: str(o.discountValue),
  maxDiscount: str(o.maxDiscount),
  minBill: str(o.minBill),
  pointsCost: str(o.pointsCost),
  validFrom: o.validFrom ?? "",
  validUntil: o.validUntil ?? "",
  usageLimit: str(o.usageLimit),
  perCustomerLimit: str(o.perCustomerLimit),
  codeValidDays: str(o.codeValidDays),
  active: o.active,
});

const num = (v: string) => (v.trim() === "" ? null : Number(v));

/** Coupons and rewards, with their windows and limits (Phase 0 C — src/lib/loyalty/rules.ts `offerRefusal`). */
export function OffersManager({ offers, manage }: { offers: OfferRow[]; manage: boolean }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  function save() {
    if (!draft) return;
    setError(null);
    startTransition(async () => {
      const result = await saveLoyaltyOffer({
        ...draft,
        discountValue: Number(draft.discountValue),
        maxDiscount: num(draft.maxDiscount),
        minBill: num(draft.minBill),
        pointsCost: num(draft.pointsCost),
        usageLimit: num(draft.usageLimit),
        perCustomerLimit: num(draft.perCustomerLimit),
        codeValidDays: Number(draft.codeValidDays) || 30,
        validFrom: draft.validFrom || null,
        validUntil: draft.validUntil || null,
      });
      if (!result.ok) return setError(result.error);
      setDraft(null);
      router.refresh();
    });
  }

  const field = (label: string, input: React.ReactNode, hint?: string) => (
    <label className="block space-y-1 text-sm">
      <span className="block text-xs text-muted">{label}</span>
      {input}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );

  return (
    <div className="animate-fade-rise space-y-5">
      <ListHeader
        title="Coupons & rewards"
        actions={
          manage && (
            <Button size="sm" onClick={() => (setError(null), setDraft({ ...BLANK }))}>
              <Plus className="h-4 w-4" aria-hidden /> New
            </Button>
          )
        }
      />
      <p className="max-w-2xl text-sm text-muted">
        A coupon is a code a customer quotes at the counter; a reward is bought with their points. Both come off a draft invoice before tax, within their dates
        and limits. A birthday or anniversary offer is any of these, named in Loyalty settings.
      </p>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Offer</th>
              <th className="px-4 py-2 font-medium">Gives</th>
              <th className="px-4 py-2 font-medium">Dates</th>
              <th className="px-4 py-2 text-right font-medium">Used</th>
              <th className="px-4 py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {offers.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-muted">
                  No coupons or rewards yet.
                </td>
              </tr>
            )}
            {offers.map((o) => (
              <tr key={o.id} className="border-b border-line last:border-0">
                <td className="px-4 py-2">
                  <span className="font-medium text-text">{o.name}</span>{" "}
                  <Badge tone={o.kind === "REWARD" ? "blue" : "brand"}>{o.kind === "REWARD" ? `Reward · ${o.pointsCost} points` : o.code ?? "Personal codes only"}</Badge>
                  {!o.active && (
                    <Badge tone="default" className="ml-1">
                      Off
                    </Badge>
                  )}
                </td>
                <td className="px-4 py-2 text-muted">{o.summary}</td>
                <td className="px-4 py-2 text-muted">{o.validFrom || o.validUntil ? `${o.validFrom ?? "now"} to ${o.validUntil ?? "no end"}` : "Always"}</td>
                <td className="px-4 py-2 text-right tabular-nums">
                  {o.uses}
                  {o.usageLimit != null && <span className="text-muted"> / {o.usageLimit}</span>}
                  {o.perCustomerLimit != null && <span className="block text-xs text-muted">{o.perCustomerLimit} a customer</span>}
                </td>
                <td className="px-4 py-2 text-right">
                  {manage && (
                    <Button size="sm" variant="ghost" onClick={() => (setError(null), setDraft(draftOf(o)))}>
                      Edit
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Dialog open={!!draft} onClose={() => setDraft(null)} title={draft?.id ? "Edit offer" : "New offer"} large>
        {draft && (
          <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
            {field(
              "Kind",
              <Select value={draft.kind} onChange={(e) => set("kind", e.target.value as Draft["kind"])}>
                <option value="COUPON">Coupon — a code quoted at the counter</option>
                <option value="REWARD">Reward — bought with points</option>
              </Select>,
            )}
            {field("Name", <Input value={draft.name} onChange={(e) => set("name", e.target.value)} placeholder="Welcome 10% off" />)}
            {draft.kind === "COUPON"
              ? field("Code", <Input value={draft.code} onChange={(e) => set("code", e.target.value.toUpperCase())} placeholder="WELCOME10" className="uppercase" />, "Leave it empty for an offer only given as personal codes (a birthday's).")
              : field("Costs (points)", <Input type="number" min={1} value={draft.pointsCost} onChange={(e) => set("pointsCost", e.target.value)} />)}
            <div className="flex gap-2">
              {field(
                "Takes off",
                <Select value={draft.discountKind} onChange={(e) => set("discountKind", e.target.value as Draft["discountKind"])}>
                  <option value="PERCENT">A percent</option>
                  <option value="AMOUNT">An amount (₹)</option>
                </Select>,
              )}
              {field(draft.discountKind === "PERCENT" ? "%" : "₹", <Input type="number" min={0} value={draft.discountValue} onChange={(e) => set("discountValue", e.target.value)} />)}
            </div>
            {draft.discountKind === "PERCENT" && field("At most (₹)", <Input type="number" min={0} value={draft.maxDiscount} onChange={(e) => set("maxDiscount", e.target.value)} placeholder="No cap" />)}
            {field("Bill of at least (₹, before tax)", <Input type="number" min={0} value={draft.minBill} onChange={(e) => set("minBill", e.target.value)} placeholder="Any bill" />)}
            {field("From", <Input type="date" value={draft.validFrom} onChange={(e) => set("validFrom", e.target.value)} />)}
            {field("Until (the whole day)", <Input type="date" value={draft.validUntil} onChange={(e) => set("validUntil", e.target.value)} />)}
            {field("Uses in all", <Input type="number" min={1} value={draft.usageLimit} onChange={(e) => set("usageLimit", e.target.value)} placeholder="No limit" />)}
            {field("Uses by one customer", <Input type="number" min={1} value={draft.perCustomerLimit} onChange={(e) => set("perCustomerLimit", e.target.value)} placeholder="No limit" />)}
            {field("A personal code for it lasts (days)", <Input type="number" min={1} value={draft.codeValidDays} onChange={(e) => set("codeValidDays", e.target.value)} />)}
            <div className="@2xl:col-span-2">{field("Description", <Textarea rows={2} value={draft.description} onChange={(e) => set("description", e.target.value)} />)}</div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.active} onChange={(e) => set("active", e.target.checked)} /> On
            </label>
            {error && (
              <p role="alert" className="text-sm text-danger @2xl:col-span-2">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2 @2xl:col-span-2">
              <Button variant="ghost" onClick={() => setDraft(null)}>
                Cancel
              </Button>
              <Button onClick={save} disabled={pending}>
                Save
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
