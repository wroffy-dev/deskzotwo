import { createHash } from "node:crypto";

/**
 * The configurator's addresses, steps and words (deskzo.com/sites/configure/<design>, docs/notes/sites-flow-map.md
 * B05–B08), shared by its page and its actions (src/actions/platform/sites-configure.ts).
 *
 * A browser is known by a random secret in its own cookie, kept only as a hash beside its choices — nobody signs in
 * to price a website, and nobody else's browser sees what was chosen in this one. The address carries only the
 * design and the step: never a price, a plan or a page to go to next.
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
