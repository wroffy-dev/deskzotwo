import { controlDb } from "@/lib/platform/control-db";
import { regularMonthly, savingPercent, type PlanCard, type SitesInterval } from "@/lib/sites/estimate";

/**
 * A Deskzo Sites plan as the console's plan page shows it beside the plan itself (Plans, a plan of the product
 * "sites"): the card staff wrote for deskzo.com/sites/plans and every introductory price it has had — on sale, waiting
 * for its first day, ended or retired — with what each saves on the plan's own price. A loader for the admin app
 * too (src/lib/internal-api/ops.ts). Changed by src/actions/platform/console-site-plans.ts.
 */

const CURRENCY = "INR";

export type SitePlanOfferState = "ON_SALE" | "WAITING" | "ENDED" | "RETIRED";

export type SitePlanOfferRow = {
  id: string;
  months: number;
  monthly: number;
  label: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  state: SitePlanOfferState;
  /** Whole percent saved on the plan's own monthly price now, rounded down; 0 when it saves nothing. */
  saving: number;
  createdBy: string;
  createdAt: Date;
  retiredAt: Date | null;
};

export type SitePlanExtras = {
  planId: string;
  key: string;
  name: string;
  currency: string;
  /** The plan's own price a month in rupees (its monthly price, or a twelfth of its yearly one); null: not priced in rupees. */
  regularMonthly: number | null;
  /** What it renews at after months paid at once: monthly where it is sold monthly. */
  renews: { interval: SitesInterval; amount: number } | null;
  card: (PlanCard & { updatedAt: Date; updatedBy: string }) | null;
  offers: SitePlanOfferRow[];
};

function stateOf(o: { active: boolean; startsAt: Date | null; endsAt: Date | null }, now: Date): SitePlanOfferState {
  if (!o.active) return "RETIRED";
  if (o.endsAt && o.endsAt <= now) return "ENDED";
  if (o.startsAt && o.startsAt > now) return "WAITING";
  return "ON_SALE";
}

/** A plan of Deskzo Sites' card and introductory prices; null for any other plan, or none. */
export async function sitePlanExtras(planKey: string, now: Date = new Date()): Promise<SitePlanExtras | null> {
  const plan = await controlDb().plan.findUnique({
    where: { key: String(planKey ?? "").slice(0, 64) },
    select: {
      id: true,
      key: true,
      name: true,
      kind: true,
      productKey: true,
      prices: { where: { active: true, currency: CURRENCY }, orderBy: { createdAt: "desc" }, select: { id: true, interval: true, amount: true, perSeat: true } },
      siteCard: { select: { tagline: true, features: true, badge: true, why: true, updatedAt: true, updatedBy: true } },
      siteOffers: { where: { currency: CURRENCY }, orderBy: [{ active: "desc" }, { months: "desc" }, { createdAt: "desc" }], take: 50 },
    },
  });
  if (!plan || plan.kind !== "EDITION" || plan.productKey !== "sites") return null;
  const prices = (["MONTH", "YEAR"] as const).flatMap((i) => plan.prices.filter((p) => p.interval === i).slice(0, 1));
  const offered = { id: plan.id, key: plan.key, name: plan.name, description: null, prices };
  const renewsAt = prices[0] ?? null;
  return {
    planId: plan.id,
    key: plan.key,
    name: plan.name,
    currency: CURRENCY,
    regularMonthly: regularMonthly(offered),
    renews: renewsAt ? { interval: renewsAt.interval, amount: renewsAt.amount } : null,
    card: plan.siteCard,
    offers: plan.siteOffers.map((o) => ({
      id: o.id,
      months: o.months,
      monthly: o.monthly,
      label: o.label,
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      state: stateOf(o, now),
      saving: savingPercent(offered, o),
      createdBy: o.createdBy,
      createdAt: o.createdAt,
      retiredAt: o.retiredAt,
    })),
  };
}
