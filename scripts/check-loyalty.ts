/**
 * check:loyalty — Loyalty & offers (Phase 0 C — src/lib/loyalty, src/actions/loyalty.ts and loyalty-bill.ts).
 *
 * The pure part:
 *   · The rules: points for a bill (whole points, rounded down), what they're worth, how many may come off a bill, the
 *     soonest-expiring points spent first, an offer's dates and limits, codes, and a 29 February birthday.
 *   · The totals (src/lib/gst-engine.ts): a bill with no offer is worked out exactly as before — the same object, key for
 *     key. An offer is spread over the lines before tax, to the paisa, every line still gross − discount = taxable; a
 *     percent's cap and a minimum bill hold; never more than the lines; freight is never discounted; large bills exact.
 *   · The registry: paid (sold separately) and waiting to be installed; an add-on; in the consumer industries and no
 *     longer "on the way"; its Automate triggers tagged with it; the role editor leaving its permissions out until
 *     it's installed.
 *
 * The rest builds a scratch workspace database beside the real one (<db>_phase0c), from the migrations, dropped after:
 *   · A Deskzo One workspace without the add-on sees "Not in your plan" in the Marketplace, can't install it, and sees
 *     nothing of it elsewhere: not in the menu, not in Automate, not in the role editor, the actions refused, and a paid
 *     bill earns nothing — even once another workspace on the same database has switched it on.
 *   · A café whose plan has it installs it; a walk-in's paid bill earns points once, however often the payment is
 *     synced; the next bill redeems them as a discount before tax and the bill is worked out again; taking it off
 *     puts the bill back exactly; a bill cancelled gives the points back; a payment taken away takes back the points.
 *   · A coupon with a usage limit, a limit for each customer, dates and a minimum bill; one code to a bill; a reward
 *     bought with points.
 *   · A birthday a few days off makes the customer a code of their own, once a year, for the Automate trigger; the
 *     code works once, and only for them.
 *   · A friend's code: when the friend's first bill is paid, the customer who referred them earns, once.
 *   · Points past their day expire. Who may redeem, and who may change the programme.
 *   · A B2B bill with nothing on it is saved as it always was.
 *
 *   npm run check:loyalty
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { directClient } from "../src/lib/tenancy/direct-client";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)?.slice(0, 600)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

const TAG = "ZZLOY";
const MAIL = "@zzloy.invalid";
const DAY = 24 * 60 * 60 * 1000;

// ── Who the code thinks is calling ──────────────────────────────────────────────────────────────

let browserUser: { id: string; name: string; email: string; role: string } | null = null;

const load = Module.createRequire(__filename);
const internals = Module as unknown as {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
  _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
};
const auth = {
  auth: async () => (browserUser ? { user: browserUser, expires: "" } : null),
  signIn: async () => {},
  signOut: async () => {},
  handlers: {},
};
const navigation = {
  notFound: () => {
    throw new Error("NOT_FOUND_CALLED");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT_CALLED ${to}`);
  },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => "/loyalty",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzloy.localhost:3010" }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {}, getAll: () => [], has: () => false }),
};
// Nothing is sent to anybody: the check's mail goes nowhere.
const email = { sendEmailNotification: async () => {} };
const byName = new Map<string, unknown>([
  ["next/cache", nextCache],
  ["next/navigation", navigation],
  ["next/headers", nextHeaders],
  ["@/lib/auth", auth],
  ["@/lib/email", email],
]);
const byFile = new Map<string, unknown>([
  [load.resolve("next/cache"), nextCache],
  [load.resolve("next/navigation"), navigation],
  [load.resolve("next/headers"), nextHeaders],
  [load.resolve("../src/lib/auth"), auth],
  [load.resolve("../src/lib/email"), email],
]);
const realLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (byName.has(request)) return byName.get(request);
  let resolved: string | null = null;
  try {
    resolved = internals._resolveFilename(request, parent, isMain);
  } catch {
    resolved = null;
  }
  if (resolved !== null && byFile.has(resolved)) return byFile.get(resolved);
  return realLoad.call(this, request, parent, isMain);
};

/* eslint-disable @typescript-eslint/no-require-imports */
const rules = require("../src/lib/loyalty/rules") as typeof import("../src/lib/loyalty/rules");
const engine = require("../src/lib/gst-engine") as typeof import("../src/lib/gst-engine");
const modules = require("../src/lib/modules") as typeof import("../src/lib/modules");
const products = require("../src/lib/products") as typeof import("../src/lib/products");
const catalogue = require("../src/lib/marketplace/catalogue") as typeof import("../src/lib/marketplace/catalogue");
const { TRIGGERS } = require("../src/lib/automate/triggers") as typeof import("../src/lib/automate/triggers");
const roleEditor = require("../src/lib/staff/permission-modules") as typeof import("../src/lib/staff/permission-modules");
const entitlements = require("../src/lib/entitlements") as typeof import("../src/lib/entitlements");
/* eslint-enable @typescript-eslint/no-require-imports */

const utc = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ─── Without a database ─────────────────────────────────────────────────────────────────────────

function pureRules() {
  section("The rules");
  const p = rules.DEFAULT_PROGRAM;
  ok("₹2,000 before tax earns 100 points at 5 a ₹100", rules.pointsFor(2000, p) === 100);
  ok("whole points, rounded down: ₹199.99 earns 9", rules.pointsFor(199.99, p) === 9);
  ok("nothing for nothing, nor for a credit", rules.pointsFor(0, p) === 0 && rules.pointsFor(-500, p) === 0);
  ok("100 points are worth ₹25 at 25 paise", rules.pointsWorth(100, p) === 25);
  ok("too few points to redeem is refused", rules.redeemRefusal(50, 1000, 500, p) !== null);
  ok("more than they have is refused", rules.redeemRefusal(600, 10000, 500, p) !== null);
  ok("more than half a bill is refused", rules.redeemRefusal(2400, 1000, 5000, p) !== null, rules.redeemablePoints(1000, 5000, p));
  ok("…and up to half is fine: 2,000 points (₹500) off ₹1,000", rules.redeemRefusal(2000, 1000, 5000, p) === null && rules.redeemablePoints(1000, 5000, p) === 2000);

  const at = new Date("2026-12-05T10:00:00Z");
  const lots: import("../src/lib/loyalty/rules").Lot[] = [
    { id: "never", remaining: 50, expiresAt: null, createdAt: new Date("2026-01-01") },
    { id: "later", remaining: 30, expiresAt: new Date("2027-06-01"), createdAt: new Date("2026-06-01") },
    { id: "soon", remaining: 20, expiresAt: new Date("2027-01-01"), createdAt: new Date("2026-02-01") },
  ];
  ok("points expiring soonest are spent first, those that never expire last", same(rules.takeFromLots(lots, 60), [{ id: "soon", points: 20 }, { id: "later", points: 30 }, { id: "never", points: 10 }]), rules.takeFromLots(lots, 60));
  ok("…and more than there are is refused", rules.takeFromLots(lots, 101) === null);

  const coupon: import("../src/lib/loyalty/rules").OfferRules = {
    kind: "COUPON", name: "Welcome", discountKind: "PERCENT", discountValue: 10, maxDiscount: 50, minBill: 500, pointsCost: null,
    validFrom: utc("2026-12-01"), validUntil: new Date(utc("2026-12-31").getTime() + DAY - 1), usageLimit: 2, perCustomerLimit: 1, active: true,
  };
  ok("an offer within its dates and limits applies", rules.offerRefusal(coupon, at, { all: 0, byCustomer: 0 }, 1000, 0) === null);
  ok("not before it starts", rules.offerRefusal(coupon, utc("2026-11-30"), { all: 0, byCustomer: 0 }, 1000, 0) !== null);
  ok("through the whole of its last day, and not after", rules.offerRefusal(coupon, new Date("2026-12-31T23:00:00Z"), { all: 0, byCustomer: 0 }, 1000, 0) === null && rules.offerRefusal(coupon, utc("2027-01-01"), { all: 0, byCustomer: 0 }, 1000, 0) !== null);
  ok("not once used all its times", rules.offerRefusal(coupon, at, { all: 2, byCustomer: 0 }, 1000, 0) !== null);
  ok("not twice by one customer", /already used/.test(rules.offerRefusal(coupon, at, { all: 1, byCustomer: 1 }, 1000, 0) ?? ""));
  ok("not on a bill below its minimum", rules.offerRefusal(coupon, at, { all: 0, byCustomer: 0 }, 499, 0) !== null);
  ok("not when switched off", rules.offerRefusal({ ...coupon, active: false }, at, { all: 0, byCustomer: 0 }, 1000, 0) !== null);
  const reward = { ...coupon, kind: "REWARD" as const, pointsCost: 80, minBill: null, usageLimit: null, perCustomerLimit: null };
  ok("a reward needs the points", rules.offerRefusal(reward, at, { all: 0, byCustomer: 0 }, 100, 79) !== null && rules.offerRefusal(reward, at, { all: 0, byCustomer: 0 }, 100, 80) === null);
  ok("an offer described: 10% off (up to ₹50)", /10% off \(up to ₹50\)/.test(rules.describeOffer(coupon)), rules.describeOffer(coupon));

  ok("a code typed any way is the same code", rules.normaliseCode(" welcome10 ") === "WELCOME10");
  const code = rules.newCode("bday");
  ok("a new code is readable and valid", /^BDAY-[A-HJ-NP-Z2-9]{6}$/.test(code) && rules.CODE_PATTERN.test(code), code);
  ok("a code too short, or with spaces, isn't one", !rules.CODE_PATTERN.test("AB") && !rules.CODE_PATTERN.test("A B C"));

  ok("a birthday three days off is 3 days away", rules.daysUntilNext(utc("1990-12-08"), utc("2026-12-05")) === 3);
  ok("today is 0", rules.daysUntilNext(utc("1990-12-05"), utc("2026-12-05")) === 0);
  ok("yesterday's is next year's", rules.daysUntilNext(utc("1990-12-04"), utc("2026-12-05")) === 364);
  ok("a 29 February birthday is 28 February in other years", rules.daysUntilNext(utc("1992-02-29"), utc("2027-02-27")) === 1);
  ok("…and the 29th in a leap year", rules.daysUntilNext(utc("1992-02-29"), utc("2028-02-27")) === 2);
  ok("a birthday early in January, seen in late December, is next year's", rules.occasionYear(utc("1990-01-02"), utc("2026-12-30")) === 2027);
}

function pureTotals() {
  section("The totals: nothing changes without an offer");
  const lines: import("../src/lib/gst-engine").LineInput[] = [
    { quantity: 2, unitPrice: 349.5, discountMode: "PERCENT", discountValue: 10, taxRatePercent: 5 },
    { quantity: 1, unitPrice: 1180, discountMode: "AMOUNT", discountValue: 80, taxRatePercent: 18 },
    { quantity: 3, unitPrice: 99.99, taxRatePercent: 12 },
  ];
  const extras = { shippingCharge: 60, shippingTaxRatePercent: 18, roundOff: true, adjustment: -0.4 };
  for (const supply of ["INTRA_STATE", "INTER_STATE"] as const) {
    const before = engine.computeDocument(lines, supply, extras);
    ok(`${supply}: no offers and empty offers give the very same result`, same(before, engine.computeDocument(lines, supply, { ...extras, offers: [] })) && same(before, engine.computeDocument(lines, supply, { ...extras, offers: undefined })));
    ok(`${supply}: …with nothing added to it`, !("offerDiscount" in before) && !("offerAmounts" in before));
  }

  section("The totals: an offer, spread before tax");
  const three: import("../src/lib/gst-engine").LineInput[] = [
    { quantity: 1, unitPrice: 333.33, taxRatePercent: 5 },
    { quantity: 1, unitPrice: 333.33, taxRatePercent: 5 },
    { quantity: 1, unitPrice: 333.34, taxRatePercent: 5 },
  ];
  const plain = engine.computeDocument(three, "INTRA_STATE");
  const off = engine.computeDocument(three, "INTRA_STATE", { offers: [{ mode: "AMOUNT", value: 100 }] });
  const lineOk = (l: import("../src/lib/gst-engine").ComputedLine) => Math.round((l.gross - l.discountAmount) * 100) === Math.round(l.taxableValue * 100);
  ok("₹100 off ₹1,000: the taxable value is ₹900", off.taxableValue === 900 && off.offerDiscount === 100 && same(off.offerAmounts, [100]), off);
  ok("…every line still gross − discount = taxable", off.lines.every(lineOk));
  ok("…the lines' discounts add up to it, to the paisa", Math.round(off.lines.reduce((s, l) => s + l.discountAmount, 0) * 100) === 10000 && off.discountTotal === 100);
  ok("…the gross unchanged", off.subtotal === plain.subtotal && off.lines.every((l, i) => l.gross === plain.lines[i]!.gross));
  ok("…and the tax on what's left: 5% of ₹900", Math.round((off.cgstAmount + off.sgstAmount) * 100) === 4500, { cgst: off.cgstAmount, sgst: off.sgstAmount });
  const paise = engine.computeDocument([{ quantity: 1, unitPrice: 100 }, { quantity: 1, unitPrice: 100 }, { quantity: 1, unitPrice: 100 }], "INTRA_STATE", { offers: [{ mode: "AMOUNT", value: 1 }] });
  ok("₹1 over three equal lines: 34, 33 and 33 paise", same(paise.lines.map((l) => l.discountAmount).sort(), [0.33, 0.33, 0.34]), paise.lines.map((l) => l.discountAmount));
  const capped = engine.computeDocument(three, "INTRA_STATE", { offers: [{ mode: "PERCENT", value: 10, max: 50 }] });
  ok("10% up to ₹50 off ₹1,000 takes ₹50", capped.offerDiscount === 50);
  const short = engine.computeDocument(three, "INTRA_STATE", { offers: [{ mode: "AMOUNT", value: 100, minBase: 1500 }] });
  ok("a minimum bill not reached takes nothing", short.offerDiscount === 0 && short.taxableValue === plain.taxableValue && same(short.lines, plain.lines));
  const whole = engine.computeDocument(three, "INTRA_STATE", { shippingCharge: 100, shippingTaxRatePercent: 18, offers: [{ mode: "AMOUNT", value: 5000 }] });
  ok("never more than the lines: ₹5,000 off ₹1,000 takes ₹1,000", whole.offerDiscount === 1000 && whole.lines.every((l) => l.taxableValue === 0), whole.offerDiscount);
  ok("…and freight is never discounted", whole.taxableValue === 100, whole.taxableValue);
  const two = engine.computeDocument(three, "INTRA_STATE", { offers: [{ mode: "PERCENT", value: 10 }, { mode: "AMOUNT", value: 25 }] });
  ok("a coupon then points: 10% of ₹1,000, then ₹25", same(two.offerAmounts, [100, 25]) && two.offerDiscount === 125);
  const big = Array.from({ length: 7 }, (_, i) => ({ quantity: 997, unitPrice: 99_999.97 - i, taxRatePercent: 18 }));
  const bigOff = engine.computeDocument(big, "INTER_STATE", { offers: [{ mode: "AMOUNT", value: 123_456.78 }] });
  ok("a large bill is exact: ₹1,23,456.78 off ₹69.8 crore, to the paisa", Math.round(bigOff.lines.reduce((s, l) => s + l.discountAmount, 0) * 100) === 12345678 && bigOff.lines.every(lineOk));
  ok("a line's own discount is kept and the offer added to it", (() => {
    const own = engine.computeDocument([{ quantity: 1, unitPrice: 1000, discountMode: "PERCENT", discountValue: 10, taxRatePercent: 5 }], "INTRA_STATE", { offers: [{ mode: "AMOUNT", value: 90 }] });
    return own.lines[0]!.discountAmount === 190 && own.lines[0]!.taxableValue === 810;
  })());
}

function pureRegistry() {
  section("The registry");
  const def = modules.getModuleDefinition("loyalty");
  ok("a module of its own, needing sales invoices", !!def && same(def.requires, ["sales_documents"]), def?.requires);
  ok("paid: sold separately, and waiting to be installed", def?.soldSeparately === true && def?.offUntilInstalled === true);
  const addOn = products.ADD_ONS.find((a) => a.key === "loyalty");
  ok("an add-on sells it", !!addOn && same(addOn.modules, ["loyalty"]), addOn);
  ok("no longer on the way", !catalogue.SOON_MODULES.some((m) => (m.key as string) === "loyalty") && catalogue.soonModule("loyalty") === null);
  ok(
    "in the consumer industries: cafés, salons, shops and garages",
    ["food_hospitality", "beauty_wellness", "retail", "auto_services"].every((k) => catalogue.marketplaceIndustry(k)?.modules.includes("loyalty") && !(catalogue.marketplaceIndustry(k)?.soon as readonly string[] | undefined)?.includes("loyalty")),
    catalogue.industriesOfModule("loyalty"),
  );
  const triggers = TRIGGERS.filter((t) => t.type.startsWith("loyalty."));
  ok("its birthday and anniversary triggers are tagged with it", triggers.length === 2 && triggers.every((t) => t.module === "loyalty"), triggers.map((t) => t.type));
  ok("not in Deskzo One: every module leaves it out", !entitlements.moduleEntitled({ v: 1, all: true, modules: [], seats: null, copilotTokens: null, customDomains: null, plans: [] } as never, "IN", "loyalty"));
  ok("…a plan naming it has it", entitlements.moduleEntitled({ v: 1, all: false, modules: [...entitlements.withDependencies(["loyalty"])], seats: null, copilotTokens: null, customDomains: null, plans: [] } as never, "IN", "loyalty"));

  section("The role editor");
  const off = { key: "loyalty", label: "Loyalty & offers", entitled: true, switchedOn: false, offUntilInstalled: true };
  const marketingOff = { key: "marketing", label: "Marketing", entitled: true, switchedOn: false };
  const states = { loyalty: off, marketing: marketingOff };
  ok("its permissions are its own", same(roleEditor.permissionModules("loyalty.redeem"), ["loyalty"]));
  ok("…its menu section too", same(roleEditor.permissionModulesOf("section.loyalty", states), ["loyalty"]) && same(roleEditor.permissionModulesOf("section.salesDocuments", { sales_documents: { ...marketingOff, key: "sales_documents" } }), ["sales_documents"]));
  ok("not installed: left out of the role editor", roleEditor.hiddenUntilInstalled(["loyalty"], states));
  ok("installed: shown", !roleEditor.hiddenUntilInstalled(["loyalty"], { ...states, loyalty: { ...off, switchedOn: true } }));
  ok("a module from before, switched off, is still shown with its note", !roleEditor.hiddenUntilInstalled(["marketing"], states) && roleEditor.moduleNote(["marketing"], states) !== null);
  ok("a core permission is never left out", !roleEditor.hiddenUntilInstalled([], states));
}

// ─── A scratch workspace ────────────────────────────────────────────────────────────────────────

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

const tenantOf = (dbUrl: string, planModules: string[] | "all", slug: string) =>
  ({
    id: randomUUID(),
    slug,
    name: slug,
    status: "ACTIVE" as const,
    dbUrl,
    primaryHost: `${slug}.localhost`,
    hosts: [`${slug}.localhost`],
    source: "env" as const,
    isDefault: false,
    keyBundleCipher: null,
    country: "IN",
    timezone: "Asia/Kolkata",
    entitlements: { v: 1 as const, all: planModules === "all", modules: planModules === "all" ? [] : planModules, seats: null, copilotTokens: null, customDomains: null, plans: [] },
    holdReason: null,
  }) as unknown as Tenant;

async function refused(work: () => Promise<{ ok: boolean } | unknown>): Promise<boolean> {
  try {
    const r = (await work()) as { ok?: boolean } | null;
    return !!r && r.ok === false;
  } catch {
    return true;
  }
}

async function run(url: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const marketplace = require("../src/actions/marketplace") as typeof import("../src/actions/marketplace");
  const { getModuleStates } = require("../src/actions/module") as typeof import("../src/actions/module");
  const { accessContextFor } = require("../src/lib/modules-access") as typeof import("../src/lib/modules-access");
  const { builderCatalog } = require("../src/lib/automate/catalog") as typeof import("../src/lib/automate/catalog");
  const receivable = require("../src/actions/receivable") as typeof import("../src/actions/receivable");
  const settle = require("../src/lib/receivables/sync") as typeof import("../src/lib/receivables/sync");
  const actions = require("../src/actions/loyalty") as typeof import("../src/actions/loyalty");
  const bills = require("../src/actions/loyalty-bill") as typeof import("../src/actions/loyalty-bill");
  const ledger = require("../src/lib/loyalty/ledger") as typeof import("../src/lib/loyalty/ledger");
  const billLib = require("../src/lib/loyalty/bill") as typeof import("../src/lib/loyalty/bill");
  const dates = require("../src/lib/loyalty/dates") as typeof import("../src/lib/loyalty/dates");
  const { workspaceClock } = require("../src/lib/time/workspace") as typeof import("../src/lib/time/workspace");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const ONE = tenantOf(url, "all", "zzloyone");
  const CAFE = tenantOf(url, [...entitlements.withDependencies(["loyalty", "receivables", "automate"].filter((k) => modules.getModuleDefinition(k)))], "zzloycafe");

  const person = (key: string, extra: { isSuperAdmin?: boolean; role?: string } = {}) =>
    db.user.create({
      data: { name: `${TAG} ${key}`, email: `${key.toLowerCase()}${MAIL}`, passwordHash: "x".repeat(60), role: extra.role ?? "SALES", isSuperAdmin: extra.isSuperAdmin ?? false },
      select: { id: true, name: true, email: true, role: true },
    });
  let phone = 9810000000;
  /** A walk-in: a company billed as a consumer, with the one person (src/lib/walk-ins, Phase 0 A). */
  const walkIn = (name: string, ownerId: string) =>
    db.company.create({
      data: {
        name: `${TAG} ${name}`,
        normalizedName: `${TAG} ${name}`.toLowerCase(),
        relationshipType: "CLIENT",
        createdById: ownerId,
        ownerUserId: ownerId,
        locations: { create: { label: "Home", gstTreatment: "CONSUMER", isPrimary: true, isBilling: true, state: "Maharashtra" } },
        contacts: { create: { name, phone: String((phone += 1)), isPrimary: true } },
      },
      select: { id: true, name: true },
    });
  const b2b = (name: string, ownerId: string) =>
    db.company.create({
      data: {
        name: `${TAG} ${name}`,
        normalizedName: `${TAG} ${name}`.toLowerCase(),
        relationshipType: "CLIENT",
        createdById: ownerId,
        ownerUserId: ownerId,
        locations: { create: { label: "Office", gstTreatment: "REGISTERED_REGULAR", gstNumber: "27AABCU9603R1ZX", isPrimary: true, isBilling: true, state: "Maharashtra" } },
      },
      select: { id: true, name: true },
    });

  let seq = 0;
  /** A sales invoice as the documents module saves one: its lines worked out by the engine, 5% GST within the state. */
  const bill = async (companyId: string, byId: string, prices: number[], status: "DRAFT" | "ISSUED" = "DRAFT") => {
    seq += 1;
    const inputs = prices.map((unitPrice) => ({ quantity: 1, unitPrice, discountMode: "PERCENT" as const, discountValue: 0, taxRatePercent: 5 }));
    const t = engine.computeDocument(inputs, "INTRA_STATE", { roundOff: true });
    const d = (n: number) => n.toFixed(2);
    return db.tradeDocument.create({
      data: {
        docNumber: `${TAG}-${seq}`,
        docType: "INVOICE",
        direction: "SALES",
        status,
        companyId,
        createdById: byId,
        salespersonId: byId,
        issueDate: new Date(),
        dueDate: new Date(),
        currency: "INR",
        exchangeRate: 1,
        subtotal: d(t.subtotal),
        discountTotal: d(t.discountTotal),
        taxableValue: d(t.taxableValue),
        cgstAmount: d(t.cgstAmount),
        sgstAmount: d(t.sgstAmount),
        igstAmount: d(t.igstAmount),
        roundOff: d(t.roundOff),
        total: d(t.total),
        lines: {
          create: inputs.map((l, i) => ({
            sortOrder: i,
            name: `${TAG} item ${i + 1}`,
            quantity: l.quantity,
            unitPrice: d(l.unitPrice),
            discountMode: "PERCENT" as const,
            discountValue: 0,
            taxRatePercent: l.taxRatePercent,
            discountAmount: d(t.lines[i]!.discountAmount),
            taxableValue: d(t.lines[i]!.taxableValue),
            cgstAmount: d(t.lines[i]!.cgstAmount),
            sgstAmount: d(t.lines[i]!.sgstAmount),
            igstAmount: d(t.lines[i]!.igstAmount),
            lineTotal: d(t.lines[i]!.lineTotal),
          })),
        },
      },
      select: { id: true, docNumber: true },
    });
  };
  const snapshot = async (id: string) => {
    const doc = await db.tradeDocument.findUniqueOrThrow({
      where: { id },
      select: {
        subtotal: true, discountTotal: true, taxableValue: true, cgstAmount: true, sgstAmount: true, igstAmount: true, roundOff: true, total: true, status: true,
        lines: { orderBy: { sortOrder: "asc" }, select: { unitPrice: true, quantity: true, discountAmount: true, taxableValue: true, cgstAmount: true, sgstAmount: true, lineTotal: true } },
      },
    });
    return JSON.parse(JSON.stringify(doc)) as { [k: string]: unknown; total: string; taxableValue: string; discountTotal: string; cgstAmount: string; sgstAmount: string; roundOff: string; lines: { unitPrice: string; quantity: string; discountAmount: string; taxableValue: string; cgstAmount: string; sgstAmount: string; lineTotal: string }[] };
  };
  const consistent = (s: Awaited<ReturnType<typeof snapshot>>) => {
    const n = (v: string) => Math.round(Number(v) * 100);
    const linesOk = s.lines.every((l) => n(l.unitPrice) * Number(l.quantity) - n(l.discountAmount) === n(l.taxableValue));
    const taxable = s.lines.reduce((t, l) => t + n(l.taxableValue), 0) === n(s.taxableValue);
    const total = n(s.taxableValue) + n(s.cgstAmount) + n(s.sgstAmount) + n(s.roundOff) === n(s.total);
    return linesOk && taxable && total;
  };
  /** The payment recorded in Receivables by the owner — a cashier doesn't record payments — whoever is at the counter. */
  const pay = async (documentId: string) => {
    const doc = await db.tradeDocument.findUniqueOrThrow({ where: { id: documentId }, select: { total: true } });
    const clock = await workspaceClock();
    const counter = browserUser;
    browserUser = owner;
    try {
      return await receivable.recordInvoicePayment({ invoiceId: documentId, amount: Number(doc.total), paidOn: clock.calendarDate(new Date()).toISOString().slice(0, 10), method: "BANK_TRANSFER" });
    } finally {
      browserUser = counter;
    }
  };
  const issue = (documentId: string) => db.tradeDocument.update({ where: { id: documentId }, data: { status: "ISSUED" } });
  const balance = async (companyId: string) => (await db.loyaltyMember.findUnique({ where: { companyId }, select: { pointsBalance: true } }))?.pointsBalance ?? 0;

  const { owner, cashier, hr, stranger } = await runAsTenant(CAFE, async () => {
    section("Fixture");
    const owner = await person("Owner", { isSuperAdmin: true, role: "ADMIN" });
    const cashier = await person("Cashier", { role: "SALES" });
    const hr = await person("Hr", { role: "HR" });
    const stranger = await walkIn("Stranger", owner.id);
    ok("an owner, a cashier and an HR person", !!owner.id && !!cashier.id && !!hr.id);
    return { owner, cashier, hr, stranger };
  });

  // ── Deskzo One, without the add-on ──
  const nothingOnOne = async (when: string) => {
    await runAsTenant(ONE, async () => {
      browserUser = owner;
      const view = await marketplace.getMarketplace();
      const card = view.modules.find((m) => m.key === "loyalty");
      ok(`${when}: the Marketplace says it isn't in the plan, and it's paid`, card?.state === "not-in-plan" && card.price === "paid", card);
      const menu = await accessContextFor(owner.id);
      ok(`${when}: not in the menu`, !menu.openModules.includes("loyalty"));
      const catalog = await builderCatalog(owner.id);
      const trig = catalog.triggers.find((t) => t.type === "loyalty.birthday");
      ok(`${when}: Automate doesn't offer its triggers`, !trig || trig.offered === false, trig);
      const states = Object.fromEntries((await getModuleStates()).map((m) => [m.key, { key: m.key, label: m.label, entitled: m.entitled, switchedOn: m.switchedOn, offUntilInstalled: m.offUntilInstalled === true }]));
      ok(`${when}: the role editor leaves its permissions out`, ["loyalty.view", "loyalty.redeem", "loyalty.manage", "section.loyalty"].every((k) => roleEditor.hiddenUntilInstalled(roleEditor.permissionModulesOf(k, states), states)) || !states.loyalty?.entitled);
      ok(`${when}: its pages' actions are refused`, (await refused(() => actions.loyaltyOverview())) && (await refused(() => actions.listLoyaltyOffers())));
      const inv = await bill(stranger.id, owner.id, [1000], "ISSUED");
      const before = await db.loyaltyEntry.count();
      const paid = await pay(inv.id);
      ok(`${when}: a paid bill is paid as ever`, paid.ok && (await db.tradeDocument.findUnique({ where: { id: inv.id }, select: { status: true } }))?.status === "PAID", paid);
      ok(`${when}: …and earns nothing`, (await db.loyaltyEntry.count()) === before && (await db.loyaltyMember.count({ where: { companyId: stranger.id } })) === 0);
      ok(`${when}: no birthday events`, (await dates.loyaltyOccasionRows((await workspaceClock()).calendarDate(new Date()), new Set(dates.LOYALTY_DATE_TRIGGERS), "zz")).length === 0);
    });
  };

  section("Deskzo One without the add-on");
  await nothingOnOne("Deskzo One");
  await runAsTenant(ONE, async () => {
    browserUser = owner;
    const tried = await marketplace.installModule("loyalty");
    ok("it can't be installed", !tried.ok && /isn't in this workspace's plan/.test(tried.error), tried);
    ok("…and nothing was switched", (await db.systemModule.findUnique({ where: { key: "loyalty" } })) === null);
  });

  // ── The café ──
  const cafe = <T,>(who: { id: string; name: string; email: string; role: string }, work: () => Promise<T>) =>
    runAsTenant(CAFE, async () => {
      browserUser = who;
      return work();
    });

  section("A café whose plan has it");
  await cafe(owner, async () => {
    const card = (await marketplace.getMarketplace()).modules.find((m) => m.key === "loyalty");
    ok("the Marketplace offers it", card?.state === "available", card);
    const states = Object.fromEntries((await getModuleStates()).map((m) => [m.key, { key: m.key, label: m.label, entitled: m.entitled, switchedOn: m.switchedOn, offUntilInstalled: m.offUntilInstalled === true }]));
    ok("before it's installed, the role editor leaves it out", roleEditor.hiddenUntilInstalled(["loyalty"], states));
    const installed = await marketplace.installModule("loyalty");
    ok("installed", installed.ok, installed);
    ok("…in the menu now", (await accessContextFor(owner.id)).openModules.includes("loyalty"));
    ok("…and Automate offers its birthday trigger", (await builderCatalog(owner.id)).triggers.find((t) => t.type === "loyalty.birthday")?.offered === undefined);
    const after = Object.fromEntries((await getModuleStates()).map((m) => [m.key, { key: m.key, label: m.label, entitled: m.entitled, switchedOn: m.switchedOn, offUntilInstalled: m.offUntilInstalled === true }]));
    ok("…and the role editor shows its permissions", !roleEditor.hiddenUntilInstalled(["loyalty"], after));
  });

  section("Deskzo One, with the switch on in the database");
  await nothingOnOne("Deskzo One after");

  // The cashier's own customers, as a counter's are; the B2B account is the owner's.
  const people = await cafe(owner, async () => ({ asha: await walkIn("Asha", cashier.id), ben: await walkIn("Ben", cashier.id), chen: await walkIn("Chen", cashier.id), dev: await walkIn("Dev", cashier.id), acme: await b2b("Acme Traders", owner.id) }));
  const { asha, ben, chen, dev, acme } = people;

  section("Points on a paid bill");
  await cafe(owner, async () => {
    const program = await actions.loyaltyProgramSettings();
    ok("the programme's settings start at the defaults", program.ok && same(program.data.rules, rules.DEFAULT_PROGRAM), program.ok ? program.data.rules : program);
    const first = await bill(asha.id, cashier.id, [1200, 800], "ISSUED");
    const paid = await pay(first.id);
    ok("Asha's ₹2,000 bill paid", paid.ok, paid);
    ok("…earns her 100 points", (await balance(asha.id)) === 100);
    await settle.syncInvoiceStatus(first.id);
    await settle.syncInvoiceStatus(first.id);
    ok("…once, however often the payment is synced", (await balance(asha.id)) === 100 && (await db.loyaltyEntry.count({ where: { documentId: first.id, kind: "EARN" } })) === 1);
    const entry = await db.loyaltyEntry.findFirst({ where: { documentId: first.id, kind: "EARN" } });
    ok("…expiring a year on", !!entry?.expiresAt && Math.abs(entry.expiresAt.getTime() - Date.now() - 365 * DAY) < 2 * DAY);
    ok("…recorded with the bill's number", /ZZLOY-/.test(entry?.note ?? ""), entry?.note);

    section("A payment taken away");
    const second = await bill(ben.id, cashier.id, [400], "ISSUED");
    await pay(second.id);
    ok("Ben's ₹400 bill earns 20", (await balance(ben.id)) === 20);
    await db.paymentAllocation.deleteMany({ where: { documentId: second.id } });
    await settle.syncInvoiceStatus(second.id);
    ok("its payment taken off: the bill isn't paid, and the 20 points go", (await db.tradeDocument.findUnique({ where: { id: second.id }, select: { status: true } }))?.status !== "PAID" && (await balance(ben.id)) === 0);
    await pay(second.id);
    ok("paid again: earned again", (await balance(ben.id)) === 20);
  });

  section("Redeeming on the next bill");
  const next = await cafe(owner, () => bill(asha.id, cashier.id, [333.33, 333.33, 333.34]));
  const untouched = await cafe(owner, () => snapshot(next.id));
  await cafe(hr, async () => {
    ok("somebody without the permission can't redeem", await refused(() => bills.redeemPointsOnBill({ documentId: next.id, points: 100 })));
  });
  await cafe(cashier, async () => {
    const view = await bills.billLoyaltyView(next.id);
    ok("the bill's panel shows her 100 points, worth ₹25", view.ok && view.data?.customer.balance === 100 && view.data.redeemable >= 100, view.ok ? view.data : view);
    ok("too many points are refused", await refused(() => bills.redeemPointsOnBill({ documentId: next.id, points: 101 })));
    const r = await bills.redeemPointsOnBill({ documentId: next.id, points: 100 });
    ok("the cashier redeems 100 points", r.ok, r);
    const s = await snapshot(next.id);
    ok("…₹25 off before tax: taxable ₹975", s.taxableValue === "975" && s.discountTotal === "25", { taxable: s.taxableValue, discount: s.discountTotal });
    ok("…the bill worked out again, every line consistent", consistent(s), s);
    ok("…her balance spent", (await balance(asha.id)) === 0);
    const app = await db.loyaltyApplication.findFirst({ where: { documentId: next.id, releasedAt: null } });
    ok("…and the bill knows what's on it", app?.kind === "POINTS" && app.points === 100 && Number(app.amount) === 25, app);
    const back = await bills.removeFromBill({ documentId: next.id, applicationId: app!.id });
    ok("taken off again", back.ok, back);
    ok("…the bill exactly as it was", same(await snapshot(next.id), untouched));
    ok("…and her points back", (await balance(asha.id)) === 100);
  });

  section("Coupons, with their limits");
  const coupon = await cafe(owner, async () => {
    const made = await actions.saveLoyaltyOffer({ kind: "COUPON", name: "Welcome ten", code: "welcome10", discountKind: "PERCENT", discountValue: 10, maxDiscount: 50, minBill: 500, usageLimit: 2, perCustomerLimit: 1 });
    ok("a coupon: 10% up to ₹50, on ₹500 or more, twice in all, once each", made.ok, made);
    const clash = await actions.saveLoyaltyOffer({ kind: "COUPON", name: "Another", code: "WELCOME10", discountKind: "AMOUNT", discountValue: 10 });
    ok("…a second offer with the same code is refused", !clash.ok);
    const yesterday = new Date(Date.now() - 2 * DAY).toISOString().slice(0, 10);
    const old = await actions.saveLoyaltyOffer({ kind: "COUPON", name: "Diwali", code: "DIWALI", discountKind: "AMOUNT", discountValue: 100, validUntil: yesterday });
    ok("…and an old one that ended", old.ok);
    return made.ok ? made.data.id : "";
  });
  await cafe(cashier, async () => {
    ok("the cashier may not make offers", await refused(() => actions.saveLoyaltyOffer({ kind: "COUPON", name: "Mine", code: "MINE10", discountKind: "PERCENT", discountValue: 10 })));
    const a = await bills.applyCodeOnBill({ documentId: next.id, code: " welcome10 " });
    ok("Asha's bill takes WELCOME10, however it's typed", a.ok, a);
    const s = await snapshot(next.id);
    ok("…₹50 off (10% capped)", s.discountTotal === "50" && consistent(s), s.discountTotal);
    ok("one code to a bill", await refused(() => bills.applyCodeOnBill({ documentId: next.id, code: "DIWALI" })));
    const both = await bills.redeemPointsOnBill({ documentId: next.id, points: 100 });
    ok("points on the same bill, after the coupon: ₹75 off in all", both.ok && (await snapshot(next.id)).discountTotal === "75" && consistent(await snapshot(next.id)), both);

    const again = await bill(asha.id, cashier.id, [900]);
    ok("Asha can't use it twice", await refused(() => bills.applyCodeOnBill({ documentId: again.id, code: "WELCOME10" })));
    const small = await bill(ben.id, cashier.id, [450]);
    ok("not on a bill under ₹500", await refused(() => bills.applyCodeOnBill({ documentId: small.id, code: "WELCOME10" })));
    const bens = await bill(ben.id, cashier.id, [600]);
    ok("Ben can: its second use", (await bills.applyCodeOnBill({ documentId: bens.id, code: "WELCOME10" })).ok);
    const chens = await bill(chen.id, cashier.id, [700]);
    ok("Chen can't: used both its times", await refused(() => bills.applyCodeOnBill({ documentId: chens.id, code: "WELCOME10" })));
    const bensApp = await db.loyaltyApplication.findFirst({ where: { documentId: bens.id, releasedAt: null } });
    await bills.removeFromBill({ documentId: bens.id, applicationId: bensApp!.id });
    ok("taken off Ben's bill, its use is free again: Chen can", (await bills.applyCodeOnBill({ documentId: chens.id, code: "WELCOME10" })).ok);
    ok("an offer that ended is refused", await refused(() => bills.applyCodeOnBill({ documentId: again.id, code: "DIWALI" })));
    ok("an unknown code is refused", await refused(() => bills.applyCodeOnBill({ documentId: again.id, code: "NOPE-123" })));

    await issue(next.id);
    ok("an issued bill takes nothing more", await refused(() => bills.redeemPointsOnBill({ documentId: next.id, points: 1 })));
    const paid = await pay(next.id);
    const s2 = await snapshot(next.id);
    // 1000 − 75 = 925 before tax: 46 points.
    ok("paid, it earns on what's left before tax: 46 points", paid.ok && (await balance(asha.id)) === 46, { paid, balance: await balance(asha.id), taxable: s2.taxableValue });
  });
  ok("(the coupon was made)", !!coupon);

  section("A reward bought with points");
  await cafe(owner, async () => {
    const made = await actions.saveLoyaltyOffer({ kind: "REWARD", name: "Free coffee", discountKind: "AMOUNT", discountValue: 120, pointsCost: 40 });
    ok("a free coffee for 40 points", made.ok, made);
    const r = await bill(asha.id, cashier.id, [300]);
    const given = made.ok ? await bills.applyRewardOnBill({ documentId: r.id, offerId: made.data.id }) : { ok: false };
    ok("given on Asha's bill: ₹120 off, 40 of her 46 points spent", given.ok && (await snapshot(r.id)).discountTotal === "120" && (await balance(asha.id)) === 6, given);
    const r2 = await bill(asha.id, cashier.id, [300]);
    ok("…not again with 6 points left", made.ok && (await refused(() => bills.applyRewardOnBill({ documentId: r2.id, offerId: made.data.id }))));
    await db.tradeDocument.update({ where: { id: r.id }, data: { status: "CANCELLED" } });
    await billLib.releaseStale(asha.id);
    ok("the bill cancelled: her 40 points come back", (await balance(asha.id)) === 46);
  });

  section("A birthday offer");
  await cafe(owner, async () => {
    const offer = await actions.saveLoyaltyOffer({ kind: "COUPON", name: "Birthday treat", discountKind: "AMOUNT", discountValue: 150, codeValidDays: 14 });
    ok("an offer given only as personal codes", offer.ok && !(await db.loyaltyOffer.findUnique({ where: { id: offer.data.id } }))?.code, offer);
    const program = await actions.loyaltyProgramSettings();
    const saved = program.ok && offer.ok ? await actions.saveLoyaltyProgram({ ...program.data.rules, birthdayOfferId: offer.data.id, anniversaryOfferId: null }) : { ok: false };
    ok("named for birthdays in the settings", saved.ok, saved);
    const audit = await db.auditLog.count({ where: { entityType: "LoyaltyProgram", userId: owner.id } });
    ok("…and the change recorded in the audit log", audit > 0);
  });
  await cafe(cashier, async () => {
    const today = (await workspaceClock()).calendarDate(new Date());
    const soon = new Date(today.getTime() + 3 * DAY).toISOString().slice(5, 10);
    const dated = await actions.saveMemberDates({ companyId: dev.id, birthday: `1992-${soon}`, anniversary: "" });
    ok("the cashier notes Dev's birthday, three days off", dated.ok, dated);
    const rows = await dates.loyaltyOccasionRows(today, new Set([dates.LOYALTY_BIRTHDAY]), "zz-day");
    const row = rows.find((r) => r.recordId.startsWith(dev.id));
    const payload = row?.payload as { offer?: { code?: string; validUntil?: string }; daysLeft?: number; contact?: { name?: string } } | undefined;
    ok("the Automate trigger gets an event for him, three days ahead", row?.type === dates.LOYALTY_BIRTHDAY && payload?.daysLeft === 3, row);
    ok("…with a code of his own", /^BDAY-/.test(payload?.offer?.code ?? ""), payload?.offer);
    ok("…and his name to greet him by", /Dev/.test(payload?.contact?.name ?? ""), payload?.contact);
    const twice = await dates.loyaltyOccasionRows(today, new Set([dates.LOYALTY_BIRTHDAY]), "zz-day");
    const code = payload?.offer?.code ?? "";
    ok("asked again the same year, the same code — one a year", twice.find((r) => r.recordId.startsWith(dev.id)) && (twice.find((r) => r.recordId.startsWith(dev.id))!.payload as typeof payload)?.offer?.code === code && (await db.loyaltyCode.count({ where: { member: { companyId: dev.id } } })) === 1);
    const notHis = await bill(chen.id, cashier.id, [500]);
    ok("the code is his only: refused on Chen's bill", await refused(() => bills.applyCodeOnBill({ documentId: notHis.id, code })));
    const his = await bill(dev.id, cashier.id, [500]);
    ok("on his bill, ₹150 off", (await bills.applyCodeOnBill({ documentId: his.id, code })).ok && (await snapshot(his.id)).discountTotal === "150");
    await issue(his.id);
    const his2 = await bill(dev.id, cashier.id, [500]);
    ok("…once", await refused(() => bills.applyCodeOnBill({ documentId: his2.id, code })));
  });

  section("A friend's code");
  await cafe(cashier, async () => {
    const asha0 = await balance(asha.id);
    const member = await actions.loyaltyMember(asha.id);
    const code = member.ok ? (member.data.member?.referralCode ?? "") : "";
    ok("Asha has a referral code", rules.CODE_PATTERN.test(code), member.ok ? member.data : member);
    ok("nobody can refer themselves", await refused(() => actions.saveMemberReferrer({ companyId: asha.id, code })));
    const eve = await walkIn("Eve", cashier.id);
    ok("Eve came on Asha's code", (await actions.saveMemberReferrer({ companyId: eve.id, code: code.toLowerCase() })).ok);
    const first = await bill(eve.id, cashier.id, [200], "ISSUED");
    await pay(first.id);
    ok("Eve's first bill paid: Asha earns the referral's 100 points", (await balance(asha.id)) === asha0 + 100, { before: asha0, after: await balance(asha.id) });
    ok("…and Eve her own 10", (await balance(eve.id)) === 10);
    const secondBill = await bill(eve.id, cashier.id, [200], "ISSUED");
    await pay(secondBill.id);
    ok("Eve's second bill: nothing more for Asha", (await balance(asha.id)) === asha0 + 100);
    ok("a referrer can't be changed once their first bill is paid", await refused(() => actions.saveMemberReferrer({ companyId: eve.id, code: "" })));
  });

  section("Points by hand, and expiring");
  await cafe(cashier, async () => {
    ok("the cashier can't give points by hand", await refused(() => actions.adjustMemberPoints({ companyId: ben.id, points: 30, note: "Sorry for the wait" })));
  });
  await cafe(owner, async () => {
    const before = await balance(ben.id);
    const given = await actions.adjustMemberPoints({ companyId: ben.id, points: 30, note: "Sorry for the wait" });
    ok("the owner gives Ben 30", given.ok && (await balance(ben.id)) === before + 30, given);
    ok("taking more than he has is refused", await refused(() => actions.adjustMemberPoints({ companyId: ben.id, points: -(before + 31), note: "Too many" })));
    const lot = await db.loyaltyEntry.findFirstOrThrow({ where: { member: { companyId: ben.id }, kind: "ADJUST" }, orderBy: { createdAt: "desc" } });
    await db.loyaltyEntry.update({ where: { id: lot.id }, data: { expiresAt: new Date(Date.now() - DAY) } });
    const expired = await ledger.expireDue(new Date());
    ok("past their day, his 30 expire", expired >= 1 && (await balance(ben.id)) === before, { expired, balance: await balance(ben.id) });
    ok("…once", (await ledger.expireDue(new Date())) === 0);
  });

  section("A B2B bill is as it always was");
  await cafe(owner, async () => {
    const draft = await bill(acme.id, owner.id, [10000, 2500]);
    const loyalty = await billLib.offersForSave(draft.id, { companyId: acme.id, exchangeRate: 1 });
    ok("a bill with nothing on it saves with no offers", loyalty.offers === undefined && loyalty.apps.length === 0, loyalty);
    ok("the totals it is saved with are the engine's, unchanged", consistent(await snapshot(draft.id)));
    const view = await bills.billLoyaltyView(draft.id);
    ok("a company can be a member too", view.ok && view.data !== null, view);
  });

  section("The pages' data");
  await cafe(cashier, async () => {
    const overview = await actions.loyaltyOverview();
    ok("the members list, with totals", overview.ok && overview.data.members.some((m) => m.companyId === asha.id) && overview.data.totals.members >= 4, overview.ok ? overview.data.totals : overview);
    const found = await actions.findLoyaltyCustomers("Asha");
    ok("a customer found by name", found.ok && found.data.some((c) => c.companyId === asha.id));
    const offers = await actions.listLoyaltyOffers();
    ok("the offers, with their uses — and the cashier can't change them", offers.ok && !offers.data.manage && offers.data.offers.find((o) => o.code === "WELCOME10")?.uses === 2, offers.ok ? offers.data.offers.map((o) => [o.code, o.uses]) : offers);
  });
  await cafe(hr, async () => {
    ok("somebody without loyalty.view doesn't see it", await refused(() => actions.loyaltyOverview()));
  });
}

async function main() {
  pureRules();
  pureTotals();
  pureRegistry();
  const realUrl = process.env.DATABASE_URL;
  if (!realUrl) throw new Error("DATABASE_URL is not set.");
  const host = new URL(realUrl).hostname;
  const realName = new URL(realUrl).pathname.slice(1);

  section("A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so a scratch database may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  const name = `${realName}_phase0c`;
  const url = withDatabase(realUrl, name);
  const admin = directClient(withDatabase(realUrl, "postgres"), { max: 1 });
  let closeAll: (() => Promise<void>) | null = null;
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    const started = Date.now();
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url }, timeout: 10 * 60 * 1000 });
    ok("built from the migrations", true, `${Math.round((Date.now() - started) / 1000)} s`);
    process.env.DATABASE_URL = url;
    process.env.CONTROL_DATABASE_URL = "";
    /* eslint-disable-next-line @typescript-eslint/no-require-imports */
    const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
    closeAll = () => db.$disconnect();
    await run(url);
  } catch (err) {
    ok("the run finished", false, err instanceof Error ? `${err.message}\n${err.stack?.split("\n").slice(1, 6).join("\n")}` : String(err));
  } finally {
    await closeAll?.().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    const gone = await admin.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from pg_database where datname = '${name}'`);
    ok("the scratch database is dropped", Number(gone[0]?.n ?? 1) === 0);
    await admin.$disconnect();
  }
  console.log(failures === 0 ? `\nAll ${passes} loyalty checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
