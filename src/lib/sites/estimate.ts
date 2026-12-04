/**
 * The Deskzo Sites estimate, worked out (docs/notes/sites-flow-map.md, B05–B08): a visitor's choices in the
 * configurator, priced line by line from what is on sale. Pure and client-safe: the configurator's running
 * total, the locked quote (src/lib/sites/quote.ts) and check:sites-quote all use this one function, and the
 * server always prices again from the database — nothing a browser sends is a price.
 *
 * What it holds to:
 *   · the Deskzo Sites plan is always the first line; with no price for it, there is no estimate (staff haven't
 *     priced Sites yet, and no figure is made up);
 *   · add-ons are opt-in, each priced at the same interval as the plan; one no longer offered is left out, and said;
 *   · a premium design is a one-off line at its own price; one with no price can't be estimated (it is asked about);
 *   · a domain the customer already has needs a plan that allows one; otherwise the Deskzo address is used, and said;
 *   · the first payment is every plan's first month or year plus every one-off line; renewals are the plans alone.
 */

export type SitesInterval = "MONTH" | "YEAR";
export type SitesAddress = "DESKZO" | "OWN";

/** A quote's reference: "SQ-" and twelve capital letters and digits. */
export const QUOTE_REFERENCE = /^SQ-[A-Z0-9]{12}$/;
/** How long a locked estimate holds its prices. */
export const QUOTE_DAYS = 7;
export const BUSINESS_NAME_MAX = 80;

export type OfferedPrice = { id: string; interval: SitesInterval; amount: number; perSeat: boolean };
export type OfferedPlan = { id: string; key: string; name: string; description: string | null; prices: OfferedPrice[] };

/** What Deskzo Sites sells today, as the database has it (src/lib/sites/quote.ts `sitesOffer`). */
export type SitesOffer = {
  currency: string;
  /** The Deskzo Sites plan, with the custom domains it allows (null: no limit; 0: none). Null: not on sale. */
  edition: (OfferedPlan & { customDomains: number | null }) | null;
  /** Add-on plans that may be bought with it. */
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
  interval: SitesInterval;
  addOnPlanIds: string[];
  address: SitesAddress;
  ownDomain: string | null;
};

export const DEFAULT_CHOICES: SiteChoices = { businessName: "", interval: "MONTH", addOnPlanIds: [], address: "DESKZO", ownDomain: null };

export type EstimateLine = {
  kind: "EDITION" | "ADDON" | "DESIGN";
  name: string;
  planId: string | null;
  planPriceId: string | null;
  designPriceId: string | null;
  /** MONTH or YEAR for a plan; null: once. */
  interval: SitesInterval | null;
  amount: number;
  /** Said under the line: "for one person", "one-off". */
  note: string | null;
};

export type Estimate =
  | {
      ok: true;
      currency: string;
      /** The choices as priced: an interval not on sale moved to one that is, add-ons not offered and a domain the plan doesn't allow left out. */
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

/** The intervals the Deskzo Sites plan is on sale at: monthly first. */
export function intervalsOf(offer: SitesOffer): SitesInterval[] {
  const priced = new Set(offer.edition?.prices.map((p) => p.interval) ?? []);
  return (["MONTH", "YEAR"] as const).filter((i) => priced.has(i));
}

/** Whether the plan lets a site answer at a domain of the customer's own. */
export const ownDomainAllowed = (offer: SitesOffer) => !!offer.edition && offer.edition.customDomains !== 0;

export const intervalWord = (i: SitesInterval) => (i === "YEAR" ? "year" : "month");

const withGst = (amount: number, percent: number) => Math.round((amount * (100 + percent)) / 100);

export function estimateOf(offer: SitesOffer, design: DesignOffer, wanted: SiteChoices, gstPercent: number): Estimate {
  const edition = offer.edition;
  const intervals = intervalsOf(offer);
  if (!edition || !intervals.length) {
    return { ok: false, reason: "sites-unpriced", message: "Prices for Deskzo Sites aren't set yet. Write to us and we'll send you an estimate." };
  }
  if (design.tier === "PREMIUM" && !design.price) {
    return { ok: false, reason: "design-unpriced", message: `${design.name} is a premium design, priced on request. Write to us and we'll send you an estimate.` };
  }
  const changes: string[] = [];
  const interval = intervals.includes(wanted.interval) ? wanted.interval : intervals[0]!;
  if (interval !== wanted.interval) changes.push(`Deskzo Sites isn't sold ${wanted.interval === "YEAR" ? "yearly" : "monthly"} now, so it is priced ${interval === "YEAR" ? "yearly" : "monthly"}.`);

  const lines: EstimateLine[] = [];
  const planLine = (kind: "EDITION" | "ADDON", plan: OfferedPlan, price: OfferedPrice): EstimateLine => ({
    kind,
    name: plan.name,
    planId: plan.id,
    planPriceId: price.id,
    designPriceId: null,
    interval,
    amount: price.amount,
    // A price per person is for the owner alone here: Sites' plan isn't sold per person, and people are added later.
    note: price.perSeat ? "For one person" : null,
  });
  lines.push(planLine("EDITION", edition, edition.prices.find((p) => p.interval === interval)!));

  const addOnPlanIds: string[] = [];
  for (const id of [...new Set(wanted.addOnPlanIds)]) {
    const plan = offer.addOns.find((a) => a.id === id);
    const price = plan?.prices.find((p) => p.interval === interval);
    if (!plan || !price) {
      changes.push(`${plan?.name ?? "An add-on you chose"} isn't offered ${interval === "YEAR" ? "yearly" : "monthly"} with Deskzo Sites now, so it was left out.`);
      continue;
    }
    addOnPlanIds.push(id);
    lines.push(planLine("ADDON", plan, price));
  }

  if (design.tier === "PREMIUM" && design.price) {
    lines.push({ kind: "DESIGN", name: `${design.name} (premium design)`, planId: null, planPriceId: null, designPriceId: design.price.id, interval: null, amount: design.price.amount, note: "Once" });
  }

  let address = wanted.address;
  let ownDomain = wanted.address === "OWN" ? wanted.ownDomain : null;
  if (address === "OWN" && (!ownDomainAllowed(offer) || !ownDomain)) {
    if (!ownDomainAllowed(offer)) changes.push("A domain of your own isn't part of Deskzo Sites' plan now, so your site will be at its Deskzo address.");
    address = "DESKZO";
    ownDomain = null;
  }

  const renewal = lines.filter((l) => l.interval).reduce((sum, l) => sum + l.amount, 0);
  const firstPayment = lines.reduce((sum, l) => sum + l.amount, 0);
  return {
    ok: true,
    currency: offer.currency,
    choices: { businessName: wanted.businessName, interval, addOnPlanIds, address, ownDomain },
    lines,
    firstPayment,
    renewal,
    gstPercent,
    firstPaymentWithGst: withGst(firstPayment, gstPercent),
    renewalWithGst: withGst(renewal, gstPercent),
    changes,
  };
}

/** A business name as typed: plain text, spaces closed up, at most BUSINESS_NAME_MAX characters. */
export function cleanBusinessName(input: unknown): string {
  return String(input ?? "")
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, BUSINESS_NAME_MAX);
}
