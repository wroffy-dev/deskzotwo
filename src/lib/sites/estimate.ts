/**
 * The Deskzo Sites estimate, worked out (docs/notes/sites-flow-map.md, B05–B08): a visitor's choices in the
 * configurator, priced line by line from what is on sale. Pure and client-safe: the configurator's running
 * total, the locked quote (src/lib/sites/quote.ts), the plans page and check:sites-quote all use these functions,
 * and the server always prices again from the database — nothing a browser sends is a price.
 *
 * What it holds to:
 *   · a Deskzo Sites plan is always the first line — the one chosen, or the first on sale; with no plan priced, there
 *     is no estimate (staff haven't priced Sites yet, and no figure is made up);
 *   · a plan may have introductory prices: so much a month for a number of months, paid at once. Chosen, the first
 *     payment covers those months; afterwards the plan renews at its own price, every month or year;
 *   · an introductory price is only ever shown below the plan's own monthly price, and the saving said is rounded down;
 *   · add-ons are opt-in, each one the product rules let go with the plan chosen, priced at the plan's interval — or,
 *     with months paid at once, for those months too; one no longer offered is left out, and said;
 *   · a premium design is a one-off line at its own price; one with no price can't be estimated (it is asked about);
 *   · a domain the customer already has needs a plan that allows one; otherwise the Deskzo address is used, and said;
 *   · the first payment is every line's first amount; renewals are the plans alone, at their own prices.
 */

export type SitesInterval = "MONTH" | "YEAR";
export type SitesAddress = "DESKZO" | "OWN";

/** A quote's reference: "SQ-" and twelve capital letters and digits. */
export const QUOTE_REFERENCE = /^SQ-[A-Z0-9]{12}$/;
/** How long a locked estimate holds its prices. */
export const QUOTE_DAYS = 7;
export const BUSINESS_NAME_MAX = 80;
/** The longest a first payment may cover. */
export const TERM_MONTHS_MAX = 60;

export type OfferedPrice = { id: string; interval: SitesInterval; amount: number; perSeat: boolean };
export type OfferedPlan = { id: string; key: string; name: string; description: string | null; prices: OfferedPrice[] };

/** A plan's introductory price: `monthly` for each of the first `months`, paid at once. */
export type IntroOffer = { id: string; months: number; monthly: number; label: string | null; endsAt: Date | null };

/** How a plan is shown: staff's words (src/lib/sites/plans.ts). */
export type PlanCard = { tagline: string; features: string[]; badge: string | null; why: string | null };

/** A Deskzo Sites plan on sale, with the custom domains it allows (null: no limit; 0: none). */
export type SitesPlan = OfferedPlan & {
  customDomains: number | null;
  card: PlanCard | null;
  /** Its introductory prices on sale now, the most months first. */
  offers: IntroOffer[];
  /** The add-ons (plans.id) the product rules let go with it. */
  addOnIds: string[];
};

/** What Deskzo Sites sells today, as the database has it (src/lib/sites/quote.ts `sitesOffer`). */
export type SitesOffer = {
  currency: string;
  /** Its plans with at least one price, in the console's order. */
  plans: SitesPlan[];
  /** Add-on plans that may be bought with at least one of them. */
  addOns: OfferedPlan[];
};

/** The design being configured, as the catalogue offers it now. */
export type DesignOffer = {
  templateId: string;
  key: string;
  name: string;
  tier: "FREE" | "PREMIUM";
  versionId: string;
  version: number;
  category: { key: string; name: string };
  /** A premium design's one-off price; null for a free one, or a premium one not priced yet. */
  price: { id: string; amount: number } | null;
};

export type SiteChoices = {
  businessName: string;
  /** The plan (plans.id); null: the first on sale. */
  planId: string | null;
  /** Months paid at once at an introductory price; null: paid each month or year. */
  termMonths: number | null;
  /** How it renews — and, with no months paid at once, how it is paid. */
  interval: SitesInterval;
  addOnPlanIds: string[];
  address: SitesAddress;
  ownDomain: string | null;
};

export const DEFAULT_CHOICES: SiteChoices = { businessName: "", planId: null, termMonths: null, interval: "MONTH", addOnPlanIds: [], address: "DESKZO", ownDomain: null };

export type EstimateLine = {
  kind: "EDITION" | "ADDON" | "DESIGN";
  name: string;
  planId: string | null;
  /** The plan's own price it renews at. */
  planPriceId: string | null;
  designPriceId: string | null;
  /** The introductory price the first payment is at. */
  offerId: string | null;
  /** Months the first payment covers, paid at once; null: one month or year (or once). */
  months: number | null;
  /** MONTH or YEAR for a plan; null: once. */
  interval: SitesInterval | null;
  /** What it adds to the first payment. */
  amount: number;
  /** A plan's price each month or year after the first payment; null: once. */
  renewal: number | null;
  /** Said under the line: "For one person", "Once". */
  note: string | null;
};

export type Estimate =
  | {
      ok: true;
      currency: string;
      /** The plan priced. */
      plan: { id: string; key: string; name: string };
      /** The choices as priced: a plan, interval or months not on sale moved to ones that are, add-ons not offered and a domain the plan doesn't allow left out. */
      choices: SiteChoices;
      lines: EstimateLine[];
      firstPayment: number;
      renewal: number;
      gstPercent: number;
      firstPaymentWithGst: number;
      renewalWithGst: number;
      /** What was changed from the choices, in words, for the visitor to see. */
      changes: string[];
    }
  | { ok: false; reason: "sites-unpriced" | "design-unpriced"; message: string };

/** The intervals a plan is on sale at: monthly first. */
export function intervalsOf(plan: OfferedPlan | null | undefined): SitesInterval[] {
  const priced = new Set(plan?.prices.map((p) => p.interval) ?? []);
  return (["MONTH", "YEAR"] as const).filter((i) => priced.has(i));
}

/** The plan these choices are for: the one chosen when it is on sale, else the first. */
export const planOf = (offer: SitesOffer, planId: string | null | undefined): SitesPlan | null => offer.plans.find((p) => p.id === planId) ?? offer.plans[0] ?? null;

/** Whether a plan lets a site answer at a domain of the customer's own. */
export const ownDomainAllowed = (plan: SitesPlan | null | undefined) => !!plan && plan.customDomains !== 0;

export const intervalWord = (i: SitesInterval) => (i === "YEAR" ? "year" : "month");
const adverb = (i: SitesInterval) => (i === "YEAR" ? "yearly" : "monthly");

/** A plan's own price for a month: its monthly price, or a twelfth of its yearly one (rounded up); null when unpriced. */
export function regularMonthly(plan: OfferedPlan): number | null {
  const month = plan.prices.find((p) => p.interval === "MONTH");
  if (month) return month.amount;
  const year = plan.prices.find((p) => p.interval === "YEAR");
  return year ? Math.ceil(year.amount / 12) : null;
}

/** The whole percent an introductory price saves on the plan's own monthly price — rounded down, never overstated; 0 for none. */
export function savingPercent(plan: OfferedPlan, offer: Pick<IntroOffer, "monthly">): number {
  const regular = regularMonthly(plan);
  if (!regular || offer.monthly >= regular) return 0;
  return Math.floor(((regular - offer.monthly) * 100) / regular);
}

/** Every number of months some plan can be paid for at once, the most first. */
export function termsOf(offer: SitesOffer): number[] {
  return [...new Set(offer.plans.flatMap((p) => p.offers.map((o) => o.months)))].sort((a, b) => b - a);
}

/** "48 months", "1 month". */
export const monthsWord = (months: number) => `${months} month${months === 1 ? "" : "s"}`;

/** How a plan renews after months paid at once: monthly when it is sold monthly, else yearly. */
const renewalOf = (plan: SitesPlan, wanted: SitesInterval): SitesInterval => {
  const intervals = intervalsOf(plan);
  return intervals.includes(wanted) ? wanted : intervals[0]!;
};

const withGst = (amount: number, percent: number) => Math.round((amount * (100 + percent)) / 100);

/**
 * An add-on's part of the first payment and the price it renews at, with the plan renewing every `interval` after
 * `months` paid at once (null: none). Paid for the same months as the plan, at its own prices — yearly ones when the
 * months are whole years. Null when it can't be: not sold at that interval, or not for those months.
 */
export function addOnPrices(addOn: OfferedPlan, interval: SitesInterval, months: number | null): { first: number; renewsAt: OfferedPrice } | null {
  const renewsAt = addOn.prices.find((p) => p.interval === interval);
  if (!renewsAt) return null;
  if (!months) return { first: renewsAt.amount, renewsAt };
  const yearly = addOn.prices.find((p) => p.interval === "YEAR");
  const monthly = addOn.prices.find((p) => p.interval === "MONTH");
  const first = months % 12 === 0 && yearly ? yearly.amount * (months / 12) : monthly ? monthly.amount * months : null;
  return first === null ? null : { first, renewsAt };
}

export function estimateOf(offer: SitesOffer, design: DesignOffer, wanted: SiteChoices, gstPercent: number): Estimate {
  const plans = offer.plans.filter((p) => intervalsOf(p).length > 0);
  if (!plans.length) {
    return { ok: false, reason: "sites-unpriced", message: "Prices for Deskzo Sites aren't set yet. Write to us and we'll send you an estimate." };
  }
  if (design.tier === "PREMIUM" && !design.price) {
    return { ok: false, reason: "design-unpriced", message: `${design.name} is a premium design, priced on request. Write to us and we'll send you an estimate.` };
  }
  const changes: string[] = [];
  let plan = plans.find((p) => p.id === wanted.planId);
  if (!plan) {
    plan = plans[0]!;
    if (wanted.planId) changes.push(`The plan you chose isn't sold now, so ${plan.name} is priced.`);
  }
  const interval = renewalOf(plan, wanted.interval);
  if (interval !== wanted.interval) changes.push(`${plan.name} isn't sold ${adverb(wanted.interval)} now, so it is priced ${adverb(interval)}.`);
  const intro = wanted.termMonths ? (plan.offers.find((o) => o.months === wanted.termMonths) ?? null) : null;
  if (wanted.termMonths && !intro) changes.push(`${plan.name} has no price for ${monthsWord(wanted.termMonths)} paid at once now, so it is priced ${adverb(interval)}.`);
  const months = intro?.months ?? null;

  const lines: EstimateLine[] = [];
  const own = plan.prices.find((p) => p.interval === interval)!;
  lines.push({
    kind: "EDITION",
    name: plan.name,
    planId: plan.id,
    planPriceId: own.id,
    designPriceId: null,
    offerId: intro?.id ?? null,
    months,
    interval,
    amount: intro ? intro.monthly * intro.months : own.amount,
    renewal: own.amount,
    // A price per person is for the owner alone here: Sites' plans aren't sold per person, and people are added later.
    note: own.perSeat ? "For one person" : null,
  });

  const addOnPlanIds: string[] = [];
  for (const id of [...new Set(wanted.addOnPlanIds)]) {
    const addOn = offer.addOns.find((a) => a.id === id);
    if (!addOn || !plan.addOnIds.includes(id)) {
      changes.push(`${addOn?.name ?? "An add-on you chose"} isn't offered with ${plan.name} now, so it was left out.`);
      continue;
    }
    const priced = addOnPrices(addOn, interval, months);
    if (!priced) {
      changes.push(
        addOn.prices.some((p) => p.interval === interval)
          ? `${addOn.name} can't be paid for ${monthsWord(months!)} at once now, so it was left out.`
          : `${addOn.name} isn't offered ${adverb(interval)} now, so it was left out.`,
      );
      continue;
    }
    const { first, renewsAt } = priced;
    addOnPlanIds.push(id);
    lines.push({
      kind: "ADDON",
      name: addOn.name,
      planId: addOn.id,
      planPriceId: renewsAt.id,
      designPriceId: null,
      offerId: null,
      months,
      interval,
      amount: first,
      renewal: renewsAt.amount,
      note: renewsAt.perSeat ? "For one person" : null,
    });
  }

  if (design.tier === "PREMIUM" && design.price) {
    lines.push({
      kind: "DESIGN",
      name: `${design.name} (premium design)`,
      planId: null,
      planPriceId: null,
      designPriceId: design.price.id,
      offerId: null,
      months: null,
      interval: null,
      amount: design.price.amount,
      renewal: null,
      note: "Once",
    });
  }

  let address = wanted.address;
  let ownDomain = wanted.address === "OWN" ? wanted.ownDomain : null;
  if (address === "OWN" && (!ownDomainAllowed(plan) || !ownDomain)) {
    if (!ownDomainAllowed(plan)) changes.push(`A domain of your own isn't part of ${plan.name} now, so your site will be at its Deskzo address.`);
    address = "DESKZO";
    ownDomain = null;
  }

  const renewal = lines.reduce((sum, l) => sum + (l.renewal ?? 0), 0);
  const firstPayment = lines.reduce((sum, l) => sum + l.amount, 0);
  return {
    ok: true,
    currency: offer.currency,
    plan: { id: plan.id, key: plan.key, name: plan.name },
    choices: { businessName: wanted.businessName, planId: plan.id, termMonths: months, interval, addOnPlanIds, address, ownDomain },
    lines,
    firstPayment,
    renewal,
    gstPercent,
    firstPaymentWithGst: withGst(firstPayment, gstPercent),
    renewalWithGst: withGst(renewal, gstPercent),
    changes,
  };
}

/** Under a line of an estimate or quote: how it is paid, in words ("For one person · 48 months paid now, then ₹499.00 every month"). */
export function lineTerms(l: Pick<EstimateLine, "months" | "interval" | "renewal" | "note">, money: (amount: number) => string): string {
  const paid =
    l.months && l.interval && l.renewal !== null
      ? `${monthsWord(l.months)} paid now, then ${money(l.renewal)} every ${intervalWord(l.interval)}`
      : l.interval
        ? `Every ${intervalWord(l.interval)}`
        : null;
  return [l.note, paid].filter(Boolean).join(" · ");
}

/**
 * How a choice of payment is written in a form: "MONTH" or "YEAR" for paying each month or year, "T48" for 48 months
 * paid at once (renewing monthly where the plan is sold monthly). Read back with `payOf`; anything else is null.
 */
export const payValue = (c: Pick<SiteChoices, "termMonths" | "interval">) => (c.termMonths ? `T${c.termMonths}` : c.interval);
export function payOf(raw: unknown): Pick<SiteChoices, "termMonths" | "interval"> | null {
  const value = String(raw ?? "");
  if (value === "MONTH" || value === "YEAR") return { termMonths: null, interval: value };
  const term = /^T([1-9][0-9]?)$/.exec(value);
  const months = term ? Number(term[1]) : 0;
  return months >= 1 && months <= TERM_MONTHS_MAX ? { termMonths: months, interval: "MONTH" } : null;
}

/** A business name as typed: plain text, spaces closed up, at most BUSINESS_NAME_MAX characters. */
export function cleanBusinessName(input: unknown): string {
  return String(input ?? "")
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, BUSINESS_NAME_MAX);
}
