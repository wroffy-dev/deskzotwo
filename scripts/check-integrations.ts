/**
 * check:integrations — Settings › Integrations (owner, 4 Dec 2026): src/lib/integrations, src/actions/integrations.ts.
 *
 * The pure part needs no database: every catalogue entry is well made — its own key, a category that exists, a module
 * that exists, a settings page the Settings catalogue has, a two-letter mark, and a line saying what stops when it is
 * switched off for each one with a switch.
 *
 * The rest builds a scratch workspace database beside the real one and runs the real actions in it: the cards and
 * their states (on by default, connected once set up, off when switched off, outside the plan, on the way), who may
 * switch, the plan's gate, the audit, and that a switched-off integration genuinely stops at its chokepoint.
 *
 *   npm run check:integrations
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import type { PrismaClient } from "@prisma/client";
import { directClient } from "../src/lib/tenancy/direct-client";
import { renderHtml } from "./lib/render-html";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

const TAG = "ZZINTEGRATIONS";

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
  usePathname: () => "/settings/integrations",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzintegrations.localhost:3000" }),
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
const { INTEGRATIONS, INTEGRATION_CATEGORIES, integrationOf, integrationsFor } = require("../src/lib/integrations/catalogue") as typeof import("../src/lib/integrations/catalogue");
const { MODULE_REGISTRY } = require("../src/lib/modules") as typeof import("../src/lib/modules");
const { SETTINGS_ITEMS } = require("../src/lib/settings/catalogue") as typeof import("../src/lib/settings/catalogue");
/* eslint-enable @typescript-eslint/no-require-imports */

// ── The pure part ───────────────────────────────────────────────────────────────────────────────

function pure() {
  section("The catalogue");
  ok("every key once", new Set(INTEGRATIONS.map((i) => i.key)).size === INTEGRATIONS.length);
  const categories = new Set(INTEGRATION_CATEGORIES.map((c) => c.key));
  const pages = new Set(SETTINGS_ITEMS.map((s) => s.href.split("?")[0]));
  const bad: string[] = [];
  for (const i of INTEGRATIONS) {
    if (!categories.has(i.category)) bad.push(`${i.key}: category ${i.category}`);
    if (i.module && !MODULE_REGISTRY.some((m) => m.key === i.module)) bad.push(`${i.key}: module ${i.module}`);
    if (i.settingsHref && !pages.has(i.settingsHref)) bad.push(`${i.key}: no settings page ${i.settingsHref}`);
    if (!/^[A-Z0-9]{2}$/.test(i.mark)) bad.push(`${i.key}: mark ${i.mark}`);
    if (i.status === "live" && i.offEffect.trim().length < 20) bad.push(`${i.key}: says nothing about what stops`);
    if (i.status === "soon" && i.settingsHref) bad.push(`${i.key}: on the way, yet has a settings page`);
    if (i.summary.length > 220) bad.push(`${i.key}: summary too long for a card`);
  }
  ok("each entry well made — category, module, settings page, mark, what stops", bad.length === 0, bad);
  ok("the ones the owner named are there", ["callerdesk", "knowlarity", "msg91", "indiamart", "justdial", "99acres"].every((k) => integrationOf(k)));
  ok("found by key, and nothing else is one", integrationOf("callerdesk")?.name === "CallerDesk" && integrationOf("nope") === null && integrationOf(undefined) === null);
  ok("India's own are India's: a workspace elsewhere doesn't see CallerDesk or IndiaMART", !integrationsFor("AE").some((i) => i.key === "callerdesk" || i.key === "indiamart") && integrationsFor("IN").some((i) => i.key === "indiamart"));
  ok("the Settings catalogue has the page, for settings.manage", SETTINGS_ITEMS.some((s) => s.key === "integrations" && s.href === "/settings/integrations" && s.permission === "settings.manage"));
}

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
  const scratchName = `${realName}_integrations`;
  const scratchUrl = withDatabase(realUrl, scratchName);
  const real = directClient(realUrl, { max: 1 });
  const realBefore = await snapshot(real);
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
  const realAfter = await snapshot(real);
  await real.$disconnect();
  ok("its integration switches are as they were", realAfter === realBefore, realAfter);
  console.log(failures === 0 ? `\nAll ${passes} integration checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

async function snapshot(client: PrismaClient): Promise<string> {
  const rows = await client.integrationSwitch.findMany({ orderBy: { key: "asc" } });
  return JSON.stringify(rows.map((r) => ({ key: r.key, enabled: r.enabled, at: r.updatedAt })));
}

// ── The suite ───────────────────────────────────────────────────────────────────────────────────

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

async function run(scratchUrl: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const actions = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
  const switches = require("../src/lib/integrations/switches") as typeof import("../src/lib/integrations/switches");
  const { IntegrationsMarketplace } = require("../src/components/settings/integrations-marketplace") as typeof import("../src/components/settings/integrations-marketplace");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const tenantWith = (modules: { all: boolean; modules: string[] }, country = "IN"): Tenant =>
    ({
      id: randomUUID(),
      slug: "zzintegrations",
      name: "zzintegrations",
      status: "ACTIVE" as const,
      dbUrl: scratchUrl,
      primaryHost: "zzintegrations.localhost",
      hosts: ["zzintegrations.localhost"],
      source: "env" as const,
      isDefault: false,
      keyBundleCipher: null,
      country,
      timezone: "Asia/Kolkata",
      entitlements: { v: 1 as const, ...modules, seats: null, copilotTokens: null, customDomains: null, plans: [] },
      holdReason: null,
    }) as unknown as Tenant;
  const everything = tenantWith({ all: true, modules: [] });

  let owner = { id: "", name: "", email: "", role: "" };
  let rep = owner;
  await runAsTenant(everything, async () => {
    section("Fixture");
    const user = (key: string, extra: { isSuperAdmin?: boolean; role?: string } = {}) =>
      db.user.create({
        data: { name: `${TAG} ${key}`, email: `${TAG.toLowerCase()}-${key.toLowerCase()}@example.test`, passwordHash: "!", role: extra.role ?? "PROFILE", isSuperAdmin: extra.isSuperAdmin ?? false },
        select: { id: true, name: true, email: true, role: true },
      });
    owner = await user("Owner", { isSuperAdmin: true, role: "ADMIN" });
    rep = await user("Rep", { role: "SALES" });
    ok("an owner and a rep", !!owner.id && !!rep.id);

    section("On by default");
    actor = owner;
    const first = await actions.getIntegrationCards();
    const card = (key: string) => first.find((c) => c.key === key);
    ok("nothing switched yet: every built one is on — CallerDesk not set up, Apollo not set up", card("callerdesk")?.state === "ready" && card("apollo")?.state === "ready" && (await switches.integrationSwitchedOn("callerdesk")));
    ok("JustDial is built: ready, with its own settings", card("justdial")?.state === "ready" && card("justdial")?.settingsHref === "/settings/justdial");
    ok("Housing.com is built: ready, with its own settings", card("housing")?.state === "ready" && card("housing")?.settingsHref === "/settings/housing");
    ok("Knowlarity is built: ready, with Cloud calling for its settings", card("knowlarity")?.state === "ready" && card("knowlarity")?.settingsHref === "/settings/telephony");
    ok("MSG91 is built: ready, with SMS messages for its settings", card("msg91")?.state === "ready" && card("msg91")?.settingsHref === "/settings/sms-messages");
    ok("Twilio is built: ready, with Settings › Twilio for its settings", card("twilio")?.state === "ready" && card("twilio")?.settingsHref === "/settings/twilio");
    const firstSoon = first.findIndex((c) => c.state === "soon");
    ok("anything on the way comes last (nothing is, now)", firstSoon === -1 || first.slice(firstSoon).every((c) => c.state === "soon"));

    section("Connected once set up");
    await db.leadCaptureKey.create({ data: { name: `${TAG} site`, keyId: `lck_${TAG.toLowerCase()}`, secretDigest: "x", active: true } });
    const afterKey = await actions.getIntegrationCards();
    const leadCapture = afterKey.find((c) => c.key === "lead-capture");
    ok("a lead capture key in use: Connected, and says how many", leadCapture?.state === "connected" && /1 key/.test(leadCapture.note ?? ""), leadCapture);
    ok("…and in use comes first", afterKey[0]?.state === "connected");

    section("Who may switch");
    actor = rep;
    const repTry = await actions.setIntegrationEnabled("callerdesk", false);
    ok("a rep may not", !repTry.ok && (await switches.integrationSwitchedOn("callerdesk")), repTry);
    actor = owner;
    // Every integration in the catalogue is built now; none is "on the way" to try switching.
    ok("one that doesn't exist can't be switched", !(await actions.setIntegrationEnabled("nope", true)).ok);

    section("Switched off");
    const off = await actions.setIntegrationEnabled("callerdesk", false);
    ok("the owner switches CallerDesk off", off.ok && !(await switches.integrationSwitchedOn("callerdesk")));
    const offCard = (await actions.getIntegrationCards()).find((c) => c.key === "callerdesk");
    ok("its card says Switched off, by whom", offCard?.state === "off" && (offCard.note ?? "").includes(owner.name), offCard);
    let refused = "";
    try {
      await switches.requireIntegrationOn("callerdesk");
    } catch (err) {
      refused = err instanceof switches.IntegrationSwitchedOff ? err.message : "";
    }
    ok("its chokepoint refuses, saying where to switch it back on", refused.includes("Settings › Integrations"), refused);
    const audit = await db.auditLog.findFirst({ where: { entityType: "IntegrationSwitch", entityId: "callerdesk" }, orderBy: { createdAt: "desc" }, select: { entityLabel: true, userId: true } });
    ok("the audit log has who and what", audit?.userId === owner.id && /switched off/.test(audit.entityLabel), audit);
    ok("and back on", (await actions.setIntegrationEnabled("callerdesk", true)).ok && (await switches.integrationSwitchedOn("callerdesk")));

    section("Switched off really stops it — at each one's chokepoint");
    await offStops(owner);

    section("The page");
    const html = textOf(await renderHtml(createElement(IntegrationsMarketplace, { cards: await actions.getIntegrationCards() })));
    ok("every category and card is drawn, with the states", ["All integrations", "In use here", "Calling", "Lead sources", "CallerDesk", "IndiaMART", "JustDial", "Housing.com", "Connected", "Not set up"].every((w) => html.includes(w)), html.slice(0, 300));
  });

  section("The plan's gate");
  const noCalls = tenantWith({ all: false, modules: ["leads", "companies"] });
  await runAsTenant(noCalls, async () => {
    actor = owner;
    const cards = await actions.getIntegrationCards();
    ok("a plan without Calls: CallerDesk is Not in your plan, Apollo isn't", cards.find((c) => c.key === "callerdesk")?.state === "not-in-plan" && cards.find((c) => c.key === "apollo")?.state !== "not-in-plan");
    const on = await actions.setIntegrationEnabled("callerdesk", true);
    ok("…and can't be switched on", !on.ok && /plan/.test(on.ok ? "" : on.error), on);
  });

  section("Another country");
  await runAsTenant(tenantWith({ all: true, modules: [] }, "AE"), async () => {
    actor = owner;
    ok("a workspace in the UAE isn't offered CallerDesk, nor can switch it", !(await actions.getIntegrationCards()).some((c) => c.key === "callerdesk") && !(await actions.setIntegrationEnabled("callerdesk", false)).ok);
  });

  await runAsTenant(everything, async () => {
    await db.leadCaptureKey.deleteMany({ where: { name: { startsWith: TAG } } });
  });
}

/**
 * Each built integration, switched off, refuses where its work begins — what a button, a sync, a webhook or a heartbeat
 * all go through — and works again once switched back on. Run inside the scratch workspace, as its owner.
 */
async function offStops(owner: { id: string }) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const actions = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
  const telephony = require("../src/lib/telephony/connection") as typeof import("../src/lib/telephony/connection");
  const { telephonyChores } = require("../src/lib/telephony/sync") as typeof import("../src/lib/telephony/sync");
  const whatsapp = require("../src/lib/inbox/whatsapp") as typeof import("../src/lib/inbox/whatsapp");
  const { activeGateways, linkGateway } = require("../src/lib/collect/gateways") as typeof import("../src/lib/collect/gateways");
  const tally = require("../src/lib/tally/server") as typeof import("../src/lib/tally/server");
  const apollo = require("../src/lib/apollo/server") as typeof import("../src/lib/apollo/server");
  const lusha = require("../src/lib/lusha/server") as typeof import("../src/lib/lusha/server");
  const { receiveLead } = require("../src/lib/lead-capture/receive") as typeof import("../src/lib/lead-capture/receive");
  const { workplaceAccess } = require("../src/lib/mail/mailbox") as typeof import("../src/lib/mail/mailbox");
  const twilio = require("../src/lib/twilio/server") as typeof import("../src/lib/twilio/server");
  const { encryptSecret } = require("../src/lib/crypto") as typeof import("../src/lib/crypto");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const set = async (key: string, on: boolean) => {
    const done = await actions.setIntegrationEnabled(key, on);
    if (!done.ok) throw new Error(`couldn't switch ${key} ${on ? "on" : "off"}: ${done.error}`);
  };

  // CallerDesk: the connection every Call button, sync and recording loads.
  const phone = await db.telephonyConnection.create({
    data: { provider: "CALLERDESK", authCodeEnc: "x", deskphone: "08000000000", webhookTokenHash: `${TAG}-hash`, webhookTokenEnc: "x", active: true },
    select: { id: true },
  });
  ok("CallerDesk on: its connection is there", (await telephony.activeConnection())?.id === phone.id);
  await set("callerdesk", false);
  ok(
    "CallerDesk off: no connection, no key for a call, the heartbeat's sync skips it",
    (await telephony.activeConnection()) === null && (await telephony.connectionKey(phone.id)) === null && (await telephonyChores()) === null,
  );
  await set("callerdesk", true);
  ok("…back on: the connection again", (await telephony.activeConnection())?.id === phone.id);
  // Each provider has its own switch: Knowlarity off leaves CallerDesk's line alone.
  await set("knowlarity", false);
  ok("  Knowlarity off: CallerDesk's connection stays", (await telephony.activeConnection())?.id === phone.id);
  await set("knowlarity", true);
  await db.telephonyConnection.delete({ where: { id: phone.id } });

  // Knowlarity: the same chokepoints, by its own switch.
  const kn = await db.telephonyConnection.create({
    data: { provider: "KNOWLARITY", authCodeEnc: "x", appKeyEnc: "x", channel: "Basic", deskphone: "+918000000000", webhookTokenHash: `${TAG}-kn-hash`, webhookTokenEnc: "x", active: true },
    select: { id: true },
  });
  ok("Knowlarity on: its connection is there", (await telephony.activeConnection())?.id === kn.id);
  await set("knowlarity", false);
  ok(
    "Knowlarity off: no connection, no keys for a call, the heartbeat's sync skips it",
    (await telephony.activeConnection()) === null && (await telephony.knowlarityKeys(kn.id)) === null && (await telephony.connectionLine(kn.id)) === null && (await telephonyChores()) === null,
  );
  await set("knowlarity", true);
  ok("…back on: the connection again", (await telephony.activeConnection())?.id === kn.id);
  await db.telephonyConnection.delete({ where: { id: kn.id } });

  // WhatsApp: the one sender — the inbox, templates, reminders and documents all go through it.
  await set("whatsapp", false);
  const sent = await whatsapp.sendWhatsApp({ phoneNumberId: null, to: "+919800000000", text: "hello" } as Parameters<typeof whatsapp.sendWhatsApp>[0]);
  ok("WhatsApp off: nothing is sent, saying why, and it reads as not ready", !sent.ok && /switched off/.test(sent.error) && !(await whatsapp.whatsappReady()), sent);
  await set("whatsapp", true);
  const after = await whatsapp.sendWhatsApp({ phoneNumberId: null, to: "+919800000000", text: "hello" } as Parameters<typeof whatsapp.sendWhatsApp>[0]);
  ok("…back on: the sender is reached again (here, not set up)", !after.ok && !/switched off/.test(after.error), after);

  // Razorpay and Cashfree: the gateways new links are made in.
  const razorpay = await db.paymentGateway.create({ data: { provider: "RAZORPAY", keyId: "rzp_test_x", secretEnc: "x", active: true }, select: { id: true } });
  const cashfree = await db.paymentGateway.create({ data: { provider: "CASHFREE", keyId: "cf_test_x", secretEnc: "x", active: true }, select: { id: true } });
  ok("both gateways on: both offered", (await activeGateways()).length === 2);
  await set("razorpay", false);
  ok("Razorpay off: only Cashfree makes links", (await activeGateways()).map((g) => g.provider).join() === "CASHFREE" && (await linkGateway())?.id === cashfree.id);
  await set("cashfree", false);
  ok("both off: no gateway for a new link", (await activeGateways()).length === 0 && (await linkGateway()) === null);
  await set("razorpay", true);
  await set("cashfree", true);
  await db.paymentGateway.deleteMany({ where: { id: { in: [razorpay.id, cashfree.id] } } });

  // Tally: the export.
  await set("tally", false);
  let tallyRefused = "";
  try {
    await tally.runExport("2026-04-01", "2026-04-30", owner.id);
  } catch (err) {
    tallyRefused = err instanceof tally.TallyRefusal ? err.message : String(err);
  }
  ok("Tally off: no new export", /Tally is switched off/.test(tallyRefused), tallyRefused);
  await set("tally", true);

  // Apollo and Lusha: the key every lookup asks for, and the setup that draws their buttons.
  await set("apollo", false);
  await set("lusha", false);
  ok(
    "Apollo and Lusha off: no key for a lookup, and no button",
    (await apollo.apolloKey()) === null && !(await apollo.apolloSetup()).connected && (await lusha.lushaKey()) === null && !(await lusha.lushaSetup()).connected,
  );
  await set("apollo", true);
  await set("lusha", true);

  // Website forms and the lead API: a key's submission.
  const key = await db.leadCaptureKey.findFirstOrThrow({ where: { name: { startsWith: TAG } } });
  await set("lead-capture", false);
  const turnedAway = await receiveLead(new Request("http://zzintegrations.localhost/api/leads/capture", { method: "POST" }), key, async () => ({}) as never);
  const said = (await turnedAway.json()) as { error?: string };
  ok("lead capture off: a submission is turned away, saying why", turnedAway.status === 403 && /switched off/.test(said.error ?? ""), said);
  await set("lead-capture", true);

  // Microsoft 365, Google Workspace, Zoho: each person's mailbox — and so their calendar — goes through workplaceAccess.
  await db.mailConnection.create({ data: { userId: owner.id, provider: "GOOGLE", mailbox: "owner@example.test", refreshTokenCipher: "x", scopes: "" } });
  await set("google-workspace", false);
  const mailbox = await workplaceAccess(owner.id);
  ok(
    "Google Workspace off: the mailbox and calendar stop, without asking the person to reconnect",
    !mailbox.ok && /Google Workspace is switched off/.test(mailbox.error) && !mailbox.reconnect,
    mailbox,
  );
  await set("google-workspace", true);
  const back = await workplaceAccess(owner.id);
  ok("…back on: it is reached again (here, not set up)", !back.ok && !/switched off/.test(back.error), back);
  await db.mailConnection.delete({ where: { userId: owner.id } });

  // Twilio: every SMS through it loads the account in twilioAccount (src/lib/twilio).
  await db.twilioConnection.create({ data: { accountSid: `AC${"0".repeat(32)}`, authTokenEnc: await encryptSecret("f".repeat(32)), fromNumber: "+14155550100" } });
  ok("Twilio on: its account is there", (await twilio.twilioAccount())?.sender.kind === "number");
  await set("twilio", false);
  ok("Twilio off: no account for a send", (await twilio.twilioAccount()) === null);
  await set("twilio", true);
  ok("…back on: the account again", (await twilio.twilioAccount()) !== null);
  await db.twilioConnection.deleteMany();

  ok("every switch is back on", (await db.integrationSwitch.count({ where: { enabled: false } })) === 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
