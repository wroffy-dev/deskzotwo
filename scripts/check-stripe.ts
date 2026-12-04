/**
 * check:stripe — Stripe as a pay-now gateway (owner, 4 Dec 2026): src/lib/collect/stripe.ts, src/lib/collect/stripe-notice.ts
 * and the Stripe parts of src/actions/payment-collection.ts, against a fake Stripe given as the `fetcher` — no real
 * account, no real key, nothing sent to Stripe.
 *
 * The pure part: test or live from the key's prefix, the key's hint, what an admin typed read (a publishable key, the
 * signing secret in the wrong box, no signing secret), and the calls — the amount in the currency's smallest unit (paise,
 * cents, whole yen), a Payment Link for one payment, the business's key and Stripe's version, a create sent twice made
 * once; paid read from the link's completed checkouts, a bank debit still processing not paid; closing switches the link
 * off and expires a checkout still open on it; unpaid past its 30 days it lapses; a key Stripe refuses. And the catalogue: Stripe's card is live, in Payments.
 *
 * The rest builds a scratch workspace database beside the real one: only settings.manage may connect; a publishable key
 * and a key Stripe refuses aren't kept; one it accepts is, encrypted with its signing secret, test or live by its prefix;
 * the card says Connected. A link for an invoice's balance in paise, reused when asked again; an invoice in dollars in
 * cents. The notice: unsigned, wrongly signed, tampered with or stale is refused and records nothing; signed, it records
 * the payment once — however often it's sent, even three at once; another event or another link is ignored. A link closed
 * as it was paid is recorded, not lost. Switched off: no new Stripe link, and a link already sent is still recorded when
 * paid, as Razorpay's switch does. Disconnecting closes the open links at Stripe and forgets both secrets.
 *
 *   npm run check:stripe
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createElement } from "react";
import { directClient } from "../src/lib/tenancy/direct-client";
import { renderHtml } from "./lib/render-html";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

const TAG = "ZZSTRIPE";
const DAY = 86_400_000;

// ── Who the code thinks is calling ──────────────────────────────────────────────────────────────

let actor: { id: string; name: string; email: string; role: string } | null = null;

const load = Module.createRequire(__filename);
const internals = Module as unknown as {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
  _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
};
class UnauthorizedError extends Error {}
const session = {
  requireUser: async () => {
    if (!actor) throw new Error("The check called an action without saying who was calling it.");
    return actor;
  },
  currentUser: async () => actor,
  viewAsContext: async () => null,
  refuseWhileViewingAs: async () => null,
  UnauthorizedError,
};
const navigation = {
  notFound: () => {
    throw new Error("NOT_FOUND_CALLED");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT_CALLED ${to}`);
  },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => "/settings/payment-collection",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzstripe.localhost:3000" }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {}, getAll: () => [] }),
};
const byName = new Map<string, unknown>([
  ["next/cache", nextCache],
  ["next/navigation", navigation],
  ["next/headers", nextHeaders],
  ["@/lib/session", session],
]);
const byFile = new Map<string, unknown>([
  [load.resolve("next/cache"), nextCache],
  [load.resolve("next/navigation"), navigation],
  [load.resolve("next/headers"), nextHeaders],
  [load.resolve("../src/lib/session"), session],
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

const textOf = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");

/* eslint-disable @typescript-eslint/no-require-imports */
const stripe = require("../src/lib/collect/stripe") as typeof import("../src/lib/collect/stripe");
const { gatewayApi } = require("../src/lib/collect/gateway-api") as typeof import("../src/lib/collect/gateway-api");
const { GATEWAY_INTEGRATION } = require("../src/lib/collect/gateways") as typeof import("../src/lib/collect/gateways");
const { GatewayError } = require("../src/lib/billing/gateway") as typeof import("../src/lib/billing/gateway");
const { integrationOf, integrationsFor } = require("../src/lib/integrations/catalogue") as typeof import("../src/lib/integrations/catalogue");
/* eslint-enable @typescript-eslint/no-require-imports */

// Made up, the shape of Stripe's: never a real key. Each is joined at run time, so that no line here looks like a
// real Stripe key to a secret scanner (GitHub refuses a push that seems to carry one).
const madeUp = (...parts: string[]) => parts.join("_");
const TEST_KEY = madeUp("sk", "test", "51ZzFakeKeyForChecksOnly0000000000abcd");
const LIVE_KEY = madeUp("sk", "live", "51ZzFakeKeyForChecksOnly0000000000wxyz");
const HOOK_SECRET = madeUp("whsec", "ZzFakeSigningSecretForChecks000001");

// ── A fake Stripe ───────────────────────────────────────────────────────────────────────────────

type FakeSession = { id: string; status: "open" | "complete" | "expired"; payment_status: "paid" | "unpaid"; amount_total: number; currency: string; created: number; payment_intent: string; method: string };
type FakeLink = { id: string; url: string; active: boolean; currency: string; unitAmount: number; limit: string | null; metadata: Record<string, string>; sessions: FakeSession[] };
type Call = { method: string; path: string; query: URLSearchParams; body: URLSearchParams; headers: Record<string, string> };

function fakeStripe() {
  const state = {
    prices: new Map<string, { currency: string; unitAmount: number; name: string }>(),
    links: new Map<string, FakeLink>(),
    calls: [] as Call[],
    /** Every key refused, as Stripe does a wrong one. */
    refuse: false,
    /** This link is paid the moment it's switched off — the customer finishing as it closes. */
    payOnClose: null as string | null,
  };
  const replies = new Map<string, Response>();
  let seq = 0;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const linkJson = (l: FakeLink) => ({ id: l.id, object: "payment_link", url: l.url, active: l.active, currency: l.currency, metadata: l.metadata });
  const pay = (l: FakeLink, opts: { method?: string; processing?: boolean } = {}) => {
    seq += 1;
    const s: FakeSession = {
      id: `cs_test_zz${seq}`,
      status: "complete",
      payment_status: opts.processing ? "unpaid" : "paid",
      amount_total: l.unitAmount,
      currency: l.currency,
      created: Math.floor(Date.now() / 1000),
      payment_intent: `pi_zz${seq}`,
      method: opts.method ?? "card",
    };
    l.sessions.push(s);
    return s;
  };
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname !== "api.stripe.com") throw new Error(`the fake Stripe was asked for ${url.href}`);
    const method = init?.method ?? "GET";
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const body = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
    const path = url.pathname.replace(/^\/v1/, "");
    state.calls.push({ method, path, query: url.searchParams, body, headers });
    if (state.refuse || headers.authorization !== `Bearer ${TEST_KEY}` && headers.authorization !== `Bearer ${LIVE_KEY}`) {
      return json(401, { error: { type: "invalid_request_error", message: "Invalid API Key provided: sk_test_****" } });
    }
    const again = headers["idempotency-key"] ? replies.get(headers["idempotency-key"]) : undefined;
    if (again) return again.clone();
    const remember = (r: Response) => {
      if (headers["idempotency-key"]) replies.set(headers["idempotency-key"], r.clone());
      return r;
    };

    if (method === "GET" && path === "/payment_links") return json(200, { object: "list", data: [...state.links.values()].slice(-1).map(linkJson), has_more: false });
    if (method === "POST" && path === "/prices") {
      seq += 1;
      const id = `price_zz${seq}`;
      state.prices.set(id, { currency: body.get("currency") ?? "", unitAmount: Number(body.get("unit_amount")), name: body.get("product_data[name]") ?? "" });
      return remember(json(200, { id, object: "price" }));
    }
    if (method === "POST" && path === "/payment_links") {
      const price = state.prices.get(body.get("line_items[0][price]") ?? "");
      if (!price) return json(400, { error: { message: "No such price" } });
      seq += 1;
      const id = `plink_zz${seq}`;
      const metadata: Record<string, string> = {};
      for (const [k, v] of body) {
        const m = /^metadata\[(.+)\]$/.exec(k);
        if (m) metadata[m[1]!] = v;
      }
      const l: FakeLink = { id, url: `https://buy.stripe.com/test_zz${seq}`, active: true, currency: price.currency, unitAmount: price.unitAmount, limit: body.get("restrictions[completed_sessions][limit]"), metadata, sessions: [] };
      state.links.set(id, l);
      return remember(json(200, linkJson(l)));
    }
    const linkPath = /^\/payment_links\/([^/]+)$/.exec(path);
    if (linkPath) {
      const l = state.links.get(decodeURIComponent(linkPath[1]!));
      if (!l) return json(404, { error: { message: "No such payment link" } });
      if (method === "POST") {
        if (body.get("active") === "false") {
          l.active = false;
          if (state.payOnClose === l.id) {
            const open = l.sessions.find((s) => s.status === "open");
            if (open) Object.assign(open, { status: "complete", payment_status: "paid" });
            else pay(l);
          }
        }
      }
      return json(200, linkJson(l));
    }
    if (method === "GET" && path === "/checkout/sessions") {
      const l = state.links.get(url.searchParams.get("payment_link") ?? "");
      const status = url.searchParams.get("status");
      const expand = url.searchParams.getAll("expand[0]").concat(url.searchParams.getAll("expand[]"));
      const data = (l?.sessions ?? [])
        .filter((s) => !status || s.status === status)
        .map((s) => ({
          id: s.id,
          object: "checkout.session",
          status: s.status,
          payment_status: s.payment_status,
          payment_link: l!.id,
          amount_total: s.amount_total,
          currency: s.currency,
          created: s.created,
          payment_intent: expand.includes("data.payment_intent.latest_charge") ? { id: s.payment_intent, object: "payment_intent", latest_charge: { object: "charge", payment_method_details: { type: s.method } } } : s.payment_intent,
        }));
      return json(200, { object: "list", data, has_more: false });
    }
    const expire = /^\/checkout\/sessions\/([^/]+)\/expire$/.exec(path);
    if (method === "POST" && expire) {
      for (const l of state.links.values()) {
        const s = l.sessions.find((x) => x.id === decodeURIComponent(expire[1]!));
        if (s?.status === "open") {
          s.status = "expired";
          return json(200, { id: s.id, status: "expired" });
        }
      }
      return json(400, { error: { message: "Only open sessions can be expired." } });
    }
    return json(404, { error: { message: `the fake has no ${method} ${path}` } });
  }) as typeof fetch;

  return {
    state,
    fetcher,
    /** The customer pays the link, at Stripe — by card unless said; a bank debit can still be processing. */
    pay: (linkId: string, opts: { method?: string; processing?: boolean } = {}) => pay(state.links.get(linkId)!, opts),
    /** The customer is on the link's checkout page, not yet paid. */
    open: (linkId: string) => {
      const s = pay(state.links.get(linkId)!);
      Object.assign(s, { status: "open", payment_status: "unpaid" });
      return s;
    },
    posts: (path: string) => state.calls.filter((c) => c.method === "POST" && c.path === path),
  };
}

/** A notice as Stripe signs one: `t=…,v1=…`, an HMAC-SHA256 of "t.body" with the endpoint's secret. */
function signed(body: string, secret: string, at: number = Math.floor(Date.now() / 1000)) {
  return `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${body}`, "utf8").digest("hex")}`;
}

let eventSeq = 0;
const eventFor = (type: string, linkId: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ id: `evt_zz${++eventSeq}`, object: "event", type, livemode: false, created: Math.floor(Date.now() / 1000), data: { object: { id: `cs_zz${eventSeq}`, object: "checkout.session", payment_link: linkId, payment_status: "paid", ...extra } } });

// ── The pure part ───────────────────────────────────────────────────────────────────────────────

async function pure() {
  section("Keys");
  ok("test or live from the key's prefix — a restricted key too", stripe.stripeKeyMode(TEST_KEY) === "TEST" && stripe.stripeKeyMode(LIVE_KEY) === "LIVE" && stripe.stripeKeyMode(madeUp("rk", "live", "51ZzRestricted00000")) === "LIVE");
  ok("…and nothing for anything else", stripe.stripeKeyMode(madeUp("pk", "test", "51ZzPublishable000")) === null && stripe.stripeKeyMode("sk_test_") === null && stripe.stripeKeyMode("rzp_test_zz") === null && stripe.stripeKeyMode("") === null);
  ok("the key kept as its prefix and last four", stripe.stripeKeyHint(TEST_KEY) === "sk_test_…abcd" && stripe.stripeKeyHint(LIVE_KEY) === "sk_live_…wxyz");
  const typed = (secretKey: string | null, webhookSecret: string | null, saved: Parameters<typeof stripe.readStripeKeys>[0]["saved"] = null) => stripe.readStripeKeys({ secretKey, webhookSecret, saved });
  const pk = typed(madeUp("pk", "live", "51ZzPublishable000"), HOOK_SECRET);
  ok("a publishable key is refused, saying which key is wanted", !pk.ok && /publishable/.test(pk.error) && /sk_live_/.test(pk.error), pk);
  const swapped = typed(HOOK_SECRET, HOOK_SECRET);
  ok("the signing secret in the key's box is refused, saying where it goes", !swapped.ok && /signing secret/.test(swapped.error), swapped);
  ok("a key that isn't one is refused", !typed("hello", HOOK_SECRET).ok);
  const noHook = typed(TEST_KEY, null);
  ok("no signing secret on connecting is refused", !noHook.ok && /whsec_/.test(noHook.error), noHook);
  ok("a signing secret that isn't one is refused", !typed(TEST_KEY, "secret123").ok);
  const good = typed(TEST_KEY, HOOK_SECRET);
  ok("a test key and its signing secret: test, kept as its hint", good.ok && good.mode === "TEST" && good.keyId === "sk_test_…abcd", good);
  const kept = typed(null, null, { keyId: "sk_live_…wxyz", mode: "LIVE", hasWebhookSecret: true });
  ok("both left blank once connected: the saved ones stand", kept.ok && kept.mode === "LIVE" && kept.keyId === "sk_live_…wxyz", kept);
  ok("nothing typed and nothing saved: refused", !typed(null, null).ok);

  section("Stripe's calls");
  const fake = fakeStripe();
  const api = stripe.stripeGateway(fake.fetcher);
  const keys = { provider: "STRIPE" as const, mode: "TEST" as const, keyId: "sk_test_…abcd", secret: TEST_KEY };
  const request = (amount: number, currency: string, reference = `INV-${currency}-${amount}`, expiresAt = new Date(Date.now() + 30 * DAY)) => ({
    reference,
    amount,
    currency,
    purpose: "Invoice ZZ-1 from Zz Traders",
    customer: { name: "Zz Acme", email: "ap@zz-acme.in", phone: null },
    expiresAt,
    notifyUrl: null,
    notes: { invoice: "ZZ-1", deskzo_invoice: "doc_zz1" },
  });
  const made = await api.create(keys, request(1180.5, "INR"));
  const priceCall = fake.posts("/prices").at(-1)!;
  const linkCall = fake.posts("/payment_links").at(-1)!;
  ok("rupees in paise, in lower case, named for the invoice", priceCall.body.get("unit_amount") === "118050" && priceCall.body.get("currency") === "inr" && priceCall.body.get("product_data[name]") === "Invoice ZZ-1 from Zz Traders", [...priceCall.body]);
  ok(
    "a Payment Link for one of it, for one payment only, with the invoice in its notes",
    linkCall.body.get("line_items[0][quantity]") === "1" && linkCall.body.get("restrictions[completed_sessions][limit]") === "1" && linkCall.body.get("metadata[deskzo_invoice]") === "doc_zz1" && linkCall.body.get("payment_intent_data[metadata][invoice]") === "ZZ-1",
    [...linkCall.body],
  );
  ok("with the business's own key, Stripe's version, form-encoded, and a key that makes a retry harmless", linkCall.headers.authorization === `Bearer ${TEST_KEY}` && /^\d{4}-\d{2}-\d{2}$/.test(linkCall.headers["stripe-version"] ?? "") && linkCall.headers["content-type"] === "application/x-www-form-urlencoded" && linkCall.headers["idempotency-key"] === "deskzo-link-INV-INR-1180.5", linkCall.headers);
  ok("the link read back: its id, its address, open, for ₹1,180.50", made.providerLinkId.startsWith("plink_") && made.url.startsWith("https://buy.stripe.com/") && made.status === "ACTIVE" && made.amount === 1180.5 && made.currency === "INR", made);
  const linksBefore = fake.state.links.size;
  await api.create(keys, request(1180.5, "INR"));
  ok("the same create sent twice makes one link, not two", fake.state.links.size === linksBefore);
  await api.create(keys, request(99.999, "USD"));
  ok("dollars in cents, rounded", fake.posts("/prices").at(-1)!.body.get("unit_amount") === "10000" && fake.posts("/prices").at(-1)!.body.get("currency") === "usd");
  await api.create(keys, request(15000.4, "JPY"));
  ok("yen in whole yen — Stripe's smallest unit is the yen itself", fake.posts("/prices").at(-1)!.body.get("unit_amount") === "15000");

  const open = await api.fetch(keys, made.providerLinkId, "INR");
  ok("unpaid: open, nothing paid", open.status === "ACTIVE" && open.amountPaid === 0 && open.amount === 1180.5 && open.payments.length === 0, open);
  fake.pay(made.providerLinkId, { processing: true });
  const processing = await api.fetch(keys, made.providerLinkId, "INR");
  ok("a bank debit still processing isn't paid yet", processing.status === "ACTIVE" && processing.amountPaid === 0, processing);
  fake.state.links.get(made.providerLinkId)!.sessions[0]!.payment_status = "paid";
  const paid = await api.fetch(keys, made.providerLinkId, "INR");
  ok("once it clears: paid, ₹1,180.50, with the payment's id", paid.status === "PAID" && paid.amountPaid === 1180.5 && paid.currency === "INR" && paid.payments[0]?.id.startsWith("pi_zz") === true, paid);
  ok("…and how it was paid, where Stripe says", paid.payments[0]?.method === "CARD");

  const second = await api.create(keys, request(500, "INR", "INV-close"));
  const browsing = fake.open(second.providerLinkId);
  await api.cancel(keys, second.providerLinkId);
  ok("closed: the link switched off, and the checkout left open on it expired", fake.state.links.get(second.providerLinkId)?.active === false && browsing.status === "expired");
  ok("…and read back as cancelled", (await api.fetch(keys, second.providerLinkId, "INR")).status === "CANCELLED");
  const third = await api.create(keys, request(700, "INR", "INV-race"));
  fake.state.payOnClose = third.providerLinkId;
  const race = await api.cancel(keys, third.providerLinkId).then(
    () => "closed",
    (err) => (err instanceof GatewayError ? err.message : "other"),
  );
  fake.state.payOnClose = null;
  ok("paid as it was closed: the close is refused, so it's asked again and recorded", /paid as it was being closed/.test(race), race);

  const lapsing = await api.create(keys, request(800, "INR", "INV-lapse", new Date(Date.now() + 30 * DAY)));
  const endsAt = Number(fake.state.links.get(lapsing.providerLinkId)?.metadata.deskzo_expires);
  ok("the link's 30 days kept in its notes — a Payment Link has no end of its own", Math.abs(endsAt - (Date.now() + 30 * DAY) / 1000) < 5, endsAt);
  ok("read inside them: open, and left open", (await api.fetch(keys, lapsing.providerLinkId, "INR")).status === "ACTIVE" && fake.state.links.get(lapsing.providerLinkId)?.active === true);
  const lapsed = await api.fetch(keys, lapsing.providerLinkId, "INR", Date.now() + 31 * DAY);
  ok("read after them, unpaid: switched off at Stripe and lapsed", lapsed.status === "EXPIRED" && fake.state.links.get(lapsing.providerLinkId)?.active === false, lapsed);
  const paidLate = await api.create(keys, request(900, "INR", "INV-lapse-paid"));
  fake.pay(paidLate.providerLinkId);
  ok("…but one paid is paid, however late it's read", (await api.fetch(keys, paidLate.providerLinkId, "INR", Date.now() + 31 * DAY)).status === "PAID" && fake.state.links.get(paidLate.providerLinkId)?.active === true);

  ok("the key tried on a harmless read", await api.check(keys).then(() => true, () => false));
  fake.state.refuse = true;
  const refused = await api.check(keys).then(
    () => null,
    (err) => err,
  );
  fake.state.refuse = false;
  ok("a key Stripe refuses: a 401, in Stripe's words", refused instanceof GatewayError && refused.status === 401 && /Invalid API Key/.test(refused.message), refused?.message);
  const down = await stripe.stripeGateway((async () => {
    throw new Error("socket hang up");
  }) as typeof fetch).check(keys).then(
    () => "",
    (err) => (err instanceof Error ? err.message : ""),
  );
  ok("Stripe unreachable: said so", /Stripe could not be reached/.test(down), down);
  ok("gatewayApi gives Stripe's calls for STRIPE", typeof gatewayApi("STRIPE").create === "function" && typeof gatewayApi("STRIPE").cancel === "function");

  section("In the catalogues");
  const card = integrationOf("stripe");
  ok("Stripe is live in Settings › Integrations, in Payments, set up in Settings › Payment collection", card?.status === "live" && card.category === "payments" && card.settingsHref === "/settings/payment-collection" && card.module === "receivables", card);
  ok("…offered in India and beyond", integrationsFor("IN").some((i) => i.key === "stripe") && integrationsFor("AE").some((i) => i.key === "stripe"));
  ok("its switch is the gateway's", GATEWAY_INTEGRATION.STRIPE === "stripe");
}

// ── The scratch database ────────────────────────────────────────────────────────────────────────

async function main() {
  await pure();
  const realUrl = process.env.DATABASE_URL;
  if (!realUrl) throw new Error("DATABASE_URL is not set.");
  const host = new URL(realUrl).hostname;
  const realName = new URL(realUrl).pathname.slice(1);

  section("A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so a scratch database may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  const scratchName = `${realName}_stripe`;
  const scratchUrl = withDatabase(realUrl, scratchName);
  const real = directClient(realUrl, { max: 1 });
  const realBefore = JSON.stringify(await real.paymentGateway.findMany({ orderBy: { provider: "asc" } }).catch(() => "not migrated"));
  const admin = directClient(withDatabase(realUrl, "postgres"), { max: 1 });
  let closeAll: (() => Promise<void>) | null = null;
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${scratchName}"`);
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: scratchUrl }, timeout: 10 * 60 * 1000 });
    ok("built from the migrations", true);
    process.env.DATABASE_URL = scratchUrl;
    process.env.CONTROL_DATABASE_URL = "";
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
    /* eslint-enable @typescript-eslint/no-require-imports */
    closeAll = () => db.$disconnect();
    await run(scratchUrl);
  } finally {
    stripe.setStripeFetcherForChecks(null);
    await closeAll?.().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`).catch(() => {});
    const gone = await admin.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from pg_database where datname = '${scratchName}'`);
    ok("the scratch database is dropped", Number(gone[0]?.n ?? 1) === 0);
    await admin.$disconnect();
  }

  section("The real workspace was not touched");
  const realAfter = JSON.stringify(await real.paymentGateway.findMany({ orderBy: { provider: "asc" } }).catch(() => "not migrated"));
  await real.$disconnect();
  ok("its payment gateways are as they were", realAfter === realBefore);
  console.log(failures === 0 ? `\nAll ${passes} Stripe checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

async function run(scratchUrl: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const { decryptSecret } = require("../src/lib/crypto") as typeof import("../src/lib/crypto");
  const mailer = require("../src/lib/platform/mailer") as typeof import("../src/lib/platform/mailer");
  const collect = require("../src/actions/payment-collection") as typeof import("../src/actions/payment-collection");
  const links = require("../src/lib/collect/links") as typeof import("../src/lib/collect/links");
  const { linkRightsOf } = require("../src/lib/collect/link-rights") as typeof import("../src/lib/collect/link-rights");
  const integrations = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
  const webhook = require("../src/app/api/collect/[provider]/route") as typeof import("../src/app/api/collect/[provider]/route");
  const { workspaceClock } = require("../src/lib/time/workspace") as typeof import("../src/lib/time/workspace");
  const { PaymentCollectionSettings } = require("../src/components/settings/payment-collection-settings") as typeof import("../src/components/settings/payment-collection-settings");
  /* eslint-enable @typescript-eslint/no-require-imports */
  mailer.setTestPlatformMailer(async () => undefined);

  const tenant = {
    id: randomUUID(),
    slug: "zzstripe",
    name: "zzstripe",
    status: "ACTIVE" as const,
    dbUrl: scratchUrl,
    primaryHost: "zzstripe.localhost",
    hosts: ["zzstripe.localhost"],
    source: "env" as const,
    isDefault: false,
    keyBundleCipher: null,
    country: "IN",
    timezone: "Asia/Kolkata",
    entitlements: { v: 1 as const, all: true, modules: [], seats: null, copilotTokens: null, customDomains: null, plans: [] },
    holdReason: null,
  } as unknown as Tenant;

  const fake = fakeStripe();
  stripe.setStripeFetcherForChecks(fake.fetcher);
  const notice = async (body: string, signature: string | null) => {
    const res = await webhook.POST(
      new Request("http://zzstripe.localhost:3000/api/collect/stripe", { method: "POST", headers: { "content-type": "application/json", ...(signature ? { "stripe-signature": signature } : {}) }, body }),
      { params: Promise.resolve({ provider: "stripe" }) },
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const paymentsFor = (documentId: string) => db.paymentAllocation.count({ where: { documentId } });

  await runAsTenant(tenant, async () => {
    section("Fixture");
    const user = (key: string, extra: { isSuperAdmin?: boolean; role?: string } = {}) =>
      db.user.create({
        data: { name: `${TAG} ${key}`, email: `${TAG.toLowerCase()}-${key.toLowerCase()}@example.test`, passwordHash: "!", role: extra.role ?? "PROFILE", isSuperAdmin: extra.isSuperAdmin ?? false },
        select: { id: true, name: true, email: true, role: true },
      });
    const owner = await user("Owner", { isSuperAdmin: true, role: "ADMIN" });
    const rep = await user("Rep", { role: "SALES" });
    const acme = await db.company.create({ data: { name: `${TAG} Acme`, normalizedName: `${TAG} acme`.toLowerCase(), relationshipType: "CLIENT", createdById: owner.id, ownerUserId: rep.id }, select: { id: true } });
    await db.contact.create({ data: { companyId: acme.id, name: "Priya Zz", email: "accounts@zz-acme.in", phone: "9810000001", receivesDocuments: true, isPrimary: true } });
    const today = (await workspaceClock()).calendarDate(new Date());
    let seq = 0;
    const invoice = async (total: number, currency = "INR", exchangeRate = 1) => {
      seq += 1;
      return db.tradeDocument.create({
        data: { docNumber: `ZZ-ST-${seq}`, docType: "INVOICE", direction: "SALES", status: "ISSUED", companyId: acme.id, createdById: owner.id, salespersonId: rep.id, issueDate: new Date(today.getTime() - 5 * DAY), dueDate: new Date(today.getTime() + 25 * DAY), currency, exchangeRate, subtotal: total, taxableValue: total, total },
        select: { id: true, docNumber: true },
      });
    };
    ok("an owner, a rep, a customer", !!owner.id && !!rep.id && !!acme.id);

    section("Connecting");
    const asked = () => fake.state.calls.length;
    actor = rep;
    const before = asked();
    const repTry = await collect.connectGateway({ provider: "STRIPE", mode: "TEST", secret: TEST_KEY, webhookSecret: HOOK_SECRET });
    ok("a rep may not connect it — Stripe isn't even asked", !repTry.ok && /settings/.test(repTry.ok ? "" : repTry.error) && asked() === before && (await db.paymentGateway.count()) === 0, repTry);
    actor = owner;
    const pk = await collect.connectGateway({ provider: "STRIPE", mode: "TEST", secret: madeUp("pk", "test", "51ZzPublishable000"), webhookSecret: HOOK_SECRET });
    ok("a publishable key is refused before Stripe is asked", !pk.ok && /publishable/.test(pk.ok ? "" : pk.error) && asked() === before);
    const noHook = await collect.connectGateway({ provider: "STRIPE", mode: "TEST", secret: TEST_KEY });
    ok("no signing secret is refused", !noHook.ok && /whsec_/.test(noHook.ok ? "" : noHook.error));
    fake.state.refuse = true;
    const wrong = await collect.connectGateway({ provider: "STRIPE", mode: "TEST", secret: TEST_KEY, webhookSecret: HOOK_SECRET });
    fake.state.refuse = false;
    ok("a key Stripe refuses isn't kept", !wrong.ok && /Stripe didn't accept/.test(wrong.ok ? "" : wrong.error) && (await db.paymentGateway.count()) === 0, wrong);
    // The form's mode says live; the key says test — the key wins.
    const connected = await collect.connectGateway({ provider: "STRIPE", mode: "LIVE", secret: TEST_KEY, webhookSecret: HOOK_SECRET });
    const row = await db.paymentGateway.findUnique({ where: { provider: "STRIPE" } });
    ok("one Stripe accepts is kept: test by its prefix, the only gateway making links", connected.ok && row?.mode === "TEST" && row.keyId === "sk_test_…abcd" && row.isDefault && row.active, connected.ok ? row : connected.error);
    ok("…the key and the signing secret encrypted", !!row && row.secretEnc !== TEST_KEY && (await decryptSecret(row.secretEnc)) === TEST_KEY && !!row.webhookSecretEnc && row.webhookSecretEnc !== HOOK_SECRET && (await decryptSecret(row.webhookSecretEnc)) === HOOK_SECRET);
    const check = fake.state.calls.at(-1);
    ok("…after trying it on Stripe with the key", check?.method === "GET" && check.path === "/payment_links" && check.headers.authorization === `Bearer ${TEST_KEY}`, check);
    ok("…and the audit log says so", (await db.auditLog.count({ where: { entityType: "PaymentGateway", entityId: "STRIPE", userId: owner.id, entityLabel: { contains: "Stripe connected" } } })) === 1);
    const unchanged = await collect.connectGateway({ provider: "STRIPE", mode: "TEST", secret: "", webhookSecret: "", isDefault: true });
    ok("saved again with both left blank: both kept, Stripe not asked again", unchanged.ok && (await decryptSecret((await db.paymentGateway.findUniqueOrThrow({ where: { provider: "STRIPE" } })).secretEnc)) === TEST_KEY && fake.state.calls.at(-1) === check);
    const live = await collect.connectGateway({ provider: "STRIPE", mode: "TEST", secret: LIVE_KEY, webhookSecret: "" });
    ok("a live key makes it live", live.ok && (await db.paymentGateway.findUniqueOrThrow({ where: { provider: "STRIPE" } })).mode === "LIVE");
    await collect.connectGateway({ provider: "STRIPE", mode: "LIVE", secret: TEST_KEY, webhookSecret: "", internationalOn: true });
    ok("…and back to test", (await db.paymentGateway.findUniqueOrThrow({ where: { provider: "STRIPE" } })).mode === "TEST");

    const view = await collect.paymentCollectionView();
    const shown = view.ok ? view.data.gateways.find((g) => g.provider === "STRIPE") : null;
    ok(
      "Settings › Payment collection shows it by its hint, with where to point Stripe's webhook — never a secret",
      !!shown && shown.name === "Stripe" && shown.keyHint === "sk_test_…abcd" && shown.hasWebhookSecret && view.ok && view.data.notices.stripe.endsWith("/api/collect/stripe") && !JSON.stringify(view.ok ? view.data : "").includes(TEST_KEY) && !JSON.stringify(view.ok ? view.data : "").includes(HOOK_SECRET),
      view.ok ? { shown, notices: view.data.notices } : view,
    );
    if (view.ok) {
      const html = await renderHtml(createElement(PaymentCollectionSettings, { view: view.data }));
      const words = textOf(html);
      ok("drawn: Stripe connected with test keys, making new links — and never a secret", ["Stripe", "Connected", "Test keys", "New links"].every((w) => words.includes(w)) && !html.includes(TEST_KEY) && !html.includes(HOOK_SECRET), words.slice(0, 300));
    }
    const card = (await integrations.getIntegrationCards()).find((c) => c.key === "stripe");
    ok("its card in Settings › Integrations: Connected, with test keys", card?.state === "connected" && /test keys/.test(card.note ?? ""), card);
    actor = rep;
    ok("a rep can't open the settings", !(await collect.paymentCollectionView()).ok);
    actor = owner;

    section("Pay-now links");
    const inv1 = await invoice(11800);
    const first = await collect.invoicePayLink(inv1.id);
    const priceCall = fake.posts("/prices").at(-1);
    ok("a link for the invoice's balance, through Stripe", first.ok && !!first.data && first.data.provider === "STRIPE" && first.data.amount === 11800 && first.data.currency === "INR" && first.data.url.startsWith("https://buy.stripe.com/"), first);
    ok("…asked of Stripe in paise, in rupees", priceCall?.body.get("unit_amount") === "1180000" && priceCall.body.get("currency") === "inr", priceCall ? [...priceCall.body] : null);
    const link1 = await db.paymentLink.findFirstOrThrow({ where: { documentId: inv1.id } });
    ok("…kept as open, for 30 days", link1.status === "ACTIVE" && Number(link1.amount) === 11800 && !!link1.expiresAt && link1.expiresAt.getTime() - Date.now() > 29 * DAY);
    const madeBefore = fake.posts("/payment_links").length;
    const again = await collect.invoicePayLink(inv1.id);
    ok("asked again: the same link, no second one made", again.ok && first.ok && again.data?.url === first.data?.url && fake.posts("/payment_links").length === madeBefore);
    const state = await collect.invoicePayLinkState(inv1.id);
    ok("the invoice page names Stripe", state.ok && state.data.gateway === "Stripe" && state.data.link?.provider === "STRIPE", state);
    const usd = await invoice(120.5, "USD", 83.5);
    const dollars = await collect.invoicePayLink(usd.id);
    ok("an invoice in dollars, with international payments on: a link in cents", dollars.ok && dollars.data?.currency === "USD" && fake.posts("/prices").at(-1)?.body.get("unit_amount") === "12050" && fake.posts("/prices").at(-1)?.body.get("currency") === "usd", dollars);
    const repRights = await linkRightsOf(rep.id);
    actor = rep;
    const repLink = await collect.invoicePayLink((await invoice(100)).id).catch((err: unknown) => ({ ok: false as const, error: String(err) }));
    actor = owner;
    ok(repRights.make ? "a rep with payments.makeLink makes one" : "a rep without payments.makeLink can't make one", repRights.make ? repLink.ok : !repLink.ok, repLink);

    section("The notice: signed, or refused");
    const id1 = link1.providerLinkId;
    fake.pay(id1);
    const paidBody = eventFor("checkout.session.completed", id1);
    const unsigned = await notice(paidBody, null);
    ok("unsigned: refused, nothing recorded", unsigned.status === 400 && (await paymentsFor(inv1.id)) === 0, unsigned);
    const wrongSecret = await notice(paidBody, signed(paidBody, madeUp("whsec", "SomebodyElsesSecret000000000")));
    ok("signed with another secret: refused", wrongSecret.status === 400 && (await paymentsFor(inv1.id)) === 0, wrongSecret);
    const tampered = await notice(paidBody.replace(id1, `${id1}x`), signed(paidBody, HOOK_SECRET));
    ok("a signed body changed after signing: refused", tampered.status === 400, tampered);
    const stale = await notice(paidBody, signed(paidBody, HOOK_SECRET, Math.floor(Date.now() / 1000) - 10 * 60));
    ok("signed ten minutes ago — replayed: refused", stale.status === 400 && (await paymentsFor(inv1.id)) === 0, stale);
    const ahead = await notice(paidBody, signed(paidBody, HOOK_SECRET, Math.floor(Date.now() / 1000) + 10 * 60));
    ok("signed ten minutes from now: refused", ahead.status === 400, ahead);
    ok("a header with no v1 signature: refused", (await notice(paidBody, `t=${Math.floor(Date.now() / 1000)}`)).status === 400);

    section("Paid once");
    const good = await notice(paidBody, signed(paidBody, HOOK_SECRET));
    ok("signed and fresh: the link asked of Stripe, and the payment recorded", good.status === 200 && good.body.outcome === "paid" && (await paymentsFor(inv1.id)) === 1, good);
    const payment = await db.payment.findFirst({ where: { allocations: { some: { documentId: inv1.id } } }, include: { allocations: true, recordedBy: { select: { kind: true } } } });
    ok("…₹11,800 against the invoice, by card, with Stripe's payment id, as the Automation account", Number(payment?.amount) === 11800 && Number(payment?.allocations[0]?.amount) === 11800 && payment?.method === "CARD" && payment.reference?.startsWith("pi_zz") === true && payment.recordedBy.kind === "AUTOMATION", payment);
    const inv1Now = await db.tradeDocument.findUniqueOrThrow({ where: { id: inv1.id }, select: { status: true } });
    const link1Now = await db.paymentLink.findUniqueOrThrow({ where: { id: link1.id } });
    ok("…the invoice paid, the link paid with its payment", inv1Now.status === "PAID" && link1Now.status === "PAID" && link1Now.paymentId === payment?.id && link1Now.providerPaymentId === payment?.reference);
    ok("…the salesperson told", (await db.notification.count({ where: { userId: rep.id, type: "PAYMENT_RECEIVED_ONLINE" } })) === 1);
    const repeat = await notice(paidBody, signed(paidBody, HOOK_SECRET));
    ok("the same notice again: answered, nothing more recorded", repeat.status === 200 && repeat.body.already === "paid" && (await paymentsFor(inv1.id)) === 1, repeat);
    const asyncToo = eventFor("checkout.session.async_payment_succeeded", id1);
    ok("its async twin too", (await notice(asyncToo, signed(asyncToo, HOOK_SECRET))).status === 200 && (await paymentsFor(inv1.id)) === 1);
    ok("and the sweep finds nothing to do", (await links.confirmLink(link1.id)) === "paid" && (await paymentsFor(inv1.id)) === 1);

    const inv2 = await invoice(5000);
    await collect.invoicePayLink(inv2.id);
    const link2 = await db.paymentLink.findFirstOrThrow({ where: { documentId: inv2.id } });
    const early = eventFor("checkout.session.completed", link2.providerLinkId);
    const notYet = await notice(early, signed(early, HOOK_SECRET));
    ok("a notice saying paid when Stripe says it isn't: nothing recorded", notYet.status === 200 && notYet.body.outcome === "open" && (await paymentsFor(inv2.id)) === 0, notYet);
    fake.pay(link2.providerLinkId);
    const burst = eventFor("checkout.session.completed", link2.providerLinkId);
    const three = await Promise.all([0, 1, 2].map(() => notice(burst, signed(burst, HOOK_SECRET))));
    ok("three notices at once: one payment", three.every((r) => r.status === 200) && (await paymentsFor(inv2.id)) === 1 && (await db.payment.count({ where: { allocations: { some: { documentId: inv2.id } } } })) === 1, three.map((r) => r.body));

    section("Ignored");
    const refundEvent = JSON.stringify({ id: "evt_zzrefund", type: "charge.refunded", data: { object: { id: "ch_zz", object: "charge" } } });
    const ignored = await notice(refundEvent, signed(refundEvent, HOOK_SECRET));
    ok("another event, signed: answered 200 and ignored", ignored.status === 200 && ignored.body.ignored === "charge.refunded", ignored);
    const stranger = eventFor("checkout.session.completed", "plink_somebody_else");
    const strangerAnswer = await notice(stranger, signed(stranger, HOOK_SECRET));
    ok("a link that isn't ours: answered 200 and ignored", strangerAnswer.status === 200 && strangerAnswer.body.ignored === "not one of ours", strangerAnswer);
    const noLink = eventFor("checkout.session.completed", "", { payment_link: null });
    ok("a checkout that wasn't a pay-now link: ignored", (await notice(noLink, signed(noLink, HOOK_SECRET))).body.ignored === "no pay-now link");
    ok("a signed body that isn't JSON: refused", (await notice("not json", signed("not json", HOOK_SECRET))).status === 400);

    section("Closing a link");
    const inv3 = await invoice(2500);
    await collect.invoicePayLink(inv3.id);
    const link3 = await db.paymentLink.findFirstOrThrow({ where: { documentId: inv3.id } });
    const browsing = fake.open(link3.providerLinkId);
    ok("retired: switched off at Stripe, its open checkout expired", (await links.retireLink(link3.id)) === "cancelled" && fake.state.links.get(link3.providerLinkId)?.active === false && browsing.status === "expired" && (await db.paymentLink.findUniqueOrThrow({ where: { id: link3.id } })).status === "CANCELLED");
    const inv4 = await invoice(3300);
    await collect.invoicePayLink(inv4.id);
    const link4 = await db.paymentLink.findFirstOrThrow({ where: { documentId: inv4.id } });
    fake.state.payOnClose = link4.providerLinkId;
    const raced = await links.retireLink(link4.id);
    fake.state.payOnClose = null;
    ok("paid in the moment it was being closed: recorded, not lost", raced === "paid" && (await paymentsFor(inv4.id)) === 1, raced);
    const inv4b = await invoice(1500);
    await collect.invoicePayLink(inv4b.id);
    const link4b = await db.paymentLink.findFirstOrThrow({ where: { documentId: inv4b.id } });
    fake.state.links.get(link4b.providerLinkId)!.metadata.deskzo_expires = String(Math.floor(Date.now() / 1000) - 60);
    const lapsedOutcome = await links.confirmLink(link4b.id);
    ok("unpaid past its 30 days: lapsed here, switched off at Stripe, no longer asked about", lapsedOutcome === "expired" && (await db.paymentLink.findUniqueOrThrow({ where: { id: link4b.id } })).status === "EXPIRED" && fake.state.links.get(link4b.providerLinkId)?.active === false, lapsedOutcome);

    section("Switched off");
    const inv5 = await invoice(4100);
    await collect.invoicePayLink(inv5.id);
    const link5 = await db.paymentLink.findFirstOrThrow({ where: { documentId: inv5.id } });
    ok("the owner switches Stripe off", (await integrations.setIntegrationEnabled("stripe", false)).ok);
    const offCard = (await integrations.getIntegrationCards()).find((c) => c.key === "stripe");
    ok("…its card says so", offCard?.state === "off", offCard);
    const inv6 = await invoice(900);
    const madeOff = fake.posts("/payment_links").length;
    const offLink = await collect.invoicePayLink(inv6.id);
    ok("no new link is made through Stripe — nor is Stripe asked", !offLink.ok && /No payment gateway/.test(offLink.ok ? "" : offLink.error) && fake.posts("/payment_links").length === madeOff, offLink);
    const offState = await collect.invoicePayLinkState(inv6.id);
    ok("…the invoice page offers none", offState.ok && offState.data.gateway === null, offState);
    fake.pay(link5.providerLinkId);
    const offPaid = eventFor("checkout.session.completed", link5.providerLinkId);
    const offAnswer = await notice(offPaid, signed(offPaid, HOOK_SECRET));
    ok("a link sent before it was switched off, paid: still recorded, as Razorpay's switch does", offAnswer.status === 200 && offAnswer.body.outcome === "paid" && (await paymentsFor(inv5.id)) === 1, offAnswer);
    const offForged = await notice(offPaid, null);
    ok("…and an unsigned notice is still refused", offForged.status === 400);
    ok("back on", (await integrations.setIntegrationEnabled("stripe", true)).ok);
    const onLink = await collect.invoicePayLink(inv6.id);
    ok("…links are made through Stripe again", onLink.ok && onLink.data?.provider === "STRIPE", onLink);

    section("Disconnecting");
    actor = rep;
    ok("a rep may not disconnect it", !(await collect.disconnectGateway("STRIPE")).ok && (await db.paymentGateway.findUniqueOrThrow({ where: { provider: "STRIPE" } })).active);
    actor = owner;
    const link6 = await db.paymentLink.findFirstOrThrow({ where: { documentId: inv6.id, status: "ACTIVE" } });
    const gone = await collect.disconnectGateway("STRIPE");
    const after = await db.paymentGateway.findUniqueOrThrow({ where: { provider: "STRIPE" } });
    ok("disconnected: its open links closed at Stripe, both secrets forgotten", gone.ok && gone.data.closed >= 1 && fake.state.links.get(link6.providerLinkId)?.active === false && !after.active && after.secretEnc === "" && after.webhookSecretEnc === null, gone);
    const late = eventFor("checkout.session.completed", link6.providerLinkId);
    ok("a notice now: refused — there's no secret to check it with", (await notice(late, signed(late, HOOK_SECRET))).status === 400);
    ok("its card: not set up", (await integrations.getIntegrationCards()).find((c) => c.key === "stripe")?.state === "ready");
    ok("its payments stay", (await db.payment.count({ where: { reference: { startsWith: "pi_zz" } } })) === 4);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
