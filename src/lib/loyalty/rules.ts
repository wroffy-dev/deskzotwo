import type { OfferInput } from "@/lib/gst-engine";

/**
 * Loyalty & offers (Phase 0 C, 5 Dec 2026 — industry editions plan §3 item 5): the rules, pure, so `check:loyalty` pins
 * each one without a database.
 *
 *   · Points are earned on a paid bill: `pointsPer100` for every ₹100 of its value before tax, rounded down.
 *   · One point takes `pointValue` rupees off a later bill, before tax, at least `minRedeemPoints` at a time and never
 *     more than `maxRedeemPercent` of the bill.
 *   · Points last `expiryDays` from the day they were earned (0 is for ever); the soonest to expire are spent first.
 *   · A coupon or a reward has a validity window, a limit of uses in all and one by each customer, and may need a bill
 *     of at least so much. A reward costs points.
 *   · A referrer earns `referrerPoints` when the customer it referred has a first bill paid.
 *
 * Not the loyalty *tiers* (src/lib/customers/loyalty-rules.ts), which describe a customer's history and stay as they are.
 */

export const MODULE = "loyalty";

export type ProgramRules = {
  pointsPer100: number;
  pointValue: number;
  minRedeemPoints: number;
  maxRedeemPercent: number;
  expiryDays: number;
  referrerPoints: number;
  referredPoints: number;
};

export const DEFAULT_PROGRAM: ProgramRules = {
  pointsPer100: 5,
  pointValue: 0.25,
  minRedeemPoints: 100,
  maxRedeemPercent: 50,
  expiryDays: 365,
  referrerPoints: 100,
  referredPoints: 0,
};

export const PROGRAM_BOUNDS: Record<keyof ProgramRules, { min: number; max: number }> = {
  pointsPer100: { min: 0, max: 1000 },
  pointValue: { min: 0.01, max: 100 },
  minRedeemPoints: { min: 1, max: 1_000_000 },
  maxRedeemPercent: { min: 1, max: 100 },
  expiryDays: { min: 0, max: 3650 },
  referrerPoints: { min: 0, max: 1_000_000 },
  referredPoints: { min: 0, max: 1_000_000 },
};

export const PROGRAM_LABELS: Record<keyof ProgramRules, string> = {
  pointsPer100: "Points for every ₹100",
  pointValue: "What a point is worth (₹)",
  minRedeemPoints: "Fewest points redeemed at once",
  maxRedeemPercent: "Most of a bill points pay for (%)",
  expiryDays: "Points last (days, 0 for ever)",
  referrerPoints: "Points for a referral",
  referredPoints: "Welcome points for the referred customer",
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Points a paid bill worth `value` before tax earns: whole points, rounded down. */
export function pointsFor(value: number, rules: Pick<ProgramRules, "pointsPer100">): number {
  if (!(value > 0) || !(rules.pointsPer100 > 0)) return 0;
  // A hair over, so ₹100 at 5 per ₹100 is 5 and not 4.9999.
  return Math.floor((value * rules.pointsPer100) / 100 + 1e-9);
}

/** What `points` take off a bill, in rupees. */
export function pointsWorth(points: number, rules: Pick<ProgramRules, "pointValue">): number {
  return round2(Math.max(points, 0) * rules.pointValue);
}

/** When points earned at `at` expire, or null for never. */
export function expiryFrom(at: Date, rules: Pick<ProgramRules, "expiryDays">): Date | null {
  return rules.expiryDays > 0 ? new Date(at.getTime() + rules.expiryDays * 86_400_000) : null;
}

/**
 * The most points a bill worth `base` before tax (after other offers) can take, given a balance: at most the programme's
 * share of the bill, in whole points, and no more than the balance. Zero when that is below the minimum.
 */
export function redeemablePoints(base: number, balance: number, rules: ProgramRules): number {
  if (!(base > 0) || balance <= 0 || !(rules.pointValue > 0)) return 0;
  const byShare = Math.floor((base * Math.min(Math.max(rules.maxRedeemPercent, 0), 100)) / 100 / rules.pointValue + 1e-9);
  const most = Math.min(byShare, balance);
  return most >= rules.minRedeemPoints ? most : 0;
}

/** Why `points` can't be taken off a bill worth `base`, or null when they can. */
export function redeemRefusal(points: number, base: number, balance: number, rules: ProgramRules): string | null {
  if (!Number.isInteger(points) || points <= 0) return "Give a whole number of points.";
  if (points > balance) return `They have ${balance} points.`;
  if (points < rules.minRedeemPoints) return `At least ${rules.minRedeemPoints} points are redeemed at a time.`;
  const most = Math.floor((base * rules.maxRedeemPercent) / 100 / rules.pointValue + 1e-9);
  if (points > most) return most >= rules.minRedeemPoints ? `This bill can take at most ${most} points (${rules.maxRedeemPercent}% of it).` : "This bill is too small to redeem points on.";
  return null;
}

// ─── Lots: spending the points that expire soonest first ─────────────────────────────────────────────────

export type Lot = { id: string; remaining: number; expiresAt: Date | null; createdAt: Date };

/** Which lots `points` come out of: soonest to expire first (never-expiring last), oldest first among equals. */
export function takeFromLots(lots: readonly Lot[], points: number): { id: string; points: number }[] | null {
  const order = [...lots]
    .filter((l) => l.remaining > 0)
    .sort((a, b) => (a.expiresAt?.getTime() ?? Infinity) - (b.expiresAt?.getTime() ?? Infinity) || a.createdAt.getTime() - b.createdAt.getTime());
  const taken: { id: string; points: number }[] = [];
  let left = points;
  for (const lot of order) {
    if (left <= 0) break;
    const take = Math.min(lot.remaining, left);
    taken.push({ id: lot.id, points: take });
    left -= take;
  }
  return left > 0 ? null : taken;
}

/** A REDEEM entry's `lots`, read back. Anything else in the column is ignored. */
export function parseLots(value: unknown): { id: string; points: number }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) =>
    v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string" && Number.isInteger((v as { points?: unknown }).points)
      ? [{ id: (v as { id: string }).id, points: (v as { points: number }).points }]
      : [],
  );
}

// ─── Offers ─────────────────────────────────────────────────────────────────────────────────────────────

export type OfferRules = {
  kind: "COUPON" | "REWARD";
  name: string;
  discountKind: "PERCENT" | "AMOUNT";
  discountValue: number;
  maxDiscount: number | null;
  minBill: number | null;
  pointsCost: number | null;
  validFrom: Date | null;
  validUntil: Date | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  active: boolean;
};

/** An offer as the totals take it (src/lib/gst-engine.ts `OfferInput`). */
export function offerInput(o: Pick<OfferRules, "discountKind" | "discountValue" | "maxDiscount" | "minBill">): OfferInput {
  return { mode: o.discountKind, value: o.discountValue, max: o.maxDiscount, minBase: o.minBill };
}

/** Points as the totals take them: an amount off. */
export function pointsInput(amount: number): OfferInput {
  return { mode: "AMOUNT", value: amount };
}

/**
 * Why an offer can't go on a bill now, or null when it can. `used` counts its uses not taken off again — in all, and by
 * this customer; `base` is the bill before tax.
 */
export function offerRefusal(o: OfferRules, at: Date, used: { all: number; byCustomer: number }, base: number, balance: number): string | null {
  if (!o.active) return `${o.name} is switched off.`;
  if (o.validFrom && at < o.validFrom) return `${o.name} starts on ${o.validFrom.toISOString().slice(0, 10)}.`;
  if (o.validUntil && at > o.validUntil) return `${o.name} ended on ${o.validUntil.toISOString().slice(0, 10)}.`;
  if (o.usageLimit != null && used.all >= o.usageLimit) return `${o.name} has been used all ${o.usageLimit} times it can be.`;
  if (o.perCustomerLimit != null && used.byCustomer >= o.perCustomerLimit)
    return o.perCustomerLimit === 1 ? `This customer has already used ${o.name}.` : `This customer has used ${o.name} ${used.byCustomer} times, the most it can be.`;
  if (o.minBill != null && base < o.minBill) return `${o.name} needs a bill of at least ₹${o.minBill} before tax.`;
  if (o.kind === "REWARD" && (o.pointsCost ?? 0) > balance) return `${o.name} costs ${o.pointsCost} points; they have ${balance}.`;
  return null;
}

/** "20% off (up to ₹200)", "₹100 off" — for a list and a message. */
export function describeOffer(o: Pick<OfferRules, "discountKind" | "discountValue" | "maxDiscount" | "minBill">): string {
  const off = o.discountKind === "PERCENT" ? `${trim(o.discountValue)}% off${o.maxDiscount != null ? ` (up to ₹${trim(o.maxDiscount)})` : ""}` : `₹${trim(o.discountValue)} off`;
  return o.minBill != null ? `${off} a bill of ₹${trim(o.minBill)} or more` : off;
}

const trim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** A code as stored and compared: upper case, letters, digits and dashes only. */
export function normaliseCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
}

export const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,23}$/;

/** A fresh code: a prefix and six characters people can read out (no 0/O or 1/I). */
export function newCode(prefix: string, random: () => number = Math.random): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let tail = "";
  for (let i = 0; i < 6; i += 1) tail += alphabet[Math.floor(random() * alphabet.length)];
  return `${normaliseCode(prefix).slice(0, 8) || "DZ"}-${tail}`;
}

// ─── Birthdays and anniversaries ────────────────────────────────────────────────────────────────────────

/**
 * Days from `today` to the next time `day` comes round (0 today), by day and month — a 29 February counts as 28 February
 * in other years. Both are typed days held at UTC midnight.
 */
export function daysUntilNext(day: Date, today: Date): number {
  const y = today.getUTCFullYear();
  const on = (year: number) => {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const m = day.getUTCMonth();
    const d = m === 1 && day.getUTCDate() === 29 && !leap ? 28 : day.getUTCDate();
    return Date.UTC(year, m, d);
  };
  const t = Date.UTC(y, today.getUTCMonth(), today.getUTCDate());
  const next = on(y) >= t ? on(y) : on(y + 1);
  return Math.round((next - t) / 86_400_000);
}

/** The year the next occurrence falls in — the occasion's key, "birthday:2027", once a year. */
export function occasionYear(day: Date, today: Date): number {
  const ahead = daysUntilNext(day, today);
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) + ahead * 86_400_000).getUTCFullYear();
}

/** How many days ahead the date triggers look, so a workflow can send a week before as well as on the day. */
export const OCCASION_AHEAD_DAYS = 7;
