/**
 * check:housing — Housing.com (owner, 4 Dec 2026). It checks src/lib/housing, src/actions/housing.ts and the push
 * route against a fake Housing.com. No real account is used and nothing is sent anywhere.
 *
 * The pure part covers:
 *   · the window each read asks for, and the request signed as Housing.com's document says (HMAC-SHA256 of the
 *     current epoch time, under the API key, in hex);
 *   · the ID and key read from what an admin enters;
 *   · every answer the lead API might give, read for what it means, wherever its list sits;
 *   · fields found by Housing.com's names, and a pushed body in any shape it might come;
 *   · an enquiry made into the lead capture's payload, and kept once by its fingerprint.
 *
 * The rest builds a scratch workspace database beside the real one, and checks that:
 *   · an ID and key Housing.com refuses aren't kept; ones it accepts are, the key encrypted, and the last day's
 *     enquiries come in as leads marked Housing.com;
 *   · a second read inside the gap isn't made, and the next brings only what's new;
 *   · a masked number with no email is recorded as unreachable, not made a lead;
 *   · a refused key, or Housing.com down, leaves the read where it was;
 *   · the push address is made on asking, takes JSON, forms and query strings, keeps each enquiry once (whichever way
 *     it came first), and answers 404 once turned off;
 *   · switched off, nothing is read or kept, and back on the reads pick up;
 *   · enquiries go to the person chosen; removing the key leaves the push working;
 *   · only settings.manage may open it.
 *
 *   npm run check:housing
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

const TAG = "ZZHOUSE";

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
  usePathname: () => "/settings/housing",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzhouse.localhost:3000" }),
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
const api = require("../src/lib/housing/api") as typeof import("../src/lib/housing/api");
const { leadPayloadSchema } = require("../src/lib/lead-capture/intake") as typeof import("../src/lib/lead-capture/intake");
const { integrationOf } = require("../src/lib/integrations/catalogue") as typeof import("../src/lib/integrations/catalogue");
const { SETTINGS_ITEMS } = require("../src/lib/settings/catalogue") as typeof import("../src/lib/settings/catalogue");
/* eslint-enable @typescript-eslint/no-require-imports */

const secs = (at: Date | number) => Math.floor((typeof at === "number" ? at : at.getTime()) / 1000);

type Fake = { n: string; name?: string; phone?: string; email?: string | null; projectId?: number | null; project?: string; locality?: string; at?: number | null };

/** A number of its own for each fake buyer, from the whole of its seed, so that no two share one. */
const mobileFor = (seed: string) => `98${String([...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 100_000_000, 7)).padStart(8, "0")}`;

/** One lead as Housing.com's document lists it: lead_name, lead_phone, lead_email, project_id, project_name, locality, lead_date. */
const lead = (f: Fake) => ({
  lead_name: f.name ?? `${TAG} Buyer ${f.n}`,
  lead_phone: f.phone ?? mobileFor(f.n),
  lead_email: f.email === undefined ? `buyer-${f.n.toLowerCase()}@zzhouse-home.example` : f.email,
  ...(f.projectId === null ? {} : { project_id: f.projectId ?? 1233 }),
  project_name: f.project ?? "Zz Lakeside Residences",
  locality: f.locality ?? "Powai",
  ...(f.at === null ? {} : { lead_date: String(f.at ?? secs(new Date())) }),
});

const answerOf = (...items: Fake[]) => JSON.stringify(items.map(lead));

// ── The pure part ───────────────────────────────────────────────────────────────────────────────

function pure() {
  section("The window each read asks for");
  const now = new Date("2026-12-04T06:30:00Z");
  const first = api.nextWindow(null, now);
  ok("the first read: the last day, to now", first.from.getTime() === now.getTime() - 86_400_000 && first.to.getTime() === now.getTime(), first);
  const next = api.nextWindow(new Date(now.getTime() - 20 * 60_000), now);
  ok("the next: from a little before the last ended, to now", next.from.getTime() === now.getTime() - 35 * 60_000 && next.to.getTime() === now.getTime(), next);
  const behind = api.nextWindow(new Date(now.getTime() - 3 * 86_400_000), now);
  ok("far behind: a day at a time", behind.to.getTime() - behind.from.getTime() === api.WINDOW_MS && behind.to.getTime() < now.getTime(), behind);
  const ancient = api.nextWindow(new Date(now.getTime() - 400 * 86_400_000), now);
  ok("never further back than a week", now.getTime() - ancient.from.getTime() <= api.MAX_HISTORY_MS);
  ok("read every fifteen minutes; on demand, five apart", api.PULL_EVERY_MS === 15 * 60_000 && api.MIN_GAP_MS === 5 * 60_000);

  section("The signed request");
  ok(
    "HMAC-SHA256 in hex, as Housing.com's document gives it (a published test vector)",
    api.hashOf("key", "The quick brown fox jumps over the lazy dog") === "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
  );
  const asked = new URL(api.pullUrl("4544", "ZzHousingKey-1", new Date("2026-12-03T06:30:00Z"), now, new Date("2026-12-04T06:30:07.900Z")));
  ok(
    "GET leads.housing.com/api/v0/get-builder-leads, with every parameter it lists",
    asked.origin === "https://leads.housing.com" &&
      asked.pathname === "/api/v0/get-builder-leads" &&
      asked.searchParams.get("start_date") === String(secs(new Date("2026-12-03T06:30:00Z"))) &&
      asked.searchParams.get("end_date") === String(secs(now)) &&
      asked.searchParams.get("current_time") === String(secs(now) + 7) &&
      asked.searchParams.get("id") === "4544",
    asked.toString(),
  );
  ok(
    "the hash is of current_time, under the key",
    asked.searchParams.get("hash") === createHmac("sha256", "ZzHousingKey-1").update(String(secs(now) + 7)).digest("hex"),
    asked.searchParams.get("hash"),
  );

  section("The ID and the key");
  ok("an ID: as Housing.com gives it, trimmed", api.readProfileId(" 4544 ") === "4544" && api.readProfileId("acct_77-A") === "acct_77-A");
  ok("not an ID: blank, or with spaces or slashes", api.readProfileId("") === null && api.readProfileId("45 44") === null && api.readProfileId("../x") === null);
  ok("a key: printable, no spaces, at least eight long", api.readApiKey(" Zz+Key/123= ") === "Zz+Key/123=" && api.readApiKey("short") === null && api.readApiKey("two words here") === null);
  ok("only its last four are ever shown", api.keyHint("ZzHousingKey-1234") === "••••1234");

  section("What the lead API answers");
  const at = secs(new Date("2026-12-04T04:45:00Z"));
  const bare = api.readPullAnswer(200, answerOf({ n: "H1", at }, { n: "H2", email: null, project: "Zz Green Meadows", projectId: 77 }));
  ok(
    "a list of leads, each by the document's names",
    bare.kind === "leads" &&
      bare.enquiries.length === 2 &&
      bare.enquiries[0].name === `${TAG} Buyer H1` &&
      bare.enquiries[0].phone === mobileFor("H1") &&
      bare.enquiries[0].email === "buyer-h1@zzhouse-home.example" &&
      bare.enquiries[0].projectId === "1233" &&
      bare.enquiries[0].project === "Zz Lakeside Residences" &&
      bare.enquiries[0].locality === "Powai" &&
      bare.enquiries[0].at?.toISOString() === "2026-12-04T04:45:00.000Z" &&
      bare.enquiries[1].email === "" &&
      bare.enquiries[1].projectId === "77",
    bare,
  );
  const wrapped = api.readPullAnswer(200, JSON.stringify({ status: "success", data: [lead({ n: "H3" })] }));
  ok("…or inside a wrapper", wrapped.kind === "leads" && wrapped.enquiries[0].name === `${TAG} Buyer H3` && !wrapped.enquiries[0].extra.some(([k]) => k === "status"), wrapped);
  const deeper = api.readPullAnswer(200, JSON.stringify({ data: { leads: [lead({ n: "H4" }), lead({ n: "H5" })], count: 2 } }));
  ok("…or deeper inside one", deeper.kind === "leads" && deeper.enquiries.length === 2, deeper);
  const nested = api.readPullAnswer(
    200,
    JSON.stringify([{ lead_id: "L-9", contact: { name: "Zz Nested", phone: "9876500001" }, project: { id: 12, name: "Zz Tower" }, city_name: "Mumbai", service_type: "buy", lead_date: String(at) }]),
  );
  const n0 = nested.kind === "leads" ? nested.enquiries[0] : null;
  ok(
    "a lead whose contact and project are objects of their own",
    n0?.name === "Zz Nested" && n0.phone === "9876500001" && n0.project === "Zz Tower" && n0.projectId === "12" && n0.city === "Mumbai" && n0.serviceType === "buy" && n0.leadId === "L-9",
    n0,
  );
  ok(
    "none: an empty list, an empty wrapper, 'no leads found', or null",
    ["[]", JSON.stringify({ status: "success", data: [] }), JSON.stringify({ message: "No leads found" }), "null", "{}"].every((b) => api.readPullAnswer(200, b).kind === "none"),
  );
  const unauthorised = api.readPullAnswer(401, JSON.stringify({ message: "Hash mismatch" }));
  ok("a 401: the ID, the key or the clock, in Housing.com's words", unauthorised.kind === "bad-key" && unauthorised.message === "Hash mismatch", unauthorised);
  ok("a 403 too; and 'invalid hash' said with a 200", api.readPullAnswer(403, "").kind === "bad-key" && api.readPullAnswer(200, JSON.stringify({ error: "Invalid hash" })).kind === "bad-key");
  const incomplete = api.readPullAnswer(422, JSON.stringify({ message: "start_date is required" }));
  ok("a 422: an error, saying so", incomplete.kind === "error" && /422/.test(incomplete.message) && /start_date/.test(incomplete.message), incomplete);
  const failed = api.readPullAnswer(200, JSON.stringify({ success: false, message: "Something broke" }));
  ok("one that says it failed: an error, in its words", failed.kind === "error" && /Something broke/.test(failed.message), failed);
  ok(
    "a page, a 5xx, plain text, nothing, or a list of things that aren't leads: an error, never 'none', so no window is passed over",
    api.readPullAnswer(200, "<html><body>Sign in</body></html>").kind === "error" &&
      api.readPullAnswer(502, "Bad gateway").kind === "error" &&
      api.readPullAnswer(200, "Service down").kind === "error" &&
      api.readPullAnswer(200, "").kind === "error" &&
      api.readPullAnswer(200, JSON.stringify([{ foo: 1 }, { foo: 2 }])).kind === "error" &&
      api.readPullAnswer(200, JSON.stringify({ status: "error" })).kind === "error",
  );

  section("Fields");
  const loose = api.enquiryOf({ "Lead Name": "Zz Loose", LEAD_PHONE: "+91-98765 43210", Lead_Email: "Zz@Example.TEST", Budget: "1.2 Cr", Floor: "7", id: "4544", hash: "abc", current_time: "1", api_key: "zz" });
  ok(
    "names matched whatever their case, with _, - and spaces ignored; unknown ones kept",
    loose?.name === "Zz Loose" && loose.phone === "+91-98765 43210" && loose.email === "Zz@Example.TEST" && loose.budget === "1.2 Cr" && loose.extra.some(([k, v]) => k === "Floor" && v === "7"),
    loose,
  );
  ok("the account's ID, the signature, the times and keys: never kept, even in the description", !JSON.stringify(loose).includes("4544") && !loose?.extra.some(([k]) => /hash|time|key|^id$/i.test(k)), loose?.extra);
  ok("nothing to reach them by, and no name: not an enquiry", api.enquiryOf({ locality: "Powai", project_name: "Zz" }) === null);
  ok(
    "dates: epoch seconds as the document says, milliseconds, an ISO time, or IST",
    api.readDate("1796380000")?.getTime() === 1796380000_000 &&
      api.readDate("1796380000123")?.getTime() === 1796380000123 &&
      api.readDate("2026-12-04T10:15:00+05:30")?.toISOString() === "2026-12-04T04:45:00.000Z" &&
      api.readDate("2026-12-04T10:15:00+0530")?.toISOString() === "2026-12-04T04:45:00.000Z" &&
      api.readDate("2026-12-04 10:15:00")?.toISOString() === "2026-12-04T04:45:00.000Z",
  );
  ok("…and nothing before 2010 (the document's own sample, 143534543, is 1974), nor words", api.readDate("143534543") === null && api.readDate("yesterday") === null && api.readDate("") === null);

  section("What Housing.com pushes");
  const q = new URLSearchParams();
  const json = api.readPushBody(JSON.stringify(lead({ n: "P1" })), q);
  ok("JSON, by the lead API's names", json.length === 1 && json[0].name === `${TAG} Buyer P1` && json[0].project === "Zz Lakeside Residences", json);
  ok("a JSON list: each of them", api.readPushBody(JSON.stringify([lead({ n: "P2" }), lead({ n: "P3" })]), q).length === 2);
  const wrappedPush = api.readPushBody(JSON.stringify({ integration_uuid: "zz-uuid", lead: { name: "Zz Wrapped", mobile: "9876500002" } }), q);
  ok("JSON with the lead inside a wrapper; the integration's id not kept", wrappedPush.length === 1 && wrappedPush[0].name === "Zz Wrapped" && !JSON.stringify(wrappedPush).includes("zz-uuid"), wrappedPush);
  const form = api.readPushBody("lead_name=Zz+Form&lead_phone=9876500005&project_name=Zz+Towers", q);
  ok("a form", form.length === 1 && form[0].name === "Zz Form" && form[0].project === "Zz Towers", form);
  const queryOnly = api.readPushBody("", new URLSearchParams("lead_name=Zz+Query&lead_phone=9876500007"));
  ok("only the address's query string", queryOnly.length === 1 && queryOnly[0].name === "Zz Query", queryOnly);
  const merged = api.readPushBody(JSON.stringify({ lead_name: "Zz Merge", lead_phone: "9876500008", project_name: "Zz Body" }), new URLSearchParams("project_name=Zz+Query&locality=Baner"));
  ok("a body's enquiry, only filled in by the query string", merged[0]?.project === "Zz Body" && merged[0].locality === "Baner", merged);
  ok("nothing that's an enquiry: none", api.readPushBody("{not json", q).length === 0 && api.readPushBody("hello", q).length === 0 && api.readPushBody(JSON.stringify({ ping: true }), q).length === 0);

  section("An enquiry as a lead");
  const read = api.readPullAnswer(200, answerOf({ n: "B7", phone: "09876543210" }));
  const e = read.kind === "leads" ? read.enquiries[0] : null;
  const p = e ? api.leadPayloadOf(e) : null;
  ok("a ten-digit number with a 0 in front becomes +91", p?.phone === "+919876543210", p?.phone);
  ok("marked Housing.com, interested in the project, in India", p?.source === "HOUSING" && p.product_interest === "Zz Lakeside Residences" && p.country === "India", p);
  ok("its description: a project enquiry on Housing.com, the project's ID and locality", /Project enquiry on Housing\.com\./.test(p?.message ?? "") && /Project ID: 1233/.test(p?.message ?? "") && /Locality: Powai/.test(p?.message ?? ""), p?.message);
  ok("the lead capture accepts it", !!p && leadPayloadSchema.safeParse(p).success, p && leadPayloadSchema.safeParse(p).error?.issues);
  const noProject = api.leadPayloadOf(api.enquiryOf({ lead_phone: "9876500011", locality: "Baner" })!);
  ok("no project: interested in a property in its locality; no name: a 'Housing.com Enquirer'", noProject.product_interest === "Property in Baner" && noProject.name === "Housing.com Enquirer" && /^Enquiry on Housing/m.test(noProject.message ?? ""), noProject);
  ok("a masked number: kept as masked, not as a number to call", api.maskedPhone("98XXXXXX10") && !api.maskedPhone("9876543210") && api.phoneOf("98XXXXXX10") === "");

  section("The same enquiry, by its fingerprint");
  const base = api.enquiryOf(lead({ n: "F1", at: secs(new Date("2026-12-04T04:45:00Z")) }))!;
  const sameDay = new Date("2026-12-04T10:00:00Z");
  ok("with or without its time, on the same day: the same", api.fingerprintSource(base, sameDay) === api.fingerprintSource({ ...base, at: null }, sameDay));
  ok("with an id or a message, or without: the same", api.fingerprintSource(base, sameDay) === api.fingerprintSource({ ...base, leadId: "L-1", message: "Call me" }, sameDay));
  ok("another day: another enquiry", api.fingerprintSource({ ...base, at: null }, sameDay) !== api.fingerprintSource({ ...base, at: null }, new Date("2026-12-05T10:00:00Z")));
  ok("another project: another enquiry", api.fingerprintSource(base, sameDay) !== api.fingerprintSource({ ...base, project: "Zz Other" }, sameDay));

  section("In the catalogues");
  ok("Housing.com is live in Settings › Integrations, set up in Settings › Housing.com", integrationOf("housing")?.status === "live" && integrationOf("housing")?.settingsHref === "/settings/housing");
  ok("…and says what switching it off does", /week/.test(integrationOf("housing")?.offEffect ?? ""));
  ok("Settings › Housing.com is settings.manage's, in India, where Leads is", SETTINGS_ITEMS.some((s) => s.key === "housing" && s.permission === "settings.manage" && s.module === "leads" && s.countryFeature === "housing"));
}

// ── A fake Housing.com ──────────────────────────────────────────────────────────────────────────

const PROFILE = "4544";
const KEY = "ZzHousingKey+12345/678";

/** It checks the request as Housing.com says it does: every parameter there, the ID known, and the hash right (a 401 otherwise). */
function fakeHousing(answer: () => { status?: number; body: string }, key = KEY) {
  const asked: URL[] = [];
  const fetcher = (async (input: string | URL) => {
    const u = new URL(String(input));
    asked.push(u);
    const want = ["start_date", "end_date", "current_time", "hash", "id"];
    if (!want.every((k) => u.searchParams.get(k))) return new Response(JSON.stringify({ message: "Missing parameters" }), { status: 422 });
    const t = u.searchParams.get("current_time") ?? "";
    if (u.searchParams.get("id") !== PROFILE || u.searchParams.get("hash") !== createHmac("sha256", key).update(t).digest("hex"))
      return new Response(JSON.stringify({ message: "Unauthorized: hash mismatch" }), { status: 401 });
    const a = answer();
    return new Response(a.body, { status: a.status ?? 200, headers: { "content-type": "application/json" } });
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
  const scratchName = `${realName}_housing`;
  const scratchUrl = withDatabase(realUrl, scratchName);
  const real = directClient(realUrl, { max: 1 });
  const realBefore = JSON.stringify(await real.housingConnection.findMany().catch(() => "not migrated"));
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
  const realAfter = JSON.stringify(await real.housingConnection.findMany().catch(() => "not migrated"));
  await real.$disconnect();
  ok("its Housing.com connection is as it was", realAfter === realBefore);
  console.log(failures === 0 ? `\nAll ${passes} Housing.com checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

async function run(scratchUrl: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const { decryptSecret } = require("../src/lib/crypto") as typeof import("../src/lib/crypto");
  const s = require("../src/lib/housing/server") as typeof import("../src/lib/housing/server");
  const actions = require("../src/actions/housing") as typeof import("../src/actions/housing");
  const integrations = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
  const route = require("../src/app/api/housing/push/[token]/route") as typeof import("../src/app/api/housing/push/[token]/route");
  const { HousingSettings } = require("../src/components/settings/housing-settings") as typeof import("../src/components/settings/housing-settings");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const tenant = {
    id: randomUUID(),
    slug: "zzhouse",
    name: "zzhouse",
    status: "ACTIVE" as const,
    dbUrl: scratchUrl,
    primaryHost: "zzhouse.localhost",
    hosts: ["zzhouse.localhost"],
    source: "env" as const,
    isDefault: false,
    keyBundleCipher: null,
    country: "IN",
    timezone: "Asia/Kolkata",
    entitlements: { v: 1 as const, all: true, modules: [], seats: null, copilotTokens: null, customDomains: null, plans: [] },
    holdReason: null,
  } as unknown as Tenant;

  const ADDRESS = "http://zzhouse.localhost";
  const post = (token: string, body: string, contentType: string, query = "") =>
    route.POST(new Request(`${ADDRESS}/api/housing/push/${token}${query}`, { method: "POST", body, headers: { "content-type": contentType } }), { params: Promise.resolve({ token }) });
  const get = (token: string, query: string) => route.GET(new Request(`${ADDRESS}/api/housing/push/${token}${query}`), { params: Promise.resolve({ token }) });
  const leadsFrom = () => db.lead.count({ where: { source: "HOUSING" } });
  const t0 = new Date(secs(new Date()) * 1000);
  const later = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);
  const row = () => db.housingConnection.findUniqueOrThrow({ where: { id: "default" } });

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
    ok("nothing to read", (await s.pullHousing({ now: t0 })).ran === false && !(await s.setupHousing()).connected);

    section("The ID and API key");
    actor = rep;
    const repTry = await actions.connectHousingAction(PROFILE, KEY);
    ok("a rep may not connect", !repTry.ok && /settings/.test(repTry.ok ? "" : repTry.error), repTry);
    actor = owner;
    const never = fakeHousing(leadsAnswer());
    ok(
      "something that isn't an ID or a key is refused without asking anyone",
      !(await s.connectHousing("45 44", KEY, owner.id, { fetcher: never.fetcher })).ok && !(await s.connectHousing(PROFILE, "short", owner.id, { fetcher: never.fetcher })).ok && never.asked.length === 0,
    );
    const refused = await s.connectHousing(PROFILE, "ZzWrongKey-0000", owner.id, { fetcher: fakeHousing(leadsAnswer()).fetcher, now: t0 });
    ok("a key Housing.com refuses isn't kept, and says Housing.com's words", !refused.ok && /hash mismatch/.test(refused.error) && (await db.housingConnection.count()) === 0, refused);
    const wrongId = await s.connectHousing("9999", KEY, owner.id, { fetcher: fakeHousing(leadsAnswer()).fetcher, now: t0 });
    ok("…nor an ID it doesn't know", !wrongId.ok && (await db.housingConnection.count()) === 0, wrongId);

    const accepting = fakeHousing(leadsAnswer({ n: "H1" }, { n: "H2", project: "Zz Green Meadows", email: null }));
    const connected = await s.connectHousing(` ${PROFILE} `, KEY, owner.id, { fetcher: accepting.fetcher, now: t0 });
    ok("ones it accepts are kept, and the last day's enquiries come in", connected.ok && connected.brought === 2, connected);
    const r0 = await row();
    ok("the key is kept encrypted, the ID as it is", r0.profileId === PROFILE && !r0.apiKeyEnc.includes(KEY) && (await decryptSecret(r0.apiKeyEnc)) === KEY);
    const a0 = accepting.asked[0];
    ok(
      "it asked Housing.com for the last day, signed for now",
      a0?.host === "leads.housing.com" &&
        a0.searchParams.get("start_date") === String(secs(t0) - 86_400) &&
        a0.searchParams.get("end_date") === String(secs(t0)) &&
        a0.searchParams.get("current_time") === String(secs(t0)) &&
        a0.searchParams.get("id") === PROFILE,
      a0?.toString(),
    );
    const made = await db.lead.findFirst({ where: { source: "HOUSING", title: { contains: "Green Meadows" } }, select: { title: true, sourceDetail: true } });
    ok("a lead marked Housing.com, titled for the project and the buyer", !!made && made.title.includes(`${TAG} Buyer H2`) && /Housing\.com · Project enquiry/.test(made.sourceDetail ?? ""), made);
    const kept = await db.housingEnquiry.findMany();
    ok("each enquiry recorded once, by its fingerprint, with the lead it made", kept.length === 2 && kept.every((k) => k.enquiryKey.startsWith("fp:") && k.outcome === "created" && !!k.leadId && k.via === "pull"), kept);

    section("Reading");
    ok("not again within five minutes, on demand", (await s.pullHousing({ fetcher: accepting.fetcher, now: later(2), soon: true })).ran === false);
    ok("nor within fifteen, on the heartbeat's own", (await s.pullHousing({ fetcher: accepting.fetcher, now: later(10) })).ran === false);
    const second = fakeHousing(leadsAnswer({ n: "H1" }, { n: "H2", project: "Zz Green Meadows", email: null }, { n: "H3" }));
    const next = await s.pullHousing({ fetcher: second.fetcher, now: later(16) });
    ok("the next read brings only what's new", next.ran && next.brought === 1 && next.seen === 2 && (await leadsFrom()) === 3, next);
    ok("…from a little before the last read ended, to now", second.asked[0]?.searchParams.get("start_date") === String(secs(t0) - 15 * 60) && second.asked[0]?.searchParams.get("end_date") === String(secs(later(16))), second.asked[0]?.toString());

    section("Ones that can't be leads");
    const masked = await s.pullHousing({ fetcher: fakeHousing(leadsAnswer({ n: "H5", phone: "98XXXXXX10", email: null })).fetcher, now: later(32) });
    const skipped = await db.housingEnquiry.findFirst({ where: { outcome: "skipped" } });
    ok("a masked number and no email: recorded as skipped, with why; no lead, not retried", masked.ran && masked.brought === 0 && /masked/.test(skipped?.note ?? "") && (await leadsFrom()) === 3, skipped);
    const maskedAgain = await s.pullHousing({ fetcher: fakeHousing(leadsAnswer({ n: "H5", phone: "98XXXXXX10", email: null })).fetcher, now: later(48) });
    ok("…listed again: already seen", maskedAgain.ran && maskedAgain.seen === 1 && (await db.housingEnquiry.count({ where: { outcome: "skipped" } })) === 1, maskedAgain);
    ok("Settings › Housing.com counts it as unreachable", (await s.setupHousing()).unreachable === 1);

    section("A key Housing.com stops accepting");
    const before = (await row()).pulledThrough;
    const expired = await s.pullHousing({ fetcher: fakeHousing(leadsAnswer(), "ZzSomeOtherKey-1").fetcher, now: later(64) });
    ok("the read stays where it was, and says to check the key, and the clock", expired.ran && /account manager/.test(expired.error ?? "") && /clock/.test(expired.error ?? "") && (await row()).pulledThrough?.getTime() === before?.getTime(), expired);
    const card = (await integrations.getIntegrationCards()).find((c) => c.key === "housing");
    ok("its card in Settings › Integrations says to look", card?.state === "connected" && /last read failed/.test(card.note ?? ""), card);
    const down = await s.pullHousing({ fetcher: (async () => { throw new Error("socket hang up"); }) as typeof fetch, now: later(80) });
    ok("Housing.com unreachable: said so, the read stays where it was", down.ran && /couldn't be reached/.test(down.error ?? "") && (await row()).pulledThrough?.getTime() === before?.getTime(), down);
    const blank = await s.pullHousing({ fetcher: fakeHousing(() => ({ body: "" })).fetcher, now: later(96) });
    ok("an empty answer: an error too, not 'nothing new'", blank.ran && !!blank.error && (await row()).pulledThrough?.getTime() === before?.getTime(), blank);
    const fine = await s.pullHousing({ fetcher: fakeHousing(() => ({ body: "[]" })).fetcher, now: later(112) });
    ok("an empty list: nothing new, the error cleared, the read moved on", fine.ran && !fine.error && (await row()).lastError === null && (await row()).pulledThrough?.getTime() === later(112).getTime(), fine);

    section("The push address");
    ok("off until it's asked for", !(await s.setupHousing()).pushOn);
    actor = rep;
    ok("a rep can't turn it on", !(await actions.setHousingPushAction(true)).ok);
    actor = owner;
    ok("the owner gets it", (await actions.setHousingPushAction(true)).ok);
    const setup = await s.setupHousing();
    const token = setup.pushPath?.split("/").pop() ?? "";
    ok("an address on this workspace's host, with a long secret in it", setup.pushOn && setup.pushPath === `/api/housing/push/${token}` && token.length >= 32, setup.pushPath);
    ok("the secret is kept hashed and encrypted, never as it is", !JSON.stringify(await row()).includes(token));

    const r1 = await post(token, JSON.stringify(lead({ n: "P1", project: "Zz Harbour View", at: null })), "application/json");
    const j1 = (await r1.json()) as { ok: boolean; brought?: number; already?: number };
    ok("a pushed JSON enquiry comes in as a lead", r1.status === 200 && j1.brought === 1, j1);
    ok("…recorded as pushed", (await db.housingEnquiry.count({ where: { via: "push", outcome: "created" } })) === 1);
    const r2 = await post(token, JSON.stringify(lead({ n: "P1", project: "Zz Harbour View", at: null })), "application/json");
    const j2 = (await r2.json()) as { already?: number };
    ok("sent again: 200, kept once", r2.status === 200 && j2.already === 1 && (await db.housingEnquiry.count({ where: { via: "push" } })) === 1, j2);
    const r3 = await post(token, `lead_name=${encodeURIComponent(`${TAG} Form`)}&lead_phone=9876533333&project_name=Zz+Towers`, "application/x-www-form-urlencoded");
    ok("a form", r3.status === 200 && ((await r3.json()) as { brought?: number }).brought === 1);
    const multipart = new FormData();
    multipart.set("lead_name", `${TAG} Multipart`);
    multipart.set("lead_phone", "9876577777");
    const r3b = await route.POST(new Request(`${ADDRESS}/api/housing/push/${token}`, { method: "POST", body: multipart }), { params: Promise.resolve({ token }) });
    ok("a multipart form", r3b.status === 200 && ((await r3b.json()) as { brought?: number }).brought === 1);
    const r4 = await post(token, JSON.stringify({ leads: [lead({ n: "P4" }), lead({ n: "P5" })] }), "application/json");
    ok("a list of them", r4.status === 200 && ((await r4.json()) as { brought?: number }).brought === 2);
    const r5 = await get(token, `?lead_name=${encodeURIComponent(`${TAG} Get`)}&lead_phone=9876555555`);
    ok("a GET with the enquiry in its query string", r5.status === 200 && ((await r5.json()) as { brought?: number }).brought === 1);
    const r6 = await post(token, JSON.stringify({ ping: true }), "application/json");
    ok("something that isn't an enquiry: 200, nothing kept", r6.status === 200 && ((await r6.json()) as { ignored?: string }).ignored === "no enquiry in it");
    ok("any other address: 404", (await post(`${token.slice(0, -2)}xx`, "{}", "application/json")).status === 404 && (await post("../../etc", "{}", "application/json")).status === 404);
    ok("too large: 200, nothing kept", ((await (await post(token, `{"lead_name":"${"x".repeat(300_000)}"}`, "application/json")).json()) as { ignored?: string }).ignored === "too large");

    section("The same enquiry both ways in");
    const pushedFirst = await s.pullHousing({ fetcher: fakeHousing(leadsAnswer({ n: "P1", project: "Zz Harbour View" })).fetcher, now: later(128) });
    ok("pushed without a time, then read with today's: brought in once", pushedFirst.ran && pushedFirst.brought === 0 && pushedFirst.seen === 1, pushedFirst);
    const readFirst = await post(token, JSON.stringify(lead({ n: "H3" })), "application/json");
    ok("read, then pushed: once", readFirst.status === 200 && ((await readFirst.json()) as { already?: number }).already === 1);
    ok("each person's lead made once", (await db.lead.count({ where: { source: "HOUSING", title: { contains: "Zz Harbour View" } } })) === 1);

    section("Switched off");
    ok("the owner switches Housing.com off", (await integrations.setIntegrationEnabled("housing", false)).ok);
    const offRead = fakeHousing(leadsAnswer({ n: "H6" }));
    ok("no read is made", (await s.pullHousing({ fetcher: offRead.fetcher, now: later(160) })).ran === false && offRead.asked.length === 0);
    const countBefore = await db.housingEnquiry.count();
    const offPush = await post(token, JSON.stringify(lead({ n: "OFF" })), "application/json");
    ok("a push is answered, not kept", offPush.status === 200 && (await db.housingEnquiry.count()) === countBefore);
    const offConnect = await actions.connectHousingAction(PROFILE, KEY);
    ok("nor can a key be added", !offConnect.ok && /switched off/.test(offConnect.ok ? "" : offConnect.error));
    ok("back on", (await integrations.setIntegrationEnabled("housing", true)).ok);
    const through = (await row()).pulledThrough;
    const backRead = fakeHousing(leadsAnswer({ n: "H6" }, { n: "H7" }));
    const resumed = await s.pullHousing({ fetcher: backRead.fetcher, now: later(176) });
    ok(
      "the read picks up where it stopped: both brought in",
      resumed.ran && resumed.brought === 2 && backRead.asked[0]?.searchParams.get("start_date") === String(secs((through?.getTime() ?? 0) - api.OVERLAP_MS)),
      { resumed, asked: backRead.asked[0]?.toString() },
    );

    section("Who enquiries go to");
    const toRep = await actions.setHousingOwnerAction(rep.id);
    ok("the owner sends them all to the rep", toRep.ok, toRep);
    const forRep = (await (await post(token, JSON.stringify(lead({ n: "R8", name: `${TAG} For Rep` })), "application/json")).json()) as { brought?: number };
    const repKept = await db.housingEnquiry.findFirst({ where: { via: "push" }, orderBy: { receivedAt: "desc" }, select: { leadId: true, outcome: true, note: true } });
    const repLead = repKept?.leadId ? await db.lead.findUnique({ where: { id: repKept.leadId }, select: { ownerUserId: true, title: true } }) : null;
    ok("the next one is the rep's", forRep.brought === 1 && repLead?.ownerUserId === rep.id, { forRep, repKept, repLead });
    ok("someone who isn't a user can't be chosen", !(await actions.setHousingOwnerAction("nope")).ok);

    section("A new key");
    const throughNow = (await row()).pulledThrough;
    const replaced = await s.connectHousing(PROFILE, "ZzHousingKey+NEW-9999", owner.id, { fetcher: fakeHousing(() => ({ body: "[]" }), "ZzHousingKey+NEW-9999").fetcher, now: later(192) });
    ok("for the same ID: kept, and the reads go on from where they'd got to", replaced.ok && (await row()).pulledThrough?.getTime() === throughNow?.getTime(), replaced);
    const back = await s.connectHousing(PROFILE, KEY, owner.id, { fetcher: fakeHousing(() => ({ body: "[]" })).fetcher, now: later(193) });
    ok("…and back to the first", back.ok);

    section("The page");
    const settings = await actions.settingsHousing();
    ok(
      "Settings › Housing.com's view",
      settings.ok && settings.data.connected && settings.data.profileId === PROFILE && settings.data.keyHint === api.keyHint(KEY) && settings.data.pushOn && settings.data.brought.total >= 10 && settings.data.people.length >= 2,
      settings.ok ? settings.data : settings,
    );
    if (settings.ok) {
      const html = await renderHtml(createElement(HousingSettings, { view: settings.data, origin: ADDRESS }));
      const words = textOf(html);
      ok(
        "drawn: the ID and the key's last four, read now, the push address hidden, who they go to, the unreachable count; never the key or the secret",
        [`Lead API · ID ${PROFILE} · key ${api.keyHint(KEY)}`, "Read now", "Remove key", "Push address", "Who enquiries go to", "Turn off", "nothing to reach them by"].every((w) => words.includes(w)) &&
          !html.includes(KEY) &&
          !html.includes(token),
        words.slice(0, 800),
      );
    }
    actor = rep;
    ok("a rep can't open it", !(await actions.settingsHousing()).ok);
    actor = owner;

    section("Removing the key, turning off the push");
    ok("the key removed", (await actions.removeHousingKeyAction()).ok);
    const noKey = await s.setupHousing();
    ok("nothing is read, but the push still works", noKey.keyHint === null && noKey.profileId === null && noKey.connected && (await s.pullHousing({ now: later(400) })).ran === false);
    const stillPush = await post(token, JSON.stringify(lead({ n: "S9" })), "application/json");
    ok("…a push still comes in", stillPush.status === 200 && ((await stillPush.json()) as { brought?: number }).brought === 1);
    ok("the push turned off", (await actions.setHousingPushAction(false)).ok);
    ok("its address now answers 404", (await post(token, JSON.stringify(lead({ n: "S10" })), "application/json")).status === 404);
    ok("nothing connected now", !(await s.setupHousing()).connected);
    ok("back on: the same address as before", (await actions.setHousingPushAction(true)).ok && (await s.setupHousing()).pushPath === `/api/housing/push/${token}`);
    ok("its leads stay", (await leadsFrom()) >= 12);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
