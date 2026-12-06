/**
 * check:sites-quote — Deskzo Sites' configurator and its estimates (deskzo.com/sites/configure/<design>,
 * /sites/quote/<reference>; docs/notes/sites-flow-map.md B05–B09), and a premium design's price set in the console.
 *
 *   A. The rules, pure: an estimate's lines and totals, monthly and yearly, GST, a premium design's one-off line,
 *      add-ons opt-in and left out when not offered, a domain of one's own only where the plan allows it, nothing to
 *      estimate without prices; several Sites plans, months paid at once at an introductory price and what renews,
 *      a saving never overstated; the configurator's steps, addresses and cookies; a price, months and days typed.
 *   B. The wiring, read as source: the marketplace and the preview open the configurator, signup passes the quote on
 *      and binds it, the action file is classified, the routes are the keys a design may not take, the migration adds.
 *   C. On a scratch control plane built from its migrations (dropped at the end, pass or fail), with the product
 *      plans made as `platform:plans -- products` makes them and priced as staff would:
 *        – what Sites sells: its plan at both intervals, the add-ons the product rules allow with it alone;
 *        – a browser going through the steps: its choices kept under its own cookie, every value checked (an add-on
 *          not offered, a made-up interval, a domain that isn't one or is Deskzo's), another browser seeing none;
 *        – the estimate locked: priced from the database, its lines naming their prices, unchanged by a later price;
 *        – a premium design: priced on request until staff set its price (owners and admins only, audited, replaced
 *          never edited), then a one-off line;
 *        – signing up with a quote: refused when expired, used, for another design, premium, or the design has a newer
 *          version; bound to one workspace only;
 *        – the pages as a visitor sees them, and a caller who posts too often slowed down;
 *        – Sites plans made by staff: a card and introductory prices (sellers only, audited, below the plan's own
 *          price, replaced never edited, on sale between their days), shown on /sites/plans, chosen there and carried
 *          into the configurator, and locked into a quote that pays for months at once.
 *
 * Needs DATABASE_URL on a local server (its databases are not touched: a scratch one is made beside them) and
 * PLATFORM_MASTER_KEY. Nothing is charged and no mail is sent.
 *
 *   npm run check:sites-quote
 */
import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { directClient } from "../src/lib/tenancy/direct-client";
import { NOVA_DENTAL } from "../src/lib/sites/templates/nova-dental";
import * as est from "../src/lib/sites/estimate";
import * as cfg from "../src/lib/sites/configurator";
import { paiseOf, RESERVED_DESIGN_KEYS } from "../src/lib/console-shared/sites";
import * as sp from "../src/lib/console-shared/site-plans";

process.env.DESKZO_TENANCY_FALLBACK = "legacy";
// Emptied, not deleted: a Prisma client imported later reloads .env and would put a deleted value back.
process.env.TRUST_PROXY = "";
process.env.PLATFORM_CONSOLE_IP_ALLOWLIST = "";
process.env.REFERENCE_DATABASE_URL = "";
process.env.SITES_DOMAIN = "zzsites.test";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n${title}`);
async function part(title: string, work: () => Promise<void> | void) {
  section(title);
  try {
    await work();
  } catch (err) {
    ok("the section ran to its end", false, err instanceof Error ? `${err.message}\n${err.stack?.split("\n").slice(1, 5).join("\n")}` : String(err));
  }
}
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const src = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

// ─── A request, as deskzo.com sees one ───────────────────────────────────────────────────────────
const jar = new Map<string, string>();
const requestHeaders = new Headers({ host: "localhost:3000", "user-agent": "check:sites-quote" });
const internals = Module as unknown as { _load(request: string, parent: { filename?: string } | undefined, isMain: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: { filename?: string } | undefined, isMain: boolean) {
  if (request === "next/headers" || request.endsWith(`${path.sep}next${path.sep}headers.js`)) {
    return {
      headers: async () => requestHeaders,
      cookies: async () => ({
        get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
        set: (name: string, value: string) => void jar.set(name, value),
        delete: (name: string) => void jar.delete(name),
      }),
    };
  }
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {} };
  if (request === "next/navigation") {
    return {
      redirect: (to: string) => {
        throw new Error(`redirect ${to}`);
      },
      notFound: () => {
        throw new Error("notFound");
      },
      useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {} }),
      usePathname: () => "/sites",
      useSearchParams: () => new URLSearchParams(),
    };
  }
  if (request === "@/lib/auth") return { auth: async () => null, signIn: async () => {}, signOut: async () => {} };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

type Page = (props: never) => Promise<unknown>;
async function resolveAsync(node: unknown): Promise<unknown> {
  if (Array.isArray(node)) return Promise.all(node.map(resolveAsync));
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<{ children?: unknown }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") {
    return resolveAsync(await (el.type as (p: unknown) => Promise<unknown>)(el.props));
  }
  if (el.props && "children" in el.props) {
    const kids = await resolveAsync(el.props.children);
    return Array.isArray(kids) ? cloneElement(el, undefined, ...(kids as ReactNode[])) : cloneElement(el, undefined, kids as ReactNode);
  }
  return el;
}
async function render(page: Page, params: Record<string, unknown> = {}, searchParams: Record<string, unknown> = {}): Promise<string> {
  const el = await page({ params: Promise.resolve(params), searchParams: Promise.resolve(searchParams) } as never);
  return renderToStaticMarkup((await resolveAsync(el)) as ReactElement);
}
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
/** Where an action sent the browser: the address of its redirect, or what it threw instead. */
async function wentTo(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
    return "(no redirect)";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return message.startsWith("redirect ") ? message.slice("redirect ".length) : `threw: ${message}`;
  }
}
const formOf = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const one of Array.isArray(v) ? v : [v]) f.append(k, one);
  return f;
};

// ─── A. The rules ────────────────────────────────────────────────────────────────────────────────
const sitesPlan = (over: Partial<est.SitesPlan> = {}): est.SitesPlan => ({
  id: "ed",
  key: "deskzo-sites",
  name: "Deskzo Sites",
  description: null,
  customDomains: 0,
  card: null,
  offers: [],
  addOnIds: ["store", "ai"],
  prices: [
    { id: "pm", interval: "MONTH", amount: 49900, perSeat: false },
    { id: "py", interval: "YEAR", amount: 499000, perSeat: false },
  ],
  ...over,
});
const offer = (over: Partial<est.SitesOffer> = {}): est.SitesOffer => ({
  currency: "INR",
  plans: [sitesPlan()],
  addOns: [
    { id: "store", key: "addon-storage", name: "Extra storage", description: null, prices: [{ id: "sm", interval: "MONTH", amount: 9900, perSeat: false }] },
    { id: "ai", key: "addon-ai-copilot", name: "AI credits", description: null, prices: [{ id: "am", interval: "MONTH", amount: 29900, perSeat: false }, { id: "ay", interval: "YEAR", amount: 299000, perSeat: false }] },
  ],
  ...over,
});
const withPlan = (over: Partial<est.SitesPlan>) => offer({ plans: [sitesPlan(over)] });
const free: est.DesignOffer = { templateId: "t1", key: "zz", name: "Zz", tier: "FREE", versionId: "v1", version: 1, category: { key: "dental", name: "Dental" }, price: null };
const choices = (over: Partial<est.SiteChoices> = {}): est.SiteChoices => ({ ...est.DEFAULT_CHOICES, ...over });

function pureChecks() {
  const a = est.estimateOf(offer(), free, choices(), 18);
  ok("a free design, monthly: one line, the plan", a.ok && a.lines.length === 1 && a.lines[0]!.kind === "EDITION" && a.lines[0]!.planPriceId === "pm" && a.firstPayment === 49900 && a.renewal === 49900, a);
  ok("  with GST at 18%", a.ok && a.gstPercent === 18 && a.firstPaymentWithGst === 58882 && a.renewalWithGst === 58882);
  const y = est.estimateOf(offer(), free, choices({ interval: "YEAR", addOnPlanIds: ["ai", "ai"] }), 18);
  ok("yearly, with an add-on chosen twice: each priced yearly, once", y.ok && y.lines.length === 2 && y.lines.every((l) => l.interval === "YEAR") && y.firstPayment === 798000 && y.renewal === 798000);
  const gone = est.estimateOf(offer(), free, choices({ interval: "YEAR", addOnPlanIds: ["store", "nope"] }), 18);
  ok("an add-on not sold at the interval, or not offered at all, is left out — and said", gone.ok && gone.lines.length === 1 && gone.choices.addOnPlanIds.length === 0 && gone.changes.length === 2, gone.ok ? gone.changes : gone);
  const monthOnly = withPlan({ prices: [sitesPlan().prices[0]!] });
  const moved = est.estimateOf(monthOnly, free, choices({ interval: "YEAR" }), 18);
  ok("yearly chosen, sold monthly only: priced monthly, and said", moved.ok && moved.choices.interval === "MONTH" && moved.changes.some((c) => c.includes("monthly")));
  const premium: est.DesignOffer = { ...free, tier: "PREMIUM", price: { id: "dp", amount: 249900 } };
  const p = est.estimateOf(offer(), premium, choices(), 18);
  ok("a premium design: a one-off line, in the first payment only", p.ok && p.lines.some((l) => l.kind === "DESIGN" && l.interval === null && l.designPriceId === "dp") && p.firstPayment === 49900 + 249900 && p.renewal === 49900);
  const unpriced = est.estimateOf(offer(), { ...premium, price: null }, choices(), 18);
  ok("a premium design with no price: no estimate, asked about", !unpriced.ok && unpriced.reason === "design-unpriced");
  const nothing = est.estimateOf(offer({ plans: [] }), free, choices(), 18);
  const noPrices = est.estimateOf(withPlan({ prices: [] }), free, choices(), 18);
  ok("Sites not priced: no estimate, and no figure made up", !nothing.ok && nothing.reason === "sites-unpriced" && !noPrices.ok && noPrices.reason === "sites-unpriced");
  const own = est.estimateOf(offer(), free, choices({ address: "OWN", ownDomain: "zz.in" }), 18);
  ok("a domain of one's own, on a plan with none: the Deskzo address, and said", own.ok && own.choices.address === "DESKZO" && own.choices.ownDomain === null && own.changes.length === 1);
  const allowed = est.estimateOf(withPlan({ customDomains: null }), free, choices({ address: "OWN", ownDomain: "zz.in" }), 18);
  ok("  on a plan that allows one: kept", allowed.ok && allowed.choices.address === "OWN" && allowed.choices.ownDomain === "zz.in" && allowed.changes.length === 0);
  const perSeat = est.estimateOf(withPlan({ prices: [{ id: "ps", interval: "MONTH", amount: 19900, perSeat: true }] }), free, choices(), 18);
  ok("a price per person is for one person, and says so", perSeat.ok && perSeat.lines[0]!.note === "For one person" && perSeat.firstPayment === 19900);
  ok("the intervals on sale, monthly first", JSON.stringify(est.intervalsOf(offer().plans[0])) === '["MONTH","YEAR"]' && est.intervalsOf(monthOnly.plans[0]).length === 1);
  ok("a business name is plain text", est.cleanBusinessName("  Zz <b>Clinic</b>  ") === "Zz b Clinic /b" && est.cleanBusinessName("x".repeat(200)).length === est.BUSINESS_NAME_MAX);
  ok("a quote's reference", est.QUOTE_REFERENCE.test("SQ-ABCDEFGH2345") && !est.QUOTE_REFERENCE.test("SQ-abcdefgh2345") && !est.QUOTE_REFERENCE.test("SQ-ABC"));

  // Several plans, and months paid at once.
  const starter = sitesPlan({
    id: "st",
    key: "zz-starter",
    name: "Starter",
    prices: [{ id: "stm", interval: "MONTH", amount: 19900, perSeat: false }],
    offers: [{ id: "o48", months: 48, monthly: 14900, label: null, endsAt: null }],
    addOnIds: ["store", "both"],
  });
  const business = sitesPlan({ id: "bz", key: "zz-business", name: "Business", customDomains: null, prices: [{ id: "bzm", interval: "MONTH", amount: 49900, perSeat: false }], offers: [{ id: "o12", months: 12, monthly: 39900, label: null, endsAt: null }] });
  const both: est.OfferedPlan = { id: "both", key: "addon-both", name: "Both ways", description: null, prices: [{ id: "bm", interval: "MONTH", amount: 1000, perSeat: false }, { id: "by", interval: "YEAR", amount: 10000, perSeat: false }] };
  const two = offer({ plans: [starter, business], addOns: [...offer().addOns, both] });
  const first = est.estimateOf(two, free, choices(), 18);
  ok("several plans: none chosen, the first is priced", first.ok && first.plan.key === "zz-starter" && first.choices.planId === "st" && first.firstPayment === 19900);
  const chosen = est.estimateOf(two, free, choices({ planId: "bz" }), 18);
  ok("  the one chosen is", chosen.ok && chosen.plan.key === "zz-business" && chosen.lines[0]!.planPriceId === "bzm" && chosen.changes.length === 0);
  const offSale = est.estimateOf(two, free, choices({ planId: "retired" }), 18);
  ok("  one no longer sold: the first instead, and said", offSale.ok && offSale.plan.key === "zz-starter" && offSale.changes.some((c) => c.includes("isn't sold now")));
  const term = est.estimateOf(two, free, choices({ planId: "st", termMonths: 48, addOnPlanIds: ["store", "both", "ai"] }), 18);
  const termLine = term.ok ? term.lines[0]! : null;
  ok(
    "48 months at once: the plan's line is 48 introductory months, renewing at its own price",
    term.ok && termLine?.amount === 14900 * 48 && termLine.months === 48 && termLine.offerId === "o48" && termLine.renewal === 19900 && termLine.interval === "MONTH",
    term,
  );
  ok(
    "  add-ons paid for the same months: monthly ×48, or yearly ×4 when sold yearly; one not sold with the plan left out",
    term.ok &&
      term.lines.find((l) => l.planId === "store")?.amount === 9900 * 48 &&
      term.lines.find((l) => l.planId === "both")?.amount === 10000 * 4 &&
      !term.lines.some((l) => l.planId === "ai") &&
      term.changes.some((c) => c.includes("AI credits") && c.includes("Starter")),
    term.ok ? term.changes : term,
  );
  ok("  first payment and renewal", term.ok && term.firstPayment === 14900 * 48 + 9900 * 48 + 40000 && term.renewal === 19900 + 9900 + 1000 && term.choices.termMonths === 48);
  const eighteen = est.estimateOf(offer({ plans: [sitesPlan({ ...starter, offers: [{ id: "o18", months: 18, monthly: 15900, label: null, endsAt: null }] })], addOns: [both] }), free, choices({ termMonths: 18, addOnPlanIds: ["both"] }), 18);
  ok("  months that aren't whole years: monthly prices", eighteen.ok && eighteen.lines.find((l) => l.planId === "both")?.amount === 1000 * 18);
  const noTerm = est.estimateOf(two, free, choices({ planId: "bz", termMonths: 48 }), 18);
  ok("months the plan isn't sold for: priced monthly, and said", noTerm.ok && noTerm.choices.termMonths === null && noTerm.lines[0]!.amount === 49900 && noTerm.changes.some((c) => c.includes("48 months")));
  ok("  a domain of one's own follows the plan", (() => {
    const a = est.estimateOf(two, free, choices({ planId: "st", address: "OWN", ownDomain: "zz.in" }), 18);
    const b = est.estimateOf(two, free, choices({ planId: "bz", address: "OWN", ownDomain: "zz.in" }), 18);
    return a.ok && a.choices.address === "DESKZO" && b.ok && b.choices.address === "OWN";
  })());
  ok("a saving, rounded down, never overstated; none at or above the plan's own price", est.savingPercent(starter, { monthly: 14900 }) === 25 && est.savingPercent(starter, { monthly: 19900 }) === 0 && est.savingPercent(starter, { monthly: 25000 }) === 0);
  ok("  a plan sold yearly only: a twelfth of its year, rounded up", est.regularMonthly(sitesPlan({ prices: [{ id: "y", interval: "YEAR", amount: 199000, perSeat: false }] })) === 16584);
  ok("the months on sale across plans, most first", JSON.stringify(est.termsOf(two)) === "[48,12]");
  ok(
    "a payment choice as a form writes it",
    est.payValue({ termMonths: 48, interval: "MONTH" }) === "T48" &&
      est.payValue({ termMonths: null, interval: "YEAR" }) === "YEAR" &&
      JSON.stringify(est.payOf("T48")) === '{"termMonths":48,"interval":"MONTH"}' &&
      JSON.stringify(est.payOf("YEAR")) === '{"termMonths":null,"interval":"YEAR"}' &&
      est.payOf("T61") === null &&
      est.payOf("T0") === null &&
      est.payOf("WEEK") === null,
  );
  ok("  a line in words", termLine !== null && est.lineTerms(termLine, (n) => `₹${n / 100}`) === "48 months paid now, then ₹199 every month" && est.lineTerms({ months: null, interval: null, renewal: null, note: "Once" }, String) === "Once");
  ok("a plan chosen on the plans page, as its cookie keeps it", JSON.stringify(cfg.planChoiceOf("zz-starter~48")) === '{"planKey":"zz-starter","termMonths":48}' && cfg.planChoiceOf("zz-starter~0")?.termMonths === null && cfg.planChoiceOf("zz~99")?.termMonths === null && cfg.planChoiceOf("<b>~1") === null && cfg.planChoiceValue("zz-starter", null) === "zz-starter~0");
  ok("  taken by choices not saved yet, when still on sale", cfg.withPlanChoice(choices(), two, "zz-business~12").planId === "bz" && cfg.withPlanChoice(choices(), two, "gone~12").planId === null);
  ok("  the plans page's address", cfg.plansHref({ design: "zz", term: 48 }) === "/sites/plans?term=48&design=zz" && cfg.plansHref() === "/sites/plans");
  ok("a card's features, one a line", JSON.stringify(sp.featureLines("A\n\n  B   c \r\nD")) === '["A","B c","D"]' && sp.featuresProblem(Array.from({ length: 13 }, (_, i) => `f${i}`)) !== null && sp.featuresProblem(["x".repeat(121)]) !== null && sp.featuresProblem(["fine"]) === null);
  ok("months typed", sp.offerMonthsOf("48") === 48 && sp.offerMonthsOf("0") === null && sp.offerMonthsOf("61") === null && sp.offerMonthsOf("4.5") === null);
  ok("a day typed, as it starts in India", sp.indiaDayStart("2026-12-31")?.toISOString() === "2026-12-30T18:30:00.000Z" && sp.indiaDayStart("2026-02-30") === null && sp.indiaDayStart("31/12/2026") === null);

  ok("the steps, in order", cfg.stepOf("features") === "features" && cfg.stepOf("bogus") === "site" && cfg.nextStep("site") === "features" && cfg.nextStep("review") === "review" && cfg.previousStep("site") === null && cfg.previousStep("review") === "address");
  ok("  their addresses carry only the design, the step and a known problem", cfg.configureHref("zz") === "/sites/configure/zz" && cfg.configureHref("zz", "review", "busy") === "/sites/configure/zz?step=review&problem=busy" && cfg.problemOf("<script>") === null && cfg.problemOf("busy") === "busy");
  ok("  signing up with a quote", cfg.quoteSignupHref("zz", "SQ-ABCDEFGH2345", "Zz & Co") === "/signup?product=sites&design=zz&quote=SQ-ABCDEFGH2345&company=Zz+%26+Co");
  const secret = randomBytes(24).toString("base64url");
  ok("  a browser is known by its cookie's hash, and only a cookie of the right shape", cfg.browserHashOf(secret) === sha256(secret) && cfg.browserHashOf("short") === null && cfg.browserHashOf(null) === null);
  ok("a price typed in rupees", paiseOf("4999") === 499900 && paiseOf("4,999.50") === 499950 && paiseOf("₹ 1,200") === 120000 && paiseOf("0") === null && paiseOf("abc") === null && paiseOf("1.234") === null && paiseOf("10000001") === null);
}

/* eslint-disable @typescript-eslint/no-require-imports -- the app's modules load after the stubs above and the scratch database. */
async function main(): Promise<void> {
  await part("A. The rules", pureChecks);

  await part("B. The wiring", () => {
    // The marketplace's cards (and the industry pages') are one component.
    const market = src("src/app/platform-site/sites/page.tsx") + src("src/components/sites/gallery/design-card.tsx");
    // A design has its own page and an interactive preview (check:sites-templates); both offer the configurator.
    const design = src("src/app/platform-site/sites/[design]/page.tsx");
    const preview = src("src/app/platform-site/sites/[design]/preview/[[...page]]/page.tsx");
    ok("the marketplace, a design's page and its preview open the configurator, for every design", /href=\{configureHref\(t\.key\)\}/.test(market) && /href=\{configureHref\(t\.key\)\}/.test(design) && /configureHref=\{configureHref\(template\.key\)\}/.test(preview) && !/designSignupHref/.test(market + design + preview));
    ok("the signup page passes a quote on only as a reference", /if \(QUOTE_REFERENCE\.test\(quote\)\) query\.quote = quote;/.test(src("src/app/platform-site/signup/page.tsx")) && /quote=\{quoteFrom\(ctx\.searchParams\)\}/.test(src("src/components/site/blocks/signup-form.tsx")));
    const signup = src("src/actions/platform/signup.ts");
    ok("  signup checks it, keeps it on the pending signup, and binds it once the code is entered", /quoteForSignup\(controlDb\(\), quoteReference/.test(signup) && /siteQuoteId: quote\?\.ok \? quote\.quoteId : null/.test(signup) && /bindQuote\(controlDb\(\), pending\.siteQuoteId, tenantId\)/.test(signup));
    ok("the action file is classified (check:module-guards)", /"platform\/sites-configure\.ts": "platform"/.test(src("src/lib/module-actions.ts")));
    // Words are reserved ahead of their pages too (/sites/features, …), so this asks only that the configurator's own are;
    // check:sites-console asks that every folder under /sites is.
    ok("the configurator's own routes are keys a design may not take", (["configure", "quote", "plans", "templates"] as const).every((k) => (RESERVED_DESIGN_KEYS as readonly string[]).includes(k) && existsSync(path.join(process.cwd(), "src/app/platform-site/sites", k))));
    const sql = src("prisma/control/migrations/20261231090000_sites_quotes/migration.sql");
    ok("the migration only adds", !/\bDROP\b/i.test(sql) && !/ALTER TABLE "[a-z_]+" (ALTER|RENAME)/i.test(sql) && /WHERE "active"/.test(sql));
    const actions = src("src/actions/platform/sites-configure.ts");
    ok("the configurator's actions are limited per caller and across everybody", /slowedDown\("save"\)/.test(actions) && /slowedDown\("quote"\)/.test(actions) && /DRAFTS_PER_HOUR/.test(actions) && /QUOTES_PER_HOUR/.test(actions));
    ok("  choosing a plan is too", /export async function chooseSitesPlan[\s\S]*?slowedDown\("save"\)/.test(actions));
    const ops = src("src/lib/internal-api/ops.ts");
    ok(
      "Sites plans' console actions and loader are the admin app's too, and classified",
      /\.\.\.actionsOf\("console-site-plans", act_console_site_plans\),/.test(ops) &&
        /\.\.\.loadersOf\(lib_sites_plans, \["sitePlanExtras"\], pages\("plans"\)\),/.test(ops) &&
        /"platform\/console-site-plans\.ts": "platform"/.test(src("src/lib/module-actions.ts")),
    );
    ok("  a Sites plan's page has its panels; the plans list makes a new one from Deskzo Sites' own", /siteExtras && <SitePlanPanels/.test(src("src/app/platform-console/(console)/plans/[key]/page.tsx")) && /\/plans\/new\?from=\$\{SITES_PLAN\}/.test(src("src/app/platform-console/(console)/plans/page.tsx")));
    const plansSql = src("prisma/control/migrations/20261231100000_sites_plans/migration.sql");
    ok("  their migration only adds", !/\bDROP\b/i.test(plansSql) && !/ALTER TABLE "[a-z_]+" (ALTER|RENAME)/i.test(plansSql) && /"site_plan_offers_one_active"[\s\S]*WHERE "active"/.test(plansSql));
  });

  // ─── C. On a scratch control plane ─────────────────────────────────────────────────────────────
  const url = process.env.DATABASE_URL;
  if (!url || !process.env.PLATFORM_MASTER_KEY) throw new Error("DATABASE_URL and PLATFORM_MASTER_KEY are needed.");
  if (!["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(new URL(url).hostname)) throw new Error("not a local database");
  const controlName = `${new URL(url).pathname.slice(1)}_sitesquote_control`;
  const controlUrl = withDatabase(url, controlName);
  const admin = directClient(withDatabase(url, "postgres"));
  let cleanup: (() => Promise<void>) | null = null;
  try {
    section("C. A scratch control plane");
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${controlName}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${controlName}"`);
    execSync("npx prisma migrate deploy --config prisma.control.config.ts", { stdio: "pipe", env: { ...process.env, CONTROL_DATABASE_URL: controlUrl }, timeout: 5 * 60_000 });
    process.env.CONTROL_DATABASE_URL = controlUrl;

    const { controlDb, closeControlDb } = require("../src/lib/platform/control-db") as typeof import("../src/lib/platform/control-db");
    const staffLib = require("../src/lib/platform/staff") as typeof import("../src/lib/platform/staff");
    const plansLib = require("../src/lib/platform/product-plans") as typeof import("../src/lib/platform/product-plans");
    const prices = require("../src/lib/billing/prices") as typeof import("../src/lib/billing/prices");
    const cat = require("../src/lib/sites/catalogue") as typeof import("../src/lib/sites/catalogue");
    const quoteLib = require("../src/lib/sites/quote") as typeof import("../src/lib/sites/quote");
    const configure = require("../src/actions/platform/sites-configure") as typeof import("../src/actions/platform/sites-configure");
    const consoleSites = require("../src/actions/platform/console-sites") as typeof import("../src/actions/platform/console-sites");
    const consolePlans = require("../src/actions/platform/console-site-plans") as typeof import("../src/actions/platform/console-site-plans");
    const plansData = require("../src/lib/sites/plans") as typeof import("../src/lib/sites/plans");
    const { auditSummary, auditHref, ACTION_LABELS } = require("../src/lib/console-shared/labels") as typeof import("../src/lib/console-shared/labels");
    const { clearFailures } = require("../src/lib/security/lockout") as typeof import("../src/lib/security/lockout");
    const configurePage = (require("../src/app/platform-site/sites/configure/[design]/page") as { default: Page }).default;
    const quotePage = (require("../src/app/platform-site/sites/quote/[reference]/page") as { default: Page }).default;
    const plansPage = (require("../src/app/platform-site/sites/plans/page") as { default: Page }).default;
    cleanup = async () => {
      await closeControlDb();
    };
    const control = controlDb();
    const applied = await control.$queryRaw<{ name: string }[]>`SELECT "migration_name"::text AS "name" FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL`;
    ok("built from its migrations — the quotes' and the plans' among them", applied.some((r) => r.name === "20261231090000_sites_quotes") && applied.some((r) => r.name === "20261231100000_sites_plans"));

    // The products as plans, priced as staff would: Sites monthly and yearly; storage both ways; AI credits monthly
    // only; Revenue & Close (which needs Books) monthly.
    await plansLib.syncProductPlans({ actor: "script:check:sites-quote" });
    const price = (planKey: string, interval: "MONTH" | "YEAR", amount: number) => prices.addPlanPrice({ planKey, currency: "INR", interval, amount, perSeat: false }, "script:check:sites-quote");
    await price("deskzo-sites", "MONTH", 49900);
    await price("deskzo-sites", "YEAR", 499000);
    await price("addon-storage", "MONTH", 9900);
    await price("addon-storage", "YEAR", 99000);
    await price("addon-ai-copilot", "MONTH", 29900);
    await price("addon-revenue-close", "MONTH", 99900);
    const planId = async (key: string) => (await control.plan.findUniqueOrThrow({ where: { key }, select: { id: true } })).id;
    const storageId = await planId("addon-storage");
    const revenueId = await planId("addon-revenue-close");

    // Two designs on sale: one free, one premium.
    const dental = await control.siteTemplateCategory.create({ data: { key: "dental", name: "Dental clinics" } });
    const design = async (key: string, tier: "FREE" | "PREMIUM") => {
      const t = await control.siteTemplate.create({ data: { key, name: key === "zz-free" ? "Zz Free Dental" : "Zz Premium Dental", categoryId: dental.id, tier } });
      const v = await cat.addDraftVersion(control, t.id, NOVA_DENTAL, "script:check");
      if (!v.ok) throw new Error(`seeding ${key} failed`);
      const published = await cat.publishVersion(control, v.versionId);
      if (!published.ok) throw new Error(`publishing ${key} failed: ${published.error}`);
      return { id: t.id, versionId: v.versionId };
    };
    const zzFree = await design("zz-free", "FREE");
    const zzPremium = await design("zz-premium", "PREMIUM");

    const browser = () => jar.get(cfg.CONFIGURATOR_COOKIE) ?? null;
    const draftHere = async (templateId: string) => {
      const hash = cfg.browserHashOf(browser());
      return hash ? control.siteConfigDraft.findUnique({ where: { browserHash_templateId: { browserHash: hash, templateId } } }) : null;
    };
    const save = (key: string, step: string, fields: Record<string, string | string[]>) => wentTo(() => configure.saveSiteConfiguration(key, step, formOf(fields)));
    let freeQuote = "";

    await part("C1. What Deskzo Sites sells", async () => {
      const o = await quoteLib.sitesOffer(control);
      ok("its plan, monthly and yearly, in rupees", o.currency === "INR" && o.plans.length === 1 && o.plans[0]!.key === "deskzo-sites" && est.intervalsOf(o.plans[0]).join() === "MONTH,YEAR", o.plans);
      ok("  with no domain of one's own until staff allow one, no card and no introductory price", o.plans[0]!.customDomains === 0 && !est.ownDomainAllowed(o.plans[0]) && o.plans[0]!.card === null && o.plans[0]!.offers.length === 0);
      ok("the add-ons the product rules allow with it alone, priced", o.addOns.some((a) => a.id === storageId) && !o.addOns.some((a) => a.id === revenueId), o.addOns.map((a) => a.key));
      ok("  and none without a price in rupees", o.addOns.every((a) => a.prices.length > 0));
    });

    await part("C2. A browser goes through the steps", async () => {
      jar.clear();
      const first = textOf(await render(configurePage, { design: "zz-free" }));
      ok("the first step draws, with the design and its running estimate", first.includes("Build a website like Zz Free Dental") && first.includes("₹499.00") && first.includes("Every year"), first.slice(0, 400));
      ok("  and looking makes nothing: no cookie, no saved choices", !browser() && (await control.siteConfigDraft.count()) === 0);

      const site = await save("zz-free", "site", { businessName: "  Zz <b>Smile</b> Clinic ", pay: "YEAR" });
      ok("the first step kept, then the next", site === "/sites/configure/zz-free?step=features", site);
      ok("  this browser now has its own cookie", !!cfg.browserHashOf(browser()));
      let d = await draftHere(zzFree.id);
      ok("  its choices kept, as plain text, at the version it saw", d?.businessName === "Zz b Smile /b Clinic" && d.interval === "YEAR" && d.templateVersionId === zzFree.versionId, d);
      await save("zz-free", "site", { businessName: "Zz Smile Clinic", pay: "WEEK" });
      d = await draftHere(zzFree.id);
      ok("  an interval that isn't sold is ignored", d?.interval === "YEAR" && d.businessName === "Zz Smile Clinic");

      const features = await save("zz-free", "features", { addOn: [storageId, revenueId, "made-up", storageId] });
      d = await draftHere(zzFree.id);
      ok("add-ons: only those offered, once each", features === "/sites/configure/zz-free?step=address" && JSON.stringify(d?.addOnPlanIds) === JSON.stringify([storageId]), d?.addOnPlanIds);

      const ownRefused = await save("zz-free", "address", { address: "OWN", ownDomain: "www.zz-smile.in" });
      d = await draftHere(zzFree.id);
      ok("a domain of one's own, on a plan with none: the Deskzo address kept", ownRefused === "/sites/configure/zz-free?step=review" && d?.address === "DESKZO" && d.ownDomain === null);
      await control.plan.update({ where: { key: "deskzo-sites" }, data: { customDomains: 1 } });
      ok("  once the plan allows one: nothing typed is refused", (await save("zz-free", "address", { address: "OWN", ownDomain: " " })) === "/sites/configure/zz-free?step=address&problem=domain-empty");
      ok("  a word that isn't a domain is refused", (await save("zz-free", "address", { address: "OWN", ownDomain: "my clinic" })) === "/sites/configure/zz-free?step=address&problem=domain-bad");
      ok("  an address of Deskzo Sites' own is refused", (await save("zz-free", "address", { address: "OWN", ownDomain: "smile.zzsites.test" })) === "/sites/configure/zz-free?step=address&problem=domain-ours");
      const own = await save("zz-free", "address", { address: "OWN", ownDomain: "https://WWW.Zz-Smile.in/home" });
      d = await draftHere(zzFree.id);
      ok("  a real one is kept as its hostname", own === "/sites/configure/zz-free?step=review" && d?.address === "OWN" && d.ownDomain === "www.zz-smile.in", d);

      const review = textOf(await render(configurePage, { design: "zz-free" }, { step: "review" }));
      ok("the estimate step lists the plan and the add-on, yearly, with the totals", review.includes("Deskzo Sites") && review.includes("Extra storage") && review.includes("₹5,980.00") && review.includes("Every year") && review.includes("www.zz-smile.in"), review.slice(0, 600));
      const problem = textOf(await render(configurePage, { design: "zz-free" }, { step: "address", problem: "domain-bad" }));
      ok("  a problem is said in the page's own words", problem.includes(cfg.CONFIGURE_PROBLEMS["domain-bad"]));

      const mine = browser();
      const back = await render(configurePage, { design: "zz-free" });
      ok("coming back to the first step, the choices are there", back.includes('value="Zz Smile Clinic"') && /<input[^>]*name="pay" checked="" value="YEAR"/.test(back), back.match(/<input[^>]*name="pay"[^>]*>/g));
      jar.clear();
      const fresh = await render(configurePage, { design: "zz-free" });
      ok("another browser sees none of it", !fresh.includes("Zz Smile Clinic") && fresh.includes('name="businessName" value=""') && (await control.siteConfigDraft.count()) === 1);
      jar.set(cfg.CONFIGURATOR_COOKIE, mine!);
      const gone = textOf(await render(configurePage, { design: "no-such-design" }));
      ok("a design that isn't on sale says so", gone.includes("This design isn't available"));
    });

    await part("C3. The estimate locked", async () => {
      const to = await wentTo(() => configure.lockSiteEstimate("zz-free"));
      const reference = to.startsWith("/sites/quote/") ? to.slice("/sites/quote/".length) : "";
      ok("locking it opens the quote's page", est.QUOTE_REFERENCE.test(reference), to);
      freeQuote = reference;
      const q = await control.siteQuote.findUnique({ where: { reference }, include: { lines: { orderBy: { position: "asc" } } } });
      const sitesYear = await control.planPrice.findFirst({ where: { plan: { key: "deskzo-sites" }, interval: "YEAR", active: true } });
      ok("priced from the database, each line naming its price", q?.lines.length === 2 && q.lines[0]!.kind === "EDITION" && q.lines[0]!.planPriceId === sitesYear?.id && q.lines[1]!.kind === "ADDON" && q.lines[1]!.amount === 99000, q?.lines);
      ok("  its totals, its rate, and the design's version", q?.firstPayment === 598000 && q.renewal === 598000 && q.gstPercent === 18 && q.templateVersionId === zzFree.versionId && q.address === "OWN" && q.businessName === "Zz Smile Clinic");
      ok("  it holds for a week, made by this browser", !!q && Math.abs(q.expiresAt.getTime() - q.createdAt.getTime() - est.QUOTE_DAYS * DAY) < 1000 && q.browserHash === cfg.browserHashOf(browser()));

      await price("deskzo-sites", "YEAR", 599000);
      const after = await control.siteQuote.findUnique({ where: { reference } });
      const now = await quoteLib.estimateNow(control, await quoteLib.designOffer(control, "zz-free"), (await quoteLib.draftOf(control, cfg.browserHashOf(browser()), zzFree.id)).choices);
      ok("a later price changes the next estimate, never a locked one", after?.firstPayment === 598000 && now.ok && now.firstPayment === 698000);

      const page = await render(quotePage, { reference });
      const words = textOf(page);
      ok("its page: the reference, the lines, the totals, until when", words.includes(reference) && words.includes("₹5,980.00") && words.includes("Extra storage") && words.includes("These prices hold until"), words.slice(0, 500));
      ok("  and on to signing up with it", page.includes(cfg.quoteSignupHref("zz-free", reference, "Zz Smile Clinic").replace(/&/g, "&amp;")));
      ok("  lower-case in the address finds it too; a made-up one is not found", (await render(quotePage, { reference: reference.toLowerCase() })).includes(reference) && (await wentTo(() => render(quotePage, { reference: "SQ-AAAAAAAAAAAA" }))) === "threw: notFound");
    });

    await part("C4. A premium design, and its price", async () => {
      const review = textOf(await render(configurePage, { design: "zz-premium" }, { step: "review" }));
      ok("with no price: priced on request, and nothing to lock", review.includes("priced on request") && !review.includes("Lock this estimate"));
      ok("  locking anyway is refused, and makes no quote", (await wentTo(() => configure.lockSiteEstimate("zz-premium"))) === "/sites/configure/zz-premium?step=review&problem=unpriced" && (await control.siteQuote.count({ where: { templateKey: "zz-premium" } })) === 0);

      const actAs = async (userId: string) => {
        const token = randomBytes(32).toString("base64url");
        await control.platformSession.create({ data: { id: sha256(token), userId, expiresAt: new Date(Date.now() + HOUR), mfaAt: new Date(), userAgent: "check:sites-quote" } });
        jar.set("deskzo-console", token);
      };
      const owner = (await staffLib.createStaff({ email: "owner@zzsq.example", name: "Zz Quote Owner", role: "OWNER" }, "script:check:sites-quote")).id;
      const support = (await staffLib.createStaff({ email: "support@zzsq.example", name: "Zz Quote Support", role: "SUPPORT" }, "script:check:sites-quote")).id;
      await actAs(support);
      const refused = await consoleSites.consoleSetSiteDesignPrice({ id: zzPremium.id, rupees: "2499" });
      ok("support staff can't set a price", !refused.ok && (await control.siteTemplatePrice.count()) === 0);
      await actAs(owner);
      const bad = await consoleSites.consoleSetSiteDesignPrice({ id: zzPremium.id, rupees: "two thousand" });
      const onFree = await consoleSites.consoleSetSiteDesignPrice({ id: zzFree.id, rupees: "999" });
      ok("a price that isn't one, or on a free design, is refused", !bad.ok && !onFree.ok && !!(onFree.ok ? "" : onFree.error).includes("free design"));
      const set = await consoleSites.consoleSetSiteDesignPrice({ id: zzPremium.id, rupees: "2,499" });
      const first = await control.siteTemplatePrice.findFirst({ where: { templateId: zzPremium.id, active: true } });
      ok("an owner sets it, in rupees", set.ok && set.data.amount === 249900 && first?.amount === 249900 && first.createdBy === `staff:${owner}`);
      const audit = await control.platformAuditLog.findFirst({ where: { action: "sites.design.price" }, orderBy: { at: "desc" } });
      ok("  in the audit log", (audit?.detail as { key?: string; amount?: number } | null)?.key === "zz-premium" && (audit?.detail as { amount?: number }).amount === 249900);
      const reserved = await consoleSites.consoleAddSiteDesign({ key: "configure", name: "Configure", categoryId: dental.id, tier: "FREE" });
      ok("a design can't take a key the configurator's addresses use", !reserved.ok);

      jar.delete("deskzo-console");
      const priced = await quoteLib.estimateNow(control, await quoteLib.designOffer(control, "zz-premium"), est.DEFAULT_CHOICES);
      ok("priced: its one-off line in the first payment, not the renewals", priced.ok && priced.lines.some((l) => l.kind === "DESIGN" && l.amount === 249900 && l.designPriceId === first?.id) && priced.firstPayment === 49900 + 249900 && priced.renewal === 49900);
      const to = await wentTo(() => configure.lockSiteEstimate("zz-premium"));
      const reference = to.slice("/sites/quote/".length);
      const page = textOf(await render(quotePage, { reference }));
      ok("  its quote goes to sales, not to signup", page.includes("Ask about this design") && !page.includes("Create your account") && page.includes(reference));

      await actAs(owner);
      await consoleSites.consoleSetSiteDesignPrice({ id: zzPremium.id, rupees: "2999" });
      const rows = await control.siteTemplatePrice.findMany({ where: { templateId: zzPremium.id }, orderBy: { createdAt: "asc" } });
      ok("a new price retires the one before, never edits it", rows.length === 2 && !rows[0]!.active && rows[0]!.amount === 249900 && !!rows[0]!.retiredAt && rows[1]!.active && rows[1]!.amount === 299900);
      const q = await control.siteQuote.findUnique({ where: { reference }, include: { lines: true } });
      ok("  and the quote keeps the price it was made with", q?.lines.some((l) => l.kind === "DESIGN" && l.amount === 249900 && l.designPriceId === rows[0]!.id) === true);
      let twice = "";
      try {
        await control.siteTemplatePrice.create({ data: { templateId: zzPremium.id, currency: "INR", amount: 100, createdBy: "script:check" } });
      } catch (err) {
        twice = err instanceof Error ? err.message : String(err);
      }
      ok("  the database holds one live price per design", /Unique constraint|site_template_prices_one_active/.test(twice), twice.slice(0, 200));
      const none = await consoleSites.consoleSetSiteDesignPrice({ id: zzPremium.id, rupees: "" });
      ok("  and an empty price means priced on request again", none.ok && none.data.amount === null && (await control.siteTemplatePrice.count({ where: { templateId: zzPremium.id, active: true } })) === 0);
      jar.delete("deskzo-console");

      const signupPremium = await quoteLib.quoteForSignup(control, reference, null);
      ok("signing up with a premium design's quote is refused, pointing to sales", !signupPremium.ok && signupPremium.problem.includes("premium") && signupPremium.problem.includes(reference));
    });

    await part("C5. Signing up with a quote", async () => {
      const okNow = await quoteLib.quoteForSignup(control, freeQuote, "zz-free");
      ok("a quote for this design, in time, unused: accepted, pinning its version", okNow.ok && okNow.versionId === zzFree.versionId && okNow.designKey === "zz-free" && okNow.businessName === "Zz Smile Clinic", okNow);
      ok("  with no design given, the quote's is used", (await quoteLib.quoteForSignup(control, freeQuote, null)).ok);
      const other = await quoteLib.quoteForSignup(control, freeQuote, "zz-premium");
      ok("for another design: refused", !other.ok && other.problem.includes("not the design chosen"));
      const late = await quoteLib.quoteForSignup(control, freeQuote, null, new Date(Date.now() + 8 * DAY));
      ok("expired: refused, saying when", !late.ok && late.problem.includes("expired on"));
      const unknown = await quoteLib.quoteForSignup(control, "SQ-ZZZZZZZZZZZZ", null);
      const malformed = await quoteLib.quoteForSignup(control, "'; DROP TABLE x", null);
      ok("one that doesn't exist, or isn't a reference: not found", !unknown.ok && !malformed.ok && unknown.problem === malformed.problem);

      const id = (await control.siteQuote.findUniqueOrThrow({ where: { reference: freeQuote } })).id;
      const bound = await quoteLib.bindQuote(control, id, "tenant-a");
      const again = await quoteLib.bindQuote(control, id, "tenant-b");
      const row = await control.siteQuote.findUnique({ where: { id } });
      ok("bound to the workspace signed up with it — once", bound && !again && row?.tenantId === "tenant-a" && !!row.boundAt);
      const used = await quoteLib.quoteForSignup(control, freeQuote, "zz-free");
      ok("  then refused for another signup", !used.ok && used.problem.includes("already been used"));
      const page = textOf(await render(quotePage, { reference: freeQuote }));
      ok("  and its page says so, with nothing to click on", page.includes("has been used to sign up") && !page.includes("Create your account"));

      // A newer version of the design since the estimate: the quote is for the old one.
      await wentTo(() => configure.saveSiteConfiguration("zz-free", "site", formOf({ businessName: "Zz Again", pay: "MONTH" })));
      const to = await wentTo(() => configure.lockSiteEstimate("zz-free"));
      const fresh = to.slice("/sites/quote/".length);
      const v2 = await cat.addDraftVersion(control, zzFree.id, NOVA_DENTAL, "script:check");
      if (!v2.ok) throw new Error("drafting v2 failed");
      await cat.publishVersion(control, v2.versionId);
      const stale = await quoteLib.quoteForSignup(control, fresh, "zz-free");
      ok("the design updated since the estimate: refused, asking for a new one", !stale.ok && stale.problem.includes("has been updated"));
      const banner = await render(configurePage, { design: "zz-free" });
      ok("  and the configurator says the version changed, keeping the choices", textOf(banner).includes("has a newer version since you started") && banner.includes('value="Zz Again"'));
    });

    await part("C6. A caller posting too often", async () => {
      clearFailures([{ key: "platform|sites-save|caller:unknown", max: 120 }]);
      let busyAt = 0;
      for (let i = 1; i <= 130 && !busyAt; i += 1) {
        const to = await wentTo(() => configure.saveSiteConfiguration("zz-free", "site", formOf({ businessName: `Zz ${i}`, pay: "MONTH" })));
        if (to.endsWith("problem=busy")) busyAt = i;
      }
      const d = await draftHere(zzFree.id);
      ok("is slowed down, and what it sends then isn't kept", busyAt > 100 && busyAt <= 121 && d?.businessName === `Zz ${busyAt - 1}`, { busyAt, name: d?.businessName });
      clearFailures([{ key: "platform|sites-save|caller:unknown", max: 120 }]);
    });

    await part("C7. Sites plans: made by staff, shown, chosen, priced", async () => {
      // A second Sites plan, as Plans › New Sites plan makes one: a copy of Deskzo Sites' own, then its own price.
      const own = await control.plan.findUniqueOrThrow({ where: { key: "deskzo-sites" }, include: { modules: true } });
      const business = await control.plan.create({
        data: {
          key: "zz-sites-business",
          name: "Zz Sites Business",
          kind: "EDITION",
          productKey: "sites",
          customDomains: null,
          sortOrder: own.sortOrder + 1,
          modules: { create: own.modules.map((m) => ({ moduleKey: m.moduleKey })) },
        },
      });
      await price("zz-sites-business", "MONTH", 99900);
      await control.plan.create({ data: { key: "zz-sites-unpriced", name: "Zz Sites Unpriced", kind: "EDITION", productKey: "sites", sortOrder: own.sortOrder + 2 } });

      const actAs = async (role: "OWNER" | "SUPPORT" | "BILLING") => {
        const staff = await staffLib.createStaff({ email: `${role.toLowerCase()}-plans@zzsq.example`, name: `Zz Plans ${role}`, role }, "script:check:sites-quote");
        const token = randomBytes(32).toString("base64url");
        await control.platformSession.create({ data: { id: sha256(token), userId: staff.id, expiresAt: new Date(Date.now() + HOUR), mfaAt: new Date(), userAgent: "check:sites-quote" } });
        jar.set("deskzo-console", token);
        return staff.id;
      };
      const card = { planKey: "zz-sites-business", tagline: "For a growing clinic", features: "Your own domain\n\n  Bookings on your site  \nPriority help", badge: "Most popular", why: "Everything a clinic needs." };
      await actAs("SUPPORT");
      const refused = await consolePlans.consoleSaveSitePlanCard(card);
      ok("support staff can't write a plan's card", !refused.ok && (await control.sitePlanCard.count()) === 0);
      const billing = await actAs("BILLING");
      const notSites = await consolePlans.consoleSaveSitePlanCard({ ...card, planKey: "addon-storage" });
      const tooMany = await consolePlans.consoleSaveSitePlanCard({ ...card, features: Array.from({ length: 13 }, (_, i) => `f${i}`).join("\n") });
      const longTag = await consolePlans.consoleSaveSitePlanCard({ ...card, tagline: "x".repeat(121) });
      ok("  a plan that isn't Sites', too many features or a long tagline: refused", !notSites.ok && !tooMany.ok && !longTag.ok && (await control.sitePlanCard.count()) === 0);
      const saved = await consolePlans.consoleSaveSitePlanCard(card);
      const row = await control.sitePlanCard.findUnique({ where: { planId: business.id } });
      ok("billing staff write it: features one a line, blank ones dropped", saved.ok && JSON.stringify(row?.features) === '["Your own domain","Bookings on your site","Priority help"]' && row?.badge === "Most popular" && row.updatedBy === `staff:${billing}`, row);
      const cardAudit = await control.platformAuditLog.findFirst({ where: { action: "sites.plan.card" }, orderBy: { at: "desc" } });
      ok("  in the audit log, linked to the plan", !!cardAudit && auditHref("sites.plan.card", cardAudit.detail, null) === "/plans/zz-sites-business" && !!ACTION_LABELS["sites.plan.card"]);

      const offer = (over: Partial<Parameters<typeof consolePlans.consoleAddSitePlanOffer>[0]>) =>
        consolePlans.consoleAddSitePlanOffer({ planKey: "zz-sites-business", months: "48", rupees: "749", label: "", startsOn: "", endsOn: "", ...over });
      const noSaving = await offer({ rupees: "999" });
      ok("an introductory price at the plan's own price is refused: it saves nothing", !noSaving.ok && noSaving.error.includes("save nothing"));
      const noPrice = await offer({ planKey: "zz-sites-unpriced" });
      ok("  on a plan with no price in rupees: refused", !noPrice.ok && noPrice.error.includes("price in rupees first"));
      const badMonths = await offer({ months: "61" });
      const past = await offer({ endsOn: "2020-01-01" });
      const backwards = await offer({ startsOn: "2099-02-01", endsOn: "2099-01-01" });
      ok("  months past 60, a last day gone, or before the first: refused", !badMonths.ok && !past.ok && !backwards.ok && (await control.sitePlanOffer.count()) === 0);
      const first = await offer({ label: "Launch offer" });
      ok("48 months at ₹749 a month: saved", first.ok && (await control.sitePlanOffer.findFirst({ where: { active: true } }))?.monthly === 74900);
      const replaced = await offer({ rupees: "699", label: "Launch offer" });
      const rows = await control.sitePlanOffer.findMany({ where: { planId: business.id, months: 48 }, orderBy: { createdAt: "asc" } });
      ok("  a new price for the same months retires the one before, never edits it", replaced.ok && rows.length === 2 && !rows[0]!.active && !!rows[0]!.retiredAt && rows[0]!.monthly === 74900 && rows[1]!.active && rows[1]!.monthly === 69900);
      const offerAudit = await control.platformAuditLog.findFirst({ where: { action: "sites.plan.offer" }, orderBy: { at: "desc" } });
      ok("  in the audit log, with the price before", (offerAudit?.detail as { was?: number } | null)?.was === 74900 && (auditSummary("sites.plan.offer", offerAudit!.detail, { timeZone: "Asia/Kolkata" } as never) ?? "").includes("was ₹749.00"));
      let twice = "";
      try {
        await control.sitePlanOffer.create({ data: { planId: business.id, currency: "INR", months: 48, monthly: 100, createdBy: "script:check" } });
      } catch (err) {
        twice = err instanceof Error ? err.message : String(err);
      }
      ok("  the database holds one live price per plan and months", /Unique constraint|site_plan_offers_one_active/.test(twice), twice.slice(0, 200));
      const later = await offer({ months: "24", rupees: "799", startsOn: "2099-01-01" });
      const twelve = await offer({ months: "12", rupees: "899" });
      const retired = twelve.ok ? await consolePlans.consoleRetireSitePlanOffer({ id: twelve.data.id }) : null;
      jar.delete("deskzo-console");
      const extras = await plansData.sitePlanExtras("zz-sites-business");
      ok(
        "the plan's page: its card and every price, with its state and what it saves",
        later.ok &&
          retired?.ok === true &&
          extras?.card?.badge === "Most popular" &&
          extras.regularMonthly === 99900 &&
          extras.offers.find((o) => o.months === 48 && o.state === "ON_SALE")?.saving === 30 &&
          extras.offers.some((o) => o.months === 24 && o.state === "WAITING") &&
          extras.offers.some((o) => o.months === 12 && o.state === "RETIRED"),
        extras?.offers,
      );
      ok("  and none for a plan that isn't Sites'", (await plansData.sitePlanExtras("addon-storage")) === null);

      const o = await quoteLib.sitesOffer(control);
      const biz = o.plans.find((p) => p.key === "zz-sites-business");
      ok(
        "on sale: both priced plans in the console's order, the business one with its card and only its 48 months",
        o.plans.map((p) => p.key).join() === "deskzo-sites,zz-sites-business" && biz?.card?.tagline === "For a growing clinic" && biz.offers.map((x) => x.months).join() === "48" && biz.customDomains === null,
        o.plans.map((p) => [p.key, p.offers.map((x) => x.months)]),
      );
      await price("zz-sites-business", "MONTH", 59900);
      const cheaper = await quoteLib.sitesOffer(control);
      ok("  its own price lowered below the offer: the offer isn't shown, as it would save nothing", cheaper.plans.find((p) => p.key === "zz-sites-business")?.offers.length === 0);
      await price("zz-sites-business", "MONTH", 99900);

      const plans48 = textOf(await render(plansPage, {}, {}));
      ok(
        "the plans page: each plan, its card, the saving, the struck price, what's paid first and what renews",
        plans48.includes("Zz Sites Business") &&
          plans48.includes("Most popular") &&
          plans48.includes("Save 30%") &&
          plans48.includes("Its own price: ₹999 a month") &&
          plans48.includes("₹699 /month") &&
          plans48.includes("₹33,552 for the first 48 months") &&
          plans48.includes("Then ₹999 a month") &&
          plans48.includes("Bookings on your site") &&
          plans48.includes("Launch offer") &&
          plans48.includes("Deskzo Sites") &&
          !plans48.includes("Zz Sites Unpriced"),
        plans48.slice(0, 1500),
      );
      const monthly = textOf(await render(plansPage, {}, { term: "0" }));
      ok("  each month: own prices, no saving claimed", monthly.includes("₹999 /month") && !monthly.includes("Save ") && monthly.includes("₹699 a month when 48 months are paid at once"));
      const bogus = await render(plansPage, {}, { term: "7", design: "<script>" });
      ok("  months nobody sells, or a design that isn't one: the default view, nothing echoed", textOf(bogus).includes("Save 30%") && !bogus.includes("&lt;script") && !bogus.includes("design=%3Cscript"));

      // A new browser chooses the business plan for 48 months, coming from a design.
      jar.clear();
      ok("choosing it goes back to the design", (await wentTo(() => configure.chooseSitesPlan("zz-sites-business", 48, "zz-free"))) === "/sites/configure/zz-free" && jar.get(cfg.PLAN_COOKIE) === "zz-sites-business~48");
      ok("  a plan not on sale goes back to the plans; months it isn't sold for are dropped", (await wentTo(() => configure.chooseSitesPlan("zz-sites-unpriced", 48, "zz-free"))) === "/sites/plans?design=zz-free" && (await wentTo(() => configure.chooseSitesPlan("zz-sites-business", 12, ""))) === "/sites" && jar.get(cfg.PLAN_COOKIE) === "zz-sites-business~0");
      await wentTo(() => configure.chooseSitesPlan("zz-sites-business", 48, "zz-free"));
      const start = await render(configurePage, { design: "zz-free" });
      ok(
        "the configurator starts from it: the plan and its 48 months chosen, the estimate for them",
        new RegExp(`<input[^>]*name="plan" checked="" value="${business.id}"`).test(start) && /<input[^>]*name="pay" checked="" value="T48"/.test(start) && textOf(start).includes("₹33,552.00") && textOf(start).includes("for 48 months"),
        textOf(start).slice(0, 900),
      );
      ok("  and still nothing saved for this browser", (await control.siteConfigDraft.count({ where: { browserHash: cfg.browserHashOf(browser()) ?? "none" } })) === 0);

      const kept = await save("zz-free", "site", { businessName: "Zz Plans Clinic", plan: business.id, pay: "T48" });
      let d = await draftHere(zzFree.id);
      ok("the first step keeps the plan and the months", kept === "/sites/configure/zz-free?step=features" && d?.planId === business.id && d.termMonths === 48 && d.interval === "MONTH", d);
      await save("zz-free", "site", { businessName: "Zz Plans Clinic", plan: "made-up", pay: "T24" });
      d = await draftHere(zzFree.id);
      ok("  a made-up plan, or months no plan is sold for: ignored", d?.planId === business.id && d.termMonths === 48);
      await save("zz-free", "features", { addOn: [storageId] });
      const to = await wentTo(() => configure.lockSiteEstimate("zz-free"));
      const reference = to.slice("/sites/quote/".length);
      const q = await control.siteQuote.findUnique({ where: { reference }, include: { lines: { orderBy: { position: "asc" } } } });
      const live = await control.sitePlanOffer.findFirst({ where: { planId: business.id, months: 48, active: true } });
      ok(
        "locked: the plan, its 48 months at the introductory price, renewing at its own; storage for 4 years",
        q?.planKey === "zz-sites-business" &&
          q.termMonths === 48 &&
          q.lines[0]!.offerId === live?.id &&
          q.lines[0]!.amount === 69900 * 48 &&
          q.lines[0]!.months === 48 &&
          q.lines[0]!.renewal === 99900 &&
          q.lines[1]!.amount === 99000 * 4 &&
          q.lines[1]!.renewal === 9900 &&
          q.firstPayment === 69900 * 48 + 99000 * 4 &&
          q.renewal === 99900 + 9900,
        q,
      );
      const page = textOf(await render(quotePage, { reference }));
      ok("  its page says what the first payment covers and what follows", page.includes("First payment, for 48 months") && page.includes("Then every month after them") && page.includes("48 months paid now, then ₹999.00 every month"), page.slice(0, 900));

      await wentTo(() => configure.chooseSitesPlan("deskzo-sites", 0, "zz-free"));
      d = await draftHere(zzFree.id);
      ok("choosing another plan later changes the choices already saved", d?.planId === own.id && d.termMonths === null);
      await control.plan.update({ where: { id: own.id }, data: { active: false } });
      const fallback = await quoteLib.estimateNow(control, await quoteLib.designOffer(control, "zz-free"), (await quoteLib.draftOf(control, cfg.browserHashOf(browser()), zzFree.id)).choices);
      ok("  a plan retired since: the next on sale is priced, and said", fallback.ok && fallback.plan.key === "zz-sites-business" && fallback.changes.some((c) => c.includes("isn't sold now")));
      await control.plan.update({ where: { id: own.id }, data: { active: true } });
    });
  } finally {
    try {
      await cleanup?.();
    } catch {
      // closing a client that never opened
    }
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${controlName}" WITH (FORCE)`).catch((err) => console.error("could not drop the scratch database", err));
    await admin.$disconnect();
  }
}

main()
  .then(() => {
    console.log(failures ? `\n${failures} of ${passes + failures} Sites quote checks FAILED.` : `\nAll ${passes} Sites quote checks passed.`);
    process.exit(failures ? 1 : 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
