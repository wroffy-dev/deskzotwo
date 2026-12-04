/**
 * check:indiamart — IndiaMART Lead Manager (owner, 4 Dec 2026): src/lib/indiamart, src/actions/indiamart.ts and the push
 * route, against a fake IndiaMART — no real key, nothing sent anywhere.
 *
 * The pure part: IST times as IndiaMART writes them, the window each read asks for (a little overlap, at most seven
 * days, never past now nor before 365 days), every answer IndiaMART gives read for what it means, and an enquiry made
 * into the lead capture's payload — phone separators dropped, a nameless buyer named, what has no field kept in the
 * message.
 *
 * The rest builds a scratch workspace database beside the real one: a key IndiaMART refuses isn't kept; one it accepts is,
 * encrypted, and the last day's enquiries come in as leads marked IndiaMART; a second read inside five minutes isn't
 * made; the next one brings only what's new; a push brings one in at once and the same one pushed again — or read —
 * makes nothing; a wrong push address is a 404; a buyer with nothing to reach them by is recorded, not retried; a key
 * IndiaMART stops accepting leaves the read where it was; switched off, neither way brings anything in, and back on the
 * reads pick up where they stopped; enquiries go to the person chosen; only settings.manage may connect.
 *
 *   npm run check:indiamart
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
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

const TAG = "ZZINDIAMART";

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
  usePathname: () => "/settings/indiamart",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzindiamart.localhost:3000" }),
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
const api = require("../src/lib/indiamart/api") as typeof import("../src/lib/indiamart/api");
const { leadPayloadSchema } = require("../src/lib/lead-capture/intake") as typeof import("../src/lib/lead-capture/intake");
const { integrationOf } = require("../src/lib/integrations/catalogue") as typeof import("../src/lib/integrations/catalogue");
const { SETTINGS_ITEMS } = require("../src/lib/settings/catalogue") as typeof import("../src/lib/settings/catalogue");
/* eslint-enable @typescript-eslint/no-require-imports */

/** An enquiry as IndiaMART sends one. */
const enquiry = (id: string, extra: Partial<import("../src/lib/indiamart/api").IndiamartLead> = {}): import("../src/lib/indiamart/api").IndiamartLead => ({
  UNIQUE_QUERY_ID: id,
  QUERY_TYPE: "W",
  QUERY_TIME: "2026-12-04 10:15:00",
  SENDER_NAME: `${TAG} Buyer ${id}`,
  SENDER_MOBILE: `+91-98${id.replace(/\D/g, "").padStart(8, "0").slice(-8)}`,
  SENDER_EMAIL: `buyer-${id.toLowerCase()}@zzindiamart-trading.example`,
  SENDER_COMPANY: `${TAG} Traders ${id}`,
  SENDER_CITY: "Pune",
  SENDER_STATE: "Maharashtra",
  SENDER_PINCODE: "411001",
  SENDER_COUNTRY_ISO: "IN",
  QUERY_PRODUCT_NAME: "Industrial Laptop",
  QUERY_MESSAGE: "Need 20 units.\r\nPlease quote.",
  QUERY_MCAT_NAME: "Rugged Laptops",
  ...extra,
});

// ── The pure part ───────────────────────────────────────────────────────────────────────────────

function pure() {
  section("IndiaMART's clock and windows");
  ok("a moment in IST, as IndiaMART writes it", api.istStamp(new Date("2026-12-04T06:30:05Z")) === "04-12-202612:00:05", api.istStamp(new Date("2026-12-04T06:30:05Z")));
  ok("QUERY_TIME read as IST", api.readQueryTime("2024-04-10 11:17:14")?.toISOString() === "2024-04-10T05:47:14.000Z" && api.readQueryTime("nonsense") === null);
  const url = new URL(api.pullUrl("KEY123", new Date("2026-12-03T06:30:00Z"), new Date("2026-12-04T06:30:00Z")));
  ok(
    "the Pull API address, with the key and both times",
    url.origin + url.pathname === "https://mapi.indiamart.com/wservce/crm/crmListing/v2/" && url.searchParams.get("glusr_crm_key") === "KEY123" && url.searchParams.get("start_time") === "03-12-202612:00:00",
    url.toString(),
  );
  const now = new Date("2026-12-04T06:30:00Z");
  const first = api.nextWindow(null, now);
  ok("the first read: the last 24 hours", now.getTime() - first.from.getTime() === 86_400_000 && first.to.getTime() === now.getTime());
  const next = api.nextWindow(new Date(now.getTime() - 10 * 60_000), now);
  ok("the next: from a little before the last ended, to now", next.from.getTime() === now.getTime() - 25 * 60_000 && next.to.getTime() === now.getTime());
  const behind = api.nextWindow(new Date(now.getTime() - 30 * 86_400_000), now);
  ok("far behind: seven days at a time", behind.to.getTime() - behind.from.getTime() === api.MAX_WINDOW_MS);
  const ancient = api.nextWindow(new Date(now.getTime() - 400 * 86_400_000), now);
  ok("never before the 365 days IndiaMART keeps", now.getTime() - ancient.from.getTime() < api.MAX_HISTORY_MS);

  section("What IndiaMART answers");
  ok("200 with enquiries", api.readPullAnswer(200, { CODE: 200, STATUS: "SUCCESS", TOTAL_RECORDS: 1, RESPONSE: [enquiry("A1")] }).kind === "leads");
  ok("204: none in the window", api.readPullAnswer(200, { CODE: 204, STATUS: "FAILURE", MESSAGE: "There are no leads in the given time duration.", RESPONSE: [] }).kind === "none");
  ok("429: wait — nothing wrong", api.readPullAnswer(200, { CODE: 429, MESSAGE: "It is advised to hit this API once in every 5 minutes" }).kind === "wait");
  ok("401: the key", api.readPullAnswer(200, { CODE: 401, MESSAGE: "Key is expired" }).kind === "bad-key");
  ok("500 or anything else: an error, in IndiaMART's words", (() => { const a = api.readPullAnswer(500, { CODE: 500, MESSAGE: "Some Error Occured" }); return a.kind === "error" && a.message === "Some Error Occured"; })());
  ok("a push body's enquiry, and none from a body without one", api.readPushBody({ CODE: 200, STATUS: "SUCCESS", RESPONSE: enquiry("P1") })?.UNIQUE_QUERY_ID === "P1" && api.readPushBody({ RESPONSE: {} }) === null && api.readPushBody("x") === null);

  section("An enquiry as a lead");
  const p = api.leadPayloadOf(enquiry("B7", { QUERY_TYPE: "B", SENDER_MOBILE_ALT: "+91-9000000001", SENDER_PINCODE: "4110" }));
  ok("the phone without IndiaMART's separators", p.phone === "+9198000000007" || /^\+91\d{10}$/.test(p.phone ?? ""), p.phone);
  ok("marked IndiaMART, with the product", p.source === "INDIAMART" && p.product_interest === "Industrial Laptop");
  ok("the kind of enquiry, its category and the other number kept in the message", /Buy-lead on IndiaMART \(B7\)/.test(p.message ?? "") && /Category: Rugged Laptops/.test(p.message ?? "") && /Other numbers: \+919000000001/.test(p.message ?? ""), p.message);
  ok("its line breaks plain, and a PIN that isn't six digits left out rather than refusing it", !(p.message ?? "").includes("\r") && p.pincode === "");
  ok("the lead capture accepts it", leadPayloadSchema.safeParse(p).success, leadPayloadSchema.safeParse(p).error?.issues);
  ok("a buyer IndiaMART has no name for is its 'IndiaMART Buyer'", api.leadPayloadOf(enquiry("N1", { SENDER_NAME: "" })).name === "IndiaMART Buyer");
  ok("one with nothing to reach them by is refused by the capture", !leadPayloadSchema.safeParse(api.leadPayloadOf(enquiry("N2", { SENDER_MOBILE: "", SENDER_EMAIL: "" }))).success);

  section("In the catalogues");
  ok("IndiaMART is live in Settings › Integrations, set up in Settings › IndiaMART", integrationOf("indiamart")?.status === "live" && integrationOf("indiamart")?.settingsHref === "/settings/indiamart");
  ok("Settings › IndiaMART is settings.manage's, in India, where Leads is", SETTINGS_ITEMS.some((s) => s.key === "indiamart" && s.permission === "settings.manage" && s.module === "leads" && s.countryFeature === "indiamart"));
}

// ── A fake IndiaMART ────────────────────────────────────────────────────────────────────────────

function fakeIndiamart(answer: () => { status?: number; body: unknown }) {
  const asked: URL[] = [];
  const fetcher = (async (input: string | URL) => {
    asked.push(new URL(String(input)));
    const a = answer();
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { fetcher, asked };
}
const leadsAnswer = (...leads: import("../src/lib/indiamart/api").IndiamartLead[]) => () => ({ body: { CODE: 200, STATUS: "SUCCESS", TOTAL_RECORDS: leads.length, RESPONSE: leads } });

// ── The scratch database ────────────────────────────────────────────────────────────────────────

async function main() {
  pure();
  const realUrl = process.env.DATABASE_URL;
  if (!realUrl) throw new Error("DATABASE_URL is not set.");
  const host = new URL(realUrl).hostname;
  const realName = new URL(realUrl).pathname.slice(1);

  section("A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so a scratch database may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  const scratchName = `${realName}_indiamart`;
  const scratchUrl = withDatabase(realUrl, scratchName);
  const real = directClient(realUrl, { max: 1 });
  const realBefore = JSON.stringify(await real.indiamartConnection.findMany());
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
    await closeAll?.().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`).catch(() => {});
    const gone = await admin.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from pg_database where datname = '${scratchName}'`);
    ok("the scratch database is dropped", Number(gone[0]?.n ?? 1) === 0);
    await admin.$disconnect();
  }

  section("The real workspace was not touched");
  const realAfter = JSON.stringify(await real.indiamartConnection.findMany());
  await real.$disconnect();
  ok("its IndiaMART connection is as it was", realAfter === realBefore);
  console.log(failures === 0 ? `\nAll ${passes} IndiaMART checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

async function run(scratchUrl: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const { decryptSecret } = require("../src/lib/crypto") as typeof import("../src/lib/crypto");
  const s = require("../src/lib/indiamart/server") as typeof import("../src/lib/indiamart/server");
  const actions = require("../src/actions/indiamart") as typeof import("../src/actions/indiamart");
  const integrations = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
  const route = require("../src/app/api/indiamart/push/[token]/route") as typeof import("../src/app/api/indiamart/push/[token]/route");
  const { IndiamartSettings } = require("../src/components/settings/indiamart-settings") as typeof import("../src/components/settings/indiamart-settings");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const tenant = {
    id: randomUUID(),
    slug: "zzindiamart",
    name: "zzindiamart",
    status: "ACTIVE" as const,
    dbUrl: scratchUrl,
    primaryHost: "zzindiamart.localhost",
    hosts: ["zzindiamart.localhost"],
    source: "env" as const,
    isDefault: false,
    keyBundleCipher: null,
    country: "IN",
    timezone: "Asia/Kolkata",
    entitlements: { v: 1 as const, all: true, modules: [], seats: null, copilotTokens: null, customDomains: null, plans: [] },
    holdReason: null,
  } as unknown as Tenant;

  const push = (token: string, body: unknown) =>
    route.POST(new Request(`http://zzindiamart.localhost/api/indiamart/push/${token}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), {
      params: Promise.resolve({ token }),
    });
  const leadsFrom = () => db.lead.count({ where: { source: "INDIAMART" } });

  await runAsTenant(tenant, async () => {
    section("Fixture");
    const user = (key: string, extra: { isSuperAdmin?: boolean; role?: string } = {}) =>
      db.user.create({
        data: { name: `${TAG} ${key}`, email: `${TAG.toLowerCase()}-${key.toLowerCase()}@example.test`, passwordHash: "!", role: extra.role ?? "PROFILE", isSuperAdmin: extra.isSuperAdmin ?? false },
        select: { id: true, name: true, email: true, role: true },
      });
    const owner = await user("Owner", { isSuperAdmin: true, role: "ADMIN" });
    const rep = await user("Rep", { role: "SALES" });
    ok("an owner and a rep", !!owner.id && !!rep.id);

    section("Connecting");
    actor = rep;
    const repTry = await actions.connectIndiamart("ZZKEYZZKEYZZKEYZZKEY123=");
    ok("a rep may not connect", !repTry.ok && /settings/.test(repTry.ok ? "" : repTry.error), repTry);
    actor = owner;
    ok("something that isn't a key is refused without asking IndiaMART", !(await s.connectIndiamart("short", owner.id)).ok);
    const refusing = fakeIndiamart(() => ({ body: { CODE: 401, STATUS: "FAILURE", MESSAGE: "Key is incorrect", RESPONSE: [] } }));
    const refused = await s.connectIndiamart("ZZKEYZZKEYZZKEYZZKEY123=", owner.id, { fetcher: refusing.fetcher });
    ok("a key IndiaMART refuses isn't kept, and says IndiaMART's words", !refused.ok && /Key is incorrect/.test(refused.ok ? "" : refused.error) && (await db.indiamartConnection.count()) === 0, refused);

    const t0 = new Date();
    const accepting = fakeIndiamart(leadsAnswer(enquiry("Q1"), enquiry("Q2", { QUERY_TYPE: "P", SENDER_EMAIL: "", CALL_DURATION: "45" })));
    const connected = await s.connectIndiamart("ZZKEYZZKEYZZKEYZZKEY123=", owner.id, { fetcher: accepting.fetcher, now: t0 });
    ok("one it accepts is kept, and the last day's enquiries come in", connected.ok && connected.brought === 2, connected);
    const row = await db.indiamartConnection.findUniqueOrThrow({ where: { id: "default" } });
    ok("the key is kept encrypted", row.apiKeyEnc !== "ZZKEYZZKEYZZKEYZZKEY123=" && (await decryptSecret(row.apiKeyEnc)) === "ZZKEYZZKEYZZKEYZZKEY123=");
    ok("it asked for the last 24 hours, IST", accepting.asked[0]?.searchParams.get("end_time") === api.istStamp(t0) && accepting.asked[0]?.searchParams.get("start_time") === api.istStamp(new Date(t0.getTime() - 86_400_000)));
    const lead = await db.lead.findFirst({ where: { source: "INDIAMART", title: { contains: "Industrial Laptop" } }, select: { title: true, sourceDetail: true, description: true, contact: { select: { phone: true, email: true } } } });
    ok("a lead marked IndiaMART, titled for the product and the buyer's company", !!lead && lead.title.includes(`${TAG} Traders Q1`) && /IndiaMART/.test(lead.sourceDetail ?? ""), lead);
    const call = await db.indiamartEnquiry.findUnique({ where: { queryId: "Q2" } });
    ok("each enquiry recorded once, with the lead it made", call?.outcome === "created" && !!call.leadId && call.via === "pull" && (await db.indiamartEnquiry.count()) === 2, call);

    section("Reading");
    ok("not again within five minutes", (await s.pullIndiamart({ fetcher: accepting.fetcher, now: new Date(t0.getTime() + 60_000), soon: true })).ran === false);
    ok("nor within ten, on the heartbeat's own", (await s.pullIndiamart({ fetcher: accepting.fetcher, now: new Date(t0.getTime() + 6 * 60_000) })).ran === false);
    const t1 = new Date(t0.getTime() + 11 * 60_000);
    const later = fakeIndiamart(leadsAnswer(enquiry("Q1"), enquiry("Q2", { QUERY_TYPE: "P", SENDER_EMAIL: "" }), enquiry("Q3")));
    const second = await s.pullIndiamart({ fetcher: later.fetcher, now: t1 });
    ok("the next read brings only what's new", second.ran && second.brought === 1 && second.seen === 2 && (await leadsFrom()) === 3, second);
    ok("…from a little before the last read ended", later.asked[0]?.searchParams.get("start_time") === api.istStamp(new Date(t0.getTime() - api.OVERLAP_MS)));

    section("Pushed");
    const view = await s.indiamartSetup();
    const token = view.pushPath?.split("/").pop() ?? "";
    ok("a push address, with a secret in it", /^[A-Za-z0-9_-]{24,}$/.test(token), view.pushPath);
    const pushed = await push(token, { CODE: 200, STATUS: "SUCCESS", RESPONSE: enquiry("Q4", { QUERY_TYPE: "WA" }) });
    const pushedBody = (await pushed.json()) as { brought?: boolean };
    ok("an enquiry pushed comes in at once", pushed.status === 200 && pushedBody.brought === true && (await leadsFrom()) === 4, pushedBody);
    const again = await push(token, { CODE: 200, STATUS: "SUCCESS", RESPONSE: enquiry("Q4", { QUERY_TYPE: "WA" }) });
    ok("pushed again: answered 200, nothing more made", again.status === 200 && (await leadsFrom()) === 4);
    const t2 = new Date(t1.getTime() + 11 * 60_000);
    const third = await s.pullIndiamart({ fetcher: fakeIndiamart(leadsAnswer(enquiry("Q4", { QUERY_TYPE: "WA" }))).fetcher, now: t2 });
    ok("and read after being pushed: nothing more made", third.ran && third.brought === 0 && third.seen === 1 && (await leadsFrom()) === 4, third);
    ok("a wrong address is a 404", (await push("x".repeat(32), { RESPONSE: enquiry("Q9") })).status === 404 && (await push("bad", {})).status === 404);
    ok("a body with no enquiry is answered 200, so IndiaMART stops sending it", (await push(token, { hello: 1 })).status === 200);

    section("Ones that can't be leads");
    const nobody = await push(token, { RESPONSE: enquiry("Q5", { SENDER_MOBILE: "", SENDER_EMAIL: "" }) });
    const skipped = await db.indiamartEnquiry.findUnique({ where: { queryId: "Q5" } });
    ok("nothing to reach the buyer by: recorded as skipped, with why — not retried, no lead", nobody.status === 200 && skipped?.outcome === "skipped" && /email or phone/.test(skipped.note ?? "") && (await leadsFrom()) === 4, skipped);

    section("A key IndiaMART stops accepting");
    const before = (await db.indiamartConnection.findUniqueOrThrow({ where: { id: "default" } })).pulledThrough;
    const t3 = new Date(t2.getTime() + 11 * 60_000);
    const expired = await s.pullIndiamart({ fetcher: fakeIndiamart(() => ({ body: { CODE: 401, MESSAGE: "Key is expired" } })).fetcher, now: t3 });
    const afterExpired = await db.indiamartConnection.findUniqueOrThrow({ where: { id: "default" } });
    ok("the read stays where it was, and says to paste the current key", expired.ran && /paste the current one/.test(expired.error ?? "") && afterExpired.pulledThrough?.getTime() === before?.getTime() && /expired/.test(afterExpired.lastError ?? ""), expired);
    const card = (await integrations.getIntegrationCards()).find((c) => c.key === "indiamart");
    ok("its card in Settings › Integrations says to look", card?.state === "connected" && /last read failed/.test(card.note ?? ""), card);

    section("Switched off");
    ok("the owner switches IndiaMART off", (await integrations.setIntegrationEnabled("indiamart", false)).ok);
    const t4 = new Date(t3.getTime() + 11 * 60_000);
    const offRead = fakeIndiamart(leadsAnswer(enquiry("Q6")));
    ok("no read is made", (await s.pullIndiamart({ fetcher: offRead.fetcher, now: t4 })).ran === false && offRead.asked.length === 0);
    const offPush = await push(token, { RESPONSE: enquiry("Q7") });
    ok("a push is answered 200, and nothing kept", offPush.status === 200 && ((await offPush.json()) as { ignored?: string }).ignored === "IndiaMART is switched off" && !(await db.indiamartEnquiry.findUnique({ where: { queryId: "Q7" } })));
    const offConnect = await actions.connectIndiamart("ZZKEYZZKEYZZKEYZZKEY456=");
    ok("nor can it be connected", !offConnect.ok && /switched off/.test(offConnect.ok ? "" : offConnect.error));
    ok("back on", (await integrations.setIntegrationEnabled("indiamart", true)).ok);
    const backRead = fakeIndiamart(leadsAnswer(enquiry("Q6"), enquiry("Q7")));
    const resumed = await s.pullIndiamart({ fetcher: backRead.fetcher, now: t4 });
    ok("the read picks up where it stopped — both brought in", resumed.ran && resumed.brought === 2 && backRead.asked[0]?.searchParams.get("start_time") === api.istStamp(new Date((before?.getTime() ?? 0) - api.OVERLAP_MS)), resumed);

    section("Who enquiries go to");
    const toRep = await actions.setIndiamartOwnerAction(rep.id);
    ok("the owner sends them all to the rep", toRep.ok, toRep);
    await push(token, { RESPONSE: enquiry("Q8") });
    const repLead = await db.indiamartEnquiry.findUnique({ where: { queryId: "Q8" }, select: { leadId: true } });
    const assigned = repLead?.leadId ? await db.lead.findUnique({ where: { id: repLead.leadId }, select: { ownerUserId: true } }) : null;
    ok("the next one is the rep's", assigned?.ownerUserId === rep.id, assigned);
    ok("someone who isn't a user can't be chosen", !(await actions.setIndiamartOwnerAction("nope")).ok);

    section("The page");
    const settings = await actions.indiamartSettings();
    ok("Settings › IndiaMART's view", settings.ok && settings.data.connected && settings.data.brought.total >= 7 && settings.data.people.length >= 2, settings.ok ? settings.data.brought : settings);
    if (settings.ok) {
      const html = textOf(await renderHtml(createElement(IndiamartSettings, { view: settings.data, origin: "https://zzindiamart.example" })));
      ok(
        "drawn: connected, who they go to, the push address with its secret hidden",
        ["Connected", "Read now", "Who enquiries go to", "Push API", "https://zzindiamart.example/api/indiamart/push/••••••"].every((w) => html.includes(w)) && !html.includes(token),
        html.slice(0, 400),
      );
    }
    actor = rep;
    ok("a rep can't open it", !(await actions.indiamartSettings()).ok);
    actor = owner;
    ok("disconnected: the key gone, the push address kept", (await actions.disconnectIndiamart()).ok && !(await s.indiamartSetup()).connected && (await push(token, { RESPONSE: enquiry("Q9") })).status === 404);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
