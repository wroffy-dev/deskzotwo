import type { Metadata } from "next";
import { Check } from "lucide-react";
import { chooseSitesPlan } from "@/actions/platform/sites-configure";
import { Breadcrumbs, buttonClasses, ButtonLink, Container, Eyebrow, SiteAnchor } from "@/components/site/ui";
import { formatMoney } from "@/lib/billing/money";
import { PLATFORM_GST_PERCENT } from "@/lib/billing/platform-gst";
import { lastDayOf } from "@/lib/console-shared/site-plans";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { TEMPLATE_KEY } from "@/lib/sites/catalogue";
import { configureHref, plansHref } from "@/lib/sites/configurator";
import { intervalsOf, intervalWord, monthsWord, regularMonthly, savingPercent, termsOf, type SitesOffer, type SitesPlan } from "@/lib/sites/estimate";
import { sitesOffer } from "@/lib/sites/quote";
import { cn } from "@/lib/utils";

/**
 * deskzo.com/sites/plans — Deskzo Sites' plans side by side: every plan staff sell as Deskzo Sites (Console › Plans,
 * a plan of the product "Deskzo Sites"), with the card they wrote for it (src/lib/sites/plans.ts) and its prices,
 * read live from the control plane. `?term=48` shows each plan for 48 months paid at once where it has an
 * introductory price for them (the most months on offer by default); `?term=0`, each month. `?design=` is the design
 * to go back to once a plan is chosen.
 *
 * Every figure is the database's: a struck-through price is the plan's own monthly price — the one it renews at — and
 * a saving is worked out from the two, rounded down, never typed by anybody. Choosing a plan buys nothing: it is kept
 * for this browser (src/actions/platform/sites-configure.ts `chooseSitesPlan`) and priced again in the configurator.
 */

export const metadata: Metadata = {
  title: "Deskzo Sites plans and prices",
  description: "Compare Deskzo Sites plans: what each includes, what you pay first and what it renews at.",
  alternates: { canonical: "/sites/plans" },
};

const money = (amount: number, currency: string) => formatMoney(amount, currency).replace(/\.00$/, "");
const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" });

export default async function SitesPlansPage({ searchParams }: PageProps<"/platform-site/sites/plans">) {
  const query = await searchParams;
  const rawDesign = typeof query.design === "string" ? query.design : "";
  const design = rawDesign && TEMPLATE_KEY.test(rawDesign) && rawDesign.length <= 60 ? rawDesign : null;
  const offer: SitesOffer | null = controlConfigured() ? await sitesOffer(controlDb()) : null;
  const terms = offer ? termsOf(offer) : [];
  const asked = Number(typeof query.term === "string" ? query.term : NaN);
  const term = asked === 0 || terms.includes(asked) ? asked : (terms[0] ?? 0);

  return (
    <Container className="space-y-10 py-10 sm:py-14">
      <div className="space-y-4">
        <Breadcrumbs trail={[{ name: "Deskzo Sites", href: "/sites" }]} current="Plans" />
        <div className="max-w-2xl space-y-3">
          <Eyebrow>Deskzo Sites</Eyebrow>
          <h1 className="text-3xl font-semibold tracking-tight text-text sm:text-4xl">Plans for your website</h1>
          <p className="text-muted">
            Every plan includes hosting, HTTPS and your site&apos;s enquiries in your Deskzo workspace. {design ? "Choose one to go back to your design" : "Choose one, then a design"}: nothing is charged until you sign up and pay.
          </p>
          {design && (
            <SiteAnchor href={configureHref(design)} className="inline-block text-sm font-medium text-brand hover:underline">
              Back to your design without changing plan
            </SiteAnchor>
          )}
        </div>
      </div>

      {!offer || offer.plans.length === 0 ? (
        <div className="space-y-4 rounded-xl border border-line bg-surface-sunken p-6">
          <p className="text-text">Prices for Deskzo Sites aren&apos;t set yet. Write to us and we&apos;ll send you an estimate.</p>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href="/contact?topic=sales" label="Write to us" />
            <ButtonLink href="/sites" label="See the designs" tone="secondary" />
          </div>
        </div>
      ) : (
        <>
          {terms.length > 0 && <TermSwitch terms={terms} term={term} design={design} />}
          <ul className={cn("grid gap-6", offer.plans.length >= 3 ? "lg:grid-cols-3" : offer.plans.length === 2 ? "md:grid-cols-2" : "max-w-md")}>
            {offer.plans.map((plan) => (
              <li key={plan.id} className="flex">
                <PlanCard plan={plan} currency={offer.currency} term={term} design={design} />
              </li>
            ))}
          </ul>
          <p className="max-w-3xl text-sm text-muted">
            Prices are before GST at {PLATFORM_GST_PERCENT}%. An introductory price is for the months shown, paid at once; after them a plan renews at its own price. A domain of your own and add-ons are chosen in the next steps.
          </p>
        </>
      )}
    </Container>
  );
}

/** Months paid at once, or each month: links, so the page works without scripts and each view has its own address. */
function TermSwitch({ terms, term, design }: { terms: number[]; term: number; design: string | null }) {
  const options = [...terms.map((t) => ({ value: t, label: monthsWord(t) })), { value: 0, label: "Each month" }];
  return (
    <nav aria-label="How long you pay for at once">
      <ul className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-surface-sunken p-1 text-sm">
        {options.map((o) => (
          <li key={o.value}>
            <SiteAnchor
              href={plansHref({ design, term: o.value })}
              aria-current={o.value === term ? "page" : undefined}
              className={cn(
                "inline-flex rounded-full px-4 py-1.5 font-medium",
                o.value === term ? "bg-surface text-text shadow-sm ring-1 ring-line" : "text-muted hover:text-text",
              )}
            >
              {o.label}
            </SiteAnchor>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function PlanCard({ plan, currency, term, design }: { plan: SitesPlan; currency: string; term: number; design: string | null }) {
  const intro = term ? (plan.offers.find((o) => o.months === term) ?? null) : null;
  const regular = regularMonthly(plan);
  const renews = intervalsOf(plan)[0]!;
  const own = plan.prices.find((p) => p.interval === renews)!;
  const saving = intro ? savingPercent(plan, intro) : 0;
  const highlighted = !!plan.card?.badge;
  const choose = chooseSitesPlan.bind(null, plan.key, intro ? intro.months : 0, design ?? "");
  const headingId = `plan-${plan.key}`;

  return (
    <article aria-labelledby={headingId} className={cn("flex w-full flex-col gap-5 rounded-2xl border bg-surface p-6 shadow-sm", highlighted ? "border-brand ring-2 ring-brand" : "border-line")}>
      <div className="flex min-h-6 flex-wrap items-center gap-2">
        {plan.card?.badge && <span className="rounded-full bg-brand px-2.5 py-0.5 text-xs font-semibold text-brand-contrast">{plan.card.badge}</span>}
        {saving > 0 && <span className="rounded-full border border-brand/40 px-2.5 py-0.5 text-xs font-semibold text-brand">Save {saving}%</span>}
      </div>
      <div className="space-y-1.5">
        <h2 id={headingId} className="text-xl font-semibold text-text">
          {plan.name}
        </h2>
        {(plan.card?.tagline || plan.description) && <p className="text-sm text-muted">{plan.card?.tagline || plan.description}</p>}
      </div>

      <div className="space-y-1">
        {intro && regular !== null && (
          <p className="text-sm text-muted">
            <span className="sr-only">Its own price: </span>
            <s>{money(regular, currency)}</s> a month
          </p>
        )}
        <p className="text-text">
          <span className="text-4xl font-semibold tracking-tight tabular-nums">{money(intro ? intro.monthly : (regular ?? own.amount), currency)}</span>
          <span className="text-sm text-muted"> /month</span>
        </p>
        {intro?.label && (
          <p className="text-xs font-medium text-brand">
            {intro.label}
            {intro.endsAt ? `, to ${day(lastDayOf(intro.endsAt))}` : ""}
          </p>
        )}
      </div>

      <form action={choose}>
        <button type="submit" className={cn(buttonClasses(highlighted ? "primary" : "secondary", "lg"), "w-full justify-center")}>
          Choose {plan.name}
        </button>
      </form>

      <p className="text-xs leading-relaxed text-muted">
        {intro
          ? `${money(intro.monthly * intro.months, currency)} for the first ${monthsWord(intro.months)}${regular !== null ? ` (${money(regular * intro.months, currency)} at its own price)` : ""}. Then ${money(own.amount, currency)} a ${intervalWord(renews)}.`
          : renews === "MONTH"
            ? `Paid each month.${plan.offers.length ? ` From ${money(plan.offers[0]!.monthly, currency)} a month when ${monthsWord(plan.offers[0]!.months)} are paid at once.` : ""}`
            : `${money(own.amount, currency)} a year, paid yearly.`}
        {own.perSeat ? " For one person; people you add later are priced the same." : ""}
      </p>

      {plan.card && plan.card.features.length > 0 && (
        <ul className="space-y-2 border-t border-line pt-5 text-sm text-text">
          {plan.card.features.map((f, i) => (
            <li key={i} className="flex gap-2.5">
              <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
              <span>{f}</span>
            </li>
          ))}
        </ul>
      )}

      {plan.card?.why && (
        <div className="mt-auto rounded-xl bg-surface-sunken p-4 text-sm">
          <p className="font-medium text-text">Why this plan?</p>
          <p className="mt-1 text-muted">{plan.card.why}</p>
        </div>
      )}
    </article>
  );
}
