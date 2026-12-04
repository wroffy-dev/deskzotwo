import { createHash } from "node:crypto";
import { TERM_MONTHS_MAX, type SiteChoices, type SitesOffer } from "@/lib/sites/estimate";

/**
 * The configurator's addresses, steps and words (deskzo.com/sites/configure/<design>, docs/notes/sites-flow-map.md
 * B05–B08), shared by its page and its actions (src/actions/platform/sites-configure.ts).
 *
 * A browser is known by a random secret in its own cookie, kept only as a hash beside its choices — nobody signs in
 * to price a website, and nobody else's browser sees what was chosen in this one. The address carries only the
 * design and the step (and on the plans page, the months shown and the design to go back to): never a price, a plan
 * or a page of anybody else's to go to next.
 */

export const CONFIGURATOR_COOKIE = "deskzo-sites-configurator";
/** Long enough to come back to an estimate after thinking it over. */
export const CONFIGURATOR_COOKIE_DAYS = 90;

export const CONFIGURE_STEPS = [
  { key: "site", label: "Your site" },
  { key: "features", label: "Features" },
  { key: "address", label: "Address" },
  { key: "review", label: "Estimate" },
] as const;
export type ConfigureStep = (typeof CONFIGURE_STEPS)[number]["key"];

export const stepOf = (raw: unknown): ConfigureStep => CONFIGURE_STEPS.find((s) => s.key === raw)?.key ?? "site";
export function nextStep(step: ConfigureStep): ConfigureStep {
  const i = CONFIGURE_STEPS.findIndex((s) => s.key === step);
  return CONFIGURE_STEPS[Math.min(i + 1, CONFIGURE_STEPS.length - 1)]!.key;
}
export function previousStep(step: ConfigureStep): ConfigureStep | null {
  const i = CONFIGURE_STEPS.findIndex((s) => s.key === step);
  return i > 0 ? CONFIGURE_STEPS[i - 1]!.key : null;
}

/** Why an action sent the visitor back, by code — the page says it in its own words, never words from the address. */
export const CONFIGURE_PROBLEMS = {
  "domain-empty": "Type the domain you already have, like yourclinic.in — or keep the Deskzo address.",
  "domain-bad": "That isn't a domain a website can answer at. Type one like yourclinic.in or www.yourclinic.in.",
  "domain-ours": "That address is one of Deskzo's. Type a domain of your own, or keep the Deskzo address.",
  busy: "Too many changes from here in a short while. Wait a few minutes and try again.",
  unpriced: "There is nothing to estimate yet: see the note beside the estimate.",
} as const;
export type ConfigureProblem = keyof typeof CONFIGURE_PROBLEMS;
export const problemOf = (raw: unknown): ConfigureProblem | null => (typeof raw === "string" && raw in CONFIGURE_PROBLEMS ? (raw as ConfigureProblem) : null);

export function configureHref(design: string, step: ConfigureStep = "site", problem?: ConfigureProblem): string {
  const query = new URLSearchParams();
  if (step !== "site") query.set("step", step);
  if (problem) query.set("problem", problem);
  const q = query.toString();
  return `/sites/configure/${encodeURIComponent(design)}${q ? `?${q}` : ""}`;
}

export const quoteHref = (reference: string) => `/sites/quote/${encodeURIComponent(reference)}`;

/** deskzo.com/sites/plans: the months shown (0: paid each month), and the design to go back to once a plan is chosen. */
export function plansHref(input: { design?: string | null; term?: number | null } = {}): string {
  const query = new URLSearchParams();
  if (input.term !== undefined && input.term !== null) query.set("term", String(input.term));
  if (input.design) query.set("design", input.design);
  const q = query.toString();
  return `/sites/plans${q ? `?${q}` : ""}`;
}

/**
 * The plan chosen on the plans page, for designs this browser hasn't configured yet (src/actions/platform/
 * sites-configure.ts `chooseSitesPlan`): "<plan key>~<months paid at once, 0 for none>". Only a choice — every
 * figure is priced again from what is on sale.
 */
export const PLAN_COOKIE = "deskzo-sites-plan";
const PLAN_CHOICE = /^([a-z0-9][a-z0-9-]{0,63})~([0-9]{1,2})$/;

export const planChoiceValue = (planKey: string, termMonths: number | null) => `${planKey}~${termMonths ?? 0}`;

export function planChoiceOf(raw: string | null | undefined): { planKey: string; termMonths: number | null } | null {
  const m = raw ? PLAN_CHOICE.exec(raw) : null;
  if (!m) return null;
  const months = Number(m[2]);
  return { planKey: m[1]!, termMonths: months >= 1 && months <= TERM_MONTHS_MAX ? months : null };
}

/** Choices not saved yet take the plan chosen on the plans page, when it is still on sale. */
export function withPlanChoice(choices: SiteChoices, offer: SitesOffer, raw: string | null | undefined): SiteChoices {
  const chosen = planChoiceOf(raw);
  const plan = chosen ? offer.plans.find((p) => p.key === chosen.planKey) : null;
  return plan && chosen ? { ...choices, planId: plan.id, termMonths: chosen.termMonths } : choices;
}

/** Signing up with a quote: its design, its reference, and the business name typed, as a suggestion for the form. */
export function quoteSignupHref(design: string, reference: string, businessName: string): string {
  const query = new URLSearchParams({ product: "sites", design, quote: reference });
  if (businessName) query.set("company", businessName);
  return `/signup?${query.toString()}`;
}

/** A configurator cookie's secret: 32 characters of base64url. */
const SECRET = /^[A-Za-z0-9_-]{32}$/;

/** The hash a browser's choices are kept under, from its cookie's value; null for no cookie or a made-up one. */
export function browserHashOf(secret: string | null | undefined): string | null {
  return secret && SECRET.test(secret) ? createHash("sha256").update(secret).digest("hex") : null;
}
