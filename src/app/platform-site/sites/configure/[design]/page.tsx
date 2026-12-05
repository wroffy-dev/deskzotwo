import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { lockSiteEstimate, saveSiteConfiguration } from "@/actions/platform/sites-configure";
import { Breadcrumbs, buttonClasses, ButtonLink, Container, SiteAnchor } from "@/components/site/ui";
import { Input, Label } from "@/components/ui/input";
import { formatMoney } from "@/lib/billing/money";
import { lastDayOf } from "@/lib/console-shared/site-plans";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { TEMPLATE_KEY, TemplateUnavailable } from "@/lib/sites/catalogue";
import {
  browserHashOf,
  configureHref,
  CONFIGURATOR_COOKIE,
  CONFIGURE_PROBLEMS,
  CONFIGURE_STEPS,
  PLAN_COOKIE,
  plansHref,
  previousStep,
  problemOf,
  stepOf,
  withPlanChoice,
  type ConfigureStep,
} from "@/lib/sites/configurator";
import {
  addOnPrices,
  BUSINESS_NAME_MAX,
  intervalsOf,
  intervalWord,
  lineTerms,
  monthsWord,
  ownDomainAllowed,
  payValue,
  planOf,
  QUOTE_DAYS,
  regularMonthly,
  savingPercent,
  type Estimate,
  type SiteChoices,
  type SitesOffer,
  type SitesPlan,
} from "@/lib/sites/estimate";
import { sitesDomain } from "@/lib/sites/host";
import { designOffer, draftOf, estimateNow, sitesOffer } from "@/lib/sites/quote";

/**
 * Deskzo Sites' configurator, deskzo.com/sites/configure/<design> (docs/notes/sites-flow-map.md B05–B08): from a
 * design's preview to an itemised estimate, before any account — the site and how it is paid for, add-ons, the
 * address, then the estimate, locked on the server (src/actions/platform/sites-configure.ts). Each step is a plain
 * form whose choices are kept for this browser, so back, refresh and signing in keep them; the running total
 * beside it is priced on the server from what is on sale, never from the page. Nothing is charged here.
 *
 * The first step chooses one of Deskzo Sites' plans (deskzo.com/sites/plans compares them) and how it is paid for:
 * each month or year, or a number of months at once at the plan's introductory price, renewing at its own price.
 */

export const metadata: Metadata = { title: "Build your website", robots: { index: false, follow: true } };

type Design = Awaited<ReturnType<typeof designOffer>>;

async function load(key: string) {
  if (!TEMPLATE_KEY.test(key) || key.length > 60 || !controlConfigured()) return null;
  const control = controlDb();
  let design: Design;
  try {
    design = await designOffer(control, key);
  } catch (err) {
    if (err instanceof TemplateUnavailable) return null;
    throw err;
  }
  const jar = await cookies();
  const browserHash = browserHashOf(jar.get(CONFIGURATOR_COOKIE)?.value);
  const [offer, saved] = await Promise.all([sitesOffer(control), draftOf(control, browserHash, design.templateId)]);
  // Not configured yet: the plan chosen on the plans page, if any, is where it starts.
  const draft = saved.id ? saved : { ...saved, choices: withPlanChoice(saved.choices, offer, jar.get(PLAN_COOKIE)?.value) };
  const estimate = await estimateNow(control, design, draft.choices);
  return { design, offer, draft, estimate };
}

const money = (amount: number, currency: string) => formatMoney(amount, currency);
const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" });

export default async function ConfigureDesign({ params, searchParams }: PageProps<"/platform-site/sites/configure/[design]">) {
  const { design: key } = await params;
  const query = await searchParams;
  const loaded = await load(String(key));
  if (!loaded) return <Unavailable />;
  const { design, offer, draft, estimate } = loaded;
  const step = stepOf(query.step);
  const problem = problemOf(query.problem);
  const save = saveSiteConfiguration.bind(null, design.key, step);
  const back = previousStep(step);
  // What the steps show: the choices as priced (a plan or months no longer on sale moved on), else as saved.
  const choices: SiteChoices = estimate.ok ? estimate.choices : draft.choices;
  const plan = planOf(offer, choices.planId);

  return (
    <Container className="space-y-8 py-10 sm:py-14">
      <div className="space-y-4">
        <Breadcrumbs trail={[{ name: "Deskzo Sites", href: "/sites" }, { name: design.name, href: `/sites/${design.key}` }]} current="Build your website" />
        <div className="flex flex-wrap items-center gap-4">
          <span aria-hidden="true" className="h-12 w-12 shrink-0 rounded-lg border border-line" style={{ background: design.accent }} />
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Build a website like {design.name}</h1>
            <p className="text-sm text-muted">
              A design for {design.category.name.toLowerCase()} · {design.tier === "FREE" ? "Free design" : "Premium design"} · version {design.version} ·{" "}
              <SiteAnchor href={`/sites/${design.key}`} className="font-medium text-brand hover:underline">
                See it again
              </SiteAnchor>
            </p>
          </div>
        </div>
        <Steps current={step} design={design.key} started={!!draft.id} />
      </div>

      {problem && (
        <p role="alert" className="rounded-base border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-danger">
          {CONFIGURE_PROBLEMS[problem]}
        </p>
      )}
      {draft.versionId && draft.versionId !== design.versionId && (
        <p className="rounded-base border border-line bg-surface-sunken px-4 py-3 text-sm text-text">
          {design.name} has a newer version since you started (version {design.version}). Your choices are kept, and the estimate is for the new version.
        </p>
      )}

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="rounded-xl border border-line bg-surface p-5 shadow-sm sm:p-7">
          {step === "review" ? (
            <Review design={design} estimate={estimate} lock={lockSiteEstimate.bind(null, design.key)} />
          ) : (
            <form action={save} className="space-y-6">
              {step === "site" && <SiteStep offer={offer} plan={plan} design={design} choices={choices} />}
              {step === "features" && <FeaturesStep offer={offer} plan={plan} design={design} chosen={draft.choices.addOnPlanIds} choices={choices} />}
              {step === "address" && <AddressStep plan={plan} address={draft.choices.address} ownDomain={draft.choices.ownDomain} />}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
                {back ? <ButtonLink href={configureHref(design.key, back)} label="Back" tone="ghost" /> : <ButtonLink href={`/sites/${design.key}`} label="Back to the design" tone="ghost" />}
                <button type="submit" className={buttonClasses("primary", "lg")}>
                  {step === "address" ? "See your estimate" : "Continue"}
                </button>
              </div>
            </form>
          )}
        </div>
        {step !== "review" && <Summary estimate={estimate} design={design.key} />}
      </div>
    </Container>
  );
}

function Unavailable() {
  return (
    <Container className="space-y-4 py-16">
      <h1 className="text-2xl font-semibold text-text">This design isn&apos;t available</h1>
      <p className="text-muted">It may have been taken off sale. Pick another design for your business.</p>
      <ButtonLink href="/sites" label="See all designs" />
    </Container>
  );
}

/** Where the visitor is: each step, the ones before this one as links back. */
function Steps({ current, design, started }: { current: ConfigureStep; design: string; started: boolean }) {
  const at = CONFIGURE_STEPS.findIndex((s) => s.key === current);
  return (
    <nav aria-label="Steps">
      <ol className="flex flex-wrap gap-2 text-sm">
        {CONFIGURE_STEPS.map((s, i) => {
          const label = `${i + 1}. ${s.label}`;
          const reachable = i < at || (started && i !== at);
          return (
            <li key={s.key}>
              {i === at ? (
                <span aria-current="step" className="inline-flex rounded-full bg-brand px-3 py-1 font-medium text-brand-contrast">
                  {label}
                </span>
              ) : reachable ? (
                <SiteAnchor href={configureHref(design, s.key)} className="inline-flex rounded-full border border-line px-3 py-1 text-text hover:bg-surface-sunken">
                  {label}
                </SiteAnchor>
              ) : (
                <span className="inline-flex rounded-full border border-line px-3 py-1 text-subtle">{label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function StepHeading({ title, intro }: { title: string; intro: string }) {
  return (
    <div className="space-y-1">
      <h2 className="text-lg font-semibold text-text">{title}</h2>
      <p className="text-sm text-muted">{intro}</p>
    </div>
  );
}

function Choice({ name, value, checked, disabled, type = "radio", title, children }: { name: string; value: string; checked: boolean; disabled?: boolean; type?: "radio" | "checkbox"; title: string; children?: ReactNode }) {
  return (
    <label className={`flex gap-3 rounded-base border px-4 py-3 ${disabled ? "border-line bg-surface-sunken text-subtle" : "cursor-pointer border-line hover:border-line-strong has-[:checked]:border-brand has-[:checked]:bg-surface-sunken"}`}>
      <input type={type} name={name} value={value} defaultChecked={checked} disabled={disabled} className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand)]" />
      <span className="min-w-0 space-y-0.5">
        <span className="block text-sm font-medium text-text">{title}</span>
        {children && <span className="block text-sm text-muted">{children}</span>}
      </span>
    </label>
  );
}

function SiteStep({ offer, plan, design, choices }: { offer: SitesOffer; plan: SitesPlan | null; design: Design; choices: SiteChoices }) {
  const pay = payValue(choices);
  return (
    <>
      <StepHeading title="Your site" intro={`Your website starts as ${design.name}, with its sample content for you to replace. Choosing here buys nothing.`} />
      <div>
        <Label htmlFor="businessName">Your business&apos;s name (optional)</Label>
        <Input id="businessName" name="businessName" defaultValue={choices.businessName} maxLength={BUSINESS_NAME_MAX} autoComplete="organization" placeholder="Smile Dental Clinic" />
        <p className="mt-1 text-xs text-muted">Carried into signing up. You can change it on your website at any time.</p>
      </div>
      {offer.plans.length && plan ? (
        <>
          <fieldset className="space-y-2">
            <legend className="mb-2 flex w-full flex-wrap items-baseline justify-between gap-2 text-sm font-medium text-text">
              <span>Your plan</span>
              <SiteAnchor href={plansHref({ design: design.key, term: choices.termMonths ?? 0 })} className="text-sm font-normal text-brand hover:underline">
                Compare plans
              </SiteAnchor>
            </legend>
            {offer.plans.map((p) => {
              const monthly = regularMonthly(p);
              const best = p.offers[0];
              return (
                <Choice key={p.id} name="plan" value={p.id} checked={p.id === plan.id} title={p.card?.badge ? `${p.name} · ${p.card.badge}` : p.name}>
                  {p.card?.tagline ? `${p.card.tagline} ` : ""}
                  {best
                    ? `From ${money(best.monthly, offer.currency)} a month for ${monthsWord(best.months)} paid at once; ${money(monthly!, offer.currency)} a month after.`
                    : monthly !== null
                      ? `${money(monthly, offer.currency)} a month.`
                      : ""}
                </Choice>
              );
            })}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium text-text">How you pay for {plan.name}</legend>
            {plan.offers.map((o) => {
              const renews = intervalsOf(plan)[0]!;
              const own = plan.prices.find((x) => x.interval === renews)!;
              const saving = savingPercent(plan, o);
              return (
                <Choice key={o.id} name="pay" value={`T${o.months}`} checked={pay === `T${o.months}`} title={`${monthsWord(o.months)} at once${saving ? `, save ${saving}%` : ""}`}>
                  {money(o.monthly, offer.currency)} a month: {money(o.monthly * o.months, offer.currency)} now for {monthsWord(o.months)}, then {money(own.amount, offer.currency)} a {intervalWord(renews)}. Before GST.
                  {o.label ? ` ${o.label}${o.endsAt ? `, to ${day(lastDayOf(o.endsAt))}` : ""}.` : ""}
                </Choice>
              );
            })}
            {intervalsOf(plan).map((i) => {
              const price = plan.prices.find((p) => p.interval === i)!;
              return (
                <Choice key={i} name="pay" value={i} checked={pay === i} title={i === "YEAR" ? "Every year" : "Every month"}>
                  {money(price.amount, offer.currency)} a {intervalWord(i)}, before GST{price.perSeat ? ", for one person" : ""}.
                </Choice>
              );
            })}
            {offer.plans.length > 1 && <p className="text-xs text-muted">These are {plan.name}&apos;s prices. Choose another plan and continue to see its own.</p>}
          </fieldset>
          {plan.description && <p className="text-sm text-muted">{plan.description}.</p>}
        </>
      ) : (
        <p className="rounded-base border border-line bg-surface-sunken px-4 py-3 text-sm text-text">Prices for Deskzo Sites aren&apos;t set yet. Go on to see what&apos;s included, and write to us for an estimate.</p>
      )}
    </>
  );
}

function FeaturesStep({ offer, plan, design, chosen, choices }: { offer: SitesOffer; plan: SitesPlan | null; design: Design; chosen: string[]; choices: SiteChoices }) {
  const months = choices.termMonths;
  const addOns = offer.addOns.filter((a) => plan?.addOnIds.includes(a.id));
  return (
    <>
      <StepHeading title="Features" intro="What comes with every Deskzo Sites website, and add-ons you can choose. Nothing is ticked for you." />
      {plan?.card && plan.card.features.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-text">With {plan.name}</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-text">
            {plan.card.features.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-2">
        <h3 className="text-sm font-medium text-text">Every website has</h3>
        <ul className="list-disc space-y-1 pl-5 text-sm text-text">
          <li>
            The {design.name} design{design.tier === "PREMIUM" ? (design.price ? `: a premium design, ${money(design.price.amount, offer.currency)} once, before GST` : ": a premium design, priced on request") : ", free"}
          </li>
          <li>Hosting, and HTTPS on every address of your site</li>
          <li>An address on {sitesDomain() ?? "deskzo.site"}</li>
          <li>Editing your pages yourself, and publishing when you&apos;re ready</li>
          <li>Enquiries and bookings from your website in your Deskzo workspace</li>
        </ul>
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-text">Add-ons</legend>
        {addOns.length ? (
          addOns.map((a) => {
            const priced = addOnPrices(a, choices.interval, months);
            return (
              <Choice key={a.id} type="checkbox" name="addOn" value={a.id} checked={chosen.includes(a.id)} disabled={!priced} title={a.name}>
                {a.description ? `${a.description}. ` : ""}
                {!priced
                  ? months
                    ? `Can't be paid for ${monthsWord(months)} at once.`
                    : `Not sold ${choices.interval === "YEAR" ? "yearly" : "monthly"}.`
                  : months
                    ? `${money(priced.first, offer.currency)} for the ${monthsWord(months)}, then ${money(priced.renewsAt.amount, offer.currency)} a ${intervalWord(choices.interval)}, before GST.`
                    : `${money(priced.first, offer.currency)} a ${intervalWord(choices.interval)}, before GST.`}
              </Choice>
            );
          })
        ) : (
          <p className="text-sm text-muted">No add-ons are sold with {plan?.name ?? "Deskzo Sites"} yet.</p>
        )}
      </fieldset>
    </>
  );
}

function AddressStep({ plan, address, ownDomain }: { plan: SitesPlan | null; address: "DESKZO" | "OWN"; ownDomain: string | null }) {
  const allowed = ownDomainAllowed(plan);
  const domain = sitesDomain() ?? "deskzo.site";
  return (
    <>
      <StepHeading title="Address" intro="Where your website answers. You can add a domain of your own later, too." />
      <fieldset className="space-y-2">
        <legend className="sr-only">Your website&apos;s address</legend>
        <Choice name="address" value="DESKZO" checked={address === "DESKZO" || !allowed} title={`A Deskzo address: yourbusiness.${domain}`}>
          Included. You choose the name when you sign up.
        </Choice>
        <Choice name="address" value="OWN" checked={allowed && address === "OWN"} disabled={!allowed} title="A domain you already have">
          {allowed ? "Nothing changes at your domain now: you point it at your site once it's made, and your email keeps working." : `Not part of ${plan?.name ?? "Deskzo Sites"}. Another plan may have it.`}
        </Choice>
        {allowed && (
          <div className="pl-7">
            <Label htmlFor="ownDomain">Your domain</Label>
            <Input id="ownDomain" name="ownDomain" defaultValue={ownDomain ?? ""} maxLength={253} placeholder="yourclinic.in" inputMode="url" autoComplete="off" />
          </div>
        )}
        <Choice name="address" value="NEW" checked={false} disabled title="Buy a new domain">
          Coming later.
        </Choice>
      </fieldset>
      <div className="space-y-2">
        <h3 className="text-sm font-medium text-text">Business email</h3>
        <p className="text-sm text-muted">Mailboxes at your domain are coming later.</p>
      </div>
    </>
  );
}

/** The running total beside each step: priced on the server from what is on sale. */
function Summary({ estimate, design }: { estimate: Estimate; design: string }) {
  return (
    <aside aria-label="Your estimate" className="space-y-4 rounded-xl border border-line bg-surface-sunken p-5 lg:sticky lg:top-6">
      <h2 className="text-sm font-semibold text-text">Your estimate</h2>
      {estimate.ok ? (
        <>
          <ul className="space-y-2 text-sm">
            {estimate.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span className="text-text">{l.name}</span>
                <span className="shrink-0 tabular-nums text-text">
                  {money(l.amount, estimate.currency)}
                  <span className="text-muted">{l.months ? ` for ${monthsWord(l.months)}` : l.interval ? ` /${intervalWord(l.interval)}` : " once"}</span>
                </span>
              </li>
            ))}
          </ul>
          <Totals estimate={estimate} />
          <ButtonLink href={configureHref(design, "review")} label="See the estimate" tone="secondary" className="w-full" />
        </>
      ) : (
        <p className="text-sm text-text">{estimate.message}</p>
      )}
    </aside>
  );
}

function Totals({ estimate }: { estimate: Extract<Estimate, { ok: true }> }) {
  const every = intervalWord(estimate.choices.interval);
  const months = estimate.choices.termMonths;
  return (
    <dl className="space-y-1 border-t border-line pt-3 text-sm">
      <div className="flex justify-between gap-3">
        <dt className="font-medium text-text">First payment{months ? `, for ${monthsWord(months)}` : ""}</dt>
        <dd className="tabular-nums font-semibold text-text">{money(estimate.firstPayment, estimate.currency)}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt className="text-muted">
          Then every {every}
          {months ? ` after them` : ""}
        </dt>
        <dd className="tabular-nums text-text">{money(estimate.renewal, estimate.currency)}</dd>
      </div>
      <p className="pt-1 text-xs text-muted">
        Before GST at {estimate.gstPercent}%: {money(estimate.firstPaymentWithGst, estimate.currency)} first, then {money(estimate.renewalWithGst, estimate.currency)} every {every}, with GST.
      </p>
    </dl>
  );
}

function Review({ design, estimate, lock }: { design: Design; estimate: Estimate; lock: () => Promise<void> }) {
  if (!estimate.ok) {
    return (
      <div className="space-y-4">
        <StepHeading title="Your estimate" intro={estimate.message} />
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/contact?topic=sales" label="Write to us" />
          <ButtonLink href={configureHref(design.key, "address")} label="Back" tone="ghost" />
        </div>
      </div>
    );
  }
  const stepOfLine = (kind: string): ConfigureStep => (kind === "ADDON" ? "features" : "site");
  return (
    <div className="space-y-6">
      <StepHeading title="Your estimate" intro={`Priced now from Deskzo's prices. Locking it keeps these prices for ${QUOTE_DAYS} days; nothing is charged.`} />
      {estimate.changes.length > 0 && (
        <ul className="space-y-1 rounded-base border border-line bg-surface-sunken px-4 py-3 text-sm text-text">
          {estimate.changes.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      )}
      <table className="w-full text-sm">
        <caption className="sr-only">What the estimate is made of</caption>
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th scope="col" className="py-2 font-medium">
              Item
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              Price, before GST
            </th>
          </tr>
        </thead>
        <tbody>
          {estimate.lines.map((l, i) => (
            <tr key={i} className="border-b border-line">
              <td className="py-2.5">
                <span className="block text-text">{l.name}</span>
                <span className="block text-xs text-muted">
                  {lineTerms(l, (n) => money(n, estimate.currency))} ·{" "}
                  <SiteAnchor href={configureHref(design.key, stepOfLine(l.kind))} className="text-brand hover:underline">
                    Change
                  </SiteAnchor>
                </span>
              </td>
              <td className="py-2.5 text-right tabular-nums text-text">{money(l.amount, estimate.currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Totals estimate={estimate} />
      <p className="text-sm text-muted">
        Address:{" "}
        {estimate.choices.address === "OWN" ? `${estimate.choices.ownDomain}, pointed at your site once it's made` : `yourbusiness.${sitesDomain() ?? "deskzo.site"}`} ·{" "}
        <SiteAnchor href={configureHref(design.key, "address")} className="text-brand hover:underline">
          Change
        </SiteAnchor>
      </p>
      <form action={lock} className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        <ButtonLink href={configureHref(design.key, "address")} label="Back" tone="ghost" />
        <button type="submit" className={buttonClasses("primary", "lg")}>
          Lock this estimate
        </button>
      </form>
    </div>
  );
}
