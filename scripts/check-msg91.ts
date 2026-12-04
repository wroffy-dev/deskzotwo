/**
 * check:msg91 — SMS through the company's MSG91 account (owner, 4 Dec 2026 — src/lib/msg91).
 *
 *   1. Where it shows: the migration, Settings › SMS messages (India's), the marketplace card live, its detector, the
 *      reminders that call it, SMS needing a phone number, the mail log's SMS filter.
 *   2. MSG91's own words: a template's ##variables## in the order they first appear, its words filled, numbers with
 *      +91, values on one line and never blank.
 *   3. Connecting: an empty key, a key MSG91 refuses — nothing kept; a good one kept encrypted, never shown.
 *   4. Choosing templates: MSG91's list, a template's words and variables; one with more variables than the use has, one
 *      not approved, none at all — refused; an appointment with no hours — refused; saved with what MSG91 said.
 *   5. Sending: off — nothing; on — the number, each variable by its name, the sender's template; on the mail log as an
 *      SMS with the words as sent; once per claim; MSG91's refusal logged as failed; a key it stops accepting noted; a
 *      reseller's customer and a contact with no phone never sent.
 *   6. Appointment reminders by SMS alone: the meeting at the hour chosen, once.
 *   7. Switched off in Settings › Integrations: nothing connects or sends, the key stays; back on, it sends.
 *   8. The settings screen; disconnecting forgets the key and keeps the choices.
 *
 * In a scratch workspace built from the migrations, dropped after. MSG91 is a fake: nothing leaves this machine.
 *
 *   npm run check:msg91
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
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/settings/sms-messages",
};
const load = Module.createRequire(__filename);
const internals = Module as unknown as {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
  _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
};
const byName = new Map<string, unknown>([
  ["next/cache", nextCache],
  ["@/lib/session", session],
  ["next/navigation", navigation],
]);
const byFile = new Map<string, unknown>([
  [load.resolve("next/cache"), nextCache],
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

// ── A fake MSG91 ────────────────────────────────────────────────────────────────────────────────

const AUTH_KEY = "zzMsg91AuthKey0000111122";
type Row = Record<string, unknown>;
const version = (id: string, name: string, text: string, extra: Row = {}): Row => ({
  id: `v-${id}`,
  DLT_ID: `12071600000${id.length}000`,
  status: "1",
  user_id: "1",
  version: "v1.0",
  sms_type: "NORMAL",
  sender_id: "ZZCOIN",
  dlt_reason: "",
  template_id: id,
  dlt_verified: "10",
  active_status: "1",
  reject_reason: "",
  template_data: text,
  template_name: name,
  ...extra,
});
const fake = {
  calls: [] as { method: string; path: string; authkey: string | null; body: Record<string, unknown> }[],
  /** What MSG91 keeps: each template's versions. */
  templates: new Map<string, Row[]>([
    [
      "64a0renewal",
      [
        version("64a0renewal", "renewal_old", "Old words ##name##", { active_status: "0", version: "v0.9" }),
        version("64a0renewal", "renewal_reminder", "Dear ##name##, your ##item## renews on ##date##, in ##days## days. ##name##, call us. - ZZCO"),
      ],
    ],
    ["64a0appt", [version("64a0appt", "appointment_reminder", "Dear ##name##, a reminder of your ##meeting## on ##when## with ##host##. - ZZCO")]],
    ["64a0big", [version("64a0big", "too_many", "##a## ##b## ##c## ##d## ##e## ##f##")]],
    ["64a0pending", [version("64a0pending", "awaiting_dlt", "Hi ##name##", { active_status: "0", status: "0" })]],
  ]),
  /** What a send answers instead of success. */
  sendAnswer: null as null | { status: number; body: unknown },
};
const realFetch = globalThis.fetch;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
async function msg91Fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input instanceof Request ? input.url : input));
  // Nothing but MSG91, and MSG91 is this fake.
  if (url.hostname !== "control.msg91.com") return new Response("not here", { status: 599 });
  const headers = new Headers(init?.headers);
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  fake.calls.push({ method: init?.method ?? "GET", path: url.pathname, authkey: headers.get("authkey"), body });
  if (headers.get("authkey") !== AUTH_KEY) return reply({ code: "401", errors: "Unauthorized", status: "fail", hasError: true }, 401);
  if (url.pathname === "/api/v5/flows") return reply({ data: [...fake.templates.entries()].map(([id, v]) => ({ flow_id: id, flow_name: v[v.length - 1].template_name })), msg_type: "Success" });
  if (url.pathname === "/api/v5/sms/getTemplateVersions") {
    const versions = fake.templates.get(String(body.template_id ?? ""));
    if (!versions) return reply({ data: [], errors: "Template content type could not be fetched", status: "error", hasError: true });
    return reply({ data: versions, errors: [], status: "success", hasError: false });
  }
  if (url.pathname === "/api/v5/flow") {
    if (fake.sendAnswer) return reply(fake.sendAnswer.body, fake.sendAnswer.status);
    return reply({ type: "success", message: "5e1e93cad6fc054d8e759a5b" });
  }
  return reply({ message: "no such path" }, 404);
}
globalThis.fetch = msg91Fetch as typeof fetch;
const sends = () => fake.calls.filter((c) => c.path === "/api/v5/flow");

const MIGRATION = "prisma/migrations/20261233700000_msg91/migration.sql";

async function main() {
  section("1. Where it shows");
  ok("the migration adds SMS, the account, the uses and the sends", /ADD VALUE IF NOT EXISTS 'SMS'/.test(read(MIGRATION)) && ["msg91_connections", "sms_uses", "sms_sends"].every((t) => read(MIGRATION).includes(`"${t}"`)));
  ok("Settings › Integrations: MSG91 is live, with SMS messages as its settings", /key: "msg91",[\s\S]{0,400}settingsHref: "\/settings\/sms-messages",\s+status: "live"/.test(read("src/lib/integrations/catalogue.ts")));
  ok("  and says when it's connected", read("src/lib/integrations/connections.ts").includes("async msg91()"));
  ok("Settings › SMS messages is settings.manage's, in India", /key: "sms-messages",[\s\S]{0,400}permission: "settings.manage",\s+countryFeature: "msg91"/.test(read("src/lib/settings/catalogue.ts")) && /msg91: \["IN"\]/.test(read("src/lib/modules.ts")));
  ok("payment, renewal and appointment reminders send SMS beside WhatsApp", ["src/lib/collect/reminders.ts", "src/lib/renewal-customer-reminders.ts", "src/lib/whatsapp-uses/appointments.ts"].every((f) => read(f).includes("sendSmsUse(")));
  ok("an SMS needs a phone number, as a WhatsApp does", read("src/lib/marketing/suppression.ts").includes(`ctx.channel === "WHATSAPP" || ctx.channel === "SMS"`));
  ok("the mail log filters to SMS", read("src/app/(dashboard)/mail-log/page.tsx").includes(`{ key: "SMS", label: "SMS" }`));
  ok("its actions are listed as settings'", read("src/lib/module-actions.ts").includes(`"msg91.ts": "core"`));

  section("2. MSG91's own words");
  const api = load("../src/lib/msg91/api") as typeof import("../src/lib/msg91/api");
  const uses = load("../src/lib/msg91/uses") as typeof import("../src/lib/msg91/uses");
  ok("variables: each once, in the order they first appear", JSON.stringify(api.templateVariables("Hi ##name##, ##amt## due. ##name##, pay: ##link##")) === `["name","amt","link"]`);
  ok("  filled by name, every time it appears; one with no value left alone", api.fillTemplate("Hi ##name##, ##name##! ##x##", { name: "Priya" }) === "Hi Priya, Priya! ##x##");
  ok("numbers: ten digits get 91, a leading 0 goes, too short is none", api.msg91Number("98100 00001") === "919810000001" && api.msg91Number("+91 98100 00001") === "919810000001" && api.msg91Number("09810000001") === "919810000001" && api.msg91Number("12345") === null);
  const vals = uses.smsValues(["name", "item"], ["Priya\nZz  ", null, "extra"]);
  ok("values: one line, never blank, only as many as the template has", vals.name === "Priya Zz" && vals.item === "-" && Object.keys(vals).length === 2, vals);
  const appt = uses.smsUseDefinition("remind.appointment");
  ok("a template with more variables than the use has values is refused", uses.smsTemplateProblem(appt, { name: "x", variables: ["a", "b", "c", "d", "e"], approved: true })?.includes("5 variables") === true);
  ok("  one not approved is refused", uses.smsTemplateProblem(appt, { name: "x", variables: ["a"], approved: false })?.includes("isn't approved") === true);
  ok("each sample's variables come in its values' order, as many as it has", uses.SMS_USES.every((u) => api.templateVariables(u.sample).length <= u.values.length));

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const host = new URL(url).hostname;
  const realName = new URL(url).pathname.slice(1);
  section("A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so a scratch database may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  const scratch = `${realName}_msg91`;
  const real = directClient(url, { max: 1 });
  const realBefore = JSON.stringify(await real.msg91Connection.findMany());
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
      slug: "zzmsg91",
      name: "zzmsg91",
      status: "ACTIVE" as const,
      dbUrl: withDatabase(url, scratch),
      primaryHost: "zzmsg91.localhost",
      hosts: ["zzmsg91.localhost"],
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
  ok("the real workspace's MSG91 connection is as it was", JSON.stringify(await real.msg91Connection.findMany()) === realBefore);
  await real.$disconnect();

  console.log(failures === 0 ? `\nAll ${passes} MSG91 checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

async function run(db: typeof import("../src/lib/db").db) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const actions = require("../src/actions/msg91") as typeof import("../src/actions/msg91");
  const integrations = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
  const server = require("../src/lib/msg91/server") as typeof import("../src/lib/msg91/server");
  const appts = require("../src/lib/whatsapp-uses/appointments") as typeof import("../src/lib/whatsapp-uses/appointments");
  const { decryptSecret } = require("../src/lib/crypto") as typeof import("../src/lib/crypto");
  const { connectionOf } = require("../src/lib/integrations/connections") as typeof import("../src/lib/integrations/connections");
  const { SmsSettings } = require("../src/components/settings/sms-settings") as typeof import("../src/components/settings/sms-settings");
  /* eslint-enable @typescript-eslint/no-require-imports */

  // ── People, customers ──
  const person = (name: string, extra: Record<string, unknown> = {}) =>
    db.user.create({ data: { name, email: `${name.toLowerCase().replace(/\W+/g, ".")}@zz-msg91.in`, passwordHash: "!", role: "SALES", ...extra }, select: { id: true, name: true, email: true, role: true } });
  const boss = await person("Zz Boss", { role: "ADMIN", isSuperAdmin: true });
  const rep = await person("Rep Zz");
  actor = { id: boss.id, name: boss.name, email: boss.email!, role: boss.role };
  const company = (name: string, extra: Record<string, unknown> = {}) =>
    db.company.create({ data: { name, normalizedName: name.toLowerCase(), relationshipType: "CLIENT", createdById: boss.id, ownerUserId: boss.id, ...extra }, select: { id: true } });
  const acme = await company("Zz Acme Traders");
  const priya = await db.contact.create({ data: { companyId: acme.id, name: "Priya Zz", phone: "98100 00001", isPrimary: true }, select: { id: true } });
  const nophone = await db.contact.create({ data: { companyId: acme.id, name: "Nophone Zz", email: "nophone@zz-msg91.in" }, select: { id: true } });
  const reseller = await company("Zz Reseller", { relationshipType: "RESELLER" });
  const theirs = await company("Zz Reseller's Customer", { managedByResellerId: reseller.id });
  const theirContact = await db.contact.create({ data: { companyId: theirs.id, name: "Ravi Zz", phone: "98100 00002", isPrimary: true }, select: { id: true } });

  section("3. Connecting");
  const empty = await actions.connectMsg91("  ");
  ok("an empty key: asked for", !empty.ok && empty.error.includes("Paste"), empty);
  const wrong = await actions.connectMsg91("zzNotTheKey");
  ok("a key MSG91 refuses: said so, nothing kept", !wrong.ok && wrong.error.includes("doesn't accept") && (await db.msg91Connection.count()) === 0, wrong);
  const repTry = await (async () => {
    actor = { id: rep.id, name: rep.name, email: rep.email!, role: rep.role };
    try {
      return await actions.connectMsg91(AUTH_KEY);
    } finally {
      actor = { id: boss.id, name: boss.name, email: boss.email!, role: boss.role };
    }
  })();
  ok("somebody who can't change settings can't connect it", !repTry.ok && (await db.msg91Connection.count()) === 0, repTry);
  const good = await actions.connectMsg91(` ${AUTH_KEY} `);
  const row = await db.msg91Connection.findUnique({ where: { id: "default" } });
  ok("a good key: checked with MSG91, kept encrypted", good.ok && good.data.templates === 4 && !!row && row.authKeyEnc !== AUTH_KEY && !row.authKeyEnc.includes(AUTH_KEY) && (await decryptSecret(row.authKeyEnc)) === AUTH_KEY, good);
  ok("  MSG91 was asked with the key in its authkey header", fake.calls.some((c) => c.path === "/api/v5/flows" && c.authkey === AUTH_KEY));
  const card = await connectionOf("msg91");
  ok("the marketplace card: connected, nothing switched on yet", card?.connected === true && /no reminder/.test(card.note ?? ""), card);

  section("4. Choosing templates");
  const view = await actions.smsSettings();
  ok("the settings list MSG91's templates", view.ok && view.data.setup.connected && view.data.templates?.length === 4 && view.data.templates.some((t) => t.id === "64a0renewal" && t.name === "renewal_reminder"), view);
  const preview = await actions.previewSmsTemplate("64a0renewal");
  ok(
    "a template's words: its active version, variables in order, sender, DLT id",
    preview.ok && preview.data.text.startsWith("Dear ##name##") && JSON.stringify(preview.data.variables) === `["name","item","date","days"]` && preview.data.senderId === "ZZCOIN" && !!preview.data.dltTemplateId && preview.data.approved,
    preview,
  );
  const none = await actions.previewSmsTemplate("nope");
  ok("  one MSG91 hasn't got: said so", !none.ok && none.error.includes("no template"), none);
  const noTemplate = await actions.saveSmsUseAction({ key: "remind.renewal", enabled: true, templateId: null });
  ok("switching on with no template: refused", !noTemplate.ok && noTemplate.error.includes("Choose"), noTemplate);
  const tooMany = await actions.saveSmsUseAction({ key: "remind.appointment", enabled: true, templateId: "64a0big", hours: [24] });
  ok("  one with more variables than the use has: refused", !tooMany.ok && tooMany.error.includes("6 variables"), tooMany);
  const pending = await actions.saveSmsUseAction({ key: "remind.appointment", enabled: true, templateId: "64a0pending", hours: [24] });
  ok("  one not approved: refused", !pending.ok && pending.error.includes("isn't approved"), pending);
  const noHours = await actions.saveSmsUseAction({ key: "remind.appointment", enabled: true, templateId: "64a0appt", hours: [] });
  ok("  an appointment with no hours: refused", !noHours.ok && noHours.error.includes("Tick"), noHours);
  const bad = await actions.saveSmsUseAction({ key: "doc.quote", enabled: true, templateId: "64a0appt" });
  ok("  something SMS isn't used for: refused", !bad.ok);
  const saved = await actions.saveSmsUseAction({ key: "remind.renewal", enabled: true, templateId: "64a0renewal" });
  const use = await db.smsUse.findUnique({ where: { key: "remind.renewal" } });
  ok(
    "saved on: with MSG91's words, variables, sender and DLT id",
    saved.ok && !!use?.enabled && use.templateId === "64a0renewal" && use.templateName === "renewal_reminder" && use.variables.join() === "name,item,date,days" && use.senderId === "ZZCOIN" && !!use.dltTemplateId && !!use.text?.includes("##item##"),
    saved.ok ? use : saved,
  );
  ok("  and audited", (await db.auditLog.count({ where: { entityType: "SmsUse", entityId: "remind.renewal" } })) === 1);

  section("5. Sending");
  const off = await server.sendSmsUse({ key: "remind.payment", companyId: acme.id, contactId: priya.id, values: ["Priya"], label: "INV-1" });
  ok("a use that's off: nothing sent", !off.ok && off.skipped === true && sends().length === 0, off);
  const before = sends().length;
  const sent = await server.sendSmsUse({
    key: "remind.renewal",
    companyId: acme.id,
    contactId: priya.id,
    values: ["Priya", "Zz Cloud Backup", "31 Dec 2026", "27", "Boss"],
    label: "Zz Cloud Backup",
    noticeKind: "RENEWAL",
    claim: "renewal:zz-1:2026-12-04",
  });
  const out = sends()[before];
  ok("on: sent to the number with 91, the template by its id", sent.ok && !!out && out.body.template_id === "64a0renewal" && out.body.short_url === "0", sent);
  const recipient = (out?.body.recipients as Record<string, string>[] | undefined)?.[0];
  ok("  each variable by its name, the values in order, the fifth left out", recipient?.mobiles === "919810000001" && recipient.name === "Priya" && recipient.item === "Zz Cloud Backup" && recipient.date === "31 Dec 2026" && recipient.days === "27" && Object.keys(recipient).length === 5, recipient);
  const logged = await db.marketingMessage.findFirst({ where: { channel: "SMS", companyId: acme.id }, orderBy: { createdAt: "desc" } });
  ok(
    "  on the mail log as an SMS: sent, its words as they went, MSG91's request id",
    logged?.status === "SENT" && logged.messageClass === "TRANSACTIONAL" && logged.body === "Dear Priya, your Zz Cloud Backup renews on 31 Dec 2026, in 27 days. Priya, call us. - ZZCO" && logged.providerMessageId === "5e1e93cad6fc054d8e759a5b" && logged.toPhone === "98100 00001" && logged.noticeKind === "RENEWAL",
    logged,
  );
  const again = await server.sendSmsUse({ key: "remind.renewal", companyId: acme.id, contactId: priya.id, values: ["Priya"], label: "Zz Cloud Backup", claim: "renewal:zz-1:2026-12-04" });
  ok("  the same claim again: not sent twice", !again.ok && again.skipped === true && sends().length === before + 1);
  ok("  the claim marked sent", (await db.smsSend.findUnique({ where: { key: "renewal:zz-1:2026-12-04" } }))?.ok === true);

  fake.sendAnswer = { status: 200, body: { type: "error", message: "Template ID and DLT mismatch" } };
  const refused = await server.sendSmsUse({ key: "remind.renewal", companyId: acme.id, contactId: priya.id, values: ["Priya", "x", "y", "1"], label: "Zz Refused" });
  const failedRow = await db.marketingMessage.findFirst({ where: { channel: "SMS", textBody: { contains: "Zz Refused" } } });
  ok("MSG91 refusing one: said why, logged as failed with it", !refused.ok && refused.error.includes("DLT mismatch") && failedRow?.status === "FAILED" && !!failedRow.error?.includes("DLT mismatch") && failedRow.sentAt === null, refused);
  fake.sendAnswer = { status: 401, body: { code: "401", errors: "Unauthorized", status: "fail", hasError: true } };
  const unauth = await server.sendSmsUse({ key: "remind.renewal", companyId: acme.id, contactId: priya.id, values: ["Priya"], label: "Zz Unauth" });
  ok("  a key it stops accepting: noted on the connection, for the settings page", !unauth.ok && !!(await db.msg91Connection.findUnique({ where: { id: "default" } }))?.lastError?.includes("doesn't accept"));
  ok("  and on the marketplace card", /refused the key/.test((await connectionOf("msg91")).note ?? ""));
  fake.sendAnswer = null;
  const fine = await server.sendSmsUse({ key: "remind.renewal", companyId: acme.id, contactId: priya.id, values: ["Priya", "a", "b", "1"], label: "Zz Fine" });
  ok("  the next that goes clears it", fine.ok && (await db.msg91Connection.findUnique({ where: { id: "default" } }))?.lastError === null);

  const sentBefore = sends().length;
  const resold = await server.sendSmsUse({ key: "remind.renewal", companyId: theirs.id, contactId: theirContact.id, values: ["Ravi"], label: "Zz Resold" });
  ok("a reseller's customer: never sent", !resold.ok && resold.error.includes("can't be sent an SMS") && sends().length === sentBefore, resold);
  const noPhone = await server.sendSmsUse({ key: "remind.renewal", companyId: acme.id, contactId: nophone.id, values: ["Nophone"], label: "Zz Nophone" });
  ok("  a contact with no phone: never sent", !noPhone.ok && sends().length === sentBefore, noPhone);

  section("6. Appointment reminders by SMS alone");
  const savedAppt = await actions.saveSmsUseAction({ key: "remind.appointment", enabled: true, templateId: "64a0appt", hours: [24, 2] });
  ok("switched on, a day and two hours before", savedAppt.ok, savedAppt);
  const page = await db.bookingPage.create({ data: { slug: "zz-msg91", title: "Zz demo call", hours: {}, hostUserIds: [boss.id], createdById: boss.id }, select: { id: true } });
  const HOUR = 3_600_000;
  const now = new Date();
  await db.booking.create({
    data: { pageId: page.id, hostUserId: boss.id, startsAt: new Date(now.getTime() + 20 * HOUR), endsAt: new Date(now.getTime() + 20.5 * HOUR), name: "Meera Zzguest", email: "meera@guest.example", phone: "91111 22222", companyId: acme.id, createdAt: new Date(now.getTime() - 48 * HOUR) },
  });
  const apptBefore = sends().length;
  const first = await appts.runAppointmentReminders(now);
  const apptSend = sends()[apptBefore];
  const apptTo = (apptSend?.body.recipients as Record<string, string>[] | undefined)?.[0];
  ok("the meeting 20 hours away: one SMS, no WhatsApp (that's off)", first.texted === 1 && first.sent === 0 && sends().length === apptBefore + 1, first);
  ok("  to the guest's number, with the meeting and its host", apptTo?.mobiles === "919111122222" && apptTo.name === "Meera" && apptTo.meeting === "Zz demo call" && apptTo.host === "Zz Boss" && !!apptTo.when, apptTo);
  const second = await appts.runAppointmentReminders(now);
  ok("  the next heartbeat sends nothing more", second.texted === 0 && sends().length === apptBefore + 1, second);

  section("7. Switched off in Settings › Integrations");
  const switched = await integrations.setIntegrationEnabled("msg91", false);
  ok("the owner switches MSG91 off", switched.ok, switched);
  const offBefore = sends().length;
  const offSend = await server.sendSmsUse({ key: "remind.renewal", companyId: acme.id, contactId: priya.id, values: ["Priya"], label: "Zz Off" });
  const offConnect = await actions.connectMsg91(AUTH_KEY);
  const offView = await actions.smsSettings();
  ok("  nothing sends or connects; the key stays; the page says it's off", !offSend.ok && offSend.skipped === true && offSend.error.includes("switched off") && sends().length === offBefore && !offConnect.ok && (await server.msg91Key()) === null && (await db.msg91Connection.count()) === 1 && offView.ok && !offView.data.switchedOn, offSend);
  await integrations.setIntegrationEnabled("msg91", true);
  ok("…back on: it sends", (await server.sendSmsUse({ key: "remind.renewal", companyId: acme.id, contactId: priya.id, values: ["Priya", "a", "b", "1"], label: "Zz Back" })).ok);

  section("8. The screen, disconnecting");
  const shown = await actions.smsSettings();
  const html = shown.ok ? await renderHtml(createElement(SmsSettings, { view: shown.data })) : "";
  ok(
    "Settings › SMS messages: connected, each reminder, the renewal one On with its words and what fills them",
    html.includes("Your MSG91 account") && html.includes("Connected") && html.includes("Renewal reminders") && html.includes("Payment reminders") && html.includes("Appointment reminders") && html.includes("renewal_reminder") && html.includes("##item##") && html.includes("From ZZCOIN"),
  );
  ok("  the key never shown", !html.includes(AUTH_KEY) && !JSON.stringify(shown).includes(AUTH_KEY));
  const gone = await actions.disconnectMsg91();
  ok("disconnecting: the key forgotten, the choices kept", gone.ok && (await db.msg91Connection.count()) === 0 && (await db.smsUse.count({ where: { enabled: true } })) === 2);
  const after = await server.sendSmsUse({ key: "remind.renewal", companyId: acme.id, contactId: priya.id, values: ["Priya"], label: "Zz Gone" });
  ok("  and nothing sends", !after.ok && after.error.includes("isn't connected"), after);
  const afterView = await actions.smsSettings();
  const afterHtml = afterView.ok ? await renderHtml(createElement(SmsSettings, { view: afterView.data })) : "";
  ok("  the screen asks for a key again", afterHtml.includes("MSG91 auth key") && afterHtml.includes("Connect MSG91"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
