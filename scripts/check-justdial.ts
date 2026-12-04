/**
 * check:justdial — enquiries from the company's JustDial listing (owner, 4 Dec 2026 — src/lib/justdial).
 *
 *   1. Where it shows: the migration, the lead source and its score, Settings › JustDial (India's, Leads'), the
 *      marketplace card live, its detector, the address kept out of the access log.
 *   2. JustDial's own words: a GET's query string, a form, JSON; any case; the name with its prefix, the mobile before
 *      the landline, what they looked for and where, the Do Not Call flags, the listing's own company kept out of theirs.
 *   3. Connecting: a rep can't; the owner gets an address with a secret in it, the same one each time until a new one
 *      is made — which ends the old.
 *   4. An enquiry sent: a lead at once, marked JustDial, titled for what they looked for; answered RECEIVED; sent again,
 *      nothing more; a POST form and JSON too; no leadid — NO LEADID, nothing kept; a wrong address — 404.
 *   5. Ones that can't be leads: nothing to reach them by — recorded with why, answered RECEIVED, no lead.
 *   6. Who enquiries go to: the rules, or one person.
 *   7. Switched off in Settings › Integrations: answered, nothing kept, nothing connects; back on, it brings them in.
 *   8. The screen, the marketplace card, disconnecting.
 *
 * In a scratch workspace built from the migrations, dropped after.
 *
 *   npm run check:justdial
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { directClient } from "../src/lib/tenancy/direct-client";
import { renderHtml } from "./lib/render-html";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" && detail !== undefined ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);
const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}
const textOf = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");

type Actor = { id: string; name: string; email: string; role: string };
let actor: Actor | null = null;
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
  usePathname: () => "/settings/justdial",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzjustdial.localhost:3000" }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {}, getAll: () => [] }),
};
const load = Module.createRequire(__filename);
const internals = Module as unknown as {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
  _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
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

const MIGRATION = "prisma/migrations/20261234500000_justdial/migration.sql";
const TAG = "Zzjd";
/** An enquiry as JustDial sends it, in its query string. */
const enquiry = (leadid: string, extra: Record<string, string> = {}) =>
  new URLSearchParams({
    leadid,
    leadtype: "category",
    prefix: "Mr",
    name: `${TAG} Pravin ${leadid}`,
    mobile: `98337${String(10000 + Number(leadid.replace(/\D/g, "") || 0)).slice(-5)}`,
    phone: "02224123456",
    email: "",
    category: "Interior Designers",
    area: "Dadar",
    city: "Mumbai",
    pincode: "400014",
    dncmobile: "0",
    dncphone: "0",
    date: "2026-12-04",
    time: "11:30:00",
    company: "Zz Our Own Interiors Pvt Ltd",
    brancharea: "Andheri West",
    branchpin: "400053",
    parentid: "PXX22.XX22.123456789.A1B2",
    ...extra,
  });

async function main() {
  section("1. Where it shows");
  ok("the migration adds the source, the connection and the enquiries", /ADD VALUE IF NOT EXISTS 'JUSTDIAL'/.test(read(MIGRATION)) && read(MIGRATION).includes(`"justdial_connections"`) && read(MIGRATION).includes(`"justdial_enquiries"`));
  ok("JustDial is a lead source, scored as IndiaMART is", read("src/lib/leads/source.ts").includes(`JUSTDIAL: "JustDial"`) && read("src/lib/leads/score.ts").includes("JUSTDIAL: 8,"));
  ok("Settings › Integrations: JustDial is live, with its own settings", /key: "justdial",[\s\S]{0,400}settingsHref: "\/settings\/justdial",\s+status: "live"/.test(read("src/lib/integrations/catalogue.ts")));
  ok("  and says when it's connected", read("src/lib/integrations/connections.ts").includes("async justdial()"));
  ok("Settings › JustDial is settings.manage's, in India, where Leads is", /key: "justdial",[\s\S]{0,400}permission: "settings.manage",\s+module: "leads",\s+countryFeature: "justdial"/.test(read("src/lib/settings/catalogue.ts")) && /justdial: \["IN"\]/.test(read("src/lib/modules.ts")));
  ok("its actions, and IndiaMART's, are listed", read("src/lib/module-actions.ts").includes(`"justdial.ts": "core"`) && read("src/lib/module-actions.ts").includes(`"indiamart.ts": "core"`));
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { redactAccessPath } = require("../src/lib/logs/access-log") as typeof import("../src/lib/logs/access-log");
  /* eslint-enable @typescript-eslint/no-require-imports */
  ok("its address — and IndiaMART's push address — kept out of the access log", redactAccessPath("/api/justdial/abcDEF123_secret-token-xyz") === "/api/justdial/:token" && redactAccessPath("/api/indiamart/push/abcDEF123_secret") === "/api/indiamart/push/:token");

  section("2. JustDial's own words");
  /* eslint-disable @typescript-eslint/no-require-imports */
  const api = require("../src/lib/justdial/api") as typeof import("../src/lib/justdial/api");
  const { leadPayloadSchema } = require("../src/lib/lead-capture/intake") as typeof import("../src/lib/lead-capture/intake");
  /* eslint-enable @typescript-eslint/no-require-imports */
  // Edesy's example, word for word.
  const edesy = api.justdialFields(new URLSearchParams("leadid=123456&name=Pravin&mobile=9833700533&category=Interior+Designers&area=Dadar&city=Mumbai&dncmobile=0"), "", "");
  const fromEdesy = api.leadPayloadOfJustdial(edesy);
  ok("a GET's query string: the id, name, mobile, what and where", api.justdialLeadId(edesy) === "123456" && fromEdesy.name === "Pravin" && fromEdesy.phone === "9833700533" && fromEdesy.product_interest === "Interior Designers" && fromEdesy.city === "Mumbai" && fromEdesy.source === "JUSTDIAL", fromEdesy);
  ok("  and the intake takes it", leadPayloadSchema.safeParse(fromEdesy).success);
  const full = api.leadPayloadOfJustdial(api.justdialFields(enquiry("777", { dncmobile: "1" }), "", ""));
  ok("the prefix goes before the name; the landline and where they looked in the note", full.name === `Mr ${TAG} Pravin 777` && /Landline: 02224123456/.test(full.message ?? "") && /Where they looked: Dadar, Mumbai/.test(full.message ?? "") && full.pincode === "400014", full);
  ok("  on the Do Not Call registry: said so", /Do Not Call registry/.test(full.message ?? ""));
  ok("  the listing's own company is the listing's — not made their company", full.company === "" && /Through your listing: Zz Our Own Interiors Pvt Ltd, Andheri West 400053 \(JustDial contract PXX22/.test(full.message ?? ""), full.message);
  ok("  how they found it: by the category", /they searched the category/.test(full.message ?? ""));
  const form = api.justdialFields(new URLSearchParams(), "LeadID=F1&Name=Asha&Mobile=%2B91+98100+00001", "application/x-www-form-urlencoded");
  ok("a form, any case: read", api.justdialLeadId(form) === "F1" && api.leadPayloadOfJustdial(form).phone === "+919810000001", form);
  const json = api.justdialFields(new URLSearchParams("leadid=J0"), JSON.stringify({ leadid: "J1", name: "Ravi", mobile: "9810000002" }), "application/json");
  ok("JSON: read, over the query string", api.justdialLeadId(json) === "J1" && api.leadPayloadOfJustdial(json).name === "Ravi");
  ok("no leadid, or a strange one: no enquiry", api.justdialLeadId({ name: "x" }) === null && api.justdialLeadId({ leadid: "a b<c>" }) === null);
  ok("no name: still a lead, named for JustDial", api.leadPayloadOfJustdial({ leadid: "N1", mobile: "9810000003" }).name === "JustDial enquirer");

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const host = new URL(url).hostname;
  const realName = new URL(url).pathname.slice(1);
  section("A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so a scratch database may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  const scratch = `${realName}_justdial`;
  const real = directClient(url, { max: 1 });
  const realBefore = JSON.stringify(await real.justdialConnection.findMany());
  const admin = directClient(withDatabase(url, "postgres"), { max: 1 });
  let close: (() => Promise<void>) | null = null;
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${scratch}"`);
    const started = Date.now();
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: withDatabase(url, scratch) }, timeout: 10 * 60_000 });
    ok("built from the migrations", true, `${Math.round((Date.now() - started) / 1000)} s`);
    process.env.DATABASE_URL = withDatabase(url, scratch);
    process.env.CONTROL_DATABASE_URL = "";
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
    close = () => db.$disconnect();
    const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
    /* eslint-enable @typescript-eslint/no-require-imports */
    const tenant = {
      id: randomUUID(),
      slug: "zzjustdial",
      name: "zzjustdial",
      status: "ACTIVE" as const,
      dbUrl: withDatabase(url, scratch),
      primaryHost: "zzjustdial.localhost",
      hosts: ["zzjustdial.localhost"],
      source: "env" as const,
      isDefault: false,
      keyBundleCipher: null,
      country: "IN",
      timezone: "Asia/Kolkata",
      entitlements: { v: 1 as const, all: true, modules: [], seats: null, copilotTokens: null, customDomains: null, plans: [] },
      holdReason: null,
    } as unknown as Parameters<typeof runAsTenant>[0];
    await runAsTenant(tenant, () => run(db));
  } finally {
    actor = null;
    await close?.().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`).catch(() => {});
    const left = await admin.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from pg_database where datname = '${scratch}'`);
    ok("the scratch database is dropped", Number(left[0]?.n ?? 1) === 0);
    await admin.$disconnect();
  }
  ok("the real workspace's JustDial connection is as it was", JSON.stringify(await real.justdialConnection.findMany()) === realBefore);
  await real.$disconnect();

  console.log(failures === 0 ? `\nAll ${passes} JustDial checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

async function run(db: typeof import("../src/lib/db").db) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const actions = require("../src/actions/justdial") as typeof import("../src/actions/justdial");
  const integrations = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
  const server = require("../src/lib/justdial/server") as typeof import("../src/lib/justdial/server");
  const route = require("../src/app/api/justdial/[token]/route") as typeof import("../src/app/api/justdial/[token]/route");
  const { JustdialSettings, justdialEmail } = require("../src/components/settings/justdial-settings") as typeof import("../src/components/settings/justdial-settings");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const user = (name: string, extra: Record<string, unknown> = {}) =>
    db.user.create({ data: { name, email: `${name.toLowerCase().replace(/\W+/g, ".")}@zz-justdial.in`, passwordHash: "!", role: "SALES", ...extra }, select: { id: true, name: true, email: true, role: true } });
  const owner = await user("Zz Owner", { role: "ADMIN", isSuperAdmin: true });
  const rep = await user("Zz Rep");
  const as = (who: { id: string; name: string; email: string | null; role: string }) => {
    actor = { id: who.id, name: who.name, email: who.email!, role: who.role };
  };
  const leadsFrom = () => db.lead.count({ where: { source: "JUSTDIAL" } });
  const call = (token: string, query: URLSearchParams | string, init: { method?: "GET" | "POST"; body?: string; type?: string } = {}) => {
    const request = new Request(`http://zzjustdial.localhost/api/justdial/${token}?${String(query)}`, {
      method: init.method ?? "GET",
      ...(init.body !== undefined ? { body: init.body, headers: { "content-type": init.type ?? "application/x-www-form-urlencoded" } } : {}),
    });
    const params = { params: Promise.resolve({ token }) };
    return init.method === "POST" ? route.POST(request, params) : route.GET(request, params);
  };

  section("3. Connecting");
  as(rep);
  const repTry = await actions.connectJustdial();
  ok("a rep can't connect it", !repTry.ok && /settings/.test(repTry.ok ? "" : repTry.error), repTry);
  ok("  nor open its settings", !(await actions.justdialSettings()).ok);
  as(owner);
  const made = await actions.connectJustdial();
  const token = made.ok ? (made.data.path.split("/").pop() ?? "") : "";
  ok("the owner gets an address with a secret in it", made.ok && made.data.path.startsWith("/api/justdial/") && /^[A-Za-z0-9_-]{24,}$/.test(token), made);
  const row = await db.justdialConnection.findUniqueOrThrow({ where: { id: "default" } });
  ok("  kept as a digest and encrypted — never as it is", !row.pushTokenEnc.includes(token) && !row.pushTokenHash.includes(token));
  const again = await actions.connectJustdial();
  ok("  connecting again gives the same address", again.ok && made.ok && again.data.path === made.data.path);
  ok("  audited", (await db.auditLog.count({ where: { entityType: "JustdialConnection" } })) === 2);

  section("4. An enquiry sent");
  const first = await call(token, enquiry("101"));
  const firstText = await first.text();
  ok("a GET with the enquiry: answered RECEIVED", first.status === 200 && firstText === "RECEIVED", `${first.status} ${firstText}`);
  const lead = await db.lead.findFirst({ where: { source: "JUSTDIAL" }, select: { title: true, sourceDetail: true, description: true, contact: { select: { name: true, phone: true } } } });
  ok("a lead at once, marked JustDial, titled for what they looked for", (await leadsFrom()) === 1 && !!lead?.title.startsWith("Interior Designers — ") && /JustDial · Interior Designers/.test(lead.sourceDetail ?? ""), lead);
  ok("  the person with their mobile", lead?.contact?.name === `Mr ${TAG} Pravin 101` && !!lead.contact.phone?.includes("98337"), lead?.contact);
  const rec = await db.justdialEnquiry.findUnique({ where: { jdLeadId: "101" } });
  ok("  recorded once, with the lead it made and what they looked for", rec?.outcome === "created" && !!rec.leadId && rec.category === "Interior Designers", rec);
  ok("  the connection knows when JustDial last sent one", !!(await db.justdialConnection.findUniqueOrThrow({ where: { id: "default" } })).lastPushAt);
  const twice = await call(token, enquiry("101"));
  ok("sent again: RECEIVED, nothing more made", twice.status === 200 && (await twice.text()) === "RECEIVED" && (await leadsFrom()) === 1 && (await db.justdialEnquiry.count()) === 1);
  const posted = await call(token, "", { method: "POST", body: enquiry("102").toString() });
  ok("a POST form: brought in too", posted.status === 200 && (await leadsFrom()) === 2);
  const asJson = await call(token, "", { method: "POST", body: JSON.stringify(Object.fromEntries(enquiry("103"))), type: "application/json" });
  ok("  JSON: brought in too", asJson.status === 200 && (await leadsFrom()) === 3);
  const empty = await call(token, "");
  ok("no leadid — opening the address in a browser: NO LEADID, nothing kept", empty.status === 200 && (await empty.text()) === "NO LEADID" && (await db.justdialEnquiry.count()) === 3);
  ok("a wrong address is a 404", (await call("x".repeat(32), enquiry("104"))).status === 404 && (await call("bad", enquiry("104"))).status === 404 && !(await db.justdialEnquiry.findUnique({ where: { jdLeadId: "104" } })));

  section("5. Ones that can't be leads");
  const nobody = await call(token, enquiry("105", { mobile: "", phone: "", email: "" }));
  const skipped = await db.justdialEnquiry.findUnique({ where: { jdLeadId: "105" } });
  ok("nothing to reach them by: RECEIVED, recorded as skipped with why, no lead", nobody.status === 200 && skipped?.outcome === "skipped" && /email or phone/.test(skipped.note ?? "") && (await leadsFrom()) === 3, skipped);

  section("6. Who enquiries go to");
  const toRep = await actions.setJustdialOwnerAction(rep.id);
  ok("the owner sends them all to the rep", toRep.ok, toRep);
  await call(token, enquiry("106"));
  const repRec = await db.justdialEnquiry.findUnique({ where: { jdLeadId: "106" }, select: { leadId: true } });
  const assigned = repRec?.leadId ? await db.lead.findUnique({ where: { id: repRec.leadId }, select: { ownerUserId: true } }) : null;
  ok("  the next one is the rep's", assigned?.ownerUserId === rep.id, assigned);
  ok("  someone who isn't a user can't be chosen", !(await actions.setJustdialOwnerAction("nope")).ok);
  ok("  back to the rules", (await actions.setJustdialOwnerAction(null)).ok && (await db.justdialConnection.findUniqueOrThrow({ where: { id: "default" } })).ownerUserId === null);

  section("7. Switched off in Settings › Integrations");
  ok("the owner switches JustDial off", (await integrations.setIntegrationEnabled("justdial", false)).ok);
  const offCall = await call(token, enquiry("107"));
  ok("  an enquiry is answered RECEIVED, and nothing kept", offCall.status === 200 && (await offCall.text()) === "RECEIVED" && !(await db.justdialEnquiry.findUnique({ where: { jdLeadId: "107" } })));
  const offConnect = await actions.connectJustdial(true);
  ok("  no new address can be made", !offConnect.ok && /switched off/.test(offConnect.ok ? "" : offConnect.error));
  ok("back on", (await integrations.setIntegrationEnabled("justdial", true)).ok);
  const backOn = await call(token, enquiry("107"));
  ok("  JustDial sending it again brings it in", backOn.status === 200 && !!(await db.justdialEnquiry.findUnique({ where: { jdLeadId: "107" } })));

  section("8. The screen, the card, a new address, disconnecting");
  const settings = await actions.justdialSettings();
  ok("Settings › JustDial's view: connected, enquiries counted, the people", settings.ok && settings.data.connected && settings.data.brought.total === 5 && settings.data.brought.recent === 5 && settings.data.people.length >= 2, settings.ok ? settings.data.brought : settings);
  if (settings.ok) {
    const html = textOf(await renderHtml(createElement(JustdialSettings, { view: settings.data, origin: "https://zzjustdial.example" })));
    ok(
      "drawn: connected, bringing them in, the address with its secret hidden, who they go to",
      ["Connected", "Bringing in enquiries", "Send it to JustDial", "https://zzjustdial.example/api/justdial/••••••", "Copy an email to JustDial", "Who enquiries go to"].every((w) => html.includes(w)) && !html.includes(token),
      html.slice(0, 500),
    );
  }
  ok("the email to JustDial has the address and asks for a GET", justdialEmail("https://x.example/api/justdial/abc").includes("https://x.example/api/justdial/abc") && /GET request/.test(justdialEmail("x")));
  const cards = await integrations.getIntegrationCards();
  const card = cards.find((c) => c.key === "justdial");
  ok("the marketplace card: connected, with what came in", card?.state === "connected" && /5 enquiries brought into Leads/.test(card.note ?? ""), card);

  const renewed = await actions.connectJustdial(true);
  const newToken = renewed.ok ? (renewed.data.path.split("/").pop() ?? "") : "";
  ok("a new address: made, and different", renewed.ok && newToken !== token && /^[A-Za-z0-9_-]{24,}$/.test(newToken));
  ok("  the old one ends at once", (await call(token, enquiry("108"))).status === 404 && !(await db.justdialEnquiry.findUnique({ where: { jdLeadId: "108" } })));
  ok("  the new one works", (await call(newToken, enquiry("108"))).status === 200 && !!(await db.justdialEnquiry.findUnique({ where: { jdLeadId: "108" } })));

  const gone = await actions.disconnectJustdial();
  ok("disconnected: enquiries no longer taken, the leads kept", gone.ok && !(await server.justdialSetup()).connected && (await call(newToken, enquiry("109"))).status === 404 && (await leadsFrom()) === 6);
  const back = await actions.connectJustdial();
  ok("  connected again: the same address as before", back.ok && back.data.path.endsWith(newToken));
  const off = await actions.justdialSettings();
  const offHtml = off.ok ? textOf(await renderHtml(createElement(JustdialSettings, { view: { ...off.data, connected: false, pushPath: null }, origin: "https://zzjustdial.example" }))) : "";
  ok("the screen before connecting explains and offers the address", offHtml.includes("JustDial has no key to paste") && offHtml.includes("Make the address"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
