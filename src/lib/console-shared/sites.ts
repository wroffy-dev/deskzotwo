import type { Tone } from "@/lib/console-shared/types";

/**
 * The console's "Sites catalogue" pages, their words (src/app/platform-console/(console)/sites): whether a
 * design can be bought, what a version's status means, and the shape of a key. Pure and client-safe, so the
 * pages, their dialogs and the admin app's copy of them all say the same thing.
 *
 * The rules themselves live in src/lib/sites/catalogue.ts; the key's shape here is the same as its
 * TEMPLATE_KEY (check:sites-console holds them together).
 */

/** A category's or design's key: lower-case words and hyphens. It is the design's address on deskzo.com/sites. */
export const SITE_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const CATEGORY_KEY_MAX = 40;
export const DESIGN_KEY_MAX = 60;
export const SITE_NAME_MAX = 80;
export const DESIGN_SUMMARY_MAX = 300;
export const VERSION_NOTE_MAX = 300;
/** The website of one version, as JSON text: far more than a five-page design needs. */
export const SITE_JSON_MAX = 1_000_000;

/**
 * Design keys the public site's own pages use (deskzo.com/sites/configure/…, /sites/quote/…, /sites/plans,
 * /sites/templates, the industry pages at /sites/for/…), and the words kept for the Sites pages planned next
 * (/sites/features/…, /sites/compare/…, /sites/examples/…): never a design's, as a design at one could never be opened.
 * check:sites-console holds this list and the folders under src/app/platform-site/sites together.
 */
export const RESERVED_DESIGN_KEYS = ["configure", "quote", "plans", "templates", "for", "features", "compare", "examples"] as const;

/** What is wrong with a key as typed, or null. */
export function siteKeyProblem(key: string, max: number): string | null {
  if (!key) return "Type a key.";
  if (key.length > max) return `At most ${max} characters.`;
  if (!SITE_KEY.test(key)) return "Lower-case letters and digits, words joined by single hyphens — like nova-dental.";
  return null;
}

/** Where a design stands for a new customer. */
export type DesignState = "on-offer" | "off-sale" | "category-off-sale" | "no-version";

export function designStateOf(t: { active: boolean; categoryActive: boolean; offeredVersion: number | null }): DesignState {
  if (!t.active) return "off-sale";
  if (!t.categoryActive) return "category-off-sale";
  if (t.offeredVersion === null) return "no-version";
  return "on-offer";
}

export const DESIGN_STATE: Record<DesignState, { label: string; tone: Tone; meaning: string }> = {
  "on-offer": { label: "On offer", tone: "success", meaning: "Listed on deskzo.com/sites, and new customers can sign up with it." },
  "off-sale": { label: "Off sale", tone: "neutral", meaning: "Taken off sale: not listed, and no new site can be made from it. Sites already made keep theirs." },
  "category-off-sale": { label: "Category off sale", tone: "warning", meaning: "Its category is off sale, so it isn't listed and no new site can be made from it." },
  "no-version": { label: "Nothing published", tone: "warning", meaning: "No version is published yet, so it isn't listed and no new site can be made from it." },
};

export const VERSION_STATUS: Record<"DRAFT" | "PUBLISHED" | "RETIRED", { label: string; tone: Tone; meaning: string }> = {
  DRAFT: { label: "Draft", tone: "info", meaning: "Staff's only. It can be changed, deleted or published." },
  PUBLISHED: { label: "Published", tone: "success", meaning: "The version new sites get. It can never change: a change is a new version." },
  RETIRED: { label: "Retired", tone: "neutral", meaning: "Replaced by a later version. Sites made from it keep it; no new site gets it." },
};

export const TIER_LABEL: Record<"FREE" | "PREMIUM", string> = { FREE: "Free", PREMIUM: "Premium" };

/** What a premium design means today, said wherever a tier is chosen. */
export const PREMIUM_NOTE =
  "A premium design is listed with “Get an estimate”: its price, set here, is a one-off line on the estimate (without one, it is priced on request). Buying one at signup isn't built yet, so its estimate goes to sales.";

/** The most a design may cost, in rupees: a typing slip, not a price, beyond it. */
export const DESIGN_PRICE_MAX_RUPEES = 10_00_000;

/** A price typed in rupees ("4999", "4,999.50"), in paise; null when it isn't one. */
export function paiseOf(input: string): number | null {
  const typed = input.replace(/[,\s₹]/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(typed)) return null;
  const paise = Math.round(Number(typed) * 100);
  return paise > 0 && paise <= DESIGN_PRICE_MAX_RUPEES * 100 ? paise : null;
}
