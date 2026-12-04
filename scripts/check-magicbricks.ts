/**
 * check:magicbricks — MagicBricks (owner, 4 Dec 2026): src/lib/magicbricks, src/actions/magicbricks.ts and the push
 * route, against a fake MagicBricks — no real account, nothing sent anywhere.
 *
 * The pure part: IST dates and clocks as the Pull API wants them, the one-day window each read asks for, the key read
 * from what an admin pastes (a key, or MagicBricks' whole URL — and no other host), every answer the Pull API might
 * give read for what it means, fields found by the names MagicBricks has been seen to use, a pushed body in any shape
 * it might come, and an enquiry made into the lead capture's payload.
 *
 * The rest builds a scratch workspace database beside the real one: a key MagicBricks refuses isn't kept; one it
 * accepts is, encrypted, and today's enquiries come in as leads marked MagicBricks; a second read inside the gap isn't
 * made; the next brings only what's new; one with no id is kept once by its fingerprint; a refused key, or MagicBricks
 * down, leaves the read where it was; switched off, nothing is read or kept, and back on the reads pick up; the push
 * address is made on asking, takes JSON, forms, XML and query strings, keeps each enquiry once — whichever way it came
 * first — and turned off answers 404; enquiries go to the person chosen; removing the key leaves the push working;
 * only settings.manage may open it.
 *
 *   npm run check:magicbricks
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

const TAG = "ZZMAGIC";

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
  usePathname: () => "/settings/magicbricks",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzmagic.localhost:3000" }),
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
const api = require("../src/lib/magicbricks/api") as typeof import("../src/lib/magicbricks/api");
const { leadPayloadSchema } = require("../src/lib/lead-capture/intake") as typeof import("../src/lib/lead-capture/intake");
const { integrationOf } = require("../src/lib/integrations/catalogue") as typeof import("../src/lib/integrations/catalogue");
const { SETTINGS_ITEMS } = require("../src/lib/settings/catalogue") as typeof import("../src/lib/settings/catalogue");
/* eslint-enable @typescript-eslint/no-require-imports */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

type Fake = { id?: string; name?: string; mobile?: string; email?: string; msg?: string; project?: string; subject?: string; type?: string; at?: string };

const mobileFor = (seed: string) => `98${seed.replace(/\D/g, "").padStart(8, "0").slice(-8)}`;

/** One record as a CRM's mapping of the Pull API names them: id, name, mobile, email, msg, city, subject — and a date. */
const record = (f: Fake) =>
  `<Lead>${f.id !== undefined ? `<Id>${esc(f.id)}</Id>` : ""}` +
  `<Name>${esc(f.name ?? `${TAG} Buyer ${f.id ?? "x"}`)}</Name>` +
  `<Mobile>${esc(f.mobile ?? mobileFor(f.id ?? "1"))}</Mobile>` +
  `<Email>${esc(f.email ?? `buyer-${(f.id ?? "x").toLowerCase()}@zzmagic-home.example`)}</Email>` +
  `<Msg><![CDATA[${f.msg ?? "I am interested in this property.\r\nPlease call after 6 pm."}]]></Msg>` +
  `<City>Pune</City><Address>Baner</Address>` +
  (f.project ? `<ProjectName>${esc(f.project)}</ProjectName>` : "") +
  `<Subject>${esc(f.subject ?? "3 BHK Apartment for Sale in Baner, Pune")}</Subject>` +
  `<PID>P${esc(f.id ?? "0")}</PID><ResponseType>${esc(f.type ?? "lead")}</ResponseType>` +
  (f.at === "" ? "" : `<Date>${esc(f.at ?? "2026-12-04 10:15:00")}</Date>`) +
  `<Account>zz-account-secret</Account></Lead>`;

const answerOf = (...items: Fake[]) => `<?xml version="1.0" encoding="UTF-8"?><Leads>${items.map(record).join("")}</Leads>`;

// ── The pure part ───────────────────────────────────────────────────────────────────────────────

function pure() {
  section("MagicBricks' clock and windows");
  const parts = api.istParts(new Date("2026-12-04T06:30:05Z"));
  ok("a moment's IST date and clock, as the Pull API wants them", parts.date === "20261204" && parts.time === "120005", parts);
  ok("the IST midnight of a moment that's already tomorrow in India", api.istMidnight(new Date("2026-12-04T20:00:00Z")).toISOString() === "2026-12-04T18:30:00.000Z");
  const now = new Date("2026-12-04T06:30:00Z"); // 12:00 IST
  const midnight = api.istMidnight(now);
  const first = api.nextWindow(null, now);
  ok("the first read: today, from midnight", first.from.getTime() === midnight.getTime() && first.to.getTime() === now.getTime(), first);
  const next = api.nextWindow(new Date(now.getTime() - 20 * 60_000), now);
  ok("the next: from a little before the last ended, to now", next.from.getTime() === now.getTime() - 35 * 60_000 && next.to.getTime() === now.getTime(), next);
  const early = api.nextWindow(new Date(midnight.getTime() + 5 * 60_000), now);
  ok("…never back into yesterday", early.from.getTime() === midnight.getTime(), early);
  const dayEnd = new Date(midnight.getTime() - 1000);
  const afterDay = api.nextWindow(dayEnd, now);
  ok("a day read to its end: the next starts at the next midnight", afterDay.from.getTime() === midnight.getTime(), afterDay);
  const behind = api.nextWindow(new Date(now.getTime() - 3 * 86_400_000), now);
  ok(
    "far behind: one IST day at a time, to that day's end",
    api.istParts(behind.from).date === api.istParts(behind.to).date && api.istParts(behind.to).time === "235959" && behind.to.getTime() < now.getTime(),
    behind,
  );
  const ancient = api.nextWindow(new Date(now.getTime() - 400 * 86_400_000), now);
  ok("never further back than a week", now.getTime() - ancient.from.getTime() <= api.MAX_HISTORY_MS);
  ok("read every fifteen minutes; on demand, five apart", api.PULL_EVERY_MS === 15 * 60_000 && api.MIN_GAP_MS === 5 * 60_000);

  section("The key");
  const fromUrl = api.readKeyInput("http://rating.magicbricks.com/mbRating/download.xml?key=Ab+cd/Ef%3D%3D&startDate=20260101&endDate=20260101&startTime=000000&endTime=235959");
  ok("the whole Pull API URL: the key as written — a + stays a +", fromUrl?.key === "Ab+cd/Ef==" && fromUrl.base === "http://rating.magicbricks.com/mbRating/download.xml", fromUrl);
  const withMore = api.readKeyInput("https://api.magicbricks.com/leads/pull.xml?key=ZzKey12345678&format=xml");
  ok("another MagicBricks host, and the URL's other settings, kept", withMore?.base === "https://api.magicbricks.com/leads/pull.xml?format=xml" && withMore.key === "ZzKey12345678", withMore);
  ok(
    "a URL anywhere but MagicBricks is refused — so the key can't be sent elsewhere",
    api.readKeyInput("https://evil.example/download.xml?key=ZzKey12345678") === null &&
      api.readKeyInput("https://magicbricks.com.evil.example/x?key=ZzKey12345678") === null &&
      api.readKeyInput("https://notmagicbricks.com/x?key=ZzKey12345678") === null,
  );
  const bare = api.readKeyInput("  ZzKey1234%2B5678%3D  ");
  ok("a key on its own, URL-encoded or not, read against MagicBricks' address", bare?.key === "ZzKey1234+5678=" && bare.base === api.DEFAULT_PULL_URL, bare);
  ok("too short, or with spaces in it: not a key", api.readKeyInput("short") === null && api.readKeyInput("two words here") === null && api.readKeyInput("") === null);
  ok("only its last four are ever shown", api.keyHint("ZzKey12345678") === "••••5678");
  const asked = new URL(api.pullUrl(api.DEFAULT_PULL_URL, "Ab+cd/Ef==", new Date("2026-12-04T03:30:00Z"), new Date("2026-12-04T06:30:00Z")));
  ok(
    "the read asks for one date, from one clock to another, the key encoded",
    asked.searchParams.get("key") === "Ab+cd/Ef==" &&
      asked.search.includes("key=Ab%2Bcd%2FEf%3D%3D") &&
      asked.searchParams.get("startDate") === "20261204" &&
      asked.searchParams.get("endDate") === "20261204" &&
      asked.searchParams.get("startTime") === "090000" &&
      asked.searchParams.get("endTime") === "120000",
    asked.toString(),
  );

  section("What the Pull API answers");
  const two = api.readPullAnswer(200, answerOf({ id: "MB1" }, { id: "MB2", project: "Zz Green Meadows", type: "call" }));
  ok(
    "enquiries, each by its fields",
    two.kind === "leads" &&
      two.enquiries.length === 2 &&
      two.enquiries[0].id === "MB1" &&
      two.enquiries[0].phone === mobileFor("MB1") &&
      two.enquiries[0].city === "Pune" &&
      two.enquiries[0].propertyId === "PMB1" &&
      two.enquiries[1].project === "Zz Green Meadows" &&
      two.enquiries[1].kind === "call" &&
      two.enquiries[0].at?.toISOString() === "2026-12-04T04:45:00.000Z",
    two,
  );
  ok("the account's own id is never kept, even in the description", two.kind === "leads" && !JSON.stringify(two.enquiries).includes("zz-account-secret"));
  const attrs = api.readPullAnswer(200, `<response><lead id="MB9" name="Zz Attr" mobile="9876500001" emailid="a@zzmagic-home.example"/></response>`);
  ok("…or as a record's attributes", attrs.kind === "leads" && attrs.enquiries[0].id === "MB9" && attrs.enquiries[0].email === "a@zzmagic-home.example", attrs);
  ok("none: an empty list, or 'no records found'", api.readPullAnswer(200, "<Leads></Leads>").kind === "none" && api.readPullAnswer(200, "<Response><Message>No records found</Message></Response>").kind === "none");
  const badXml = api.readPullAnswer(200, "<Response><Error>Invalid Key</Error></Response>");
  ok("'Invalid Key': the key, in MagicBricks' words", badXml.kind === "bad-key" && /Invalid Key/.test(badXml.message), badXml);
  ok("a 401, or plain text about the key: the key", api.readPullAnswer(401, "").kind === "bad-key" && api.readPullAnswer(200, "Key is invalid").kind === "bad-key");
  const failed = api.readPullAnswer(200, "<Response><Error>Internal processing failed</Error></Response>");
  ok("anything else failing: an error, in its words", failed.kind === "error" && /processing failed/.test(failed.message), failed);
  ok(
    "a page, a 5xx, plain text or nothing: an error, never 'none', so no window is passed over",
    api.readPullAnswer(200, "<html><body>Sign in</body></html>").kind === "error" &&
      api.readPullAnswer(502, "Bad gateway").kind === "error" &&
      api.readPullAnswer(200, "Service down").kind === "error" &&
      api.readPullAnswer(200, "").kind === "error",
  );
  ok("a record with nothing to reach them by isn't one", api.readPullAnswer(200, `<Leads><Lead><Id>MB3</Id><Msg>Hi</Msg><City>Pune</City></Lead></Leads>`).kind === "none");

  section("Fields, whatever MagicBricks calls them");
  const loose = api.enquiryOf({ Contact_No: "+91-98765 43210", EMAIL_ID: "Zz@Example.TEST", "Customer Name": "Zz Loose", responseType: "chat", Key: "secret-key", Budget: "1.2 Cr", Lead_ID: "bad id!" });
  ok(
    "names matched whatever their case, with _, - and spaces ignored; unknown ones kept; a key never",
    loose?.phone === "+91-98765 43210" && loose.email === "Zz@Example.TEST" && loose.name === "Zz Loose" && loose.kind === "chat" && loose.extra.some(([k, v]) => k === "Budget" && v === "1.2 Cr") && !loose.extra.some(([k]) => /key/i.test(k)),
    loose,
  );
  ok("an id that isn't one is dropped, not trusted", loose?.id === "");
  ok("nothing to reach them by, and no name: not an enquiry", api.enquiryOf({ city: "Pune", msg: "hi" }) === null);
  ok(
    "dates as MagicBricks might write them, read as IST",
    api.readDate("2026-12-04 10:15:00")?.toISOString() === "2026-12-04T04:45:00.000Z" &&
      api.readDate("04/12/2026 10:15 PM")?.toISOString() === "2026-12-04T16:45:00.000Z" &&
      api.readDate("20261204101500")?.toISOString() === "2026-12-04T04:45:00.000Z" &&
      api.readDate("2026/12/04")?.toISOString() === "2026-12-03T18:30:00.000Z" &&
      api.readDate("yesterday") === null,
  );

  section("What MagicBricks pushes");
  const q = new URLSearchParams();
  const json = api.readPushBody(JSON.stringify({ name: "Zz Json", mobile: "9876500002", remark: "Call me", project: "Zz Towers", pid: "P77" }), q);
  ok("JSON", json.length === 1 && json[0].name === "Zz Json" && json[0].message === "Call me" && json[0].project === "Zz Towers" && json[0].propertyId === "P77", json);
  const wrapped = api.readPushBody(JSON.stringify({ status: "ok", data: { name: "Zz Wrapped", email: "w@zzmagic-home.example" } }), q);
  ok("JSON with the enquiry inside a wrapper", wrapped.length === 1 && wrapped[0].name === "Zz Wrapped", wrapped);
  ok("a JSON list: each of them", api.readPushBody(JSON.stringify([{ name: "A", mobile: "9876500003" }, { name: "B", mobile: "9876500004" }]), q).length === 2);
  const form = api.readPushBody("name=Zz+Form&mobile=9876500005&responsetype=lead&source=MB+App", q);
  ok("a form", form.length === 1 && form[0].name === "Zz Form" && form[0].source === "MB App", form);
  const xmlPush = api.readPushBody(`<lead><name>Zz Xml</name><mobile>9876500006</mobile></lead>`, q);
  ok("XML", xmlPush.length === 1 && xmlPush[0].name === "Zz Xml", xmlPush);
  const queryOnly = api.readPushBody("", new URLSearchParams("name=Zz+Query&mobile=9876500007&id=MBQ1"));
  ok("only the address's query string", queryOnly.length === 1 && queryOnly[0].id === "MBQ1", queryOnly);
  const merged = api.readPushBody(JSON.stringify({ name: "Zz Merge", mobile: "9876500008" }), new URLSearchParams("project=Zz+From+Query"));
  ok("a body's enquiry, filled in by the query string", merged[0]?.project === "Zz From Query" && merged[0].name === "Zz Merge", merged);
  ok("nothing that's an enquiry: none", api.readPushBody("{not json", q).length === 0 && api.readPushBody("hello", q).length === 0 && api.readPushBody(JSON.stringify({ ping: true }), q).length === 0);

  section("An enquiry as a lead");
  const read = api.readPullAnswer(200, answerOf({ id: "B7", mobile: "09876543210" }));
  const e = read.kind === "leads" ? read.enquiries[0] : null;
  const p = e ? api.leadPayloadOf(e) : null;
  ok("a ten-digit number with a 0 in front becomes +91", p?.phone === "+919876543210", p?.phone);
  ok("…and one with 91 in front", api.phoneOf("919876543210") === "+919876543210" && api.phoneOf("98XXXXXX10") === "");
  ok("marked MagicBricks, interested in the listing, in India", p?.source === "MAGICBRICKS" && p?.product_interest === "3 BHK Apartment for Sale in Baner, Pune" && p.city === "Pune" && p.country === "India", p);
  ok(
    "what they wrote, plainly, then what it was, its id, the property and where",
    /^I am interested in this property\.\nPlease call after 6 pm\./.test(p?.message ?? "") && /Enquiry on MagicBricks \(B7\)\./.test(p?.message ?? "") && /Property ID: PB7/.test(p?.message ?? "") && /Address: Baner/.test(p?.message ?? ""),
    p?.message,
  );
  ok("the lead capture accepts it", !!p && leadPayloadSchema.safeParse(p).success, p && leadPayloadSchema.safeParse(p).error?.issues);
  const project = api.readPullAnswer(200, answerOf({ id: "B8", project: "Zz Skyline Towers", name: "", type: "call" }));
  const pp = project.kind === "leads" ? api.leadPayloadOf(project.enquiries[0]) : null;
  ok("a project enquiry: interested in the project, the listing's subject beside it", pp?.product_interest === "Zz Skyline Towers" && /Subject: 3 BHK/.test(pp?.message ?? "") && /Project enquiry/.test(pp?.message ?? "") && /Response type: call/.test(pp?.message ?? ""), pp);
  ok("an enquirer MagicBricks has no name for is a 'MagicBricks Enquirer'", pp?.name === "MagicBricks Enquirer");

  section("The same enquiry, by its fingerprint");
  const base = api.enquiryOf({ name: "Zz Fp", mobile: "9876500009", msg: "Call me", project: "Zz Towers", date: "2026-12-04 10:15:00" })!;
  const noTime = { ...base, at: null };
  const sameDay = new Date("2026-12-04T10:00:00Z");
  ok("with or without its time, on the same day: the same", api.fingerprintSource(base, sameDay) === api.fingerprintSource(noTime, sameDay));
  ok("another day: another enquiry", api.fingerprintSource(noTime, sameDay) !== api.fingerprintSource(noTime, new Date("2026-12-05T10:00:00Z")));
  ok("another message: another enquiry", api.fingerprintSource(base, sameDay) !== api.fingerprintSource({ ...base, message: "Send the brochure" }, sameDay));

  section("In the catalogues");
  ok("MagicBricks is live in Settings › Integrations, set up in Settings › MagicBricks", integrationOf("magicbricks")?.status === "live" && integrationOf("magicbricks")?.settingsHref === "/settings/magicbricks");
  ok("…and says what switching it off does", /week/.test(integrationOf("magicbricks")?.offEffect ?? ""));
  ok("Settings › MagicBricks is settings.manage's, in India, where Leads is", SETTINGS_ITEMS.some((s) => s.key === "magicbricks" && s.permission === "settings.manage" && s.module === "leads" && s.countryFeature === "magicbricks"));
}

// ── A fake MagicBricks ──────────────────────────────────────────────────────────────────────────

function fakeMagicbricks(answer: () => { status?: number; body: string }) {
  const asked: URL[] = [];
  const fetcher = (async (input: string | URL) => {
    asked.push(new URL(String(input)));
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
  const scratchName = `${realName}_magicbricks`;
  const scratchUrl = withDatabase(realUrl, scratchName);
  const real = directClient(realUrl, { max: 1 });
  const realBefore = JSON.stringify(await real.magicbricksConnection.findMany().catch(() => "not migrated"));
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
  const realAfter = JSON.stringify(await real.magicbricksConnection.findMany().catch(() => "not migrated"));
  await real.$disconnect();
  ok("its MagicBricks connection is as it was", realAfter === realBefore);
  console.log(failures === 0 ? `\nAll ${passes} MagicBricks checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

async function run(scratchUrl: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const { decryptSecret } = require("../src/lib/crypto") as typeof import("../src/lib/crypto");
  const s = require("../src/lib/magicbricks/server") as typeof import("../src/lib/magicbricks/server");
  const actions = require("../src/actions/magicbricks") as typeof import("../src/actions/magicbricks");
  const integrations = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
  const route = require("../src/app/api/magicbricks/push/[token]/route") as typeof import("../src/app/api/magicbricks/push/[token]/route");
  const { MagicbricksSettings } = require("../src/components/settings/magicbricks-settings") as typeof import("../src/components/settings/magicbricks-settings");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const tenant = {
    id: randomUUID(),
    slug: "zzmagic",
    name: "zzmagic",
    status: "ACTIVE" as const,
    dbUrl: scratchUrl,
    primaryHost: "zzmagic.localhost",
    hosts: ["zzmagic.localhost"],
    source: "env" as const,
    isDefault: false,
    keyBundleCipher: null,
    country: "IN",
    timezone: "Asia/Kolkata",
    entitlements: { v: 1 as const, all: true, modules: [], seats: null, copilotTokens: null, customDomains: null, plans: [] },
    holdReason: null,
  } as unknown as Tenant;

  const ADDRESS = "http://zzmagic.localhost";
  const post = (token: string, body: string, contentType: string, query = "") =>
    route.POST(new Request(`${ADDRESS}/api/magicbricks/push/${token}${query}`, { method: "POST", body, headers: { "content-type": contentType } }), { params: Promise.resolve({ token }) });
  const get = (token: string, query: string) => route.GET(new Request(`${ADDRESS}/api/magicbricks/push/${token}${query}`), { params: Promise.resolve({ token }) });
  const leadsFrom = () => db.lead.count({ where: { source: "MAGICBRICKS" } });
  const KEY = "ZzMagicKey+12345/678==";
  const URL_PASTED = `http://rating.magicbricks.com/mbRating/download.xml?key=${encodeURIComponent(KEY)}&startDate=20260101`;
  // Noon in India today: every read below falls in one IST day.
  const t0 = new Date(api.istMidnight(new Date()).getTime() + 12 * 3_600_000);
  const later = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);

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

    section("Before anything is set up");
    ok("the push route knows no address", (await post("A".repeat(32), "{}", "application/json")).status === 404);
    ok("nothing to read", (await s.pullMagicbricks({ now: t0 })).ran === false && !(await s.setupMagicbricks()).connected);

    section("The Pull API key");
    actor = rep;
    const repTry = await actions.connectMagicbricksKeyAction(URL_PASTED);
    ok("a rep may not connect", !repTry.ok && /settings/.test(repTry.ok ? "" : repTry.error), repTry);
    actor = owner;
    const never = fakeMagicbricks(leadsAnswer());
    ok(
      "something that isn't a key, or a URL elsewhere, is refused without asking anyone",
      !(await s.connectMagicbricksKey("short", owner.id, { fetcher: never.fetcher })).ok &&
        !(await s.connectMagicbricksKey("https://evil.example/download.xml?key=ZzKey12345678", owner.id, { fetcher: never.fetcher })).ok &&
        never.asked.length === 0,
    );
    const refused = await s.connectMagicbricksKey(URL_PASTED, owner.id, { fetcher: fakeMagicbricks(() => ({ body: "<Response><Error>Invalid Key</Error></Response>" })).fetcher, now: t0 });
    ok("a key MagicBricks refuses isn't kept, and says MagicBricks' words", !refused.ok && /Invalid Key/.test(refused.error) && (await db.magicbricksConnection.count()) === 0, refused);

    const accepting = fakeMagicbricks(leadsAnswer({ id: "MB1" }, { id: "MB2", project: "Zz Green Meadows", email: "" }));
    const connected = await s.connectMagicbricksKey(URL_PASTED, owner.id, { fetcher: accepting.fetcher, now: t0 });
    ok("one it accepts is kept, and today's enquiries come in", connected.ok && connected.brought === 2, connected);
    const row = await db.magicbricksConnection.findUniqueOrThrow({ where: { id: "default" } });
    ok("the key is kept encrypted", !row.keyUrlEnc.includes(KEY) && JSON.parse(await decryptSecret(row.keyUrlEnc)).key === KEY);
    const a0 = accepting.asked[0];
    ok(
      "it asked MagicBricks with the key, for today from midnight, IST",
      a0?.host === "rating.magicbricks.com" && a0.searchParams.get("key") === KEY && a0.searchParams.get("startDate") === api.istParts(t0).date && a0.searchParams.get("startTime") === "000000" && a0.searchParams.get("endTime") === "120000",
      a0?.toString(),
    );
    ok("…and not with the pasted URL's old window", a0?.searchParams.getAll("startDate").length === 1);
    const lead = await db.lead.findFirst({ where: { source: "MAGICBRICKS", title: { contains: "Green Meadows" } }, select: { title: true, sourceDetail: true, contact: { select: { phone: true } } } });
    ok("a lead marked MagicBricks, titled for the project and the buyer", !!lead && lead.title.includes(`${TAG} Buyer MB2`) && /MagicBricks · Project enquiry/.test(lead.sourceDetail ?? ""), lead);
    const mb2 = await db.magicbricksEnquiry.findUnique({ where: { enquiryKey: "id:MB2" } });
    ok("each enquiry recorded once, by MagicBricks' id, with the lead it made", mb2?.outcome === "created" && !!mb2.leadId && mb2.via === "pull" && (await db.magicbricksEnquiry.count()) === 2, mb2);

    section("Reading");
    ok("not again within five minutes, on demand", (await s.pullMagicbricks({ fetcher: accepting.fetcher, now: later(2), soon: true })).ran === false);
    ok("nor within fifteen, on the heartbeat's own", (await s.pullMagicbricks({ fetcher: accepting.fetcher, now: later(10) })).ran === false);
    const second = fakeMagicbricks(leadsAnswer({ id: "MB1" }, { id: "MB2", project: "Zz Green Meadows", email: "" }, { id: "MB3" }));
    const next = await s.pullMagicbricks({ fetcher: second.fetcher, now: later(16) });
    ok("the next read brings only what's new", next.ran && next.brought === 1 && next.seen === 2 && (await leadsFrom()) === 3, next);
    ok("…from a little before the last read ended", second.asked[0]?.searchParams.get("startTime") === api.istParts(new Date(t0.getTime() - api.OVERLAP_MS)).time, second.asked[0]?.toString());

    section("An enquiry with no id");
    const noId: Fake = { id: undefined, name: `${TAG} No Id`, mobile: "9876511111", email: "noid@zzmagic-home.example", at: "" };
    const third = await s.pullMagicbricks({ fetcher: fakeMagicbricks(leadsAnswer(noId)).fetcher, now: later(32) });
    const again = await s.pullMagicbricks({ fetcher: fakeMagicbricks(leadsAnswer(noId)).fetcher, now: later(48) });
    const fp = await db.magicbricksEnquiry.findFirst({ where: { enquiryKey: { startsWith: "fp:" } } });
    ok("kept once, by its fingerprint, however often it's listed", third.ran && third.brought === 1 && again.ran && again.seen === 1 && again.brought === 0 && !!fp, { third, again });

    section("Ones that can't be leads");
    const masked = await s.pullMagicbricks({ fetcher: fakeMagicbricks(leadsAnswer({ id: "MB5", mobile: "98XXXXXX10", email: "" })).fetcher, now: later(64) });
    const skipped = await db.magicbricksEnquiry.findUnique({ where: { enquiryKey: "id:MB5" } });
    ok("nothing to reach them by: recorded as skipped, with why — not retried, no lead", masked.ran && skipped?.outcome === "skipped" && /email or phone/.test(skipped.note ?? "") && (await leadsFrom()) === 4, skipped);

    section("A key MagicBricks stops accepting");
    const before = (await db.magicbricksConnection.findUniqueOrThrow({ where: { id: "default" } })).pulledThrough;
    const expired = await s.pullMagicbricks({ fetcher: fakeMagicbricks(() => ({ status: 401, body: "Unauthorized" })).fetcher, now: later(80) });
    const afterExpired = await db.magicbricksConnection.findUniqueOrThrow({ where: { id: "default" } });
    ok("the read stays where it was, and says to ask for the current key", expired.ran && /account manager/.test(expired.error ?? "") && afterExpired.pulledThrough?.getTime() === before?.getTime(), expired);
    const card = (await integrations.getIntegrationCards()).find((c) => c.key === "magicbricks");
    ok("its card in Settings › Integrations says to look", card?.state === "connected" && /last read failed/.test(card.note ?? ""), card);
    const down = await s.pullMagicbricks({ fetcher: (async () => { throw new Error("socket hang up"); }) as typeof fetch, now: later(96) });
    ok("MagicBricks unreachable: said so, the read stays where it was", down.ran && /couldn't be reached/.test(down.error ?? "") && (await db.magicbricksConnection.findUniqueOrThrow({ where: { id: "default" } })).pulledThrough?.getTime() === before?.getTime(), down);
    const blank = await s.pullMagicbricks({ fetcher: fakeMagicbricks(() => ({ body: "" })).fetcher, now: later(112) });
    ok("an empty answer: an error too, not 'nothing new'", blank.ran && !!blank.error && (await db.magicbricksConnection.findUniqueOrThrow({ where: { id: "default" } })).pulledThrough?.getTime() === before?.getTime(), blank);

    section("The push address");
    ok("off until it's asked for", !(await s.setupMagicbricks()).pushOn);
    actor = rep;
    ok("a rep can't turn it on", !(await actions.setMagicbricksPushAction(true)).ok);
    actor = owner;
    ok("the owner gets it", (await actions.setMagicbricksPushAction(true)).ok);
    const setup = await s.setupMagicbricks();
    const token = setup.pushPath?.split("/").pop() ?? "";
    ok("an address on this workspace's host, with a long secret in it", setup.pushOn && setup.pushPath === `/api/magicbricks/push/${token}` && token.length >= 32, setup.pushPath);
    ok("the secret is kept hashed and encrypted, never as it is", !JSON.stringify(await db.magicbricksConnection.findUniqueOrThrow({ where: { id: "default" } })).includes(token));

    const r1 = await post(token, JSON.stringify({ id: "MBP1", name: `${TAG} Pushed`, mobile: "9876522222", remark: "Pushed to us", project: "Zz Harbour View" }), "application/json");
    const j1 = (await r1.json()) as { ok: boolean; brought?: number; already?: number };
    ok("a pushed JSON enquiry comes in as a lead", r1.status === 200 && j1.brought === 1, j1);
    const p1 = await db.magicbricksEnquiry.findUnique({ where: { enquiryKey: "id:MBP1" } });
    ok("…recorded as pushed", p1?.via === "push" && p1.outcome === "created", p1);
    const r2 = await post(token, JSON.stringify({ id: "MBP1", name: `${TAG} Pushed`, mobile: "9876522222" }), "application/json");
    const j2 = (await r2.json()) as { already?: number };
    ok("sent again: 200, kept once", r2.status === 200 && j2.already === 1 && (await db.magicbricksEnquiry.count({ where: { enquiryKey: "id:MBP1" } })) === 1, j2);
    const r3 = await post(token, `name=${encodeURIComponent(`${TAG} Form`)}&mobile=9876533333&responsetype=lead`, "application/x-www-form-urlencoded");
    ok("a form", r3.status === 200 && ((await r3.json()) as { brought?: number }).brought === 1);
    const multipart = new FormData();
    multipart.set("name", `${TAG} Multipart`);
    multipart.set("mobile", "9876577777");
    const mpReq = new Request(`${ADDRESS}/api/magicbricks/push/${token}`, { method: "POST", body: multipart });
    const r3b = await route.POST(mpReq, { params: Promise.resolve({ token }) });
    ok("a multipart form", r3b.status === 200 && ((await r3b.json()) as { brought?: number }).brought === 1);
    const r4 = await post(token, `<lead><leadid>MBP4</leadid><name>${TAG} Xml</name><mobile>9876544444</mobile></lead>`, "text/xml");
    ok("XML", r4.status === 200 && ((await r4.json()) as { brought?: number }).brought === 1);
    const r5 = await get(token, `?name=${encodeURIComponent(`${TAG} Get`)}&mobile=9876555555&id=MBP5`);
    ok("a GET with the enquiry in its query string", r5.status === 200 && ((await r5.json()) as { brought?: number }).brought === 1);
    const r6 = await post(token, JSON.stringify({ ping: true }), "application/json");
    ok("something that isn't an enquiry: 200, nothing kept", r6.status === 200 && ((await r6.json()) as { ignored?: string }).ignored === "no enquiry in it");
    ok("any other address: 404", (await post(`${token.slice(0, -2)}xx`, "{}", "application/json")).status === 404 && (await post("../../etc", "{}", "application/json")).status === 404);
    ok("too large: 200, nothing kept", ((await (await post(token, `{"name":"${"x".repeat(70_000)}"}`, "application/json")).json()) as { ignored?: string }).ignored === "too large");

    section("The same enquiry both ways in");
    const pushedFirst = await s.pullMagicbricks({ fetcher: fakeMagicbricks(leadsAnswer({ id: "MBP1", name: `${TAG} Pushed`, mobile: "9876522222" })).fetcher, now: later(128) });
    ok("pushed, then read: brought in once", pushedFirst.ran && pushedFirst.brought === 0 && pushedFirst.seen === 1, pushedFirst);
    const fpPush = await post(token, JSON.stringify({ name: `${TAG} Twice`, mobile: "9876566666", remark: "Both ways", project: "Zz Twice" }), "application/json");
    const fpRead = await s.pullMagicbricks({
      // Read with a time on it — today's, as MagicBricks would list it — where the push carried none.
      fetcher: fakeMagicbricks(leadsAnswer({ id: undefined, name: `${TAG} Twice`, mobile: "9876566666", email: "", msg: "Both ways", project: "Zz Twice", at: `${api.istParts(new Date()).date} 101500` })).fetcher,
      now: later(144),
    });
    ok(
      "without an id, pushed without a time and read with one, the same day: once",
      fpPush.status === 200 && fpRead.ran && fpRead.seen === 1 && fpRead.brought === 0 && (await db.lead.count({ where: { source: "MAGICBRICKS", title: { contains: "Zz Twice" } } })) === 1,
      fpRead,
    );

    section("Switched off");
    ok("the owner switches MagicBricks off", (await integrations.setIntegrationEnabled("magicbricks", false)).ok);
    const offRead = fakeMagicbricks(leadsAnswer({ id: "MB6" }));
    ok("no read is made", (await s.pullMagicbricks({ fetcher: offRead.fetcher, now: later(160) })).ran === false && offRead.asked.length === 0);
    const offPush = await post(token, JSON.stringify({ id: "MBOFF", name: `${TAG} Off`, mobile: "9876588888" }), "application/json");
    ok("a push is answered, not kept", offPush.status === 200 && !(await db.magicbricksEnquiry.findUnique({ where: { enquiryKey: "id:MBOFF" } })));
    const offConnect = await actions.connectMagicbricksKeyAction(URL_PASTED);
    ok("nor can a key be added", !offConnect.ok && /switched off/.test(offConnect.ok ? "" : offConnect.error));
    ok("back on", (await integrations.setIntegrationEnabled("magicbricks", true)).ok);
    const through = (await db.magicbricksConnection.findUniqueOrThrow({ where: { id: "default" } })).pulledThrough;
    const backRead = fakeMagicbricks(leadsAnswer({ id: "MB6" }, { id: "MB7" }));
    const resumed = await s.pullMagicbricks({ fetcher: backRead.fetcher, now: later(176) });
    ok(
      "the read picks up where it stopped — both brought in",
      resumed.ran && resumed.brought === 2 && backRead.asked[0]?.searchParams.get("startTime") === api.istParts(new Date((through?.getTime() ?? 0) - api.OVERLAP_MS)).time,
      { resumed, asked: backRead.asked[0]?.toString() },
    );

    section("Who enquiries go to");
    const toRep = await actions.setMagicbricksOwnerAction(rep.id);
    ok("the owner sends them all to the rep", toRep.ok, toRep);
    await post(token, JSON.stringify({ id: "MB8", name: `${TAG} For Rep`, mobile: "9876599999" }), "application/json");
    const repLead = await db.magicbricksEnquiry.findUnique({ where: { enquiryKey: "id:MB8" }, select: { leadId: true } });
    const assigned = repLead?.leadId ? await db.lead.findUnique({ where: { id: repLead.leadId }, select: { ownerUserId: true } }) : null;
    ok("the next one is the rep's", assigned?.ownerUserId === rep.id, assigned);
    ok("someone who isn't a user can't be chosen", !(await actions.setMagicbricksOwnerAction("nope")).ok);

    section("The page");
    const settings = await actions.settingsMagicbricks();
    ok(
      "Settings › MagicBricks's view",
      settings.ok && settings.data.connected && settings.data.keyHint === api.keyHint(KEY) && settings.data.pushOn && settings.data.brought.total >= 10 && settings.data.people.length >= 2,
      settings.ok ? settings.data : settings,
    );
    if (settings.ok) {
      const html = await renderHtml(createElement(MagicbricksSettings, { view: settings.data, origin: ADDRESS }));
      const words = textOf(html);
      ok(
        "drawn: the key's last four, read now, the push address hidden, who they go to — never the key or the secret",
        [`Pull API key ${api.keyHint(KEY)}`, "Read now", "Remove key", "Push address", "Who enquiries go to", "Turn off"].every((w) => words.includes(w)) && !html.includes(KEY) && !html.includes(token),
        words.slice(0, 600),
      );
    }
    actor = rep;
    ok("a rep can't open it", !(await actions.settingsMagicbricks()).ok);
    actor = owner;

    section("Removing the key, turning off the push");
    ok("the key removed", (await actions.removeMagicbricksKeyAction()).ok);
    const noKey = await s.setupMagicbricks();
    ok("nothing is read, but the push still works", noKey.keyHint === null && noKey.connected && (await s.pullMagicbricks({ now: later(400) })).ran === false);
    const stillPush = await post(token, JSON.stringify({ id: "MB9", name: `${TAG} Still`, mobile: "9876500010" }), "application/json");
    ok("…a push still comes in", stillPush.status === 200 && ((await stillPush.json()) as { brought?: number }).brought === 1);
    ok("the push turned off", (await actions.setMagicbricksPushAction(false)).ok);
    ok("its address now answers 404", (await post(token, JSON.stringify({ id: "MB10", name: "x", mobile: "9876500011" }), "application/json")).status === 404);
    ok("nothing connected now", !(await s.setupMagicbricks()).connected);
    ok("back on: the same address as before", (await actions.setMagicbricksPushAction(true)).ok && (await s.setupMagicbricks()).pushPath === `/api/magicbricks/push/${token}`);
    ok("its leads stay", (await leadsFrom()) >= 11);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
