/**
 * check:99acres — 99acres (owner, 4 Dec 2026): src/lib/99acres and src/actions/99acres.ts, against a fake 99acres — no
 * real account, nothing sent anywhere.
 *
 * The pure part: IST times as 99acres writes them, the window each read asks for, the query with its sign-in escaped,
 * the small XML reader (entities, CDATA, nothing declared ever expanded), every answer 99acres gives read for what it
 * means, and an enquiry made into the lead capture's payload — a property or a project, a number made +91, a nameless
 * enquirer named, a masked number refused.
 *
 * The rest builds a scratch workspace database beside the real one: a sign-in 99acres refuses isn't kept; one it accepts
 * is, the password encrypted, and the last day's enquiries come in as leads marked 99acres; a second read inside the gap
 * isn't made; the next one brings only what's new; an enquirer with nothing to reach them by is recorded, not retried; a
 * sign-in 99acres stops accepting, or 99acres being down, leaves the read where it was; switched off, nothing is read,
 * and back on the reads pick up where they stopped; enquiries go to the person chosen; a new password for the same
 * account carries on; only settings.manage may connect; disconnecting forgets the password.
 *
 *   npm run check:99acres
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

const TAG = "ZZACRES";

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
  usePathname: () => "/settings/99acres",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzacres.localhost:3000" }),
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
const api = require("../src/lib/99acres/api") as typeof import("../src/lib/99acres/api");
const xml = require("../src/lib/99acres/xml") as typeof import("../src/lib/99acres/xml");
const { leadPayloadSchema } = require("../src/lib/lead-capture/intake") as typeof import("../src/lib/lead-capture/intake");
const { integrationOf } = require("../src/lib/integrations/catalogue") as typeof import("../src/lib/integrations/catalogue");
const { SETTINGS_ITEMS } = require("../src/lib/settings/catalogue") as typeof import("../src/lib/settings/catalogue");
/* eslint-enable @typescript-eslint/no-require-imports */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

type Fake = { id: string; type?: string; name?: string; email?: string; phone?: string; label?: string; project?: string; info?: string; at?: string };

/** One <Resp>, as 99acres' guide writes one: <QryDtl TblId ResType>, the listing, what they wrote, when, the property. */
const resp = (f: Fake) =>
  `<Resp><QryDtl TblId='${f.id}' ResType='${f.type ?? "S2M"}'>` +
  `<CmpctLabl><![CDATA[${f.label ?? "3 BHK Apartment for Sale in Baner, Pune"}]]></CmpctLabl>` +
  `<QryInfo><![CDATA[${f.info ?? "I am interested in this property.\r\nPlease call after 6 pm."}]]></QryInfo>` +
  `<RcvdOn>${f.at ?? "2026/12/04 10:15:00"}</RcvdOn>` +
  `<ProdId Status='Active' Type='LP-B'>R${f.id}</ProdId>` +
  // A project's name, where a connector's answer carries one (ProjName); 99acres' guide shows none.
  (f.project ? `<ProjId>P${f.id}</ProjId><ProjName>${esc(f.project)}</ProjName>` : "") +
  `</QryDtl><CntctDtl><Name>${esc(f.name ?? `${TAG} Buyer ${f.id}`)}</Name><Email>${esc(f.email ?? `buyer-${f.id.toLowerCase()}@zzacres-home.example`)}</Email>` +
  `<Phone>${esc(f.phone ?? `+91-98${f.id.replace(/\D/g, "").padStart(8, "0").slice(-8)}`)}</Phone></CntctDtl></Resp>`;

const answerOf = (...items: Fake[]) => `<?xml version="1.0" encoding="UTF-8"?><Xml ActionStatus="true">${items.length ? items.map(resp).join("") : "<Resp/>"}</Xml>`;
const failing = (message: string, code = "ERROR-0001") =>
  `<?xml version="1.0"?><Xml ActionStatus="false"><ErrorDetail><Code>${code}</Code><Message>${esc(message)}</Message></ErrorDetail></Xml>`;
const AUTH_FAILED = "Sorry the authentication does not succeed";

// ── The pure part ───────────────────────────────────────────────────────────────────────────────

function pure() {
  section("99acres' clock and windows");
  ok("a moment in IST, as 99acres writes it", api.istStamp(new Date("2026-12-04T06:30:05Z")) === "2026-12-04 12:00:05", api.istStamp(new Date("2026-12-04T06:30:05Z")));
  ok(
    "RcvdOn read as IST, with slashes or dashes",
    api.readReceivedOn("2026/12/04 11:17:14")?.toISOString() === "2026-12-04T05:47:14.000Z" && api.readReceivedOn("2026-12-04 11:17:14")?.toISOString() === "2026-12-04T05:47:14.000Z" && api.readReceivedOn("nonsense") === null,
  );
  const now = new Date("2026-12-04T06:30:00Z");
  const first = api.nextWindow(null, now);
  ok("the first read: the last 24 hours", now.getTime() - first.from.getTime() === 86_400_000 && first.to.getTime() === now.getTime());
  const next = api.nextWindow(new Date(now.getTime() - 20 * 60_000), now);
  ok("the next: from a little before the last ended, to now", next.from.getTime() === now.getTime() - 35 * 60_000 && next.to.getTime() === now.getTime());
  const behind = api.nextWindow(new Date(now.getTime() - 30 * 86_400_000), now);
  ok("far behind: a window at a time", behind.to.getTime() - behind.from.getTime() === api.MAX_WINDOW_MS);
  const ancient = api.nextWindow(new Date(now.getTime() - 400 * 86_400_000), now);
  ok("never further back than the 30 days 99acres allows", now.getTime() - ancient.from.getTime() < 30 * 86_400_000);
  ok("never more often than six reads an hour", api.MIN_GAP_MS >= 10 * 60_000 && api.PULL_EVERY_MS >= api.MIN_GAP_MS);

  section("The query");
  const q = api.queryXml("broker<1>", "p&ss'word", new Date("2026-12-03T06:30:00Z"), new Date("2026-12-04T06:30:00Z"));
  const parsed = xml.parseXml(q);
  ok(
    "the sign-in and both times, escaped, in the query 99acres reads",
    xml.textOf(parsed, "user_name") === "broker<1>" && xml.textOf(parsed, "pswd") === "p&ss'word" && xml.textOf(parsed, "start_date") === "2026-12-03 12:00:00" && xml.textOf(parsed, "end_date") === "2026-12-04 12:00:00",
    q,
  );
  ok("sent as the form's one xml field", api.requestBody("u", "p", new Date(), new Date()).get("xml")?.startsWith("<?xml") === true);

  section("Reading XML");
  const doc = xml.parseXml(`<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><A k='v &amp; w'><B>one &lt;two&gt; &#8377; &#x20B9;</B><C/><B><![CDATA[<raw> & kept]]></B><!-- note --></A>`);
  ok("attributes, entities and CDATA", xml.attrOf(doc, "K") === "v & w" && xml.findAll(doc, "b").map((b) => b.text).join("|") === "one <two> ₹ ₹|<raw> & kept", doc);
  const declared = xml.parseXml(`<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><X><Y>&e;</Y></X>`);
  ok("a declared entity is never expanded — left as written", xml.textOf(declared, "Y") === "&e;", declared);
  ok("nothing at all: no root", xml.parseXml("") === null && xml.parseXml("just text") === null);

  section("What 99acres answers");
  const two = api.readAnswer(200, answerOf({ id: "A1" }, { id: "A2", type: "ProjectResponse", project: "Zz Green Meadows" }));
  ok(
    "enquiries, by TblId, with the property's status and type",
    two.kind === "leads" && two.enquiries.length === 2 && two.enquiries[0].queryId === "A1" && two.enquiries[0].propertyId === "RA1" && two.enquiries[0].propertyStatus === "Active" && two.enquiries[0].propertyType === "LP-B" && two.enquiries[1].projectName === "Zz Green Meadows",
    two,
  );
  ok("an empty <Resp/>: none", api.readAnswer(200, answerOf()).kind === "none" && api.readAnswer(200, `<Xml ActionStatus="true"></Xml>`).kind === "none");
  const byQueryId = api.readAnswer(200, `<Xml ActionStatus="true"><Resp><QryDtl ResType="LEAD" QueryId="77"><QryInfo>Hi</QryInfo></QryDtl><CntctDtl><Name>X</Name><Phone>9876543210</Phone></CntctDtl></Resp></Xml>`);
  ok("a connector's QueryId is read as the id too", byQueryId.kind === "leads" && byQueryId.enquiries[0].queryId === "77");
  ok("'no data found': none, not a failure", api.readAnswer(200, failing("No Data Found")).kind === "none");
  const login = api.readAnswer(200, failing(AUTH_FAILED));
  ok("ERROR-0001: the sign-in, in 99acres' words", login.kind === "bad-login" && login.message === `${AUTH_FAILED} (ERROR-0001)`, login);
  const bare = api.readAnswer(200, `<Xml ActionStatus="false"><ErrorCode>ERROR-0001</ErrorCode><Message>Failed</Message></Xml>`);
  ok("…also as a bare ErrorCode", bare.kind === "bad-login", bare);
  const other = api.readAnswer(200, failing("Start date and end date difference is more than allowed", "ERROR-0003"));
  ok("anything else: an error, in 99acres' words", other.kind === "error" && /difference/.test(other.message) && /ERROR-0003/.test(other.message), other);
  ok("a page that isn't XML: an error", api.readAnswer(502, "<html><body>Bad gateway").kind === "error" && api.readAnswer(200, "Service down").kind === "error");
  ok(
    "a 200 that isn't the lead API's answer — a sign-in page, or nothing — is an error, never 'none', so no window is passed over",
    api.readAnswer(200, "<html><body><form>Sign in</form></body></html>").kind === "error" && api.readAnswer(200, "").kind === "error" && api.readAnswer(200, "<Xml><Resp/></Xml>").kind === "error",
  );
  ok("a <Resp> without a usable QueryId is passed over", api.readAnswer(200, answerOf({ id: "bad id!" })).kind === "none");

  section("An enquiry as a lead");
  const read = api.readAnswer(200, answerOf({ id: "B7", phone: "09876543210" }));
  const e = read.kind === "leads" ? read.enquiries[0] : null;
  const p = e ? api.leadPayloadOf(e) : null;
  ok("a ten-digit number with a 0 in front becomes +91", p?.phone === "+919876543210", p?.phone);
  ok("marked 99acres, interested in the listing", p?.source === "NINETY_NINE_ACRES" && p?.product_interest === "3 BHK Apartment for Sale in Baner, Pune", p);
  ok(
    "what they wrote, plainly, then what it was, its id and type, and the property",
    /^I am interested in this property\.\nPlease call after 6 pm\./.test(p?.message ?? "") && /Enquiry on 99acres \(B7, S2M\)/.test(p?.message ?? "") && /Property ID: RB7 \(Active, LP-B\)/.test(p?.message ?? ""),
    p?.message,
  );
  ok("the lead capture accepts it", !!p && leadPayloadSchema.safeParse(p).success, p && leadPayloadSchema.safeParse(p).error?.issues);
  const project = api.readAnswer(200, answerOf({ id: "B8", type: "LEAD", project: "Zz Skyline Towers", name: "" }));
  const pp = project.kind === "leads" ? api.leadPayloadOf(project.enquiries[0]) : null;
  ok("a project enquiry: interested in the project, the listing kept beside it", pp?.product_interest === "Zz Skyline Towers" && /Listing: 3 BHK/.test(pp?.message ?? "") && /Project enquiry/.test(pp?.message ?? ""), pp);
  ok("an enquirer 99acres has no name for is a '99acres Enquirer'", pp?.name === "99acres Enquirer");
  const masked = api.readAnswer(200, answerOf({ id: "B9", phone: "98XXXXXX10", email: "" }));
  ok("a masked number and no email: refused by the capture", masked.kind === "leads" && !leadPayloadSchema.safeParse(api.leadPayloadOf(masked.enquiries[0])).success);

  section("In the catalogues");
  ok("99acres is live in Settings › Integrations, set up in Settings › 99acres", integrationOf("99acres")?.status === "live" && integrationOf("99acres")?.settingsHref === "/settings/99acres");
  ok("Settings › 99acres is settings.manage's, in India, where Leads is", SETTINGS_ITEMS.some((s) => s.key === "99acres" && s.permission === "settings.manage" && s.module === "leads" && s.countryFeature === "99acres"));
}

// ── A fake 99acres ──────────────────────────────────────────────────────────────────────────────

function fake99acres(answer: () => { status?: number; body: string }) {
  const asked: { user: string; pswd: string; from: string; to: string }[] = [];
  const fetcher = (async (_input: string | URL, init?: RequestInit) => {
    const form = new URLSearchParams(String(init?.body ?? ""));
    const q = xml.parseXml(form.get("xml") ?? "");
    asked.push({ user: xml.textOf(q, "user_name"), pswd: xml.textOf(q, "pswd"), from: xml.textOf(q, "start_date"), to: xml.textOf(q, "end_date") });
    const a = answer();
    return new Response(a.body, { status: a.status ?? 200, headers: { "content-type": "text/xml" } });
  }) as typeof fetch;
  return { fetcher, asked };
}
const leadsAnswer = (...items: Fake[]) => () => ({ body: answerOf(...items) });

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
  const scratchName = `${realName}_99acres`;
  const scratchUrl = withDatabase(realUrl, scratchName);
  const real = directClient(realUrl, { max: 1 });
  const realBefore = JSON.stringify(await real.ninetyNineAcresConnection.findMany().catch(() => "not migrated"));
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
  const realAfter = JSON.stringify(await real.ninetyNineAcresConnection.findMany().catch(() => "not migrated"));
  await real.$disconnect();
  ok("its 99acres connection is as it was", realAfter === realBefore);
  console.log(failures === 0 ? `\nAll ${passes} 99acres checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

async function run(scratchUrl: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const { decryptSecret } = require("../src/lib/crypto") as typeof import("../src/lib/crypto");
  const s = require("../src/lib/99acres/server") as typeof import("../src/lib/99acres/server");
  const actions = require("../src/actions/99acres") as typeof import("../src/actions/99acres");
  const integrations = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
  const { NinetyNineAcresSettings } = require("../src/components/settings/99acres-settings") as typeof import("../src/components/settings/99acres-settings");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const tenant = {
    id: randomUUID(),
    slug: "zzacres",
    name: "zzacres",
    status: "ACTIVE" as const,
    dbUrl: scratchUrl,
    primaryHost: "zzacres.localhost",
    hosts: ["zzacres.localhost"],
    source: "env" as const,
    isDefault: false,
    keyBundleCipher: null,
    country: "IN",
    timezone: "Asia/Kolkata",
    entitlements: { v: 1 as const, all: true, modules: [], seats: null, copilotTokens: null, customDomains: null, plans: [] },
    holdReason: null,
  } as unknown as Tenant;

  const leadsFrom = () => db.lead.count({ where: { source: "NINETY_NINE_ACRES" } });
  const PASSWORD = "Zz-Secret&<1>";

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
    const repTry = await actions.connect99acresAction("zzbroker", PASSWORD);
    ok("a rep may not connect", !repTry.ok && /settings/.test(repTry.ok ? "" : repTry.error), repTry);
    actor = owner;
    ok("no username or no password is refused without asking 99acres", !(await s.connect99acres("", PASSWORD, owner.id)).ok && !(await s.connect99acres("zzbroker", "", owner.id)).ok);
    const refusing = fake99acres(() => ({ body: failing(AUTH_FAILED) }));
    const refused = await s.connect99acres("zzbroker", "wrong", owner.id, { fetcher: refusing.fetcher });
    ok("a sign-in 99acres refuses isn't kept, and says 99acres' words", !refused.ok && refused.error.includes(AUTH_FAILED) && (await db.ninetyNineAcresConnection.count()) === 0, refused);

    const t0 = new Date();
    const accepting = fake99acres(leadsAnswer({ id: "Q1" }, { id: "Q2", type: "LEAD", project: "Zz Green Meadows", email: "" }));
    const connected = await s.connect99acres("zzbroker", PASSWORD, owner.id, { fetcher: accepting.fetcher, now: t0 });
    ok("one it accepts is kept, and the last day's enquiries come in", connected.ok && connected.brought === 2, connected);
    const row = await db.ninetyNineAcresConnection.findUniqueOrThrow({ where: { id: "default" } });
    ok("the password is kept encrypted", row.passwordEnc !== PASSWORD && (await decryptSecret(row.passwordEnc)) === PASSWORD && row.userName === "zzbroker");
    ok("it asked with the sign-in, for the last 24 hours, IST", accepting.asked[0]?.user === "zzbroker" && accepting.asked[0]?.pswd === PASSWORD && accepting.asked[0]?.to === api.istStamp(t0) && accepting.asked[0]?.from === api.istStamp(new Date(t0.getTime() - 86_400_000)), accepting.asked[0]);
    const lead = await db.lead.findFirst({ where: { source: "NINETY_NINE_ACRES", title: { contains: "Green Meadows" } }, select: { title: true, sourceDetail: true, contact: { select: { phone: true, email: true } } } });
    ok("a lead marked 99acres, titled for the project and the buyer", !!lead && lead.title.includes(`${TAG} Buyer Q2`) && /99acres · Project enquiry/.test(lead.sourceDetail ?? ""), lead);
    const q2 = await db.ninetyNineAcresEnquiry.findUnique({ where: { queryId: "Q2" } });
    ok("each enquiry recorded once, with the lead it made", q2?.outcome === "created" && !!q2.leadId && q2.kind === "LEAD" && (await db.ninetyNineAcresEnquiry.count()) === 2, q2);

    section("Reading");
    ok("not again within ten minutes — six reads an hour", (await s.pull99acres({ fetcher: accepting.fetcher, now: new Date(t0.getTime() + 60_000), soon: true })).ran === false);
    ok("nor within fifteen, on the heartbeat's own", (await s.pull99acres({ fetcher: accepting.fetcher, now: new Date(t0.getTime() + 10 * 60_000) })).ran === false);
    const t1 = new Date(t0.getTime() + 16 * 60_000);
    const later = fake99acres(leadsAnswer({ id: "Q1" }, { id: "Q2", type: "LEAD", project: "Zz Green Meadows", email: "" }, { id: "Q3" }));
    const second = await s.pull99acres({ fetcher: later.fetcher, now: t1 });
    ok("the next read brings only what's new", second.ran && second.brought === 1 && second.seen === 2 && (await leadsFrom()) === 3, second);
    ok("…from a little before the last read ended", later.asked[0]?.from === api.istStamp(new Date(t0.getTime() - api.OVERLAP_MS)), later.asked[0]);

    section("Ones that can't be leads");
    const t2 = new Date(t1.getTime() + 16 * 60_000);
    const nobody = await s.pull99acres({ fetcher: fake99acres(leadsAnswer({ id: "Q5", phone: "98XXXXXX10", email: "" })).fetcher, now: t2 });
    const skipped = await db.ninetyNineAcresEnquiry.findUnique({ where: { queryId: "Q5" } });
    ok("nothing to reach them by: recorded as skipped, with why — not retried, no lead", nobody.ran && skipped?.outcome === "skipped" && /email or phone/.test(skipped.note ?? "") && (await leadsFrom()) === 3, skipped);

    section("A sign-in 99acres stops accepting");
    const before = (await db.ninetyNineAcresConnection.findUniqueOrThrow({ where: { id: "default" } })).pulledThrough;
    const t3 = new Date(t2.getTime() + 16 * 60_000);
    const expired = await s.pull99acres({ fetcher: fake99acres(() => ({ body: failing(AUTH_FAILED) })).fetcher, now: t3 });
    const afterExpired = await db.ninetyNineAcresConnection.findUniqueOrThrow({ where: { id: "default" } });
    ok("the read stays where it was, and says to enter the new password", expired.ran && /new one here/.test(expired.error ?? "") && afterExpired.pulledThrough?.getTime() === before?.getTime(), expired);
    const card = (await integrations.getIntegrationCards()).find((c) => c.key === "99acres");
    ok("its card in Settings › Integrations says to look", card?.state === "connected" && /last read failed/.test(card.note ?? ""), card);
    const t3b = new Date(t3.getTime() + 16 * 60_000);
    const down = await s.pull99acres({ fetcher: (async () => { throw new Error("socket hang up"); }) as typeof fetch, now: t3b });
    ok("99acres unreachable: said so, the read stays where it was", down.ran && /couldn't be reached/.test(down.error ?? "") && (await db.ninetyNineAcresConnection.findUniqueOrThrow({ where: { id: "default" } })).pulledThrough?.getTime() === before?.getTime(), down);

    section("Switched off");
    ok("the owner switches 99acres off", (await integrations.setIntegrationEnabled("99acres", false)).ok);
    const t4 = new Date(t3b.getTime() + 16 * 60_000);
    const offRead = fake99acres(leadsAnswer({ id: "Q6" }));
    ok("no read is made", (await s.pull99acres({ fetcher: offRead.fetcher, now: t4 })).ran === false && offRead.asked.length === 0);
    const offConnect = await actions.connect99acresAction("zzbroker", PASSWORD);
    ok("nor can it be connected", !offConnect.ok && /switched off/.test(offConnect.ok ? "" : offConnect.error));
    ok("back on", (await integrations.setIntegrationEnabled("99acres", true)).ok);
    const backRead = fake99acres(leadsAnswer({ id: "Q6" }, { id: "Q7" }));
    const resumed = await s.pull99acres({ fetcher: backRead.fetcher, now: t4 });
    ok("the read picks up where it stopped — both brought in", resumed.ran && resumed.brought === 2 && backRead.asked[0]?.from === api.istStamp(new Date((before?.getTime() ?? 0) - api.OVERLAP_MS)), { resumed, asked: backRead.asked[0] });

    section("Who enquiries go to");
    const toRep = await actions.set99acresOwnerAction(rep.id);
    ok("the owner sends them all to the rep", toRep.ok, toRep);
    const t5 = new Date(t4.getTime() + 16 * 60_000);
    await s.pull99acres({ fetcher: fake99acres(leadsAnswer({ id: "Q8" })).fetcher, now: t5 });
    const repLead = await db.ninetyNineAcresEnquiry.findUnique({ where: { queryId: "Q8" }, select: { leadId: true } });
    const assigned = repLead?.leadId ? await db.lead.findUnique({ where: { id: repLead.leadId }, select: { ownerUserId: true } }) : null;
    ok("the next one is the rep's", assigned?.ownerUserId === rep.id, assigned);
    ok("someone who isn't a user can't be chosen", !(await actions.set99acresOwnerAction("nope")).ok);

    section("A new password for the same account");
    const t6 = new Date(t5.getTime() + 16 * 60_000);
    const through = (await db.ninetyNineAcresConnection.findUniqueOrThrow({ where: { id: "default" } })).pulledThrough;
    const renewed = await s.connect99acres("ZZBROKER", "Zz-New-Password", owner.id, { fetcher: fake99acres(leadsAnswer()).fetcher, now: t6 });
    const afterRenew = await db.ninetyNineAcresConnection.findUniqueOrThrow({ where: { id: "default" } });
    ok("kept, and the reads go on from where they were", renewed.ok && afterRenew.pulledThrough?.getTime() === through?.getTime() && (await decryptSecret(afterRenew.passwordEnc)) === "Zz-New-Password", { renewed, through, now: afterRenew.pulledThrough });

    section("The page");
    const settings = await actions.settings99acres();
    ok("Settings › 99acres's view", settings.ok && settings.data.connected && settings.data.userName === "ZZBROKER" && settings.data.brought.total >= 6 && settings.data.people.length >= 2, settings.ok ? settings.data : settings);
    if (settings.ok) {
      const html = await renderHtml(createElement(NinetyNineAcresSettings, { view: settings.data }));
      const words = textOf(html);
      ok(
        "drawn: connected as the account, read now, who they go to — and never the password",
        ["Connected as ZZBROKER", "Read now", "Who enquiries go to", "Disconnect"].every((w) => words.includes(w)) && !html.includes("Zz-New-Password") && !html.includes(PASSWORD),
        words.slice(0, 400),
      );
    }
    actor = rep;
    ok("a rep can't open it", !(await actions.settings99acres()).ok);
    actor = owner;
    const gone = await actions.disconnect99acresAction();
    const afterGone = await db.ninetyNineAcresConnection.findUniqueOrThrow({ where: { id: "default" } });
    ok("disconnected: the password gone, nothing read, the username kept to show", gone.ok && !(await s.setup99acres()).connected && afterGone.passwordEnc === "" && (await s.pull99acres({ now: new Date(t6.getTime() + 20 * 60_000) })).ran === false && (await s.setup99acres()).userName === "ZZBROKER");
    ok("its leads stay", (await leadsFrom()) >= 6);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
