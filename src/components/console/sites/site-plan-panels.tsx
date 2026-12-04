"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { LoaderCircle, Plus } from "lucide-react";
import { consoleAddSitePlanOffer, consoleRetireSitePlanOffer, consoleSaveSitePlanCard } from "@/actions/platform/console-site-plans";
import { ConfirmDialog } from "@/components/console/kit/confirm-dialog";
import { DefinitionList, Panel } from "@/components/console/kit/panel";
import { RelativeTime } from "@/components/console/kit/relative-time";
import { StatusPill } from "@/components/console/kit/status";
import { DataTable, RowActionsCell, TBody, THead, Td, Th, Tr } from "@/components/console/kit/table";
import { useConsoleAction } from "@/components/console/kit/use-console-action";
import { ActionNoticeRegion } from "@/components/ui/action-notice";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { formatMoney } from "@/lib/billing/money";
import {
  featureLines,
  featuresProblem,
  indiaDayStart,
  lastDayOf,
  offerMonthsOf,
  SITE_OFFER_LABEL_MAX,
  SITE_OFFER_MONTHS_MAX,
  SITE_PLAN_BADGE_MAX,
  SITE_PLAN_FEATURES_MAX,
  SITE_PLAN_TAGLINE_MAX,
  SITE_PLAN_WHY_MAX,
} from "@/lib/console-shared/site-plans";
import { paiseOf } from "@/lib/console-shared/sites";
import type { SitePlanExtras, SitePlanOfferRow, SitePlanOfferState } from "@/lib/sites/plans";
import { cn } from "@/lib/utils";

/**
 * A Deskzo Sites plan's own panels on its console page, under the plan itself: its card on deskzo.com/sites/plans
 * (tagline, features, badge, "Why this plan?") and its introductory prices. Sellers change them
 * (src/actions/platform/console-site-plans.ts); everybody else reads them.
 */

const money = (paise: number) => formatMoney(paise, "INR");
const day = (d: Date) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const months = (n: number) => `${n} month${n === 1 ? "" : "s"}`;

const STATE: Record<SitePlanOfferState, { label: string; tone: "success" | "neutral" | "warning" }> = {
  ON_SALE: { label: "On sale", tone: "success" },
  WAITING: { label: "Not started", tone: "warning" },
  ENDED: { label: "Ended", tone: "neutral" },
  RETIRED: { label: "Retired", tone: "neutral" },
};

export function SitePlanPanels({ extras, editable }: { extras: SitePlanExtras; editable: boolean }) {
  return (
    <div className="mt-6 space-y-6">
      <CardPanel extras={extras} editable={editable} />
      <OffersPanel extras={extras} editable={editable} />
    </div>
  );
}

function Field({ id, label, hint, problem, children }: { id: string; label: string; hint?: ReactNode; problem?: string | null; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {(problem || hint) && <p className={cn("text-xs", problem ? "text-danger" : "text-muted")}>{problem ?? hint}</p>}
    </div>
  );
}

function Footer({ pending, ready, label, onCancel }: { pending: boolean; ready: boolean; label: string; onCancel: () => void }) {
  return (
    <div className="sticky bottom-0 flex flex-col-reverse gap-2 bg-surface pt-2 sm:flex-row sm:justify-end">
      <Button type="button" variant="secondary" onClick={onCancel} disabled={pending}>
        Cancel
      </Button>
      <Button type="submit" disabled={!ready || pending} aria-busy={pending || undefined}>
        {pending && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}
        {label}
      </Button>
    </div>
  );
}

// ─── The card ────────────────────────────────────────────────────────────────────────────────────

function CardPanel({ extras, editable }: { extras: SitePlanExtras; editable: boolean }) {
  const [open, setOpen] = useState(false);
  const card = extras.card;
  return (
    <Panel
      title="Deskzo Sites card"
      description="How this plan is shown on deskzo.com/sites/plans and in the configurator. Its prices come from the plan and its introductory prices, never from here."
      actions={
        editable ? (
          <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
            {card ? "Edit card" : "Write card"}
          </Button>
        ) : undefined
      }
    >
      {card ? (
        <DefinitionList
          items={[
            { term: "Tagline", value: card.tagline || <span className="text-muted">None — the plan&apos;s description is shown</span>, wide: true },
            { term: "Badge", value: card.badge ?? <span className="text-muted">None</span> },
            { term: "Last changed", value: <RelativeTime at={card.updatedAt} /> },
            {
              term: "Features",
              wide: true,
              value: card.features.length ? (
                <ul className="list-disc space-y-0.5 pl-5">
                  {card.features.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              ) : (
                <span className="text-muted">None</span>
              ),
            },
            { term: "Why this plan?", value: card.why ?? <span className="text-muted">None</span>, wide: true },
          ]}
        />
      ) : (
        <p className="text-sm text-muted">No card yet: deskzo.com/sites/plans shows only its name, description and prices.</p>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={`${extras.name}: its card`} wide>
        {open && <CardForm extras={extras} onClose={() => setOpen(false)} />}
      </Dialog>
    </Panel>
  );
}

function CardForm({ extras, onClose }: { extras: SitePlanExtras; onClose: () => void }) {
  const id = useId();
  const action = useConsoleAction<null>();
  const [tagline, setTagline] = useState(extras.card?.tagline ?? "");
  const [badge, setBadge] = useState(extras.card?.badge ?? "");
  const [features, setFeatures] = useState((extras.card?.features ?? []).join("\n"));
  const [why, setWhy] = useState(extras.card?.why ?? "");
  const lines = featureLines(features);
  const problems = {
    tagline: tagline.trim().length > SITE_PLAN_TAGLINE_MAX ? `At most ${SITE_PLAN_TAGLINE_MAX} characters.` : null,
    badge: badge.trim().length > SITE_PLAN_BADGE_MAX ? `At most ${SITE_PLAN_BADGE_MAX} characters.` : null,
    features: featuresProblem(lines),
    why: why.trim().length > SITE_PLAN_WHY_MAX ? `At most ${SITE_PLAN_WHY_MAX} characters.` : null,
  };
  const ready = !Object.values(problems).some(Boolean);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready) return;
    action.run(() => consoleSaveSitePlanCard({ planKey: extras.key, tagline, features, badge, why }), { success: `${extras.name}'s card is saved.`, onDone: onClose });
  }

  return (
    <form onSubmit={submit} className="space-y-4 p-0.5" noValidate>
      <Field id={`${id}-tagline`} label="Tagline" problem={problems.tagline} hint="One line under the plan's name, like “For a clinic's first website”.">
        <Input id={`${id}-tagline`} value={tagline} onChange={(e) => setTagline(e.target.value)} readOnly={action.pending} autoComplete="off" />
      </Field>
      <Field id={`${id}-badge`} label="Badge (optional)" problem={problems.badge} hint="A word or two over the card, like “Most popular”: the card is drawn highlighted.">
        <Input id={`${id}-badge`} value={badge} onChange={(e) => setBadge(e.target.value)} readOnly={action.pending} className="w-64" autoComplete="off" />
      </Field>
      <Field
        id={`${id}-features`}
        label={`Features, one a line (${lines.length} of ${SITE_PLAN_FEATURES_MAX})`}
        problem={problems.features}
        hint="Only what the plan really includes today: a card is a promise."
      >
        <Textarea id={`${id}-features`} value={features} onChange={(e) => setFeatures(e.target.value)} readOnly={action.pending} rows={7} />
      </Field>
      <Field id={`${id}-why`} label="Why this plan? (optional)" problem={problems.why} hint="A short note under its features.">
        <Textarea id={`${id}-why`} value={why} onChange={(e) => setWhy(e.target.value)} readOnly={action.pending} rows={2} />
      </Field>
      <ActionNoticeRegion notice={action.error ? { tone: "error", message: action.error } : null} />
      <Footer pending={action.pending} ready={ready} label="Save card" onCancel={onClose} />
    </form>
  );
}

// ─── Introductory prices ─────────────────────────────────────────────────────────────────────────

function OffersPanel({ extras, editable }: { extras: SitePlanExtras; editable: boolean }) {
  const [adding, setAdding] = useState(false);
  const [retiring, setRetiring] = useState<SitePlanOfferRow | null>(null);
  const retire = useConsoleAction<null>();
  const canAdd = editable && extras.regularMonthly !== null;
  const renews = extras.renews ? `${money(extras.renews.amount)} a ${extras.renews.interval === "YEAR" ? "year" : "month"}` : null;

  return (
    <Panel
      title="Introductory prices"
      description={
        extras.regularMonthly !== null
          ? `So much a month for a number of months paid at once, below the plan's own ${money(extras.regularMonthly)} a month. After them it renews at ${renews}.`
          : "Give the plan a price in rupees first: an introductory price is shown against it."
      }
      padded={false}
      actions={
        canAdd ? (
          <Button type="button" size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" className="h-4 w-4" />
            New introductory price
          </Button>
        ) : undefined
      }
    >
      {extras.offers.length ? (
        <DataTable caption={`${extras.name}: introductory prices`} minWidth={760}>
          <THead>
            <Th numeric>Months</Th>
            <Th numeric>A month</Th>
            <Th numeric>Paid at once</Th>
            <Th numeric>Saves</Th>
            <Th>On sale</Th>
            <Th>State</Th>
            {editable && <Th srOnly>Actions</Th>}
          </THead>
          <TBody>
            {extras.offers.map((o) => (
              <Tr key={o.id}>
                <Td numeric>{o.months}</Td>
                <Td numeric>{money(o.monthly)}</Td>
                <Td numeric>{money(o.monthly * o.months)}</Td>
                <Td numeric muted>
                  {o.saving ? `${o.saving}%` : "—"}
                </Td>
                <Td muted>
                  {o.label ? <span className="block text-text">{o.label}</span> : null}
                  {o.startsAt || o.endsAt ? `${o.startsAt ? `From ${day(o.startsAt)}` : "From when it was made"}${o.endsAt ? `, to ${day(lastDayOf(new Date(o.endsAt)))}` : ""}` : "Until retired"}
                </Td>
                <Td nowrap>
                  <StatusPill tone={STATE[o.state].tone}>{STATE[o.state].label}</StatusPill>
                </Td>
                {editable && (
                  <RowActionsCell>
                    {o.state !== "RETIRED" && (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setRetiring(o)}>
                        Retire
                      </Button>
                    )}
                  </RowActionsCell>
                )}
              </Tr>
            ))}
          </TBody>
        </DataTable>
      ) : (
        <p className="px-5 py-4 text-sm text-muted">None yet: the plan is sold at its own price only.</p>
      )}
      <Dialog open={adding} onClose={() => setAdding(false)} title={`${extras.name}: new introductory price`}>
        {adding && <OfferForm extras={extras} onClose={() => setAdding(false)} />}
      </Dialog>
      <ConfirmDialog
        open={!!retiring}
        onClose={() => {
          retire.reset();
          setRetiring(null);
        }}
        title="Retire introductory price"
        confirmLabel="Retire"
        tone="danger"
        pending={retire.pending}
        error={retire.error}
        onConfirm={() => {
          const o = retiring;
          if (!o) return;
          retire.run(() => consoleRetireSitePlanOffer({ id: o.id }), { success: `${months(o.months)} at ${money(o.monthly)} a month is off sale.`, onDone: () => setRetiring(null) });
        }}
      >
        {retiring && `${months(retiring.months)} at ${money(retiring.monthly)} a month comes off sale now. Estimates already locked keep it.`}
      </ConfirmDialog>
    </Panel>
  );
}

function OfferForm({ extras, onClose }: { extras: SitePlanExtras; onClose: () => void }) {
  const id = useId();
  const action = useConsoleAction<{ id: string }>();
  const [monthsText, setMonthsText] = useState("12");
  const [rupees, setRupees] = useState("");
  const [label, setLabel] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const count = offerMonthsOf(monthsText);
  const monthly = rupees.trim() ? paiseOf(rupees.trim()) : null;
  const regular = extras.regularMonthly ?? 0;
  const starts = startsOn ? indiaDayStart(startsOn) : null;
  const ends = endsOn ? indiaDayStart(endsOn) : null;
  const problems = {
    months: monthsText.trim() && count === null ? `A whole number from 1 to ${SITE_OFFER_MONTHS_MAX}.` : null,
    rupees: rupees.trim() && monthly === null ? "Rupees, like 149: more than nothing." : monthly !== null && monthly >= regular ? `Below the plan's own ${money(regular)} a month.` : null,
    label: label.trim().length > SITE_OFFER_LABEL_MAX ? `At most ${SITE_OFFER_LABEL_MAX} characters.` : null,
    ends: starts && ends && ends < starts ? "Its last day is before its first." : null,
  };
  const replaces = count ? extras.offers.find((o) => o.months === count && o.state !== "RETIRED") : undefined;
  const ready = count !== null && monthly !== null && !Object.values(problems).some(Boolean);
  const saving = ready && monthly !== null ? Math.floor(((regular - monthly) * 100) / regular) : 0;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready) return;
    action.run(() => consoleAddSitePlanOffer({ planKey: extras.key, months: monthsText, rupees, label, startsOn, endsOn }), {
      success: `${months(count!)} at ${money(monthly!)} a month is saved.`,
      onDone: onClose,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4 p-0.5" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-months`} label="Months paid at once" problem={problems.months}>
          <Input id={`${id}-months`} value={monthsText} onChange={(e) => setMonthsText(e.target.value)} inputMode="numeric" readOnly={action.pending} className="w-28" autoComplete="off" />
        </Field>
        <Field id={`${id}-rupees`} label="Price a month, rupees, before GST" problem={problems.rupees}>
          <Input id={`${id}-rupees`} value={rupees} onChange={(e) => setRupees(e.target.value)} inputMode="decimal" readOnly={action.pending} className="w-36" autoComplete="off" />
        </Field>
        <Field id={`${id}-starts`} label="First day (optional)" hint="Empty: on sale as soon as it is saved.">
          <Input id={`${id}-starts`} type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} readOnly={action.pending} />
        </Field>
        <Field id={`${id}-ends`} label="Last day (optional)" problem={problems.ends} hint="Empty: until it is retired. Days are India's.">
          <Input id={`${id}-ends`} type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} readOnly={action.pending} />
        </Field>
      </div>
      <Field id={`${id}-label`} label="Label (optional)" problem={problems.label} hint="Shown beside the price, like “Diwali offer”.">
        <Input id={`${id}-label`} value={label} onChange={(e) => setLabel(e.target.value)} readOnly={action.pending} autoComplete="off" />
      </Field>
      {ready && monthly !== null && count !== null && (
        <p className="rounded-base bg-surface-sunken px-3 py-2 text-sm text-text">
          {money(monthly * count)} for the first {months(count)} — {money(monthly)} a month, saving {saving}% on {money(regular)} a month. Then {extras.renews ? `${money(extras.renews.amount)} a ${extras.renews.interval === "YEAR" ? "year" : "month"}` : "its own price"}.
        </p>
      )}
      {replaces && <p className="text-xs text-muted">It replaces {months(replaces.months)} at {money(replaces.monthly)} a month, which is retired. Estimates already locked keep that price.</p>}
      <ActionNoticeRegion notice={action.error ? { tone: "error", message: action.error } : null} />
      <Footer pending={action.pending} ready={ready} label="Save price" onCancel={onClose} />
    </form>
  );
}
