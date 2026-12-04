/**
 * check:knowlarity — cloud calling through Knowlarity (owner, 4 Dec 2026 — src/lib/telephony/knowlarity.ts).
 *
 *   1. Knowlarity's own words read right: its CDR both ways, India's time with and without an offset, a word where a
 *      number might be, recordings made https on its own hosts, live events and their hangup.
 *   2. Connecting: each key Knowlarity refuses says which; a plan channel it isn't on says so; a number not on the
 *      account is refused, an expired one not offered; the number registered for notifications; the keys encrypted
 *      and never shown; CallerDesk refused while Knowlarity is connected — one account at a time.
 *   3. Whose phone is whose: a person's number as an agent, one number one person.
 *   4. Call through Knowlarity: the agent's phone, then the customer, from the business number; the report found by
 *      the customer's number and logged as the caller's. An agent Knowlarity doesn't know says what to do.
 *   5. Reading the call log: 30 days back, 200 a page, kept once however often it's read, a missed call to a company
 *      nobody owns to the person picked; rows that don't read as calls named by their fields, never their values.
 *   6. Its pushes: a wrong address is a 404, CallerDesk's address doesn't take its token; a live event is a call going
 *      on; a CDR the log hasn't got logs nothing; one it has is logged at once; batches and form fields read.
 *   7. Switched off in Settings › Integrations: nothing connects, rings, syncs or is taken from a push.
 *   8. Recordings play from Knowlarity's hosts only; the pages render; disconnecting wipes the keys and keeps the calls.
 *
 * In a scratch workspace built from the migrations, dropped after.
 *
 *   npm run check:knowlarity
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { directClient } from "../src/lib/tenancy/direct-client";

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
  usePathname: () => "/settings/telephony",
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

// ── A fake Knowlarity ───────────────────────────────────────────────────────────────────────────

const SR_KEY = "zz-sr-key-0000-1111-2222";
const APP_KEY = "zz-app-access-key-000111";
const DESKPHONE = "+918047000001";
type Row = Record<string, unknown>;
const fake = {
  calls: [] as { method: string; path: string; body: Record<string, unknown> }[],
  /** The call log, as Knowlarity keeps it. */
  list: [] as Row[],
  /** Agents' phones on the SR account — click-to-call refuses any other. */
  agents: new Set(["+919810000099"]),
  refuseRegistration: false,
  /** Rows nothing reads as a call. */
  weird: false,
};
const realFetch = globalThis.fetch;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const recordingsAsked: string[] = [];
async function knowlarityFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input instanceof Request ? input.url : input));
  if (url.hostname === "sr.knowlarity.com") {
    recordingsAsked.push(url.toString());
    return new Response(new Uint8Array(500).fill(3), { status: 200, headers: { "content-type": "audio/mpeg", "content-length": "500" } });
  }
  if (url.hostname === "evil.example.com") {
    recordingsAsked.push(url.toString());
    return new Response("nope", { status: 200 });
  }
  if (url.hostname !== "kpi.knowlarity.com") return realFetch(input, init);
  const [, channel, , , ...rest] = url.pathname.split("/");
  const name = rest.join("/");
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  fake.calls.push({ method: init?.method ?? "GET", path: name, body });
  const headers = new Headers(init?.headers);
  if (channel !== "Basic") return reply({ detail: "Not found." }, 404);
  if (headers.get("x-api-key") !== APP_KEY) return reply({ message: "Forbidden" }, 403);
  if (headers.get("authorization") !== SR_KEY) return reply({ error: "The SR API Key used to authenticate is incorrect." }, 401);
  if (name === "numbers/") {
    return reply({
      meta: { total_count: 2 },
      objects: [
        { phone_number: DESKPHONE, expiry_time: "2099-01-01", is_expired: false, cli_type: "Mobile", number_type: "Virtual" },
        { phone_number: "+918047000009", expiry_time: "2020-01-01", is_expired: true, cli_type: "Mobile", number_type: "Virtual" },
      ],
    });
  }
  if (name === "notifications") {
    if (fake.refuseRegistration) return reply({ error: { knowlarity_number: "The knowlarity number(+918047000001) or API key is invalid." } }, 400);
    return reply({ message: "Successfully registered." });
  }
  if (name === "call/makecall") {
    if (!fake.agents.has(String(body.agent_number))) return reply({ error: { message: "Agent Number not register with SR account" } }, 400);
    return reply({ success: { status: "success", message: "Call successfully placed" } });
  }
  if (name === "sr/calllog") {
    if (fake.weird) return reply({ meta: { total_count: 1, limit: 200 }, objects: [{ foo: "secret-value-1", bar: "secret-value-2" }] });
    const from = String(body.start_time__gt ?? "");
    const to = String(body.start_time__lt ?? "9999");
    const wanted = body.customer__contains ? String(body.customer__contains) : null;
    const rows = fake.list
      .filter((r) => {
        const at = String(r.start_time).slice(0, 19);
        return at > from && at < to && (!wanted || String(r.customer_number ?? r.caller_id ?? "").includes(wanted));
      })
      .sort((a, b) => String(b.start_time).localeCompare(String(a.start_time)));
    const offset = Number(body.offset ?? 0);
    const limit = Math.min(200, Number(body.limit ?? 20));
    return reply({ meta: { total_count: body.get_total ? rows.length : null, limit, next: "", previous: "" }, objects: rows.slice(offset, offset + limit) });
  }
  return reply({ error: `the fake has no ${name}` }, 404);
}
globalThis.fetch = knowlarityFetch as typeof fetch;

/** A moment as Knowlarity writes it: India's wall clock and its offset. */
const ist = (at: Date) => `${new Date(at.getTime() + 330 * 60_000).toISOString().replace("T", " ").slice(0, 19)}+05:30`;
let uuidSeq = 1000;
/** A row of Knowlarity's call log. */
function logged(o: { customer: string; at: Date; out?: boolean; talk: number; agent?: string; uuid?: string; recording?: string; missed?: string }): Row {
  uuidSeq += 1;
  const length = o.talk || 15;
  return {
    uuid: o.uuid ?? `kn-${uuidSeq}`,
    ref_call_uuid: "",
    customer_number: o.customer,
    agent_number: o.agent ?? "",
    knowlarity_number: DESKPHONE,
    start_time: ist(o.at),
    end_time: ist(new Date(o.at.getTime() + length * 1000)),
    call_duration: length,
    Call_Type: o.out ? "Outgoing" : "Incoming",
    business_call_type: o.talk ? "Phone" : (o.missed ?? "Customer Missed"),
    destination: o.talk ? (o.out ? o.customer : (o.agent ?? "")) : "Abandoned",
    call_recording: o.talk ? (o.recording ?? `https://sr.knowlarity.com/vr/fetchsound/?callid=${uuidSeq}`) : "",
  };
}

const MINUTE = 60_000;
const MIGRATION = "prisma/migrations/20261233600000_knowlarity/migration.sql";

async function main() {
  section("Where it shows");
  ok("the migration adds the provider, its access key and channel", /ADD VALUE IF NOT EXISTS 'KNOWLARITY'/.test(read(MIGRATION)) && read(MIGRATION).includes(`"appKeyEnc"`) && read(MIGRATION).includes(`"channel"`));
  ok("Settings › Integrations: Knowlarity is live, with Cloud calling as its settings", /key: "knowlarity",[\s\S]{0,400}settingsHref: "\/settings\/telephony",\s+status: "live"/.test(read("src/lib/integrations/catalogue.ts")));
  ok("  and says when it's connected", read("src/lib/integrations/connections.ts").includes("async knowlarity()"));
  ok("its push address is kept out of the access log", read("src/lib/logs/access-log.ts").includes("telephony\\/knowlarity"));
  ok("recordings play from Knowlarity's hosts", read("src/app/api/telephony/recordings/[id]/route.ts").includes("knowlarity\\.com"));
  ok("its connect action is Calls'", read("src/lib/module-actions.ts").includes(`"telephony.ts connectKnowlarity"`));

  section("1. Knowlarity's own words");
  const kn = load("../src/lib/telephony/knowlarity") as typeof import("../src/lib/telephony/knowlarity");
  ok("India's time: with its offset, with fractions and none, and \"+0530\"", kn.knowlarityTime("2015-11-20 11:50:18+05:30")?.toISOString() === "2015-11-20T06:20:18.000Z" && kn.knowlarityTime("2023-11-30 15:20:00.365000")?.toISOString() === "2023-11-30T09:50:00.000Z" && kn.knowlarityTime("2023-11-30 15:20:00+0530")?.toISOString() === "2023-11-30T09:50:00.000Z" && kn.knowlarityTime("") === null);
  ok("numbers go as +91 and ten digits", kn.knowlarityNumber("+91 98100 00001") === "+919810000001" && kn.knowlarityNumber("09810000001") === "+919810000001" && kn.knowlarityNumber("9810000001") === "+919810000001");
  // The streaming API's CDR, word for word from developer.knowlarity.com.
  const cdrIn = kn.parseKnowlarityCall({ type: "CDR", Call_Type: "Incoming", call_duration: "42", caller_id: "+919810000001", destination: "+919810000099", start_time: "2015-11-20 11:50:18+05:30", end_time: "2015-11-20 11:51:00+05:30", dispnumber: "+918047000001", resource_url: "http://sr.knowlarity.com/vr/fetchsound/?callid=abc", timezone_offset: "+0530", uuid: "u-1", business_call_type: "Phone" });
  ok("a CDR in: the customer is caller_id, the agent destination, answered, its talk, the recording made https", !!cdrIn && cdrIn.direction === "INBOUND" && cdrIn.customerNumber === "+919810000001" && cdrIn.agentNumber === "+919810000099" && cdrIn.answered && cdrIn.talkSeconds === 42 && cdrIn.recordingUrl === "https://sr.knowlarity.com/vr/fetchsound/?callid=abc" && cdrIn.virtualNumber === DESKPHONE, cdrIn);
  const cdrOut = kn.parseKnowlarityCall({ type: "CDR", Call_Type: "Outgoing", call_duration: "30", caller_id: "+919810000099", destination: "+919810000001", start_time: "2015-11-20 11:50:18+05:30", uuid: "u-2", business_call_type: "OutGoing Calls" });
  ok("  a CDR out: the customer is destination, the agent caller_id", !!cdrOut && cdrOut.direction === "OUTBOUND" && cdrOut.customerNumber === "+919810000001" && cdrOut.agentNumber === "+919810000099", cdrOut);
  const missed = kn.parseKnowlarityCall(logged({ customer: "+919810000005", at: new Date(), talk: 0 }));
  ok("  a customer missed: not answered, no talk, \"Abandoned\" isn't taken for a number", !!missed && !missed.answered && missed.talkSeconds === 0 && missed.agentNumber === null && missed.recordingUrl === null, missed);
  ok("  no id, no customer or no start: not a call", kn.parseKnowlarityCall({ customer_number: "+919810000001", start_time: "2015-11-20 11:50:18" }) === null && kn.parseKnowlarityCall({ uuid: "x", destination: "Abandoned", start_time: "2015-11-20 11:50:18" }) === null);
  ok("  a recording elsewhere over plain http isn't kept", kn.parseKnowlarityCall({ uuid: "u-3", customer_number: "+919810000001", start_time: "2015-11-20 11:50:18", call_recording: "http://evil.example.com/a.mp3" })?.recordingUrl === null);
  const ringing = kn.parsePushedCall({ event_type: "AGENT_CALL", uuid: "u-9", customer_number: "+919810000001", agent_number: "+919810000099", knowlarity_number: DESKPHONE, call_direction: "Inbound", business_call_type: "Inbound" });
  ok("a live event: a call ringing in, at the agent's phone", !!ringing && ringing.live && ringing.direction === "INBOUND" && ringing.agentNumber === "+919810000099" && ringing.endedAt === null);
  const hangup = kn.parsePushedCall({ event_type: "HANGUP", uuid: "u-9", customer_number: "+919810000001", call_direction: "Inbound", business_call_type: "Unanswered", call_recording: "" });
  ok("  its HANGUP: over, unanswered", !!hangup && !hangup.live && !hangup.answered);
  ok("  anything else isn't a call", kn.parsePushedCall({ event_type: "SOMETHING", uuid: "x", customer_number: "+919810000001" }) === null && kn.parsePushedCall({ hello: "there" }) === null);

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const host = new URL(url).hostname;
  const realName = new URL(url).pathname.slice(1);
  section("A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so a scratch database may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  const scratch = `${realName}_knowlarity`;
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
    const actions = require("../src/actions/telephony") as typeof import("../src/actions/telephony");
    const integrations = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
    const sync = require("../src/lib/telephony/sync") as typeof import("../src/lib/telephony/sync");
    const connection = require("../src/lib/telephony/connection") as typeof import("../src/lib/telephony/connection");
    const pushRoute = require("../src/app/api/telephony/knowlarity/[token]/route") as typeof import("../src/app/api/telephony/knowlarity/[token]/route");
    const callerdeskRoute = require("../src/app/api/telephony/callerdesk/[token]/route") as typeof import("../src/app/api/telephony/callerdesk/[token]/route");
    const recording = require("../src/app/api/telephony/recordings/[id]/route") as typeof import("../src/app/api/telephony/recordings/[id]/route");
    /* eslint-enable @typescript-eslint/no-require-imports */

    // ── People, customers ──
    const person = (name: string, extra: Record<string, unknown> = {}) =>
      db.user.create({ data: { name, email: `${name.toLowerCase().replace(/\W+/g, ".")}@zz-knowlarity.in`, passwordHash: "!", role: "SALES", ...extra }, select: { id: true, name: true, email: true, role: true } });
    const boss = await person("Zz Boss", { role: "ADMIN", isSuperAdmin: true });
    const rita = await person("Rita Zz", { phone: "+91 98100 00099" });
    const sam = await person("Sam Zz", { phone: "+91 98100 00098" });
    const as = <T,>(who: { id: string; name: string; email: string | null; role: string }, work: () => Promise<T>) => {
      const before = actor;
      actor = { id: who.id, name: who.name, email: who.email!, role: who.role };
      return work().finally(() => {
        actor = before;
      });
    };
    const bossActor: Actor = { id: boss.id, name: boss.name, email: boss.email!, role: boss.role };
    actor = bossActor;
    const company = (name: string, ownerUserId: string | null) => db.company.create({ data: { name, normalizedName: name.toLowerCase(), relationshipType: "CLIENT", createdById: boss.id, ownerUserId }, select: { id: true, name: true } });
    const acme = await company("Zz Acme Traders", rita.id);
    const orphan = await company("Zz Nobody Owns Ltd", null);
    const priya = await db.contact.create({ data: { companyId: acme.id, name: "Priya Zz", phone: "+91 98100 00001", isPrimary: true }, select: { id: true } });
    await db.contact.create({ data: { companyId: orphan.id, name: "Omar Zz", phone: "9810000002", isPrimary: true } });

    section("2. Connecting");
    const before = await actions.telephonyView();
    ok("nothing connected: both providers offered", before.ok && before.data.connection === null && before.data.switchedOn.KNOWLARITY && before.data.switchedOn.CALLERDESK);
    const noApp = await actions.connectKnowlarity({ srKey: SR_KEY, appKey: "" });
    ok("the access key is asked for", !noApp.ok && noApp.error.includes("application access key"));
    const badChannel = await actions.connectKnowlarity({ srKey: SR_KEY, appKey: APP_KEY, channel: "Gold" });
    ok("  a channel Knowlarity hasn't: check the details", !badChannel.ok && badChannel.error === "Check the details.");
    const wrongSr = await actions.connectKnowlarity({ srKey: "zz-not-the-sr-key", appKey: APP_KEY });
    ok("a wrong SR API key: said so, in Knowlarity's words, nothing kept", !wrongSr.ok && wrongSr.error.includes("SR API key") && wrongSr.error.includes("incorrect") && (await db.telephonyConnection.count()) === 0, wrongSr);
    const wrongApp = await actions.connectKnowlarity({ srKey: SR_KEY, appKey: "zz-not-the-access-key" });
    ok("  a wrong access key: said so", !wrongApp.ok && wrongApp.error.includes("application access key"), wrongApp);
    const premium = await actions.connectKnowlarity({ srKey: SR_KEY, appKey: APP_KEY, channel: "Premium" });
    ok("  a plan channel the account isn't on: said so", !premium.ok && premium.error.includes("Premium channel"), premium);
    const badNumber = await actions.connectKnowlarity({ srKey: SR_KEY, appKey: APP_KEY, number: "+91 80 4700 0005" });
    ok("  a number that isn't the account's: refused, naming its own — not the expired one", !badNumber.ok && badNumber.error.includes(DESKPHONE) && !badNumber.error.includes("8047000009"), badNumber);
    const notSettings = await as(sam, () => actions.connectKnowlarity({ srKey: SR_KEY, appKey: APP_KEY }));
    ok("  somebody who doesn't manage settings can't", !notSettings.ok);
    fake.calls.length = 0;
    const connected = await actions.connectKnowlarity({ srKey: SR_KEY, appKey: APP_KEY, channel: "Basic", number: "" });
    const row = await db.telephonyConnection.findFirst();
    ok("connected: Knowlarity, the account's number, Basic, both keys encrypted", connected.ok && !connected.data.warning && row?.provider === "KNOWLARITY" && row.deskphone === DESKPHONE && row.channel === "Basic" && !!row.authCodeEnc && !row.authCodeEnc.includes(SR_KEY) && !!row.appKeyEnc && !row.appKeyEnc.includes(APP_KEY), connected);
    const registered = fake.calls.find((c) => c.path === "notifications");
    ok("  the number registered for Knowlarity's notifications, as click-to-call needs", JSON.stringify(registered?.body) === JSON.stringify({ knowlarity_number: [DESKPHONE] }), registered);
    const view = await actions.telephonyView();
    const hook = view.ok ? view.data.connection!.webhookUrl : "";
    const token = hook.split("/").pop() ?? "";
    ok("  its push address is its own, with a secret; the keys are never shown", view.ok && view.data.connection?.name === "Knowlarity" && hook.includes("/api/telephony/knowlarity/") && token.length >= 24 && !JSON.stringify(view).includes(SR_KEY) && !JSON.stringify(view).includes(APP_KEY), hook);
    ok("  Knowlarity tells no balance, and none is asked for", view.ok && view.data.connection?.balance === null);
    fake.refuseRegistration = true;
    const again = await actions.connectKnowlarity({ srKey: "", appKey: "", channel: "Basic" });
    ok("saved again with the keys kept: Knowlarity not registering the number is said, not refused", again.ok && !!again.data.warning && again.data.warning.includes("didn't register"), again);
    fake.refuseRegistration = false;
    const cdTry = await actions.connectCallerdesk({ authCode: "zz-callerdesk-key-0001" });
    ok("CallerDesk while Knowlarity is connected: refused — one account at a time", !cdTry.ok && cdTry.error.includes("Knowlarity is connected") && (await db.telephonyConnection.count()) === 1, cdTry);

    section("3. Whose phone is whose");
    ok("CallerDesk's member list isn't asked of Knowlarity", !(await actions.telephonyMembers()).ok);
    const ritaNumber = await actions.saveTelephonyAgent({ userId: rita.id, memberId: "", number: "+91 98100 00099" });
    const ritaAgent = await db.telephonyAgent.findFirst({ where: { userId: rita.id } });
    ok("Rita's phone is her agent number, as Knowlarity writes it", ritaNumber.ok && ritaAgent?.memberNumber === "+919810000099" && ritaAgent.numberKey === "9810000099", ritaAgent);
    const twice = await actions.saveTelephonyAgent({ userId: sam.id, memberId: "", number: "09810000099" });
    ok("  one number, one person", !twice.ok && twice.error.includes("Rita Zz"), twice);
    ok("  not a number: refused", !(await actions.saveTelephonyAgent({ userId: sam.id, memberId: "", number: "12" })).ok);

    section("4. Call through Knowlarity");
    ok("Rita's dialog offers the business line; Sam's doesn't", (await as(rita, () => actions.myLine()))?.name === "Knowlarity" && (await as(rita, () => actions.myLine()))?.deskphone === DESKPHONE && (await as(sam, () => actions.myLine())) === null);
    const samTries = await as(sam, () => actions.callThroughLine({ companyId: acme.id, phoneNumber: "9810000001" }));
    ok("  Sam has no number here: refused, saying how", !samTries.ok && samTries.error.includes("Cloud calling") && samTries.error.includes("Knowlarity agent"), samTries);
    fake.calls.length = 0;
    const placed = await as(rita, () => actions.callThroughLine({ companyId: acme.id, contactId: priya.id, phoneNumber: "+91 98100 00001" }));
    const ring = fake.calls.find((c) => c.path === "call/makecall");
    ok("Knowlarity rings Rita's phone, then Priya, from the business number", placed.ok && ring?.body.k_number === DESKPHONE && ring.body.agent_number === "+919810000099" && ring.body.customer_number === "+919810000001", ring?.body);
    const requested = placed.ok ? await db.telephonyCall.findUnique({ where: { id: placed.data.id } }) : null;
    ok("  the call waits for its report, about Priya", requested?.state === "REQUESTED" && requested.contactId === priya.id && requested.campaignId === null);
    await actions.saveTelephonyAgent({ userId: sam.id, memberId: "", number: "+91 98100 00098" });
    const samsShop = await company("Zz Sam's Shop", sam.id);
    const unknownAgent = await as(sam, () => actions.callThroughLine({ companyId: samsShop.id, phoneNumber: "9810000021" }));
    ok("  an agent Knowlarity doesn't know: its words, and what to do", !unknownAgent.ok && unknownAgent.error.includes("Agent Number not register") && unknownAgent.error.includes("add +919810000098 as an agent"), unknownAgent);

    section("5. Reading the call log");
    // Rita's call: Knowlarity started it seconds after she asked, and they talked 95 seconds.
    const placedAt = new Date((requested?.createdAt ?? new Date()).getTime() + 5_000);
    fake.list.push(logged({ customer: "+919810000001", at: placedAt, out: true, talk: 95, agent: "+919810000099", uuid: "kn-rita-out" }));
    // Omar rang and nobody answered; a stranger reached Rita.
    fake.list.push(logged({ customer: "+919810000002", at: new Date(Date.now() - 40 * MINUTE), talk: 0 }));
    fake.list.push(logged({ customer: "+917000000123", at: new Date(Date.now() - 20 * MINUTE), talk: 40, agent: "+919810000099", uuid: "kn-stranger", recording: "https://evil.example.com/a.mp3" }));
    // Yesterday was busy: 205 calls, two pages.
    const yesterday = new Date(Date.now() - 26 * 3_600_000);
    for (let i = 0; i < 205; i += 1) fake.list.push(logged({ customer: `+917111${String(100000 + i)}`, at: new Date(yesterday.getTime() + i * 20_000), talk: i % 3 ? 20 : 0, agent: i % 3 ? "+919810000099" : undefined }));
    await actions.saveMissedCallsPerson(sam.id);
    const conn = (await connection.activeConnection())!;
    fake.calls.length = 0;
    const first = await sync.syncConnection(conn.id, { budgetMs: 120_000 });
    const kept = await db.telephonyCall.count({ where: { confirmedAt: { not: null } } });
    const pages = fake.calls.filter((c) => c.path === "sr/calllog");
    ok("the first read goes back 30 days and keeps every call", first.error === null && first.done && kept === fake.list.length, { first, kept, listed: fake.list.length });
    ok("  a day at a time, 200 a page, the busy day in two", pages.length === 32 && pages.some((p) => p.body.offset === 200) && pages.every((p) => p.body.limit === 200 && p.body.get_total === true), pages.length);
    const after = placed.ok ? await db.telephonyCall.findUnique({ where: { id: placed.data.id }, include: { callLog: { select: { userId: true, source: true, durationSeconds: true, outcome: true, contactId: true } } } }) : null;
    ok("Rita's call: the request found by Priya's number, confirmed and logged as hers, 95 s", after?.state === "ENDED" && !!after.confirmedAt && after.providerCallId === "kn-rita-out" && after.callLog?.userId === rita.id && after.callLog.source === "CLOUD" && after.callLog.durationSeconds === 95 && after.callLog.outcome === "CONNECTED" && after.callLog.contactId === priya.id, after);
    const omar = await db.callLog.findFirst({ where: { source: "CLOUD", company: { name: "Zz Nobody Owns Ltd" } } });
    ok("  Omar's missed call, to a company nobody owns: Sam's callback", omar?.userId === sam.id && omar.outcome === "NO_ANSWER" && !!omar.followUpTaskId, omar);
    const stranger = await db.telephonyCall.findFirst({ where: { providerCallId: "kn-stranger" } });
    ok("  a number on nobody: kept, Rita's, not logged on Calls", !!stranger?.confirmedAt && stranger.agentUserId === rita.id && stranger.callLogId === null);
    fake.calls.length = 0;
    const second = await sync.syncConnection(conn.id, { budgetMs: 60_000 });
    ok("read again: nothing kept twice, a day already held is one request", (await db.telephonyCall.count({ where: { confirmedAt: { not: null } } })) === kept && second.error === null && fake.calls.length <= 3 && fake.calls.length === second.requests, { second, asked: fake.calls.length });
    fake.weird = true;
    const weirdKeys = { srKey: SR_KEY, appKey: APP_KEY, channel: "Basic" as const };
    const weirdPage = await kn.knowlarity.callsOn(weirdKeys, new Date().toISOString().slice(0, 10), 1);
    const weirdRead = await sync.syncConnection(conn.id, { budgetMs: 60_000 });
    fake.weird = false;
    ok("rows that don't read as calls: their field names said, never their values", weirdPage.calls.length === 0 && weirdPage.fields.join(",") === "foo,bar" && !!weirdRead.note?.includes("fields it sent: foo, bar") && !weirdRead.note.includes("secret-value"), weirdRead.note);

    section("6. Its pushes");
    const post = (body: unknown, t = token, type = "application/json") =>
      pushRoute.POST(
        new Request(`http://localhost:3000/api/telephony/knowlarity/${t}`, { method: "POST", headers: { "Content-Type": type }, body: type === "application/json" ? JSON.stringify(body) : String(body) }),
        { params: Promise.resolve({ token: t }) },
      );
    const cdr = (o: { uuid: string; customer: string; at: Date; talk: number; agent?: string }) => ({
      type: "CDR",
      uuid: o.uuid,
      Call_Type: "Incoming",
      caller_id: o.customer,
      destination: o.agent ?? "",
      dispnumber: DESKPHONE,
      start_time: ist(o.at),
      end_time: ist(new Date(o.at.getTime() + (o.talk || 10) * 1000)),
      call_duration: String(o.talk || 10),
      resource_url: "",
      business_call_type: o.talk ? "Phone" : "Customer Missed",
    });
    ok("a wrong address: 404", (await post(cdr({ uuid: "x", customer: "+919810000001", at: new Date(), talk: 0 }), "x".repeat(40))).status === 404);
    const viaCallerdesk = await callerdeskRoute.POST(new Request(`http://localhost:3000/api/telephony/callerdesk/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }), { params: Promise.resolve({ token }) });
    ok("  CallerDesk's address doesn't take Knowlarity's secret", viaCallerdesk.status === 404);
    const liveRes = await post({ event_type: "AGENT_CALL", uuid: "kn-live-1", customer_number: "+919810000001", agent_number: "+919810000099", knowlarity_number: DESKPHONE, call_direction: "Inbound", business_call_type: "Inbound" });
    const liveRow = await db.telephonyCall.findFirst({ where: { providerCallId: "kn-live-1" } });
    ok("a live event: a call going on now, at Rita's phone, not logged", liveRes.status === 200 && liveRow?.state === "LIVE" && liveRow.agentUserId === rita.id && liveRow.callLogId === null, liveRow);
    const forged = await post(cdr({ uuid: "kn-forged", customer: "+919810000003", at: new Date(Date.now() - 2 * MINUTE), talk: 30 }));
    const forgedRow = await db.telephonyCall.findFirst({ where: { providerCallId: "kn-forged" } });
    ok("a CDR the call log doesn't have: kept, not believed, nothing logged", forged.status === 200 && !!forgedRow && forgedRow.confirmedAt === null && forgedRow.callLogId === null);
    const inAt = new Date(Date.now() - 8 * MINUTE);
    fake.list.push(logged({ customer: "+919810000001", at: inAt, talk: 50, agent: "+919810000099", uuid: "kn-in-1" }));
    const inRes = await post(cdr({ uuid: "kn-in-1", customer: "+919810000001", at: inAt, talk: 50, agent: "+919810000099" }));
    const inRow = await db.telephonyCall.findFirst({ where: { providerCallId: "kn-in-1" }, include: { callLog: { select: { userId: true, direction: true, outcome: true } } } });
    ok("a CDR the call log has: confirmed and logged at once, as Rita's", inRes.status === 200 && !!inRow?.confirmedAt && inRow.callLog?.userId === rita.id && inRow.callLog.direction === "INBOUND" && inRow.callLog.outcome === "CONNECTED", inRow);
    const batch = await post({ objects: [cdr({ uuid: "kn-b-1", customer: "+919810000011", at: new Date(), talk: 0 }), cdr({ uuid: "kn-b-2", customer: "+919810000012", at: new Date(), talk: 0 })] });
    ok("  a batch: each call kept", batch.status === 200 && (await db.telephonyCall.count({ where: { providerCallId: { in: ["kn-b-1", "kn-b-2"] } } })) === 2);
    const form = await post(new URLSearchParams({ type: "CDR", uuid: "kn-form-1", Call_Type: "Incoming", caller_id: "+919810000013", start_time: ist(new Date()), call_duration: "0" }).toString(), token, "application/x-www-form-urlencoded");
    ok("  form fields: read", form.status === 200 && !!(await db.telephonyCall.findFirst({ where: { providerCallId: "kn-form-1" } })));

    section("7. Switched off in Settings › Integrations");
    const off = await integrations.setIntegrationEnabled("knowlarity", false);
    ok("the owner switches Knowlarity off", off.ok, off);
    const ignored = (await (await post(cdr({ uuid: "kn-off-1", customer: "+919810000001", at: new Date(), talk: 0 }))).json()) as { ignored?: string };
    ok("  a push is answered and nothing is kept", ignored.ignored === "Knowlarity is switched off" && !(await db.telephonyCall.findFirst({ where: { providerCallId: "kn-off-1" } })));
    const offConnect = await actions.connectKnowlarity({ srKey: "", appKey: "" });
    const offView = await actions.telephonyView();
    ok("  nothing connects, rings or syncs; the page says it's off", !offConnect.ok && offConnect.error.includes("switched off") && (await connection.activeConnection()) === null && (await as(rita, () => actions.myLine())) === null && (await sync.telephonyChores()) === null && offView.ok && offView.data.connection?.switchedOn === false);
    await integrations.setIntegrationEnabled("knowlarity", true);
    ok("…back on: the line again", (await connection.activeConnection())?.id === conn.id);

    section("8. Recordings, the pages, disconnecting");
    const ritaActor: Actor = { id: rita.id, name: rita.name, email: rita.email!, role: rita.role };
    const play = (who: Actor | null, id: string) => {
      const before = actor;
      actor = who;
      return recording.GET(new Request(`http://localhost:3000/api/telephony/recordings/${id}`), { params: Promise.resolve({ id }) }).finally(() => {
        actor = before;
      });
    };
    const heard = await play(ritaActor, after!.id);
    ok("Rita's call plays from Knowlarity, through Deskzo", heard.status === 200 && (heard.headers.get("content-type") ?? "").startsWith("audio/") && recordingsAsked.some((u) => u.startsWith("https://sr.knowlarity.com/")), heard.status);
    ok("  a recording anywhere else is never fetched", (await play(bossActor, stranger!.id)).status === 404 && !recordingsAsked.some((u) => u.includes("evil")));

    /* eslint-disable @typescript-eslint/no-require-imports */
    const { renderToStaticMarkup } = require("react-dom/server") as typeof import("react-dom/server");
    const { cloneElement, isValidElement } = require("react") as typeof import("react");
    const SettingsPageRoute = (require("../src/app/(dashboard)/settings/telephony/page") as typeof import("../src/app/(dashboard)/settings/telephony/page")).default;
    const LinePageRoute = (require("../src/app/(dashboard)/calls/line/page") as typeof import("../src/app/(dashboard)/calls/line/page")).default;
    /* eslint-enable @typescript-eslint/no-require-imports */
    const resolveAsync = async (node: unknown): Promise<unknown> => {
      if (Array.isArray(node)) return Promise.all(node.map(resolveAsync));
      if (!isValidElement(node)) return node;
      const el = node as import("react").ReactElement<{ children?: unknown }>;
      if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") return resolveAsync(await (el.type as (p: unknown) => Promise<unknown>)(el.props));
      if (el.props && "children" in el.props) {
        const kids = await resolveAsync(el.props.children);
        return Array.isArray(kids) ? cloneElement(el, undefined, ...(kids as import("react").ReactNode[])) : cloneElement(el, undefined, kids as import("react").ReactNode);
      }
      return el;
    };
    const render = async (el: unknown) => renderToStaticMarkup((await resolveAsync(el)) as import("react").ReactElement);
    const settingsHtml = await render(await SettingsPageRoute());
    ok(
      "Settings › Cloud calling: Knowlarity, its channel and number, the push address, whose phone is whose",
      settingsHtml.includes("Knowlarity · Basic") && settingsHtml.includes(DESKPHONE) && settingsHtml.includes(token) && settingsHtml.includes("Whose phone is whose") && settingsHtml.includes("+919810000099") && !settingsHtml.includes(SR_KEY) && !settingsHtml.includes(APP_KEY),
    );
    const lineHtml = await render(await LinePageRoute({ searchParams: Promise.resolve({}) }));
    ok("Calls › Business line: through Knowlarity, its calls and the numbers not on file", lineHtml.includes("through Knowlarity") && lineHtml.includes("+917000000123") && lineHtml.includes("Rita Zz"));

    const gone = await actions.disconnectTelephony();
    const left = await db.telephonyConnection.findFirst();
    ok("disconnecting: both keys wiped, the agents cleared, the calls kept", gone.ok && left?.active === false && left.authCodeEnc === "" && left.appKeyEnc === null && (await db.telephonyAgent.count()) === 0 && (await db.telephonyCall.count()) > 0);
    ok("  the old push address stops working", (await post(cdr({ uuid: "late", customer: "+919810000001", at: new Date(), talk: 0 }))).status === 404);
    const choiceHtml = await render(await SettingsPageRoute());
    ok("  the page offers both providers again", choiceHtml.includes("Your cloud calling provider") && choiceHtml.includes("CallerDesk") && choiceHtml.includes("Knowlarity"));
    const lineAfter = await actions.businessLineReport({});
    ok("  Calls › Business line keeps Knowlarity's history", !!lineAfter?.connected && lineAfter.provider === "Knowlarity" && lineAfter.totals.incoming > 0);
  } finally {
    actor = null;
    globalThis.fetch = realFetch;
    await close?.().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`).catch(() => {});
    const left = await admin.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from pg_database where datname = '${scratch}'`);
    ok("the scratch database is dropped", Number(left[0]?.n ?? 1) === 0);
    await admin.$disconnect();
  }

  console.log(failures === 0 ? `\nAll ${passes} Knowlarity checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
