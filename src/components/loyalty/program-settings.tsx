"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveLoyaltyProgram, type ProgramSettingsView } from "@/actions/loyalty";
import { DEFAULT_PROGRAM, PROGRAM_BOUNDS, PROGRAM_LABELS, type ProgramRules } from "@/lib/loyalty/rules";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";

const GROUPS: { title: string; keys: (keyof ProgramRules)[] }[] = [
  { title: "Earning and spending", keys: ["pointsPer100", "pointValue", "minRedeemPoints", "maxRedeemPercent", "expiryDays"] },
  { title: "Referrals", keys: ["referrerPoints", "referredPoints"] },
];

/** Loyalty › Settings (Phase 0 C — src/lib/loyalty/rules.ts). */
export function ProgramSettings({ view }: { view: ProgramSettingsView }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<keyof ProgramRules, string>>(
    () => Object.fromEntries(Object.entries(view.rules).map(([k, v]) => [k, String(v)])) as Record<keyof ProgramRules, string>,
  );
  const [birthday, setBirthday] = useState(view.birthdayOfferId ?? "");
  const [anniversary, setAnniversary] = useState(view.anniversaryOfferId ?? "");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const per100 = Number(values.pointsPer100) || 0;
  const worth = Number(values.pointValue) || 0;
  // What a ₹1,000 bill gives back, in words, so the two numbers make sense together.
  const back = Math.floor(10 * per100) * worth;

  function save() {
    setError(null);
    setNotice(null);
    const rules = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)])) as ProgramRules;
    startTransition(async () => {
      const result = await saveLoyaltyProgram({ ...rules, birthdayOfferId: birthday || null, anniversaryOfferId: anniversary || null });
      if (!result.ok) return setError(result.error);
      setNotice("Saved.");
      router.refresh();
    });
  }

  const offerPicker = (value: string, onChange: (v: string) => void, label: string) => (
    <label className="block space-y-1">
      <span className="block text-xs text-muted">{label}</span>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">No offer — a greeting only</option>
        {view.offers.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </Select>
    </label>
  );

  return (
    <div className="animate-fade-rise max-w-3xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-text">Loyalty settings</h1>
        <p className="mt-1 text-sm text-muted">
          The programme started on {view.startedAt.slice(0, 10)}; bills paid before then don&apos;t earn. Changes apply to points earned and redeemed from now on.
        </p>
      </div>

      {GROUPS.map((g) => (
        <Card key={g.title}>
          <CardHeader className="text-sm font-medium text-text">{g.title}</CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 text-sm @2xl:grid-cols-2">
            {g.keys.map((k) => (
              <label key={k} className="block space-y-1">
                <span className="block text-xs text-muted">{PROGRAM_LABELS[k]}</span>
                <Input
                  type="number"
                  min={PROGRAM_BOUNDS[k].min}
                  max={PROGRAM_BOUNDS[k].max}
                  step={k === "pointValue" || k === "pointsPer100" ? "0.01" : "1"}
                  value={values[k]}
                  onChange={(e) => setValues({ ...values, [k]: e.target.value })}
                  placeholder={String(DEFAULT_PROGRAM[k])}
                />
              </label>
            ))}
            {g.title === "Earning and spending" && (
              <p className="text-xs text-muted @2xl:col-span-2">
                A ₹1,000 bill earns {Math.floor(10 * per100)} points, worth ₹{back.toFixed(2)} on a later bill — {((back / 1000) * 100).toFixed(1)}% back.
              </p>
            )}
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader className="text-sm font-medium text-text">Birthday and anniversary offers</CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 text-sm @2xl:grid-cols-2">
          {offerPicker(birthday, setBirthday, "On a birthday")}
          {offerPicker(anniversary, setAnniversary, "On an anniversary")}
          <p className="text-xs text-muted @2xl:col-span-2">
            Each customer gets a code of their own for it, once a year, in the Automate triggers &ldquo;A customer&apos;s birthday is coming up&rdquo; and &ldquo;…anniversary…&rdquo; — use{" "}
            <code>{"{{trigger.offer.code}}"}</code> in the message. Make the offer under Coupons &amp; rewards first.
          </p>
        </CardContent>
      </Card>

      {(notice || error) && (
        <p role={error ? "alert" : "status"} className={error ? "text-sm text-danger" : "text-sm text-success"}>
          {error ?? notice}
        </p>
      )}
      <Button onClick={save} disabled={pending}>
        Save
      </Button>
    </div>
  );
}
