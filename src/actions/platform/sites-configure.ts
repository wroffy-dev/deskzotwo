"use server";

import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { clientIpFrom } from "@/lib/client-ip";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { hostRules, normaliseHost } from "@/lib/platform/domain-rules";
import { lockoutState, recordFailure, type LockKey } from "@/lib/security/lockout";
import { TEMPLATE_KEY, TemplateUnavailable } from "@/lib/sites/catalogue";
import {
  browserHashOf,
  configureHref,
  CONFIGURATOR_COOKIE,
  CONFIGURATOR_COOKIE_DAYS,
  nextStep,
  PLAN_COOKIE,
  planChoiceValue,
  plansHref,
  quoteHref,
  stepOf,
  withPlanChoice,
  type ConfigureProblem,
  type ConfigureStep,
} from "@/lib/sites/configurator";
import { cleanBusinessName, intervalsOf, ownDomainAllowed, payOf, planOf, termsOf, type SiteChoices } from "@/lib/sites/estimate";
import { sitesDomain } from "@/lib/sites/host";
import { designOffer, draftOf, lockQuote, QuoteRefused, saveDraft, sitesOffer } from "@/lib/sites/quote";
import { protocolFor, requestHost } from "@/lib/tenancy/host";

/**
 * The Deskzo Sites configurator's actions (deskzo.com/sites/configure/<design>, docs/notes/sites-flow-map.md
 * B05–B08): keep a step's choices and go on to the next, lock the estimate, and keep a plan chosen on
 * deskzo.com/sites/plans. Anybody may use them — nobody signs in to price a website — so each is limited per caller
 * and across everybody, checks every value against what is on sale, and keeps nothing a browser sends but its
 * choices. All are plain form posts, so they work without JavaScript; each ends in a redirect, so back and refresh
 * never post twice.
 */

/** Saves and estimates per caller in ten minutes (src/lib/security/lockout.ts counts them). */
const SAVES_PER_CALLER = 120;
const QUOTES_PER_CALLER = 30;
/** New browsers and estimates across everybody in an hour: each is a row in the control database. */
const DRAFTS_PER_HOUR = Number(process.env.SITES_DRAFTS_PER_HOUR) || 2000;
const QUOTES_PER_HOUR = Number(process.env.SITES_QUOTES_PER_HOUR) || 500;
const MAX_ADD_ONS = 20;

async function slowedDown(kind: "save" | "quote"): Promise<boolean> {
  const ip = clientIpFrom(await headers());
  // Without a trusted address everybody shares one bucket — generous, but never unlimited.
  const key: LockKey = { key: `platform|sites-${kind}|caller:${ip ?? "unknown"}`, max: kind === "save" ? SAVES_PER_CALLER : QUOTES_PER_CALLER };
  if (lockoutState([key]).lockedOut) return true;
  recordFailure([key]);
  return false;
}

/** A cookie of the configurator's: this site's alone, never read by a page's scripts, kept as long as the choices. */
async function cookieOptions() {
  const host = requestHost(await headers());
  return { httpOnly: true, sameSite: "lax" as const, path: "/", secure: typeof host === "string" && protocolFor(host) === "https", maxAge: CONFIGURATOR_COOKIE_DAYS * 86_400 };
}

/** This browser's configurator secret — made now, and its cookie set, when it has none. Refreshed on every save. */
async function browserSecret(): Promise<string> {
  const jar = await cookies();
  const held = jar.get(CONFIGURATOR_COOKIE)?.value ?? "";
  const secret = browserHashOf(held) ? held : randomBytes(24).toString("base64url");
  jar.set(CONFIGURATOR_COOKIE, secret, await cookieOptions());
  return secret;
}

async function hourCount(kind: "draft" | "quote"): Promise<number> {
  const since = new Date(Date.now() - 3_600_000);
  return kind === "draft" ? controlDb().siteConfigDraft.count({ where: { createdAt: { gt: since } } }) : controlDb().siteQuote.count({ where: { createdAt: { gt: since } } });
}

/** The design to configure, or where to send the visitor instead. */
async function designOrAway(key: string) {
  if (!TEMPLATE_KEY.test(key) || key.length > 60 || !controlConfigured()) redirect("/sites");
  try {
    return await designOffer(controlDb(), key);
  } catch (err) {
    // Taken off sale since the page was drawn: the page says so.
    if (err instanceof TemplateUnavailable) redirect(configureHref(key));
    throw err;
  }
}

/** A domain as typed, checked: its hostname, or the problem with it. */
function ownDomainOf(input: FormDataEntryValue | null): { host: string } | { problem: ConfigureProblem } {
  const typed = String(input ?? "").trim();
  if (!typed) return { problem: "domain-empty" };
  const checked = normaliseHost(typed.slice(0, 300), hostRules());
  if (!checked.ok) return { problem: "domain-bad" };
  const ours = sitesDomain();
  if (ours && (checked.hostname === ours || checked.hostname.endsWith(`.${ours}`))) return { problem: "domain-ours" };
  return { host: checked.hostname };
}

/** One step's form, kept: its fields over the choices saved before, each checked; then the next step. */
export async function saveSiteConfiguration(designKey: string, stepKey: string, form: FormData): Promise<void> {
  const step: ConfigureStep = stepOf(stepKey);
  const design = await designOrAway(String(designKey));
  if (await slowedDown("save")) redirect(configureHref(design.key, step, "busy"));
  const control = controlDb();
  const offer = await sitesOffer(control);
  const secret = await browserSecret();
  const browserHash = browserHashOf(secret)!;
  const saved = await draftOf(control, browserHash, design.templateId);
  if (!saved.id && (await hourCount("draft")) >= DRAFTS_PER_HOUR) redirect(configureHref(design.key, step, "busy"));

  // A design configured for the first time starts from the plan chosen on the plans page, if any.
  const choices: SiteChoices = saved.id ? { ...saved.choices } : withPlanChoice(saved.choices, offer, (await cookies()).get(PLAN_COOKIE)?.value);
  if (step === "site") {
    choices.businessName = cleanBusinessName(form.get("businessName"));
    const planId = String(form.get("plan") ?? "");
    if (offer.plans.some((p) => p.id === planId)) choices.planId = planId;
    // Months paid at once that no plan sells, or an interval the plan isn't sold at, are ignored; one the newly
    // chosen plan lacks is priced another way, and the estimate says so.
    const pay = payOf(form.get("pay"));
    const intervals = intervalsOf(planOf(offer, choices.planId));
    if (pay && (pay.termMonths ? termsOf(offer).includes(pay.termMonths) : intervals.includes(pay.interval))) {
      choices.termMonths = pay.termMonths;
      // After months paid at once, a plan renews monthly where it is sold monthly.
      choices.interval = pay.termMonths ? (intervals[0] ?? "MONTH") : pay.interval;
    }
  } else if (step === "features") {
    const offered = new Set(planOf(offer, choices.planId)?.addOnIds ?? []);
    choices.addOnPlanIds = [...new Set(form.getAll("addOn").map(String))].filter((id) => offered.has(id)).slice(0, MAX_ADD_ONS);
  } else if (step === "address") {
    if (form.get("address") === "OWN" && ownDomainAllowed(planOf(offer, choices.planId))) {
      const domain = ownDomainOf(form.get("ownDomain"));
      if ("problem" in domain) redirect(configureHref(design.key, step, domain.problem));
      choices.address = "OWN";
      choices.ownDomain = domain.host;
    } else {
      choices.address = "DESKZO";
      choices.ownDomain = null;
    }
  }
  await saveDraft(control, browserHash, design, choices);
  redirect(configureHref(design.key, nextStep(step)));
}

/** The estimate locked from this browser's choices, priced now; then its page. */
export async function lockSiteEstimate(designKey: string): Promise<void> {
  const design = await designOrAway(String(designKey));
  if (await slowedDown("quote")) redirect(configureHref(design.key, "review", "busy"));
  if ((await hourCount("quote")) >= QUOTES_PER_HOUR) redirect(configureHref(design.key, "review", "busy"));
  const control = controlDb();
  const browserHash = browserHashOf(await browserSecret())!;
  const saved = await draftOf(control, browserHash, design.templateId);
  let reference: string;
  try {
    ({ reference } = await lockQuote(control, { browserHash, draftId: saved.id, design, choices: saved.choices }));
  } catch (err) {
    if (err instanceof QuoteRefused) redirect(configureHref(design.key, "review", "unpriced"));
    throw err;
  }
  redirect(quoteHref(reference));
}

/**
 * A plan chosen on deskzo.com/sites/plans, with the months it is paid for at once (0: each month). Kept for this
 * browser — in its plan cookie, for designs it hasn't configured yet, and on the choices it has saved already — then
 * back to the design it came from, or on to the designs. A plan not on sale goes back to the plans; months it isn't
 * sold for are dropped.
 */
export async function chooseSitesPlan(planKey: string, termMonths: number, designKey: string): Promise<void> {
  const raw = String(designKey ?? "");
  const design = raw && TEMPLATE_KEY.test(raw) && raw.length <= 60 ? raw : null;
  if (!controlConfigured()) redirect("/sites");
  if (await slowedDown("save")) redirect(design ? configureHref(design, "site", "busy") : plansHref());
  const control = controlDb();
  const plan = (await sitesOffer(control)).plans.find((p) => p.key === String(planKey ?? ""));
  if (!plan) redirect(plansHref({ design }));
  const months = Number(termMonths) || 0;
  const term = months > 0 && plan.offers.some((o) => o.months === months) ? months : null;
  const jar = await cookies();
  jar.set(PLAN_COOKIE, planChoiceValue(plan.key, term), await cookieOptions());
  const browserHash = browserHashOf(jar.get(CONFIGURATOR_COOKIE)?.value);
  if (browserHash) await control.siteConfigDraft.updateMany({ where: { browserHash }, data: { planId: plan.id, termMonths: term, interval: intervalsOf(plan)[0] ?? "MONTH" } });
  redirect(design ? configureHref(design) : "/sites");
}
