/**
 * check:twilio — SMS through the company's Twilio account instead of MSG91 (owner, 4 Dec 2026 — src/lib/twilio,
 * src/actions/twilio.ts, the provider choice in src/actions/msg91.ts, src/app/api/twilio/status).
 *
 *   1. The pure part: Twilio's signature, against Twilio's own published examples; numbers in Twilio's shape; what an
 *      admin types as the sender; a use's words; how far along each status is.
 *   2. Where it shows: the migration, the marketplace card, Settings › Twilio, India's for now, the status route.
 *   3. MSG91 first: with nothing chosen, a reminder goes through MSG91 and Twilio hears nothing.
 *   4. Connecting: only settings.manage; a malformed SID, token or sender refused without asking Twilio; a token Twilio
 *      refuses, a number not on the account or unable to text, a Messaging Service it hasn't got, a suspended account —
 *      nothing kept; a good one kept, the token encrypted; the sender changed without the token again.
 *   5. Choosing Twilio: only settings.manage; a use with no words written doesn't go; words with too many variables are
 *      refused.
 *   6. Sending: to +91…, the words filled, from the Messaging Service, the status address given; on the mail log with
 *      Twilio's id; once per claim; never to a reseller's customer or a contact with no phone; Twilio's refusal, a token
 *      it stops accepting, and Twilio being down; an appointment reminder by the heartbeat.
 *   7. Statuses: unsigned, signed with another token, for another address, or altered — refused, nothing kept; signed —
 *      kept on the message and its mail log line, delivered or failed with why; a late "sent" never undoes "delivered";
 *      another account's or an unknown message let be; through the route itself, behind a proxy too.
 *   8. The test SMS: settings.manage only; to the number typed.
 *   9. Switched off in Settings › Integrations: nothing goes, through Twilio or MSG91; the webhook keeps nothing; back on,
 *      it sends.
 *  10. Back to MSG91: chosen again, reminders go through MSG91.
 *  11. The screens; disconnecting goes back to MSG91, forgets the token, and the webhook then refuses everything.
 *
 * In a scratch workspace built from the migrations, dropped after. Twilio and MSG91 are fakes, reached through an
 * injected fetcher — and global fetch is the same fake, so nothing leaves this machine.
 *
 *   npm run check:twilio
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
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

// ── Who the code thinks is calling ──────────────────────────────────────────────────────────────

type Actor = { id: string; name: string; email: string; role: string };
let actor: Actor | null = null;
const session = {
  requireUser: async () => {
    if (!actor) throw new Error("The check called an action without saying who was calling it.");
    return actor;
  },
  currentUser: async () => actor,
  viewAsContext: async () => null,
  refuseWhileViewingAs: async () => null,
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const navigation = {
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/settings/twilio",
};
const nextHeaders = {
  headers: async () => new Headers({ host: "zztwilio.localhost:3000" }),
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

const textOf = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ");

// ── A fake Twilio, and a fake MSG91 ─────────────────────────────────────────────────────────────

const SID = `AC${"a1".repeat(16)}`;
const TOKEN = "f0".repeat(16);
const OTHER_TOKEN = "0f".repeat(16);
const NUMBER = "+14155550100";
const SERVICE = `MG${"b2".repeat(16)}`;
const MSG91_KEY = "zzMsg91AuthKey0000111122";

type Call = { host: string; method: string; path: string; query: URLSearchParams; form: URLSearchParams; auth: string | null; authkey: string | null; body: Record<string, unknown> };
const fake = {
  calls: [] as Call[],
  escaped: [] as string[],
  accountStatus: "active",
  accountType: "Full",
  numbers: [
    { phone_number: NUMBER, friendly_name: "(415) 555-0100", capabilities: { sms: true, voice: true, mms: true } },
    { phone_number: "+14155550199", friendly_name: "(415) 555-0199", capabilities: { sms: false, voice: true, mms: false } },
  ],
  services: new Map<string, string>([[SERVICE, "Zz Reminders"]]),
  /** What a send answers instead of success. */
  sendAnswer: null as null | { status: number; body: unknown },
  sent: 0,
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const headers = new Headers(init?.headers);
  const raw = init?.body ? String(init.body) : "";
  const call: Call = {
    host: url.hostname,
    method: init?.method ?? "GET",
    path: url.pathname,
    query: url.searchParams,
    form: new URLSearchParams(headers.get("content-type")?.includes("form") ? raw : ""),
    auth: headers.get("authorization"),
    authkey: headers.get("authkey"),
    body: headers.get("content-type")?.includes("json") && raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
  };

  if (url.hostname === "control.msg91.com") {
    fake.calls.push(call);
    if (call.authkey !== MSG91_KEY) return reply({ code: "401", errors: "Unauthorized", status: "fail", hasError: true }, 401);
    if (url.pathname === "/api/v5/flows") return reply({ data: [{ flow_id: "64a0renewal", flow_name: "renewal_reminder" }], msg_type: "Success" });
    if (url.pathname === "/api/v5/sms/getTemplateVersions") {
      return reply({
        data: [{ template_id: "64a0renewal", template_name: "renewal_reminder", template_data: "Dear ##name##, your ##item## renews on ##date##. - ZZCO", sender_id: "ZZCOIN", DLT_ID: "1207160000000", active_status: "1", status: "1" }],
        hasError: false,
      });
    }
    if (url.pathname === "/api/v5/flow") return reply({ type: "success", message: "msg91-request-1" });
    return reply({ message: "no such path" }, 404);
  }
  if (url.hostname !== "api.twilio.com" && url.hostname !== "messaging.twilio.com") {
    // Nothing but the two fakes.
    fake.escaped.push(url.toString());
    return new Response("not here", { status: 599 });
  }

  fake.calls.push(call);
  if (call.auth !== `Basic ${Buffer.from(`${SID}:${TOKEN}`).toString("base64")}`) return reply({ code: 20003, message: "Authenticate", more_info: "https://www.twilio.com/docs/errors/20003", status: 401 }, 401);
  if (url.hostname === "messaging.twilio.com") {
    const mg = url.pathname.split("/").pop() ?? "";
    const name = fake.services.get(mg);
    return name ? reply({ sid: mg, account_sid: SID, friendly_name: name }) : reply({ code: 20404, message: `The requested resource /Services/${mg} was not found`, status: 404 }, 404);
  }
  if (call.method === "GET" && url.pathname === `/2010-04-01/Accounts/${SID}.json`) return reply({ sid: SID, friendly_name: "Zz Traders", status: fake.accountStatus, type: fake.accountType });
  if (call.method === "GET" && url.pathname === `/2010-04-01/Accounts/${SID}/IncomingPhoneNumbers.json`) {
    const wanted = url.searchParams.get("PhoneNumber");
    return reply({ incoming_phone_numbers: fake.numbers.filter((n) => !wanted || n.phone_number === wanted) });
  }
  if (call.method === "POST" && url.pathname === `/2010-04-01/Accounts/${SID}/Messages.json`) {
    if (fake.sendAnswer) return reply(fake.sendAnswer.body, fake.sendAnswer.status);
    fake.sent += 1;
    const sid = `SM${String(fake.sent).padStart(32, "0")}`;
    return reply({ sid, account_sid: SID, to: call.form.get("To"), body: call.form.get("Body"), status: call.form.get("MessagingServiceSid") ? "accepted" : "queued" }, 201);
  }
  return reply({ code: 20404, message: "The requested resource was not found", status: 404 }, 404);
}
const fetcher = fakeFetch as typeof fetch;
const realFetch = globalThis.fetch;
globalThis.fetch = fetcher;

const twilioCalls = () => fake.calls.filter((c) => c.host.endsWith("twilio.com"));
const twilioSends = () => fake.calls.filter((c) => c.host === "api.twilio.com" && c.method === "POST");
const msg91Sends = () => fake.calls.filter((c) => c.host === "control.msg91.com" && c.path === "/api/v5/flow");

const api = load("../src/lib/twilio/api") as typeof import("../src/lib/twilio/api");
const words = load("../src/lib/twilio/words") as typeof import("../src/lib/twilio/words");
const uses = load("../src/lib/msg91/uses") as typeof import("../src/lib/msg91/uses");
const { integrationOf } = load("../src/lib/integrations/catalogue") as typeof import("../src/lib/integrations/catalogue");
const { SETTINGS_ITEMS } = load("../src/lib/settings/catalogue") as typeof import("../src/lib/settings/catalogue");
const { COUNTRY_FEATURES } = load("../src/lib/modules") as typeof import("../src/lib/modules");

// ── 1–2. The pure part, and where it shows ──────────────────────────────────────────────────────

const MIGRATION = "prisma/migrations/20261234600000_twilio/migration.sql";

function pure() {
  section("1. Twilio's signature, numbers, senders, words, statuses");
  // Twilio's published examples (its security docs, and twilio-node's own test of validateRequest).
  const example = (caller: string): [string, string][] => [
    ["CallSid", "CA1234567890ABCDE"],
    ["Caller", caller],
    ["Digits", "1234"],
    ["From", caller],
    ["To", "+18005551212"],
  ];
  const exampleUrl = "https://mycompany.com/myapp.php?foo=1&bar=2";
  ok("the signature is Twilio's own, for both of its published examples", api.twilioSignature("12345", exampleUrl, example("+14158675309")) === "RSOYDt4T1cUTdK1PDd93/VVr8B8=" && api.twilioSignature("12345", exampleUrl, example("+12349013030")) === "0/KCTR6DLpKmkAf8muzZqo1nDgQ=");
  ok("  the fields' order as posted doesn't matter — they're sorted", api.twilioSignature("12345", exampleUrl, [...example("+14158675309")].reverse()) === "RSOYDt4T1cUTdK1PDd93/VVr8B8=");
  const good = "RSOYDt4T1cUTdK1PDd93/VVr8B8=";
  ok("  matched against any of the addresses it may have been signed for", api.signatureMatches("12345", good, ["https://elsewhere.example/x", exampleUrl], example("+14158675309")));
  ok(
    "  another token, another address, an altered field, or none at all: no match",
    !api.signatureMatches("54321", good, [exampleUrl], example("+14158675309")) &&
      !api.signatureMatches("12345", good, ["https://mycompany.com/myapp.php?foo=1&bar=3"], example("+14158675309")) &&
      !api.signatureMatches("12345", good, [exampleUrl], example("+14158675300")) &&
      !api.signatureMatches("12345", "", [exampleUrl], example("+14158675309")) &&
      !api.signatureMatches("12345", "x", [exampleUrl], example("+14158675309")),
  );

  ok("numbers: ten digits in India get +91, a leading 0 goes", api.twilioNumber("98100 00001", "IN") === "+919810000001" && api.twilioNumber("098100 00001", "IN") === "+919810000001" && api.twilioNumber("+91 98100 00001", "IN") === "+919810000001");
  ok("  a number with its own code keeps it; too short is none", api.twilioNumber("+1 (415) 555-0100", "IN") === "+14155550100" && api.twilioNumber("12345", "IN") === null);
  ok("the sender: a number, made +…", JSON.stringify(api.readSender(" +1 415 555 0100 ", "IN")) === JSON.stringify({ kind: "number", number: NUMBER }));
  ok("  a Messaging Service SID", JSON.stringify(api.readSender(SERVICE.toUpperCase().replace(/^MG/, "mg"), "IN")) === JSON.stringify({ kind: "service", sid: SERVICE }));
  ok("  neither: an MG that's too short, letters, nothing", api.readSender("MG123", "IN") === null && api.readSender("ZZCOIN", "IN") === null && api.readSender("", "IN") === null);
  ok("Account SIDs, tokens and message ids by their shape", api.isAccountSid(SID) && !api.isAccountSid("AC123") && api.isAuthToken(TOKEN) && !api.isAuthToken("short") && api.isMessageSid(`SM${"0".repeat(32)}`) && !api.isMessageSid("SM1"));

  const renewal = uses.smsUseDefinition("remind.renewal");
  ok("a use's words: none, asked for", words.twilioWordsProblem(renewal, "  ")?.includes("Write the words") === true);
  ok("  more variables than the use fills: refused", words.twilioWordsProblem(renewal, "##a## ##b## ##c## ##d## ##e## ##f## ##g##")?.includes("7 variables") === true);
  ok("  too long: refused", words.twilioWordsProblem(renewal, "x".repeat(words.TWILIO_WORDS_MAX + 1))?.includes("under") === true);
  ok("  each use's sample will do", uses.SMS_USES.every((u) => words.twilioWordsProblem(u, u.sample) === null));
  ok(
    "statuses: delivered is further than sent, sent than queued; delivered and failed are where it ends",
    api.statusStage("delivered") > api.statusStage("sent") && api.statusStage("sent") > api.statusStage("queued") && api.statusStage("failed") === api.statusStage("delivered") && !api.isTwilioStatus("nonsense"),
  );
  ok("Twilio's error codes in words", /unreachable/.test(api.twilioErrorWords("30003") ?? "") && api.twilioErrorWords("99999") === "Twilio error 99999" && api.twilioErrorWords(null) === null);

  section("2. Where it shows");
  ok("the migration adds the choice, the account, the messages and the words, additively", ["sms_settings", "twilio_connections", "twilio_messages"].every((t) => read(MIGRATION).includes(`CREATE TABLE IF NOT EXISTS "${t}"`)) && /ADD COLUMN IF NOT EXISTS "twilioText"/.test(read(MIGRATION)) && !/DROP /.test(read(MIGRATION)));
  const card = integrationOf("twilio");
  ok("Settings › Integrations: Twilio is live, in SMS and WhatsApp, set up in Settings › Twilio", card?.status === "live" && card.category === "messaging" && card.settingsHref === "/settings/twilio" && card.offEffect.length > 20, card);
  ok("  and says when it's connected", read("src/lib/integrations/connections.ts").includes("async twilio()"));
  ok("Settings › Twilio is settings.manage's, where SMS messages is — India, for now", SETTINGS_ITEMS.some((s) => s.key === "twilio" && s.href === "/settings/twilio" && s.permission === "settings.manage" && s.countryFeature === "twilio") && COUNTRY_FEATURES.twilio.join() === "IN");
  ok("the status route is there", existsSync(path.join(process.cwd(), "src/app/api/twilio/status/route.ts")));
  ok("its actions are listed as settings'", read("src/lib/module-actions.ts").includes(`"twilio.ts": "core"`));
}

// ── The scratch database ────────────────────────────────────────────────────────────────────────

async function main() {
  pure();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const host = new URL(url).hostname;
  const realName = new URL(url).pathname.slice(1);
  section("A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so a scratch database may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  const scratch = `${realName}_twilio`;
  const real = directClient(url, { max: 1 });
  const realBefore = JSON.stringify(await real.twilioConnection.findMany().catch(() => "not migrated"));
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
      slug: "zztwilio",
      name: "zztwilio",
      status: "ACTIVE" as const,
      dbUrl: withDatabase(url, scratch),
      primaryHost: "zztwilio.localhost",
      hosts: ["zztwilio.localhost"],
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
    globalThis.fetch = realFetch;
    await close?.().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`).catch(() => {});
    const left = await admin.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from pg_database where datname = '${scratch}'`);
    ok("the scratch database is dropped", Number(left[0]?.n ?? 1) === 0);
    await admin.$disconnect();
  }
  ok("nothing was asked of anywhere but the fakes", fake.escaped.length === 0, fake.escaped);
  ok("the real workspace's Twilio connection is as it was", JSON.stringify(await real.twilioConnection.findMany().catch(() => "not migrated")) === realBefore);
  await real.$disconnect();

  console.log(failures === 0 ? `\nAll ${passes} Twilio checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

async function run(db: typeof import("../src/lib/db").db) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const twilioActions = require("../src/actions/twilio") as typeof import("../src/actions/twilio");
  const smsActions = require("../src/actions/msg91") as typeof import("../src/actions/msg91");
  const integrations = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
  const sms = require("../src/lib/msg91/server") as typeof import("../src/lib/msg91/server");
  const twilio = require("../src/lib/twilio/server") as typeof import("../src/lib/twilio/server");
  const appts = require("../src/lib/whatsapp-uses/appointments") as typeof import("../src/lib/whatsapp-uses/appointments");
  const route = require("../src/app/api/twilio/status/route") as typeof import("../src/app/api/twilio/status/route");
  const { decryptSecret } = require("../src/lib/crypto") as typeof import("../src/lib/crypto");
  const { connectionOf } = require("../src/lib/integrations/connections") as typeof import("../src/lib/integrations/connections");
  const { TwilioSettings } = require("../src/components/settings/twilio-settings") as typeof import("../src/components/settings/twilio-settings");
  const { SmsSettings } = require("../src/components/settings/sms-settings") as typeof import("../src/components/settings/sms-settings");
  /* eslint-enable @typescript-eslint/no-require-imports */

  // ── People, customers ──
  const person = (name: string, extra: Record<string, unknown> = {}) =>
    db.user.create({ data: { name, email: `${name.toLowerCase().replace(/\W+/g, ".")}@zz-twilio.in`, passwordHash: "!", role: "SALES", ...extra }, select: { id: true, name: true, email: true, role: true } });
  const bossRow = await person("Zz Boss", { role: "ADMIN", isSuperAdmin: true });
  const repRow = await person("Rep Zz");
  const boss: Actor = { id: bossRow.id, name: bossRow.name, email: bossRow.email!, role: bossRow.role };
  const rep: Actor = { id: repRow.id, name: repRow.name, email: repRow.email!, role: repRow.role };
  const as = async <T,>(who: Actor, fn: () => Promise<T>): Promise<T> => {
    const was = actor;
    actor = who;
    try {
      return await fn();
    } finally {
      actor = was;
    }
  };
  actor = boss;
  const company = (name: string, extra: Record<string, unknown> = {}) =>
    db.company.create({ data: { name, normalizedName: name.toLowerCase(), relationshipType: "CLIENT", createdById: boss.id, ownerUserId: boss.id, ...extra }, select: { id: true } });
  const acme = await company("Zz Acme Traders");
  const priya = await db.contact.create({ data: { companyId: acme.id, name: "Priya Zz", phone: "98100 00001", isPrimary: true }, select: { id: true } });
  const nophone = await db.contact.create({ data: { companyId: acme.id, name: "Nophone Zz", email: "nophone@zz-twilio.in" }, select: { id: true } });
  const reseller = await company("Zz Reseller", { relationshipType: "RESELLER" });
  const theirs = await company("Zz Reseller's Customer", { managedByResellerId: reseller.id });
  const theirContact = await db.contact.create({ data: { companyId: theirs.id, name: "Ravi Zz", phone: "98100 00002", isPrimary: true }, select: { id: true } });
  const renewalValues = ["Priya", "Zz Cloud Backup", "31 Dec 2026", "27", "Boss"];
  const renewal = (label: string, extra: Partial<Parameters<typeof sms.sendSmsUse>[0]> = {}) =>
    sms.sendSmsUse({ key: "remind.renewal", companyId: acme.id, contactId: priya.id, values: renewalValues, label, ...extra }, fetcher);

  section("3. MSG91 first — nothing chosen");
  const msg91 = await smsActions.connectMsg91(MSG91_KEY);
  const msg91Use = await smsActions.saveSmsUseAction({ key: "remind.renewal", enabled: true, templateId: "64a0renewal" });
  ok("MSG91 connected, renewal reminders switched on with its template", msg91.ok && msg91Use.ok, msg91Use.ok ? msg91 : msg91Use);
  ok("nothing chosen: SMS goes through MSG91", (await twilio.smsProvider()) === "MSG91" && msg91Use.ok && msg91Use.data.provider === "MSG91");
  const viaMsg91 = await renewal("Zz Through MSG91");
  ok("  a reminder goes to MSG91, and Twilio hears nothing", viaMsg91.ok && msg91Sends().length === 1 && twilioCalls().length === 0, viaMsg91);
  const msg91Logged = await db.marketingMessage.findFirst({ where: { channel: "SMS", textBody: { contains: "Zz Through MSG91" } } });
  ok("  logged as before: MSG91's template name, its request id", msg91Logged?.subject === "renewal_reminder" && msg91Logged.providerMessageId === "msg91-request-1" && msg91Logged.status === "SENT", msg91Logged);

  section("4. Connecting Twilio");
  const repTry = await as(rep, () => twilioActions.connectTwilioAction({ accountSid: SID, authToken: TOKEN, sender: NUMBER }));
  ok("somebody who can't change settings can't connect it", !repTry.ok && /settings/.test(repTry.ok ? "" : repTry.error) && (await db.twilioConnection.count()) === 0, repTry);
  const asked = twilioCalls().length;
  const noSid = await twilio.connectTwilio({ accountSid: "", authToken: TOKEN, sender: NUMBER }, boss.id, fetcher);
  const badSid = await twilio.connectTwilio({ accountSid: "AC123", authToken: TOKEN, sender: NUMBER }, boss.id, fetcher);
  const badToken = await twilio.connectTwilio({ accountSid: SID, authToken: "not-a-token", sender: NUMBER }, boss.id, fetcher);
  const noToken = await twilio.connectTwilio({ accountSid: SID, authToken: "", sender: NUMBER }, boss.id, fetcher);
  const badSender = await twilio.connectTwilio({ accountSid: SID, authToken: TOKEN, sender: "ZZCOIN" }, boss.id, fetcher);
  ok(
    "a missing or malformed SID, token or sender: said what's wrong, without asking Twilio",
    !noSid.ok && /Paste your Twilio Account SID/.test(noSid.error) && !badSid.ok && /starts AC/.test(badSid.error) && !badToken.ok && /32 letters/.test(badToken.error) && !noToken.ok && /Auth Token/.test(noToken.error) && !badSender.ok && /Messaging Service SID/.test(badSender.error) && twilioCalls().length === asked,
    [noSid, badSid, badToken, noToken, badSender],
  );
  const wrong = await twilio.connectTwilio({ accountSid: SID, authToken: OTHER_TOKEN, sender: NUMBER }, boss.id, fetcher);
  ok("a token Twilio refuses: said so, nothing kept", !wrong.ok && /doesn't accept/.test(wrong.error) && (await db.twilioConnection.count()) === 0, wrong);
  const notOurs = await twilio.connectTwilio({ accountSid: SID, authToken: TOKEN, sender: "+1 415 555 0142" }, boss.id, fetcher);
  ok("  a number that isn't on the account: refused", !notOurs.ok && /isn't one of this Twilio account's numbers/.test(notOurs.error), notOurs);
  const voiceOnly = await twilio.connectTwilio({ accountSid: SID, authToken: TOKEN, sender: "+14155550199" }, boss.id, fetcher);
  ok("  one that can't send SMS: refused", !voiceOnly.ok && /can't send SMS/.test(voiceOnly.error), voiceOnly);
  const noService = await twilio.connectTwilio({ accountSid: SID, authToken: TOKEN, sender: `MG${"c3".repeat(16)}` }, boss.id, fetcher);
  ok("  a Messaging Service the account hasn't got: refused", !noService.ok && /no Messaging Service/.test(noService.error), noService);
  fake.accountStatus = "suspended";
  const suspended = await twilio.connectTwilio({ accountSid: SID, authToken: TOKEN, sender: NUMBER }, boss.id, fetcher);
  fake.accountStatus = "active";
  ok("  a suspended account: refused", !suspended.ok && /suspended/.test(suspended.error) && (await db.twilioConnection.count()) === 0, suspended);

  const connected = await twilio.connectTwilio({ accountSid: ` ${SID} `, authToken: ` ${TOKEN} `, sender: "+1 (415) 555-0100" }, boss.id, fetcher);
  const row = await db.twilioConnection.findUnique({ where: { id: "default" } });
  ok("a good one: checked with Twilio, kept — the number in Twilio's shape, the account's name", connected.ok && row?.accountSid === SID && row.fromNumber === NUMBER && row.messagingServiceSid === null && row.accountName === "Zz Traders" && !row.trial, connected);
  ok("  the token kept encrypted", !!row && row.authTokenEnc !== TOKEN && !row.authTokenEnc.includes(TOKEN) && (await decryptSecret(row.authTokenEnc)) === TOKEN);
  ok("  Twilio was asked with the SID and token as Basic auth", fake.calls.some((c) => c.path === `/2010-04-01/Accounts/${SID}.json` && c.auth === `Basic ${Buffer.from(`${SID}:${TOKEN}`).toString("base64")}`));
  const toService = await twilioActions.connectTwilioAction({ accountSid: SID, authToken: "", sender: SERVICE });
  const serviceRow = await db.twilioConnection.findUnique({ where: { id: "default" } });
  ok(
    "the sender changed to a Messaging Service, without pasting the token again",
    toService.ok && serviceRow?.messagingServiceSid === SERVICE && serviceRow.fromNumber === null && serviceRow.senderName === "Zz Reminders" && (await decryptSecret(serviceRow.authTokenEnc)) === TOKEN,
    toService,
  );
  ok("  audited", (await db.auditLog.count({ where: { entityType: "TwilioConnection", entityId: "default", entityLabel: { contains: "Zz Reminders" } } })) === 1);
  const otherAccount = await twilio.connectTwilio({ accountSid: `AC${"d4".repeat(16)}`, authToken: "", sender: SERVICE }, boss.id, fetcher);
  ok("  but a blank token for another account: asked for", !otherAccount.ok && /Auth Token/.test(otherAccount.error), otherAccount);
  const card = await connectionOf("twilio");
  ok("the marketplace card: connected, from the Messaging Service, SMS still through MSG91", card.connected && /Zz Reminders/.test(card.note ?? "") && /still goes through MSG91/.test(card.note ?? ""), card);
  const stillMsg91 = await renewal("Zz Still MSG91");
  ok("connected isn't chosen: reminders still go through MSG91", stillMsg91.ok && msg91Sends().length === 2 && twilioSends().length === 0, stillMsg91);

  section("5. Choosing Twilio");
  const repChoose = await as(rep, () => smsActions.chooseSmsProviderAction("TWILIO"));
  ok("somebody who can't change settings can't choose it", !repChoose.ok && (await twilio.smsProvider()) === "MSG91", repChoose);
  ok("nor can anything but the two be chosen", !(await smsActions.chooseSmsProviderAction("CARRIER_PIGEON")).ok);
  const chosen = await smsActions.chooseSmsProviderAction("TWILIO");
  ok("the owner chooses Twilio", chosen.ok && chosen.data.provider === "TWILIO" && chosen.data.twilio.connected && (await twilio.smsProvider()) === "TWILIO", chosen);
  ok("  audited", (await db.auditLog.count({ where: { entityType: "SmsSettings", entityLabel: "SMS goes through Twilio" } })) === 1);
  const unwritten = await renewal("Zz Unwritten");
  ok("a use switched on with no words written for Twilio: doesn't go, says so — nothing to either", !unwritten.ok && /Write the words/.test(unwritten.error) && twilioSends().length === 0 && msg91Sends().length === 2, unwritten);
  const tooMany = await smsActions.saveSmsUseAction({ key: "remind.renewal", enabled: true, templateId: null, twilioText: "##a## ##b## ##c## ##d## ##e## ##f## ##g##" });
  ok("  words with more variables than it fills: refused", !tooMany.ok && /7 variables/.test(tooMany.error), tooMany);
  const RENEWAL_WORDS = "Dear ##name##, your ##item## renews on ##date##, in ##days## days. - ZZCO";
  const written = await smsActions.saveSmsUseAction({ key: "remind.renewal", enabled: true, templateId: null, twilioText: ` ${RENEWAL_WORDS} ` });
  const useRow = await db.smsUse.findUnique({ where: { key: "remind.renewal" } });
  ok("  good words: kept, and the MSG91 template stays chosen beside them", written.ok && useRow?.twilioText === RENEWAL_WORDS && useRow.enabled && useRow.templateId === "64a0renewal", written.ok ? useRow : written);

  section("6. Sending through Twilio");
  const callbackUrl = await twilio.statusCallbackUrl();
  ok("statuses come back to the workspace's own subdomain", callbackUrl.endsWith("/api/twilio/status") && callbackUrl.includes("zztwilio."), callbackUrl);
  const sent = await renewal("Zz Through Twilio", { noticeKind: "RENEWAL", claim: "renewal:zz-1:2026-12-04" });
  const out = twilioSends()[0];
  ok("a reminder goes to Twilio — none to MSG91", sent.ok && twilioSends().length === 1 && msg91Sends().length === 2, sent);
  ok(
    "  to +91…, the words filled in order, from the Messaging Service, the status address given",
    out?.form.get("To") === "+919810000001" &&
      out.form.get("Body") === "Dear Priya, your Zz Cloud Backup renews on 31 Dec 2026, in 27 days. - ZZCO" &&
      out.form.get("MessagingServiceSid") === SERVICE &&
      !out.form.has("From") &&
      out.form.get("StatusCallback") === callbackUrl &&
      out.path === `/2010-04-01/Accounts/${SID}/Messages.json`,
    out ? Object.fromEntries(out.form) : null,
  );
  const firstSid = `SM${"1".padStart(32, "0")}`;
  const logged = await db.marketingMessage.findFirst({ where: { channel: "SMS", textBody: { contains: "Zz Through Twilio" } } });
  ok("  on the mail log: sent, the words as they went, Twilio's id", logged?.status === "SENT" && logged.providerMessageId === firstSid && logged.body === out?.form.get("Body") && logged.noticeKind === "RENEWAL" && logged.subject === "Renewal reminders", logged);
  const kept = await db.twilioMessage.findUnique({ where: { sid: firstSid } });
  ok("  kept by its id, with where it went, the status address, its mail log line", kept?.status === "accepted" && kept.toPhone === "+919810000001" && kept.callbackUrl === callbackUrl && kept.marketingMessageId === logged?.id && kept.useKey === "remind.renewal", kept);
  const again = await renewal("Zz Through Twilio", { claim: "renewal:zz-1:2026-12-04" });
  ok("  the same claim again: not sent twice", !again.ok && again.skipped === true && twilioSends().length === 1 && (await db.smsSend.findUnique({ where: { key: "renewal:zz-1:2026-12-04" } }))?.ok === true);
  const resold = await sms.sendSmsUse({ key: "remind.renewal", companyId: theirs.id, contactId: theirContact.id, values: ["Ravi"], label: "Zz Resold" }, fetcher);
  const noPhone = await sms.sendSmsUse({ key: "remind.renewal", companyId: acme.id, contactId: nophone.id, values: ["Nophone"], label: "Zz Nophone" }, fetcher);
  ok("a reseller's customer, a contact with no phone: never sent", !resold.ok && /can't be sent an SMS/.test(resold.error) && !noPhone.ok && twilioSends().length === 1, [resold, noPhone]);

  fake.sendAnswer = { status: 400, body: { code: 21211, message: "The 'To' number +919810000001 is not a valid phone number.", more_info: "https://www.twilio.com/docs/errors/21211", status: 400 } };
  const refused = await renewal("Zz Refused");
  const refusedRow = await db.marketingMessage.findFirst({ where: { channel: "SMS", textBody: { contains: "Zz Refused" } } });
  ok("Twilio refusing one: said why, in Twilio's words, logged as failed with it", !refused.ok && /not a valid phone number/.test(refused.error) && refusedRow?.status === "FAILED" && /21211/.test(refusedRow.error ?? "") && refusedRow.sentAt === null, refused);
  fake.sendAnswer = { status: 401, body: { code: 20003, message: "Authenticate", status: 401 } };
  const unauth = await renewal("Zz Unauth");
  ok("  a token it stops accepting: noted on the connection", !unauth.ok && /doesn't accept/.test((await db.twilioConnection.findUnique({ where: { id: "default" } }))?.lastError ?? ""), unauth);
  ok("  and on the marketplace card", /refused the account/.test((await connectionOf("twilio")).note ?? ""));
  fake.sendAnswer = null;
  const down = await sms.sendSmsUse({ key: "remind.renewal", companyId: acme.id, contactId: priya.id, values: renewalValues, label: "Zz Down" }, (async () => {
    throw new Error("socket hang up");
  }) as typeof fetch);
  ok("  Twilio unreachable: said so", !down.ok && /couldn't be reached/.test(down.error), down);
  const fine = await renewal("Zz Fine");
  ok("  the next that goes clears the note", fine.ok && (await db.twilioConnection.findUnique({ where: { id: "default" } }))?.lastError === null, fine);
  const secondSid = `SM${"2".padStart(32, "0")}`;

  const appt = await smsActions.saveSmsUseAction({ key: "remind.appointment", enabled: true, templateId: null, hours: [24], twilioText: "Dear ##name##, a reminder of your ##meeting## on ##when## with ##host##. - ZZCO" });
  ok("appointment reminders switched on through Twilio, a day before", appt.ok, appt);
  const page = await db.bookingPage.create({ data: { slug: "zz-twilio", title: "Zz demo call", hours: {}, hostUserIds: [boss.id], createdById: boss.id }, select: { id: true } });
  const HOUR = 3_600_000;
  const now = new Date();
  await db.booking.create({
    data: { pageId: page.id, hostUserId: boss.id, startsAt: new Date(now.getTime() + 20 * HOUR), endsAt: new Date(now.getTime() + 20.5 * HOUR), name: "Meera Zzguest", email: "meera@guest.example", phone: "91111 22222", companyId: acme.id, createdAt: new Date(now.getTime() - 48 * HOUR) },
  });
  const apptBefore = twilioSends().length;
  const heartbeat = await appts.runAppointmentReminders(now);
  const apptOut = twilioSends()[apptBefore];
  ok("the heartbeat's appointment reminder goes through Twilio too, to the guest", heartbeat.texted === 1 && apptOut?.form.get("To") === "+919111122222" && /Dear Meera, a reminder of your Zz demo call on .+ with Zz Boss\. - ZZCO/.test(apptOut.form.get("Body") ?? "") && msg91Sends().length === 2, { heartbeat, body: apptOut?.form.get("Body") });

  section("7. Statuses Twilio posts back");
  const fieldsFor = (sid: string, status: string, extra: Record<string, string> = {}): [string, string][] =>
    Object.entries({ SmsSid: sid, SmsStatus: status, MessageStatus: status, To: "+919810000001", MessagingServiceSid: SERVICE, MessageSid: sid, AccountSid: SID, From: NUMBER, ApiVersion: "2010-04-01", ...extra });
  const post = (fields: [string, string][], signature: string | null, requestUrl = callbackUrl) => twilio.receiveTwilioStatus({ signature, fields, requestUrl });
  const history = async (sid: string) => ((await db.twilioMessage.findUnique({ where: { sid } }))?.history as unknown[] | undefined)?.length ?? 0;

  const sentFields = fieldsFor(firstSid, "sent");
  const unsigned = await post(sentFields, null);
  const wrongToken = await post(sentFields, api.twilioSignature(OTHER_TOKEN, callbackUrl, sentFields));
  const wrongUrl = await post(sentFields, api.twilioSignature(TOKEN, "https://evil.example/api/twilio/status", sentFields));
  const altered = await post(fieldsFor(firstSid, "delivered"), api.twilioSignature(TOKEN, callbackUrl, sentFields));
  ok(
    "unsigned, signed with another token, for another address, or altered after signing: refused, 403, nothing kept",
    [unsigned, wrongToken, wrongUrl, altered].every((a) => a.status === 403) && (await history(firstSid)) === 1 && (await db.twilioMessage.findUnique({ where: { sid: firstSid } }))?.status === "accepted",
    [unsigned, wrongToken, wrongUrl, altered],
  );
  const goodSent = await post(sentFields, api.twilioSignature(TOKEN, callbackUrl, sentFields));
  ok("signed: kept — sent", goodSent.status === 200 && (await db.twilioMessage.findUnique({ where: { sid: firstSid } }))?.status === "sent" && (await history(firstSid)) === 2, goodSent);
  const deliveredFields = fieldsFor(firstSid, "delivered");
  await post(deliveredFields, api.twilioSignature(TOKEN, callbackUrl, deliveredFields));
  const delivered = await db.marketingMessage.findUnique({ where: { id: logged?.id ?? "" } });
  ok("  delivered: on the message, and its mail log line says Delivered", (await db.twilioMessage.findUnique({ where: { sid: firstSid } }))?.status === "delivered" && delivered?.status === "DELIVERED", delivered);
  const lateFields = fieldsFor(firstSid, "sent");
  const late = await post(lateFields, api.twilioSignature(TOKEN, callbackUrl, lateFields));
  ok("  a late 'sent' is kept in its history, and never undoes 'delivered'", late.status === 200 && (await history(firstSid)) === 4 && (await db.twilioMessage.findUnique({ where: { sid: firstSid } }))?.status === "delivered" && (await db.marketingMessage.findUnique({ where: { id: logged?.id ?? "" } }))?.status === "DELIVERED");

  const failedFields = fieldsFor(secondSid, "undelivered", { ErrorCode: "30003" });
  await post(failedFields, api.twilioSignature(TOKEN, callbackUrl, failedFields));
  const failedMessage = await db.twilioMessage.findUnique({ where: { sid: secondSid } });
  const failedLog = await db.marketingMessage.findFirst({ where: { providerMessageId: secondSid } });
  ok("undelivered, with Twilio's error: kept with why, and its mail log line says Failed", failedMessage?.status === "undelivered" && failedMessage.errorCode === "30003" && /unreachable/.test(failedMessage.error ?? "") && failedLog?.status === "FAILED" && /unreachable/.test(failedLog.error ?? ""), { failedMessage, failedLog });

  const theirsFields = fieldsFor(firstSid, "failed", { AccountSid: `AC${"e5".repeat(16)}` });
  const theirsAnswer = await post(theirsFields, api.twilioSignature(TOKEN, callbackUrl, theirsFields));
  ok("another account's message: let be", theirsAnswer.status === 200 && theirsAnswer.body.ignored === "another account's message" && (await db.twilioMessage.findUnique({ where: { sid: firstSid } }))?.status === "delivered", theirsAnswer);
  const unknownSid = `SM${"9".repeat(32)}`;
  const unknownFields = fieldsFor(unknownSid, "delivered");
  const unknown = await post(unknownFields, api.twilioSignature(TOKEN, callbackUrl, unknownFields));
  ok("  one not sent from here: let be", unknown.status === 200 && !!unknown.body.ignored && (await db.twilioMessage.count({ where: { sid: unknownSid } })) === 0, unknown);

  const viaRoute = async (fields: [string, string][], signature: string | null, url = callbackUrl) => {
    const res = await route.POST(
      new Request(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...(signature ? { "x-twilio-signature": signature } : {}) }, body: new URLSearchParams(fields).toString() }),
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const apptSid = `SM${String(fake.sent).padStart(32, "0")}`;
  const routeFields = fieldsFor(apptSid, "delivered", { To: "+919111122222" });
  const routeUnsigned = await viaRoute(routeFields, null);
  ok("through the route itself: unsigned, 403", routeUnsigned.status === 403 && (await db.twilioMessage.findUnique({ where: { sid: apptSid } }))?.status !== "delivered", routeUnsigned);
  const behindProxy = await viaRoute(routeFields, api.twilioSignature(TOKEN, callbackUrl, routeFields), "http://127.0.0.1:3000/api/twilio/status");
  ok(
    "  signed for the address Twilio was given — though it reached here as another, behind a proxy: kept",
    behindProxy.status === 200 && (await db.twilioMessage.findUnique({ where: { sid: apptSid } }))?.status === "delivered",
    behindProxy,
  );
  const tooBig = await viaRoute([["Body", "x".repeat(40_000)]], "sig");
  ok("  a body far too big to be a status: refused", tooBig.status === 413, tooBig);

  section("8. The test SMS");
  const repTest = await as(rep, () => twilioActions.sendTwilioTestAction({ to: "98100 00009", words: "" }));
  ok("somebody who can't change settings can't send one", !repTest.ok && twilioSends().length === apptBefore + 1, repTest);
  const noNumber = await twilioActions.sendTwilioTestAction({ to: "12", words: "" });
  ok("  no number: asked for", !noNumber.ok && /mobile number/.test(noNumber.error), noNumber);
  const test = await twilioActions.sendTwilioTestAction({ to: "98100 00009", words: "Zz test words" });
  const testOut = twilioSends().at(-1);
  ok(
    "the owner's: to the number typed, with the words typed, kept as a test and audited",
    test.ok && test.data.to === "+919810000009" && testOut?.form.get("Body") === "Zz test words" && (await db.twilioMessage.findUnique({ where: { sid: test.ok ? test.data.sid : "" } }))?.useKey === "test" && (await db.auditLog.count({ where: { entityType: "TwilioMessage" } })) === 1,
    test,
  );

  section("9. Switched off in Settings › Integrations");
  ok("the owner switches Twilio off", (await integrations.setIntegrationEnabled("twilio", false)).ok);
  const callsBefore = twilioCalls().length;
  const msg91Before = msg91Sends().length;
  const offSend = await renewal("Zz Off");
  ok("a reminder: nothing goes — not through Twilio, nor MSG91 instead — and it says why", !offSend.ok && offSend.skipped === true && /switched off/.test(offSend.error) && twilioCalls().length === callsBefore && msg91Sends().length === msg91Before, offSend);
  ok("  the account isn't loaded at all — the chokepoint", (await twilio.twilioAccount()) === null);
  const offTest = await twilioActions.sendTwilioTestAction({ to: "98100 00009", words: "" });
  const offConnect = await twilioActions.connectTwilioAction({ accountSid: SID, authToken: TOKEN, sender: NUMBER });
  ok("  nor a test, nor connecting", !offTest.ok && /switched off/.test(offTest.ok ? "" : offTest.error) && !offConnect.ok && twilioCalls().length === callsBefore);
  const offHeartbeat = await appts.runAppointmentReminders(new Date(now.getTime() + 18 * HOUR));
  ok("  nor the heartbeat's", offHeartbeat.texted === 0 && twilioCalls().length === callsBefore, offHeartbeat);
  const testSid = test.ok ? test.data.sid : "";
  const offFields = fieldsFor(testSid, "delivered", { To: "+919810000009" });
  const offStatus = await post(offFields, api.twilioSignature(TOKEN, callbackUrl, offFields));
  ok("  a signed status: answered, and nothing kept", offStatus.status === 200 && offStatus.body.ignored === "Twilio is switched off" && (await history(testSid)) === 1 && (await db.twilioMessage.findUnique({ where: { sid: testSid } }))?.status !== "delivered", offStatus);
  ok("  an unsigned one: still refused", (await post(offFields, null)).status === 403);
  ok("  the account is kept", (await db.twilioConnection.count()) === 1);
  ok("…back on", (await integrations.setIntegrationEnabled("twilio", true)).ok);
  const sendsBefore = twilioSends().length;
  const backOn = await renewal("Zz Back On");
  ok("  it sends, through Twilio", backOn.ok && twilioSends().length === sendsBefore + 1 && msg91Sends().length === msg91Before, backOn);

  section("10. Back to MSG91");
  const toMsg91 = await smsActions.chooseSmsProviderAction("MSG91");
  const twilioBefore = twilioSends().length;
  const viaMsg91Again = await renewal("Zz MSG91 Again");
  ok("chosen again: reminders go through MSG91, as its template, and Twilio hears nothing", toMsg91.ok && viaMsg91Again.ok && msg91Sends().length === msg91Before + 1 && twilioSends().length === twilioBefore, viaMsg91Again);
  const msg91Body = msg91Sends().at(-1)?.body.recipients as Record<string, string>[] | undefined;
  ok("  to MSG91's number shape, each variable by name — exactly as before", msg91Body?.[0]?.mobiles === "919810000001" && msg91Body[0].name === "Priya" && msg91Body[0].item === "Zz Cloud Backup", msg91Body);
  ok("  the words written for Twilio are kept, for when it's chosen again", (await db.smsUse.findUnique({ where: { key: "remind.renewal" } }))?.twilioText === RENEWAL_WORDS);
  ok("Twilio chosen once more", (await smsActions.chooseSmsProviderAction("TWILIO")).ok);

  section("11. The screens, disconnecting");
  const view = await twilioActions.twilioSettings();
  ok("Settings › Twilio's view: connected, chosen, the status address, the latest messages", view.ok && view.data.setup.connected && view.data.chosen && view.data.callbackUrl === callbackUrl && view.data.recent.length >= 4, view.ok ? { ...view.data, recent: view.data.recent.length } : view);
  if (view.ok) {
    const html = await renderHtml(createElement(TwilioSettings, { view: view.data }));
    const said = textOf(html);
    ok(
      "  drawn: connected as the account, from the Messaging Service, the test, each message with where it is — never the token",
      ["Connected as Zz Traders", "Sending SMS", "Zz Reminders", "Send a test SMS", "Latest SMS through Twilio", "delivered", "undelivered", "Renewal reminder to +919810000001", "Disconnect"].every((w) => said.includes(w)) &&
        !html.includes(TOKEN) &&
        !JSON.stringify(view).includes(TOKEN),
      said.slice(0, 600),
    );
  }
  const smsView = await smsActions.smsSettings();
  if (smsView.ok) {
    const said = textOf(await renderHtml(createElement(SmsSettings, { view: smsView.data })));
    ok("Settings › SMS messages: Twilio chosen, each reminder's words, MSG91's account still there", ["Send SMS through", "Twilio — from Zz Reminders", "Goes through Twilio as these words.", RENEWAL_WORDS, "Your MSG91 account"].every((w) => said.includes(w)), said.slice(0, 800));
  } else ok("Settings › SMS messages' view", false, smsView);
  ok("a rep can't open Settings › Twilio", !(await as(rep, () => twilioActions.twilioSettings())).ok);
  const repGone = await as(rep, () => twilioActions.disconnectTwilioAction());
  ok("  nor disconnect it", !repGone.ok && (await db.twilioConnection.count()) === 1);

  const gone = await twilioActions.disconnectTwilioAction();
  ok("disconnecting: the account and token forgotten, SMS back on MSG91", gone.ok && gone.data.backToMsg91 && (await db.twilioConnection.count()) === 0 && (await twilio.smsProvider()) === "MSG91", gone);
  ok("  audited as such", (await db.auditLog.count({ where: { entityType: "TwilioConnection", entityLabel: { contains: "MSG91 again" } } })) === 1);
  const afterGone = await renewal("Zz After Disconnect");
  ok("  the next reminder goes through MSG91", afterGone.ok && msg91Sends().length === msg91Before + 2 && twilioSends().length === twilioBefore, afterGone);
  const lateStatus = fieldsFor(testSid, "delivered", { To: "+919810000009" });
  const afterGoneStatus = await post(lateStatus, api.twilioSignature(TOKEN, callbackUrl, lateStatus));
  ok("  and the status address refuses everything, signed or not", afterGoneStatus.status === 403, afterGoneStatus);
  ok("  the words and the messages sent stay", (await db.smsUse.findUnique({ where: { key: "remind.renewal" } }))?.twilioText === RENEWAL_WORDS && (await db.twilioMessage.count()) >= 4);
  ok("  the card goes back to Not set up", !(await connectionOf("twilio")).connected);
  ok("  and Twilio can't be chosen until it's connected again", !(await smsActions.chooseSmsProviderAction("TWILIO")).ok);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
