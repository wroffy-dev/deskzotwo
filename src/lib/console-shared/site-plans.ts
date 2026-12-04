/**
 * A Deskzo Sites plan's card and introductory prices as staff write them in the console (Plans, a plan of the
 * product Deskzo Sites; src/actions/platform/console-site-plans.ts): the limits the form and the action both hold
 * to, and how what is typed is read. Client-safe.
 */

export const SITE_PLAN_TAGLINE_MAX = 120;
export const SITE_PLAN_FEATURE_MAX = 120;
export const SITE_PLAN_FEATURES_MAX = 12;
export const SITE_PLAN_BADGE_MAX = 24;
export const SITE_PLAN_WHY_MAX = 300;
export const SITE_OFFER_LABEL_MAX = 40;
/** The most months an introductory price may cover (src/lib/sites/estimate.ts TERM_MONTHS_MAX). */
export const SITE_OFFER_MONTHS_MAX = 60;

/** Features as typed, one a line: each trimmed, blank lines dropped. */
export function featureLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** What is wrong with features as typed, or null. */
export function featuresProblem(lines: string[]): string | null {
  if (lines.length > SITE_PLAN_FEATURES_MAX) return `At most ${SITE_PLAN_FEATURES_MAX} features: a card is read at a glance.`;
  const long = lines.find((l) => l.length > SITE_PLAN_FEATURE_MAX);
  return long ? `Each feature at most ${SITE_PLAN_FEATURE_MAX} characters — "${long.slice(0, 30)}…" is longer.` : null;
}

/** Months as typed: a whole number from 1 to SITE_OFFER_MONTHS_MAX, or null. */
export function offerMonthsOf(input: string): number | null {
  const typed = input.trim();
  if (!/^\d{1,2}$/.test(typed)) return null;
  const months = Number(typed);
  return months >= 1 && months <= SITE_OFFER_MONTHS_MAX ? months : null;
}

const IST_OFFSET_MS = 330 * 60_000;

/** A day typed as YYYY-MM-DD, as the moment it starts in India; null when it isn't a day. */
export function indiaDayStart(input: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const utc = Date.UTC(y, mo - 1, d);
  const back = new Date(utc);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return new Date(utc - IST_OFFSET_MS);
}

/** The last day an introductory price is on sale, from when it ends (the start of the day after, in India). */
export const lastDayOf = (endsAt: Date) => new Date(endsAt.getTime() - 1);
