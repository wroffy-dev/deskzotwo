"use server";

import type { StaffRole } from "@deskzo/control-client";
import type { ConsoleResult } from "@/actions/platform/console";
import { formatMoney } from "@/lib/billing/money";
import { paiseOf } from "@/lib/console-shared/sites";
import {
  featureLines,
  featuresProblem,
  indiaDayStart,
  offerMonthsOf,
  SITE_OFFER_LABEL_MAX,
  SITE_OFFER_MONTHS_MAX,
  SITE_PLAN_BADGE_MAX,
  SITE_PLAN_TAGLINE_MAX,
  SITE_PLAN_WHY_MAX,
} from "@/lib/console-shared/site-plans";
import { SELLERS, cleanText, consoleAudit, consoleRefusal, revalidateConsole } from "@/lib/platform/console-guard";
import { controlDb } from "@/lib/platform/control-db";
import { ConsoleRefused } from "@/lib/platform/refused";
import { StaffRefused, requireStaff, type Staff } from "@/lib/platform/staff-session";
import { regularMonthly } from "@/lib/sites/estimate";

/**
 * The console's Deskzo Sites plan actions (Plans › a plan of the product Deskzo Sites): how the plan is shown on
 * deskzo.com/sites/plans and in the configurator, and its introductory prices (src/lib/sites/plans.ts). The plan
 * itself — modules, limits, its own prices — is made and changed like any plan (Plans › New plan, or Duplicate on
 * `deskzo-sites`; consoleSavePlan, consoleAddPrice).
 *
 *   consoleSaveSitePlanCard     sellers  its tagline, features, badge and "Why this plan?"
 *   consoleAddSitePlanOffer     sellers  an introductory price for a number of months paid at once; it replaces the
 *                                        plan's price for those months, if it has one
 *   consoleRetireSitePlanOffer  sellers  an introductory price taken off sale
 *
 * An introductory price is always below the plan's own monthly price — the one its card strikes through and it renews
 * at — so a saving shown is a real one. Replaced, never edited: an estimate already locked keeps the price it was made
 * with. Every change is in the platform's audit log (`sites.plan.*`).
 */

async function asStaff<T>(roles: readonly StaffRole[], work: (staff: Staff) => Promise<T>): Promise<ConsoleResult<T>> {
  let staff: Staff;
  try {
    staff = await requireStaff(roles);
  } catch (err) {
    if (err instanceof StaffRefused) return { ok: false, error: err.message };
    throw err;
  }
  try {
    return { ok: true, data: await work(staff) };
  } catch (err) {
    const refusal = consoleRefusal(err);
    if (refusal !== null) return { ok: false, error: refusal };
    throw err;
  }
}

const CURRENCY = "INR";
const GONE = "That no longer exists. Reload the page.";

/** A plan of Deskzo Sites by its key, with its own prices in rupees — or a refusal. */
async function sitesPlan(input: unknown) {
  const key = cleanText(input, 64).toLowerCase();
  const plan = key
    ? await controlDb().plan.findUnique({
        where: { key },
        select: {
          id: true,
          key: true,
          name: true,
          kind: true,
          productKey: true,
          prices: { where: { active: true, currency: CURRENCY }, orderBy: { createdAt: "desc" }, select: { id: true, interval: true, amount: true, perSeat: true } },
        },
      })
    : null;
  if (!plan) throw new ConsoleRefused(GONE);
  if (plan.kind !== "EDITION" || plan.productKey !== "sites") throw new ConsoleRefused("Only an edition of Deskzo Sites has a card and introductory prices. Set its product to Deskzo Sites first.");
  const prices = (["MONTH", "YEAR"] as const).flatMap((i) => plan.prices.filter((p) => p.interval === i).slice(0, 1));
  return { ...plan, regular: regularMonthly({ id: plan.id, key: plan.key, name: plan.name, description: null, prices }) };
}

/** Optional words: trimmed and closed up; null when empty; refused when longer than `max`. */
function wordsOf(input: unknown, max: number, what: string): string | null {
  const text = String(input ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length > max) throw new ConsoleRefused(`${what}: at most ${max} characters.`);
  return text || null;
}

/** Sellers: the plan's card — its tagline, features (one a line), badge and "Why this plan?". Empty fields are left off the card. */
export async function consoleSaveSitePlanCard(input: { planKey: string; tagline: string; features: string; badge: string; why: string }): Promise<ConsoleResult<null>> {
  return asStaff(SELLERS, async (staff) => {
    const plan = await sitesPlan(input?.planKey);
    const tagline = wordsOf(input?.tagline, SITE_PLAN_TAGLINE_MAX, "Tagline") ?? "";
    const badge = wordsOf(input?.badge, SITE_PLAN_BADGE_MAX, "Badge");
    const why = wordsOf(input?.why, SITE_PLAN_WHY_MAX, "Why this plan");
    const features = featureLines(String(input?.features ?? "").slice(0, 5000));
    const problem = featuresProblem(features);
    if (problem) throw new ConsoleRefused(`Features: ${problem}`);
    const data = { tagline, features, badge, why, updatedBy: `staff:${staff.id}` };
    await controlDb().sitePlanCard.upsert({ where: { planId: plan.id }, create: { planId: plan.id, ...data }, update: data });
    await consoleAudit(staff, "sites.plan.card", { key: plan.key, badge, features: features.length });
    revalidateConsole();
    return null;
  });
}

/**
 * Sellers: an introductory price — `rupees` a month, before GST, for the first `months` paid at once — on sale from
 * `startsOn` to `endsOn` (days in India, both optional; it ends as `endsOn` does). Below the plan's own monthly price,
 * always. The plan's price for the same months, if it has one, is retired.
 */
export async function consoleAddSitePlanOffer(input: { planKey: string; months: string; rupees: string; label: string; startsOn: string; endsOn: string }): Promise<ConsoleResult<{ id: string }>> {
  return asStaff(SELLERS, async (staff) => {
    const plan = await sitesPlan(input?.planKey);
    const months = offerMonthsOf(String(input?.months ?? ""));
    if (months === null) throw new ConsoleRefused(`Months: a whole number from 1 to ${SITE_OFFER_MONTHS_MAX}.`);
    const monthly = paiseOf(cleanText(input?.rupees, 20));
    if (monthly === null) throw new ConsoleRefused("Type the price a month in rupees, like 149: more than nothing.");
    if (plan.regular === null) throw new ConsoleRefused(`Give ${plan.name} a price in rupees first: an introductory price is shown against it.`);
    if (monthly >= plan.regular)
      throw new ConsoleRefused(`An introductory price is below ${plan.name}'s own price, ${formatMoney(plan.regular, CURRENCY)} a month: this one would save nothing.`);
    const label = wordsOf(input?.label, SITE_OFFER_LABEL_MAX, "Label");
    const startsText = cleanText(input?.startsOn, 10);
    const endsText = cleanText(input?.endsOn, 10);
    const startsAt = startsText ? indiaDayStart(startsText) : null;
    const lastDay = endsText ? indiaDayStart(endsText) : null;
    if (startsText && !startsAt) throw new ConsoleRefused("First day: a date, like 2026-12-20.");
    if (endsText && !lastDay) throw new ConsoleRefused("Last day: a date, like 2027-01-05.");
    // On sale through its last day: it ends as the next one starts.
    const endsAt = lastDay ? new Date(lastDay.getTime() + 86_400_000) : null;
    if (endsAt && endsAt <= new Date()) throw new ConsoleRefused("Its last day has passed already.");
    if (startsAt && endsAt && endsAt <= startsAt) throw new ConsoleRefused("Its last day is before its first.");

    const control = controlDb();
    const made = await control.$transaction(async (tx) => {
      const was = await tx.sitePlanOffer.findFirst({ where: { planId: plan.id, currency: CURRENCY, months, active: true }, select: { monthly: true } });
      await tx.sitePlanOffer.updateMany({ where: { planId: plan.id, currency: CURRENCY, months, active: true }, data: { active: false, retiredAt: new Date() } });
      const offer = await tx.sitePlanOffer.create({
        data: { planId: plan.id, currency: CURRENCY, months, monthly, label, startsAt, endsAt, createdBy: `staff:${staff.id}` },
        select: { id: true },
      });
      return { id: offer.id, was: was?.monthly ?? null };
    });
    await consoleAudit(staff, "sites.plan.offer", { key: plan.key, months, monthly, was: made.was, label, startsAt: startsAt?.toISOString() ?? null, endsAt: endsAt?.toISOString() ?? null });
    revalidateConsole();
    return { id: made.id };
  });
}

/** Sellers: an introductory price off sale now. An estimate already locked keeps it. */
export async function consoleRetireSitePlanOffer(input: { id: string }): Promise<ConsoleResult<null>> {
  return asStaff(SELLERS, async (staff) => {
    const id = String(input?.id ?? "").trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new ConsoleRefused(GONE);
    const control = controlDb();
    const offer = await control.sitePlanOffer.findUnique({ where: { id }, select: { active: true, months: true, monthly: true, plan: { select: { key: true } } } });
    if (!offer) throw new ConsoleRefused(GONE);
    if (!offer.active) return null;
    await control.sitePlanOffer.update({ where: { id }, data: { active: false, retiredAt: new Date() } });
    await consoleAudit(staff, "sites.plan.offer.retire", { key: offer.plan.key, months: offer.months, monthly: offer.monthly });
    revalidateConsole();
    return null;
  });
}
