import { randomInt } from "node:crypto";
import { Prisma } from "@deskzo/control-client";
import { choiceRefusal, type ChoicePlan } from "@/lib/billing/plan-choice";
import { PLATFORM_GST_PERCENT } from "@/lib/billing/platform-gst";
import type { ControlClient } from "@/lib/platform/control-db";
import { productPlanKey } from "@/lib/products";
import { templateForNewSite, TemplateUnavailable } from "@/lib/sites/catalogue";
import {
  DEFAULT_CHOICES,
  estimateOf,
  QUOTE_DAYS,
  QUOTE_REFERENCE,
  type DesignOffer,
  type Estimate,
  type SiteChoices,
  type SitesInterval,
  type SitesOffer,
} from "@/lib/sites/estimate";

/**
 * The Deskzo Sites configurator's data (docs/notes/sites-flow-map.md, B05–B09): what Sites sells, a visitor's saved
 * choices, and estimates locked from them — in the control database, priced from the plans and prices staff set in
 * the console (`Plan`, `PlanPrice`, a premium design's `SiteTemplatePrice`). The rules of an estimate are
 * src/lib/sites/estimate.ts; here they are fed from the database, and kept.
 *
 * Sites is sold in India only (owner, 27 Nov 2026), so prices are in rupees and plans are those sold in India.
 * Nothing here takes money or makes a workspace: a quote is carried into signup and bound to the workspace made
 * with it, for checkout to charge later.
 */

const COUNTRY = "IN";
const CURRENCY = "INR";
const DAY = 86_400_000;

/** A refusal worth showing the visitor. */
export class QuoteRefused extends Error {}

type PlanRow = {
  id: string;
  key: string;
  name: string;
  kind: "EDITION" | "BUNDLE" | "ADDON" | "INTERNAL";
  description: string | null;
  productKey: string | null;
  allModules: boolean;
  customDomains: number | null;
  modules: { moduleKey: string }[];
  prices: { id: string; interval: SitesInterval; amount: number; perSeat: boolean }[];
};

const asChoice = (p: PlanRow): ChoicePlan => ({ key: p.key, name: p.name, kind: p.kind, productKey: p.productKey, allModules: p.allModules, modules: p.modules.map((m) => m.moduleKey) });
const offered = (p: PlanRow) => ({ id: p.id, key: p.key, name: p.name, description: p.description, prices: p.prices.map((x) => ({ id: x.id, interval: x.interval, amount: x.amount, perSeat: x.perSeat })) });

/**
 * What Deskzo Sites sells today: its plan (`deskzo-sites`, made by `npm run platform:plans -- products`) with its
 * prices in rupees, and the add-ons on sale in India that the product rules let go with it alone
 * (src/lib/billing/plan-choice.ts — an add-on needing another product is left out). No plan, or no price: the
 * configurator says Sites isn't priced yet, rather than showing a figure.
 */
export async function sitesOffer(control: ControlClient): Promise<SitesOffer> {
  const plans: PlanRow[] = await control.plan.findMany({
    where: { active: true, kind: { in: ["EDITION", "ADDON"] }, OR: [{ countries: { isEmpty: true } }, { countries: { has: COUNTRY } }] },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      key: true,
      name: true,
      kind: true,
      description: true,
      productKey: true,
      allModules: true,
      customDomains: true,
      modules: { select: { moduleKey: true } },
      prices: { where: { active: true, currency: CURRENCY }, orderBy: { createdAt: "desc" }, select: { id: true, interval: true, amount: true, perSeat: true } },
    },
  });
  // The newest active price at each interval: a plan has one, but two left active by hand must not both be sold.
  for (const p of plans) p.prices = (["MONTH", "YEAR"] as const).flatMap((i) => p.prices.filter((x) => x.interval === i).slice(0, 1));
  const edition = plans.find((p) => p.kind === "EDITION" && p.key === productPlanKey("sites") && p.productKey === "sites");
  if (!edition) return { currency: CURRENCY, edition: null, addOns: [] };
  const addOns = plans.filter((p) => p.kind === "ADDON" && p.prices.length > 0 && choiceRefusal([asChoice(edition), asChoice(p)]) === null);
  return { currency: CURRENCY, edition: { ...offered(edition), customDomains: edition.customDomains }, addOns: addOns.map(offered) };
}

/** A design as the configurator offers it — the version on sale now, with a premium design's price — or TemplateUnavailable. */
export async function designOffer(control: ControlClient, key: string): Promise<DesignOffer & { accent: string }> {
  const t = await templateForNewSite(control, key);
  const price =
    t.tier === "PREMIUM"
      ? await control.siteTemplatePrice.findFirst({ where: { templateId: t.templateId, currency: CURRENCY, active: true }, select: { id: true, amount: true } })
      : null;
  return { templateId: t.templateId, key: t.key, name: t.name, tier: t.tier, versionId: t.versionId, version: t.version, category: t.category, price, accent: t.spec.theme.accent };
}

/** The choices a browser saved for a design, or the defaults; with the version it saw then. */
export async function draftOf(control: ControlClient, browserHash: string | null, templateId: string): Promise<{ id: string | null; choices: SiteChoices; versionId: string | null }> {
  const draft = browserHash ? await control.siteConfigDraft.findUnique({ where: { browserHash_templateId: { browserHash, templateId } } }) : null;
  if (!draft) return { id: null, choices: { ...DEFAULT_CHOICES }, versionId: null };
  return {
    id: draft.id,
    choices: { businessName: draft.businessName, interval: draft.interval, addOnPlanIds: draft.addOnPlanIds, address: draft.address, ownDomain: draft.ownDomain },
    versionId: draft.templateVersionId,
  };
}

/** Keeps a browser's choices for a design, with the version it is looking at. */
export async function saveDraft(control: ControlClient, browserHash: string, design: DesignOffer, choices: SiteChoices): Promise<{ id: string }> {
  const data = {
    templateVersionId: design.versionId,
    businessName: choices.businessName,
    interval: choices.interval,
    addOnPlanIds: choices.addOnPlanIds,
    address: choices.address,
    ownDomain: choices.address === "OWN" ? choices.ownDomain : null,
  };
  return control.siteConfigDraft.upsert({
    where: { browserHash_templateId: { browserHash, templateId: design.templateId } },
    create: { browserHash, templateId: design.templateId, ...data },
    update: data,
    select: { id: true },
  });
}

/** The estimate for these choices from what is on sale now. */
export async function estimateNow(control: ControlClient, design: DesignOffer, choices: SiteChoices): Promise<Estimate> {
  return estimateOf(await sitesOffer(control), design, choices, PLATFORM_GST_PERCENT);
}

const REFERENCE_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const newReference = () => `SQ-${Array.from({ length: 12 }, () => REFERENCE_LETTERS[randomInt(REFERENCE_LETTERS.length)]).join("")}`;

/**
 * An estimate locked: priced now, from the database, and kept as it is — its lines name the prices they came from,
 * and it holds for QUOTE_DAYS. Refused, in words, when there is nothing to price.
 */
export async function lockQuote(
  control: ControlClient,
  input: { browserHash: string; draftId: string | null; design: DesignOffer; choices: SiteChoices },
  now: Date = new Date(),
): Promise<{ reference: string; estimate: Extract<Estimate, { ok: true }> }> {
  const estimate = await estimateNow(control, input.design, input.choices);
  if (!estimate.ok) throw new QuoteRefused(estimate.message);
  const { design } = input;
  for (let attempt = 0; ; attempt += 1) {
    const reference = newReference();
    try {
      await control.siteQuote.create({
        data: {
          reference,
          browserHash: input.browserHash,
          draftId: input.draftId,
          templateId: design.templateId,
          templateKey: design.key,
          templateName: design.name,
          templateVersionId: design.versionId,
          templateVersion: design.version,
          businessName: estimate.choices.businessName,
          interval: estimate.choices.interval,
          address: estimate.choices.address,
          ownDomain: estimate.choices.ownDomain,
          currency: estimate.currency,
          firstPayment: estimate.firstPayment,
          renewal: estimate.renewal,
          gstPercent: estimate.gstPercent,
          expiresAt: new Date(now.getTime() + QUOTE_DAYS * DAY),
          createdAt: now,
          lines: {
            create: estimate.lines.map((l, i) => ({
              position: i + 1,
              kind: l.kind,
              name: l.name,
              planId: l.planId,
              planPriceId: l.planPriceId,
              designPriceId: l.designPriceId,
              interval: l.interval,
              amount: l.amount,
            })),
          },
        },
      });
      return { reference, estimate };
    } catch (err) {
      // Twelve characters from 36 almost never meet; when they do, another is drawn.
      if (attempt < 3 && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
}

export type QuoteView = {
  reference: string;
  templateKey: string;
  templateName: string;
  templateVersion: number;
  businessName: string;
  interval: SitesInterval;
  address: "DESKZO" | "OWN";
  ownDomain: string | null;
  currency: string;
  firstPayment: number;
  renewal: number;
  gstPercent: number;
  createdAt: Date;
  expiresAt: Date;
  expired: boolean;
  /** Signed up with already: it can't start another workspace. */
  used: boolean;
  premium: boolean;
  lines: { kind: "EDITION" | "ADDON" | "DESIGN"; name: string; interval: SitesInterval | null; amount: number }[];
};

/** A quote by its reference, as anybody holding the reference sees it; null when there is none. */
export async function quoteByReference(control: ControlClient, reference: string, now: Date = new Date()): Promise<QuoteView | null> {
  if (!QUOTE_REFERENCE.test(reference)) return null;
  const q = await control.siteQuote.findUnique({ where: { reference }, include: { lines: { orderBy: { position: "asc" } } } });
  if (!q) return null;
  return {
    reference: q.reference,
    templateKey: q.templateKey,
    templateName: q.templateName,
    templateVersion: q.templateVersion,
    businessName: q.businessName,
    interval: q.interval,
    address: q.address,
    ownDomain: q.ownDomain,
    currency: q.currency,
    firstPayment: q.firstPayment,
    renewal: q.renewal,
    gstPercent: q.gstPercent,
    createdAt: q.createdAt,
    expiresAt: q.expiresAt,
    expired: q.expiresAt <= now,
    used: q.tenantId !== null,
    premium: q.lines.some((l) => l.kind === "DESIGN"),
    lines: q.lines.map((l) => ({ kind: l.kind, name: l.name, interval: l.interval, amount: l.amount })),
  };
}

export type SignupQuote = { ok: true; quoteId: string; versionId: string; designKey: string; businessName: string } | { ok: false; problem: string };

const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/**
 * Whether a signup may start with this quote (src/actions/platform/signup.ts): one not used yet, not expired, for
 * the design chosen (when one is), whose version is still the one on offer, and for a free design — buying a premium
 * one at signup isn't built, so its quote goes to sales. Refused in words the form shows.
 */
export async function quoteForSignup(control: ControlClient, reference: string, designKey: string | null, now: Date = new Date()): Promise<SignupQuote> {
  const q = QUOTE_REFERENCE.test(reference) ? await control.siteQuote.findUnique({ where: { reference }, include: { lines: { select: { kind: true } } } }) : null;
  if (!q) return { ok: false, problem: "That estimate wasn't found. Open the design again to make a new one." };
  if (q.tenantId) return { ok: false, problem: `Estimate ${q.reference} has already been used to sign up.` };
  if (q.expiresAt <= now) return { ok: false, problem: `Estimate ${q.reference} expired on ${day(q.expiresAt)}. Open it again to see today's prices.` };
  if (designKey && designKey !== q.templateKey) return { ok: false, problem: `Estimate ${q.reference} is for ${q.templateName}, not the design chosen here.` };
  if (q.lines.some((l) => l.kind === "DESIGN")) return { ok: false, problem: `${q.templateName} is a premium design, bought separately. Write to us quoting ${q.reference}.` };
  try {
    const onOffer = await templateForNewSite(control, q.templateKey);
    if (onOffer.versionId !== q.templateVersionId) return { ok: false, problem: `${q.templateName} has been updated since estimate ${q.reference}. Open it again for a new estimate.` };
    if (onOffer.tier !== "FREE") return { ok: false, problem: `${q.templateName} is a premium design now, bought separately. Write to us quoting ${q.reference}.` };
  } catch (err) {
    if (err instanceof TemplateUnavailable) return { ok: false, problem: err.message };
    throw err;
  }
  return { ok: true, quoteId: q.id, versionId: q.templateVersionId, designKey: q.templateKey, businessName: q.businessName };
}

/** A quote given to the workspace signed up with it — once: false when it was given to one already. */
export async function bindQuote(control: ControlClient, quoteId: string, tenantId: string, now: Date = new Date()): Promise<boolean> {
  const { count } = await control.siteQuote.updateMany({ where: { id: quoteId, tenantId: null }, data: { tenantId, boundAt: now } });
  return count === 1;
}
