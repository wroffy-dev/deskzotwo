/**
 * check:walk-ins — Phase 0 A (owner, 5 Dec 2026): walk-in customers and payments without an invoice.
 *
 *   1. Walk-ins (src/lib/walk-ins/server.ts): found or added by phone, the number normalised (+91 by default) and one
 *      walk-in a number — whatever shape it's typed in, and five counters asking at once; a Company with a CONSUMER
 *      address and one contact; a name taken by another company gets the number's last four digits; a consumer added by
 *      hand is taken, a business customer's contact isn't; consent for offers (DPDP) and WhatsApp recorded with when,
 *      how and the evidence — given, not given, withdrawn — in Marketing's own records; refused without consent.
 *   2. Deposits (src/lib/deposits): asked on the business's terms, copied onto the deposit; a pay-now link with no
 *      document in the business's gateway (a fake Razorpay); paid is what the gateway says — the notice, the sweep or
 *      confirmDeposit — recorded once as a payment on account, posted to the books, its hook run once; paid at the
 *      counter; settled against a later invoice; cancelled — before it's paid, or refunded under its terms (through
 *      Razorpay, or by hand), the rest kept and settled against an invoice for it.
 *   Then reservations (Phase 0 B) through these for real: a booking's guest made a walk-in, its deposit asked, paid at
 *      Razorpay and the booking told, cancelled and refunded through Razorpay — or, paid in cash, refunded by hand.
 *   3. B2B as before: an invoice's pay-now link is made, paid and recorded as it always was; a link must have a document
 *      or a deposit; no walk-in option where walk-ins aren't offered.
 *
 * In a scratch workspace built from the migrations (<db>_phase0a), dropped after.
 *
 *   npm run check:walk-ins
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
const load = Module.createRequire(__filename);
const internals = Module as unknown as {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
  _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
};
const byName = new Map<string, unknown>([
  ["next/cache", nextCache],
  ["@/lib/session", session],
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

// ── A fake Razorpay: links and refunds ──────────────────────────────────────────────────────────────────────────────

type FakeLink = { id: string; amount: number; paid: number; status: string; paymentId: string; body: Record<string, unknown> };
const fake = {
  links: new Map<string, FakeLink>(),
  refunds: new Map<string, { id: string; paymentId: string; amount: number; status: string; ours: string }>(),
  calls: [] as { method: string; url: string; body: Record<string, unknown> | null }[],
};
let seq = 0;
const realFetch = globalThis.fetch;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
async function gatewayFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (!/razorpay\.com/.test(url)) return realFetch(input, init);
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
  fake.calls.push({ method: init?.method ?? "GET", url, body });
  if (/\/payment_links\?count=1$/.test(url)) return json(200, { payment_links: [] });
  if (url.endsWith("/payment_links") && init?.method === "POST") {
    const id = `plink_p0a${++seq}`;
    fake.links.set(id, { id, amount: Number(body!.amount), paid: 0, status: "created", paymentId: `pay_p0a${seq}`, body: body! });
    return json(200, { id, short_url: `https://rzp.io/i/p0a${seq}`, status: "created", amount: body!.amount, amount_paid: 0 });
  }
  const cancel = /\/payment_links\/([^/]+)\/cancel$/.exec(url);
  if (cancel) {
    const l = fake.links.get(decodeURIComponent(cancel[1]!));
    if (!l || l.status === "paid") return json(400, { error: { description: "Payment link cannot be cancelled" } });
    l.status = "cancelled";
    return json(200, { id: l.id, status: "cancelled" });
  }
  const get = /\/payment_links\/([^/?]+)$/.exec(url);
  if (get) {
    const l = fake.links.get(decodeURIComponent(get[1]!));
    if (!l) return json(404, { error: { description: "not found" } });
    return json(200, {
      id: l.id,
      short_url: `https://rzp.io/i/${l.id}`,
      status: l.status,
      amount: l.amount,
      amount_paid: l.paid,
      payments: l.paid ? [{ payment_id: l.paymentId, amount: l.paid, method: "upi", status: "captured", created_at: Math.floor(Date.now() / 1000) }] : null,
    });
  }
  const refund = /\/payments\/([^/]+)\/refund$/.exec(url);
  if (refund && init?.method === "POST") {
    const id = `rfnd_p0a${++seq}`;
    const notes = (body!.notes ?? {}) as Record<string, string>;
    fake.refunds.set(id, { id, paymentId: decodeURIComponent(refund[1]!), amount: Number(body!.amount), status: "processed", ours: notes.deskzo_refund ?? "" });
    return json(200, { id, status: "processed", amount: body!.amount, currency: "INR", notes });
  }
  const refundGet = /\/refunds\/([^/?]+)$/.exec(url);
  if (refundGet) {
    const r = fake.refunds.get(decodeURIComponent(refundGet[1]!));
    return r ? json(200, { id: r.id, status: r.status, amount: r.amount, currency: "INR", notes: { deskzo_refund: r.ours } }) : json(404, { error: { description: "not found" } });
  }
  return json(404, { error: { description: `the fake has no ${url}` } });
}
globalThis.fetch = gatewayFetch as typeof fetch;
const payAtGateway = (providerLinkId: string) => {
  const l = fake.links.get(providerLinkId)!;
  l.paid = l.amount;
  l.status = "paid";
};

const HOUR = 3_600_000;
const MIGRATION = "prisma/migrations/20261235100000_walk_ins_and_deposits/migration.sql";

async function main() {
  section("Where it is");
  const migration = read(MIGRATION);
  ok("the migration adds the walk-in, deposit and policy tables, and a link's deposit", ["CREATE TABLE \"walk_in_customers\"", "CREATE TABLE \"customer_deposits\"", "CREATE TABLE \"deposit_policies\"", "ADD COLUMN \"depositId\""].every((s) => migration.includes(s)));
  ok("  additive: a link's document made optional, and a link still needs a document or a deposit", migration.includes(`ALTER COLUMN "documentId" DROP NOT NULL`) && migration.includes(`CHECK ("documentId" IS NOT NULL OR "depositId" IS NOT NULL)`) && !/DROP (TABLE|COLUMN)/.test(migration));
  ok("a link's deposit is left out of every query that doesn't name it, until every workspace has it", /paymentLink: \{ heldReason: true, depositId: true \}/.test(read("src/lib/tenancy/clients.ts")));
  const links = read("src/lib/collect/links.ts");
  ok("a paid link with no document is recorded as a deposit's; one with a document as before", links.includes("if (link.documentId === null) return (await recordDepositLinkPayment(link.id, remote))") && links.includes("await recordLinkPayment(forDocument, remote);"));
  ok("  the sweep never asks a deposit's link what its document owes", links.includes("if (!row.documentId) continue;"));
  ok("the walk-in action is Sales documents', in module-actions", read("src/lib/module-actions.ts").includes(`"walk-ins.ts": ["sales_documents"]`));
  ok("the invoice form offers walk-ins only where they're offered, on a new sales invoice", read("src/app/(dashboard)/documents/new/page.tsx").includes(`walkIns={docType === "INVOICE" && (await walkInsOffered())}`) && read("src/components/documents/document-form.tsx").includes("{walkIns && isSales && !defaults.id ? ("));
  ok("the new tables have a reset class and a portability disposition", /"WalkInCustomer", "CustomerDeposit"/.test(read("src/lib/reset-classes.ts")) && read("src/lib/reset-classes.ts").includes(`"DepositPolicy"`) && ["WalkInCustomer: {", "CustomerDeposit: {", "DepositPolicy: {"].every((k) => read("src/lib/portability/entities.ts").includes(k)));

  section("The rules on their own");
  const view = load("../src/lib/deposits/server") as typeof import("../src/lib/deposits/server");
  const at = new Date("2026-12-10T12:00:00Z");
  const d = (hoursAhead: number) => ({ amount: 1000, forAt: new Date(at.getTime() + hoursAhead * HOUR).toISOString(), terms: { freeCancelHours: 24, lateCancelKeepPercent: 50, noShowKeepPercent: 100 } });
  ok("cancelled 30 hours ahead, 24 free: all of it back", view.refundDue(d(30), at).refund === 1000 && view.refundDue(d(30), at).keep === 0);
  ok("  5 hours ahead: half kept", view.refundDue(d(5), at).refund === 500 && view.refundDue(d(5), at).keep === 500);
  ok("  after the time booked: as a no-show", view.refundDue(d(-1), at).keep === 1000);
  ok("  a no-show: the no-show share", view.refundDue(d(30), at, true).keep === 1000);
  ok("  no time booked: all of it back", view.refundDue({ ...d(0), forAt: null }, at).refund === 1000);
  ok("  the rule in words", /less than 24 hours ahead: 50% is kept/.test(view.refundDue(d(5), at).rule), view.refundDue(d(5), at).rule);
  const walk = load("../src/lib/walk-ins/server") as typeof import("../src/lib/walk-ins/server");
  ok("a number's key is the number in full: +91 by default, any shape", ["98765 43210", "+91 98765-43210", "098765 43210", "+91 9876543210"].every((p) => walk.walkInPhoneKey(p) === "919876543210"));
  ok("  another country's number is another key", walk.walkInPhoneKey("+1 415 555 0100") === "14155550100");
  ok("  too short for a mobile: none", walk.walkInPhoneKey("98765") === null && walk.walkInPhoneKey("") === null);

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const host = new URL(url).hostname;
  const realName = new URL(url).pathname.slice(1);
  section("A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so a scratch database may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  const scratch = `${realName}_phase0a`;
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
    const walkIns = require("../src/lib/walk-ins/server") as typeof import("../src/lib/walk-ins/server");
    const deposits = require("../src/lib/deposits/server") as typeof import("../src/lib/deposits/server");
    const { DEPOSIT_PAID } = require("../src/lib/deposits/hooks") as typeof import("../src/lib/deposits/hooks");
    const collect = require("../src/actions/payment-collection") as typeof import("../src/actions/payment-collection");
    const walkInActions = require("../src/actions/walk-ins") as typeof import("../src/actions/walk-ins");
    const payLinks = require("../src/lib/collect/links") as typeof import("../src/lib/collect/links");
    const webhook = require("../src/app/api/collect/[provider]/route") as typeof import("../src/app/api/collect/[provider]/route");
    const { syncInvoiceStatus } = require("../src/lib/receivables/sync") as typeof import("../src/lib/receivables/sync");
    /* eslint-enable @typescript-eslint/no-require-imports */

    const person = (name: string, extra: Record<string, unknown> = {}) =>
      db.user.create({ data: { name, email: `${name.toLowerCase().replace(/\W+/g, ".")}@zz-p0a.in`, passwordHash: "!", role: "SALES", ...extra }, select: { id: true, name: true, email: true, role: true } });
    const boss = await person("Zz Owner", { role: "ADMIN", isSuperAdmin: true });
    const counter = await person("Asha Counter");
    actor = { id: boss.id, name: boss.name, email: boss.email!, role: boss.role };

    section("1. Walk-ins");
    ok("a workspace with no walk-ins and no consumer module installed isn't offered them (B2B sees no change)", (await walkIns.walkInsOffered()) === false);
    const consentYesNo = { marketing: true, whatsapp: false, how: "VERBAL" as const };
    const noConsent = await walkIns.findOrCreateWalkIn({ phone: "98765 43210", name: "Rahul Sharma", via: "COUNTER", byUserId: counter.id });
    ok("a new number without their consent asked: refused", !noConsent.ok && /agree to offers/.test(noConsent.error), noConsent);
    const badNumber = await walkIns.findOrCreateWalkIn({ phone: "98765", via: "COUNTER", consent: consentYesNo, byUserId: counter.id });
    ok("  a number too short: refused", !badNumber.ok && /10-digit/.test(badNumber.error));
    const rahul = await walkIns.findOrCreateWalkIn({ phone: "98765 43210", name: "Rahul  Sharma", via: "COUNTER", consent: consentYesNo, byUserId: counter.id });
    ok("added at the counter", rahul.ok && rahul.walkIn.created && rahul.walkIn.name === "Rahul Sharma" && rahul.walkIn.phone === "+91 98765 43210", rahul);
    if (!rahul.ok) throw new Error("no walk-in");
    const company = await db.company.findUniqueOrThrow({ where: { id: rahul.walkIn.companyId }, select: { name: true, normalizedName: true, stage: true, tags: true, ownerUserId: true, createdById: true, contacts: { select: { id: true, name: true, phone: true, isPrimary: true, receivesDocuments: true } }, locations: { select: { gstTreatment: true, isBilling: true, isPrimary: true } } } });
    ok("  a company whose one address is a CONSUMER one", company.locations.length === 1 && company.locations[0]!.gstTreatment === "CONSUMER" && company.locations[0]!.isBilling && company.locations[0]!.isPrimary, company.locations);
    ok("  with them as its one contact, the number kept as every phone is", company.contacts.length === 1 && company.contacts[0]!.phone === "+91 98765 43210" && company.contacts[0]!.isPrimary && company.contacts[0]!.receivesDocuments);
    ok("  named for them, tagged a walk-in, a customer, theirs who added it", company.name === "Rahul Sharma" && company.tags.includes("Walk-in") && company.stage === "CUSTOMER" && company.ownerUserId === counter.id && company.createdById === counter.id);
    const row = await db.walkInCustomer.findUniqueOrThrow({ where: { companyId: rahul.walkIn.companyId } });
    ok("  its number's row: the key, where it was met", row.phoneKey === "919876543210" && row.firstVia === "COUNTER" && row.createdByUserId === counter.id);
    const consents = await db.contactConsent.findMany({ where: { contactId: rahul.walkIn.contactId }, select: { channel: true, topic: true, status: true, source: true, evidence: true, capturedById: true, withdrawnAt: true } });
    const c = (channel: string, topic: string) => consents.find((x) => x.channel === channel && x.topic === topic);
    ok("consent to offers recorded on SMS, how and by whom, with the evidence", c("SMS", "OFFERS")?.status === "SUBSCRIBED" && c("SMS", "NEWSLETTER")?.status === "SUBSCRIBED" && c("SMS", "OFFERS")?.source === "VERBAL" && c("SMS", "OFFERS")?.capturedById === counter.id && /At the counter: agreed, with Asha Counter/.test(c("SMS", "OFFERS")?.evidence ?? ""), c("SMS", "OFFERS"));
    ok("  no WhatsApp opt-in: WhatsApp service messages and offers on WhatsApp not given — never withdrawn, as never given", c("WHATSAPP", "SERVICE")?.status === "UNSUBSCRIBED" && c("WHATSAPP", "OFFERS")?.status === "UNSUBSCRIBED" && c("WHATSAPP", "SERVICE")?.withdrawnAt === null);
    ok("  no email given: nothing on email", !consents.some((x) => x.channel === "EMAIL"));
    ok("  read back: marketing given, WhatsApp not given, with when and how", rahul.walkIn.consent.marketing.status === "GIVEN" && rahul.walkIn.consent.whatsapp.status === "NOT_GIVEN" && !!rahul.walkIn.consent.marketing.at && rahul.walkIn.consent.marketing.how === "Told us");

    const shapes = ["+91 98765-43210", "098765 43210", "9876543210"];
    const again = await Promise.all(shapes.map((phone) => walkIns.findOrCreateWalkIn({ phone, via: "QR_MENU", byUserId: null })));
    ok("the same number in any shape is the same walk-in, never another", again.every((r) => r.ok && r.walkIn.companyId === rahul.walkIn.companyId && !r.walkIn.created), again.map((r) => (r.ok ? r.walkIn.companyId : r.error)));
    ok("  a returning one needs no consent asked again, and keeps what they said", again.every((r) => r.ok && r.walkIn.consent.marketing.status === "GIVEN"));
    const raced = await Promise.all(Array.from({ length: 5 }, () => walkIns.findOrCreateWalkIn({ phone: "91234 56780", name: "Priya Nair", via: "BOOKING", consent: { marketing: false, whatsapp: true, how: "FORM" }, byUserId: null })));
    const racedIds = new Set(raced.map((r) => (r.ok ? r.walkIn.companyId : r.error)));
    ok("five booking pages adding one number at once: one walk-in, one company", racedIds.size === 1 && raced.every((r) => r.ok) && (await db.walkInCustomer.count({ where: { phoneKey: "919123456780" } })) === 1 && (await db.company.count({ where: { name: { startsWith: "Priya Nair" } } })) === 1, [...racedIds]);
    const priya = raced[0]!.ok ? raced[0]!.walkIn : null;
    ok("  on a public page: nobody's account, the form's word, not given and given", !!priya && (await db.company.findUniqueOrThrow({ where: { id: priya.companyId } })).ownerUserId === null && priya.consent.whatsapp.status === "GIVEN" && priya.consent.marketing.status === "NOT_GIVEN" && priya.consent.whatsapp.how === "Form");

    const rahul2 = await walkIns.findOrCreateWalkIn({ phone: "98111 22233", name: "Rahul Sharma", via: "COUNTER", consent: consentYesNo, byUserId: counter.id });
    ok("another Rahul Sharma: his own walk-in, the name with his number's last four", rahul2.ok && rahul2.walkIn.created && rahul2.walkIn.companyId !== rahul.walkIn.companyId && (await db.company.findUniqueOrThrow({ where: { id: rahul2.walkIn.companyId } })).name === "Rahul Sharma (2233)");
    const nameless = await walkIns.findOrCreateWalkIn({ phone: "90000 11111", via: "COUNTER", consent: consentYesNo, byUserId: counter.id });
    ok("no name given: known by their number", nameless.ok && nameless.walkIn.name === "+91 90000 11111");
    const named = await walkIns.findOrCreateWalkIn({ phone: "90000 11111", name: "Meera Iyer", email: "meera@example.in", via: "COUNTER", byUserId: counter.id });
    ok("  named next time: the company and the contact take the name, and the email", named.ok && named.walkIn.name === "Meera Iyer" && named.walkIn.email === "meera@example.in" && (await db.company.findUniqueOrThrow({ where: { id: named.walkIn.companyId } })).name === "Meera Iyer");
    const foreign = await walkIns.findOrCreateWalkIn({ phone: "+1 415 555 0100", name: "Sam Lee", via: "CHECK_IN", consent: consentYesNo, byUserId: counter.id });
    ok("a number from abroad: its own walk-in, kept with its code", foreign.ok && foreign.walkIn.phone === "+1 415 555 0100" && foreign.walkIn.created);

    // A consumer somebody added by hand before walk-ins, and a business customer's employee with a mobile.
    const handMade = await db.company.create({
      data: { name: "Kavya (by hand)", normalizedName: "kavya (by hand)", createdById: boss.id, contacts: { create: [{ name: "Kavya", phone: "+91 98222 33344", isPrimary: true }] }, locations: { create: [{ label: "Home", gstTreatment: "CONSUMER", isPrimary: true, isBilling: true }] } },
      select: { id: true },
    });
    const business = await db.company.create({
      data: { name: "Zz Acme Traders", normalizedName: "zz acme traders", createdById: boss.id, contacts: { create: [{ name: "Vikram (Acme)", phone: "98333 44455", isPrimary: true }] }, locations: { create: [{ label: "Head Office", gstTreatment: "REGISTERED_REGULAR", gstNumber: "29ABCDE1234F1Z5", isPrimary: true, isBilling: true }] } },
      select: { id: true },
    });
    const adopted = await walkIns.findOrCreateWalkIn({ phone: "98222 33344", via: "COUNTER", consent: { marketing: false, whatsapp: false, how: "VERBAL" }, byUserId: counter.id });
    ok("a consumer added by hand with that number is taken as the walk-in, not made again", adopted.ok && adopted.walkIn.companyId === handMade.id && !adopted.walkIn.created && (await db.company.count({ where: { contacts: { some: { phone: { contains: "98222" } } } } })) === 1);
    const notEmployer = await walkIns.findOrCreateWalkIn({ phone: "98333 44455", name: "Vikram", via: "COUNTER", consent: consentYesNo, byUserId: counter.id });
    ok("  a business customer's employee is a walk-in of their own, not billed as their employer", notEmployer.ok && notEmployer.walkIn.companyId !== business.id && notEmployer.walkIn.created);
    ok("walkInForCompany: the walk-in, or null for a business customer", (await walkIns.walkInForCompany(rahul.walkIn.companyId))?.phone === "+91 98765 43210" && (await walkIns.walkInForCompany(business.id)) === null);

    const changed = await walkIns.recordWalkInConsent(rahul.walkIn.contactId, { whatsapp: true, how: "VERBAL" }, counter.id, "COUNTER");
    const offersOnWhatsApp = await db.contactConsent.findUnique({ where: { contactId_channel_topic: { contactId: rahul.walkIn.contactId, channel: "WHATSAPP", topic: "OFFERS" } } });
    ok("WhatsApp opted into later: service messages, and offers on WhatsApp now both agree", changed.whatsapp.status === "GIVEN" && changed.marketing.status === "GIVEN" && offersOnWhatsApp?.status === "SUBSCRIBED");
    const withdrawn = await walkIns.recordWalkInConsent(rahul.walkIn.contactId, { marketing: false, how: "VERBAL" }, counter.id, "COUNTER");
    const smsOffers = await db.contactConsent.findUnique({ where: { contactId_channel_topic: { contactId: rahul.walkIn.contactId, channel: "SMS", topic: "OFFERS" } } });
    ok("  offers withdrawn: withdrawn today, WhatsApp service messages kept", withdrawn.marketing.status === "WITHDRAWN" && !!smsOffers?.withdrawnAt && withdrawn.whatsapp.status === "GIVEN");
    const { canSend } = require("../src/lib/marketing/suppression") as typeof import("../src/lib/marketing/suppression"); // eslint-disable-line @typescript-eslint/no-require-imports
    const offerBySms = (status: "SUBSCRIBED" | "UNSUBSCRIBED" | "PENDING" | undefined, requireOptIn: boolean) =>
      canSend(
        {
          company: { managedByResellerId: null },
          contact: { email: null, phone: "+91 98765 43210", emailStatus: "UNKNOWN", emailCheckedValue: null },
          suppressions: [],
          consent: status ? { status } : null,
          signals: { unansweredFeedback: 0, daysOverdue: null, breachedTickets: 0, sentInLastWeek: 0 },
        },
        { messageClass: "MARKETING", channel: "SMS", topic: "OFFERS", limits: { maxPerContactPerWeek: 3, overdueDaysBlock: 0, requireVerifiedAddress: false, requireOptIn } },
      );
    const priyaSms = await db.contactConsent.findUnique({ where: { contactId_channel_topic: { contactId: priya!.contactId, channel: "SMS", topic: "OFFERS" } } });
    ok(
      "  and Marketing holds back offers from the withdrawn and the never-agreed, opt-in asked for or not",
      [false, true].every((req) => {
        const a = offerBySms(smsOffers?.status, req);
        const b = offerBySms(priyaSms?.status, req);
        return !a.ok && a.reason === "NO_CONSENT" && !b.ok && b.reason === "NO_CONSENT";
      }) && offerBySms("SUBSCRIBED", true).ok,
      { rahul: smsOffers?.status, priya: priyaSms?.status },
    );
    ok("now walk-ins are offered in this workspace's pickers", (await walkIns.walkInsOffered()) === true);

    // The counter's dialog, as the invoice form uses it.
    const looked = await walkInActions.lookUpWalkIn("98765 43210");
    ok("the invoice form's look-up: a returning customer and what they agreed to", looked.ok && looked.data?.name === "Rahul Sharma" && looked.data.consent.whatsapp.status === "GIVEN");
    const before = await db.contactConsent.findUniqueOrThrow({ where: { contactId_channel_topic: { contactId: rahul.walkIn.contactId, channel: "WHATSAPP", topic: "SERVICE" } } });
    const picked = await walkInActions.pickWalkIn({ phone: "+91 98765 43210", marketing: false, whatsapp: true });
    const after = await db.contactConsent.findUniqueOrThrow({ where: { contactId_channel_topic: { contactId: rahul.walkIn.contactId, channel: "WHATSAPP", topic: "SERVICE" } } });
    ok("  picked with the boxes as they were: the same customer, their consent left with its own date", picked.ok && picked.data.companyId === rahul.walkIn.companyId && after.capturedAt.getTime() === before.capturedAt.getTime());
    const fresh = await walkInActions.pickWalkIn({ phone: "+91 97000 00001", name: "Neha", marketing: true, whatsapp: true });
    ok("  a new one from the dialog: added by the person at the counter, both agreed", fresh.ok && fresh.data.created && fresh.data.consent.marketing.status === "GIVEN" && fresh.data.consent.whatsapp.status === "GIVEN");

    section("2. Deposits");
    ok("the business's terms: 24 hours free, half kept later, all for a no-show, until it saves its own", JSON.stringify(await deposits.depositPolicy()) === JSON.stringify({ freeCancelHours: 24, lateCancelKeepPercent: 50, noShowKeepPercent: 100 }));
    const badTerms = await deposits.saveDepositPolicy({ freeCancelHours: 12, lateCancelKeepPercent: 140, noShowKeepPercent: 100 }, boss.id);
    ok("  a share over 100%: refused", !badTerms.ok);
    ok("  its own saved, and audited", (await deposits.saveDepositPolicy({ freeCancelHours: 12, lateCancelKeepPercent: 25, noShowKeepPercent: 100 }, boss.id)).ok && (await db.auditLog.count({ where: { entityType: "DepositPolicy" } })) === 1);
    const walkInId = rahul.walkIn.companyId;
    ok("a deposit of nothing, or for nothing said: refused", !(await deposits.createDeposit({ companyId: walkInId, amount: 0, purpose: "Table", byUserId: counter.id })).ok && !(await deposits.createDeposit({ companyId: walkInId, amount: 500, purpose: " ", byUserId: counter.id })).ok);
    const hooked: string[] = [];
    DEPOSIT_PAID.check = async (dv) => void hooked.push(dv.id);
    const in3days = new Date(Date.now() + 72 * HOUR);
    const made1 = await deposits.createDeposit({ companyId: walkInId, amount: 500, purpose: "Table for 4, Fri 8 pm", source: { type: "check", id: "r1" }, forAt: in3days, byUserId: counter.id });
    ok("asked of a walk-in, on the business's terms, copied onto it", made1.ok && made1.deposit.status === "REQUESTED" && made1.deposit.state === "requested" && made1.deposit.terms.freeCancelHours === 12 && made1.deposit.terms.lateCancelKeepPercent === 25 && made1.deposit.ref.startsWith("DEP-") && made1.deposit.contactId === rahul.walkIn.contactId, made1);
    if (!made1.ok) throw new Error("no deposit");
    const d1 = made1.deposit;
    await deposits.saveDepositPolicy({ freeCancelHours: 48, lateCancelKeepPercent: 50, noShowKeepPercent: 100 }, boss.id);
    ok("  the policy changed later doesn't change the terms it was taken on", (await deposits.getDeposit(d1.id))?.terms.freeCancelHours === 12);
    await deposits.saveDepositPolicy({ freeCancelHours: 12, lateCancelKeepPercent: 25, noShowKeepPercent: 100 }, boss.id);
    const noGateway = await deposits.depositPayLink(d1.id, counter.id);
    ok("no gateway connected: no link, and why", !noGateway.ok && /gateway|Payment collection/i.test(noGateway.error), noGateway);
    const connected = await collect.connectGateway({ provider: "RAZORPAY", mode: "TEST", keyId: "rzp_test_p0a", secret: "p0asecret", bankAccountId: "", isDefault: true });
    ok("the business's own (fake) Razorpay connected, test keys", connected.ok, connected);

    const link1 = await deposits.depositPayLink(d1.id, counter.id);
    const linkRow1 = await db.paymentLink.findFirst({ where: { depositId: d1.id }, select: { id: true, documentId: true, depositId: true, companyId: true, amount: true, status: true, providerLinkId: true, expiresAt: true } });
    const asked = fake.calls.find((x) => x.method === "POST" && x.url.endsWith("/payment_links"));
    ok("a pay-now link for the deposit: no document, the deposit instead, the walk-in's", link1.ok && linkRow1?.documentId === null && linkRow1.depositId === d1.id && linkRow1.companyId === walkInId && Number(linkRow1.amount) === 500 && linkRow1.status === "ACTIVE", linkRow1);
    ok("  asked of Razorpay in paise, with the deposit's reference and what it's for, the walk-in's number", asked?.body?.amount === 50000 && String(asked.body.reference_id).startsWith(d1.ref) && /Deposit: Table for 4/.test(String(asked.body.description)) && JSON.stringify(asked.body.customer).includes("+91 98765 43210"), asked?.body);
    ok("  lapsing at the time booked", !!linkRow1?.expiresAt && Math.abs(linkRow1.expiresAt.getTime() - in3days.getTime()) < 2000);
    const link1b = await deposits.depositPayLink(d1.id, counter.id);
    ok("  asked again: the same link", link1.ok && link1b.ok && link1b.link.url === link1.link.url && (await db.paymentLink.count({ where: { depositId: d1.id } })) === 1);
    ok("  shown on the deposit", (await deposits.getDeposit(d1.id))?.link?.url === (link1.ok ? link1.link.url : ""));

    const notice = (body: unknown) =>
      webhook.POST(new Request("http://localhost/api/collect/razorpay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ provider: "razorpay" }) });
    const forged = await notice({ event: "payment_link.paid", payload: { payment_link: { entity: { id: linkRow1!.providerLinkId, status: "paid" } } } });
    ok("a notice saying it's paid, when Razorpay says it isn't: nothing recorded", forged.status === 200 && (await deposits.getDeposit(d1.id))?.status === "REQUESTED");
    payAtGateway(linkRow1!.providerLinkId);
    await db.paymentLink.update({ where: { id: linkRow1!.id }, data: { checkedAt: new Date(Date.now() - 60_000) } });
    await notice({ event: "payment_link.paid", payload: { payment_link: { entity: { id: linkRow1!.providerLinkId } } } });
    const paid1 = await deposits.getDeposit(d1.id);
    ok("paid, as Razorpay says: the deposit paid, its payment on the walk-in's account", paid1?.status === "PAID" && paid1.state === "paid" && paid1.paid === 500 && paid1.left === 500 && !!paid1.paymentId, paid1);
    const payment1 = await db.payment.findUniqueOrThrow({ where: { id: paid1!.paymentId! }, select: { companyId: true, amount: true, method: true, reference: true, allocations: true, journalEntries: { select: { id: true } }, paymentLink: { select: { id: true } } } });
    ok("  an ordinary payment: unapplied, by UPI, Razorpay's id, posted to the books, the link's", payment1.companyId === walkInId && Number(payment1.amount) === 500 && payment1.method === "UPI" && payment1.reference === "pay_p0a1" && payment1.allocations.length === 0 && payment1.journalEntries.length >= 1 && payment1.paymentLink?.id === linkRow1!.id, payment1);
    ok("  the hook of the module that asked, run once", hooked.length === 1 && hooked[0] === d1.id);
    await db.paymentLink.update({ where: { id: linkRow1!.id }, data: { checkedAt: new Date(Date.now() - 60_000) } });
    await notice({ event: "payment_link.paid", payload: { payment_link: { entity: { id: linkRow1!.providerLinkId } } } });
    ok("  told again: recorded once", (await db.payment.count({ where: { companyId: walkInId } })) === 1 && hooked.length === 1);
    ok("  found by its record", (await deposits.depositsFor({ type: "check", ids: ["r1", "r2"] })).get("r1")?.[0]?.id === d1.id);
    ok("a paid deposit isn't asked again, nor paid at the counter", !(await deposits.depositPayLink(d1.id, counter.id)).ok && !(await deposits.recordDepositPaidByHand(d1.id, { method: "CASH" }, counter.id)).ok);

    // The sweep, for a notice that never came.
    const made2 = await deposits.createDeposit({ companyId: walkInId, amount: 400, purpose: "Birthday table, Sat", forAt: new Date(Date.now() + 48 * HOUR), byUserId: counter.id });
    const d2 = made2.ok ? made2.deposit : null;
    await deposits.depositPayLink(d2!.id, null);
    const link2 = await db.paymentLink.findFirstOrThrow({ where: { depositId: d2!.id } });
    payAtGateway(link2.providerLinkId);
    const swept = await payLinks.sweepPayLinks(new Date(Date.now() + 60 * 60_000));
    ok("the sweep records a deposit whose notice never came", swept.paid >= 1 && (await deposits.getDeposit(d2!.id))?.status === "PAID", swept);

    // confirmDeposit, the page the customer comes back to.
    const made3 = await deposits.createDeposit({ companyId: walkInId, amount: 250, purpose: "Cake order advance", byUserId: counter.id });
    const d3 = made3.ok ? made3.deposit : null;
    await deposits.depositPayLink(d3!.id, null);
    const link3 = await db.paymentLink.findFirstOrThrow({ where: { depositId: d3!.id } });
    payAtGateway(link3.providerLinkId);
    ok("confirmDeposit asks Razorpay at once", (await deposits.confirmDeposit(d3!.id))?.status === "PAID");

    // Paid at the counter, an open link closed first.
    const made4 = await deposits.createDeposit({ companyId: walkInId, amount: 300, purpose: "Table for 2", forAt: new Date(Date.now() + 5 * HOUR), byUserId: counter.id });
    const d4 = made4.ok ? made4.deposit : null;
    await deposits.depositPayLink(d4!.id, null);
    const link4 = await db.paymentLink.findFirstOrThrow({ where: { depositId: d4!.id } });
    const byHand = await deposits.recordDepositPaidByHand(d4!.id, { method: "CASH", reference: "Till 1" }, counter.id);
    ok("paid in cash at the counter: recorded, its open link closed at Razorpay", byHand.ok && byHand.deposit.status === "PAID" && fake.links.get(link4.providerLinkId)?.status === "cancelled" && (await db.paymentLink.findUniqueOrThrow({ where: { id: link4.id } })).status === "CANCELLED", byHand);
    const cash = await db.payment.findUniqueOrThrow({ where: { id: byHand.ok ? byHand.deposit.paymentId! : "" }, select: { method: true, reference: true, recordedByUserId: true, journalEntries: { select: { id: true } } } });
    ok("  a cash payment, by the person at the counter, in the books", cash.method === "CASH" && cash.reference === "Till 1" && cash.recordedByUserId === counter.id && cash.journalEntries.length >= 1);
    ok("  in the customer's open deposits, with what's left", (await deposits.openDepositsFor(walkInId)).map((x) => x.id).sort().join() === [d1.id, d2!.id, d3!.id, d4!.id].sort().join());

    section("Settled against a later invoice");
    let n = 0;
    const invoice = async (companyId: string, total: number, status: "ISSUED" | "DRAFT" = "ISSUED") => {
      n += 1;
      return db.tradeDocument.create({
        data: { docNumber: `P0A-INV-${n}`, docType: "INVOICE", direction: "SALES", status, gstTreatment: "CONSUMER", companyId, createdById: boss.id, issueDate: new Date(), dueDate: new Date(), currency: "INR", exchangeRate: 1, subtotal: total, taxableValue: total, total },
        select: { id: true },
      });
    };
    const bill = await invoice(walkInId, 1180);
    const settled1 = await deposits.settleDeposit({ depositId: d1.id, invoiceId: bill.id, userId: counter.id });
    const billNow = await db.tradeDocument.findUniqueOrThrow({ where: { id: bill.id }, select: { status: true, payments: { select: { amount: true, paymentId: true } } } });
    ok("the deposit settles the walk-in's bill: 500 against 1,180, part paid", settled1.ok && settled1.applied === 500 && billNow.status === "PARTIALLY_PAID" && billNow.payments.length === 1 && billNow.payments[0]!.paymentId === paid1!.paymentId, { settled1, billNow });
    ok("  the deposit settled, nothing left", settled1.ok && settled1.deposit.state === "settled" && settled1.deposit.left === 0 && settled1.deposit.settled === 500);
    const settled4 = await deposits.settleDeposit({ depositId: d4!.id, invoiceId: bill.id, userId: counter.id });
    ok("  the cash deposit too: 380 still owed", settled4.ok && settled4.applied === 300);
    ok("  settled again: nothing left of it", !(await deposits.settleDeposit({ depositId: d1.id, invoiceId: bill.id, userId: counter.id })).ok);
    const small = await invoice(walkInId, 100);
    const partial = await deposits.settleDeposit({ depositId: d3!.id, invoiceId: small.id, userId: counter.id });
    ok("a deposit larger than the bill: the bill settled, the rest left on account", partial.ok && partial.applied === 100 && partial.deposit.state === "part-settled" && partial.deposit.left === 150);
    await syncInvoiceStatus(small.id);
    ok("  the bill paid", (await db.tradeDocument.findUniqueOrThrow({ where: { id: small.id } })).status === "PAID");
    const others = await invoice(business.id, 1000);
    ok("another customer's invoice, or a draft: refused", !(await deposits.settleDeposit({ depositId: d3!.id, invoiceId: others.id, userId: counter.id })).ok && !(await deposits.settleDeposit({ depositId: d3!.id, invoiceId: (await invoice(walkInId, 500, "DRAFT")).id, userId: counter.id })).ok);
    ok("an unpaid deposit settles nothing", !(await deposits.settleDeposit({ depositId: (await deposits.createDeposit({ companyId: walkInId, amount: 100, purpose: "Unpaid one", byUserId: null }) as { deposit: { id: string } }).deposit.id, invoiceId: bill.id, userId: counter.id })).ok);

    section("Cancelled under its terms");
    // d2: 400 paid by link (Razorpay), booked 48 hours ahead, 12 free → all of it back, through Razorpay.
    const due2 = deposits.refundDue((await deposits.getDeposit(d2!.id))!, new Date());
    ok("the confirmation says what's due: all of it, and why", due2.refund === 400 && due2.keep === 0 && /at least 12 hours ahead/.test(due2.rule), due2);
    ok("  a Razorpay link's payment can go back through Razorpay", (await deposits.getDeposit(d2!.id))?.refundsOnline === true);
    const cancel2 = await deposits.cancelDeposit({ depositId: d2!.id, reason: "Plans changed", refund: { throughGateway: true }, userId: counter.id });
    const refundAsked = [...fake.refunds.values()].at(-1);
    ok("cancelled in good time: 400 refunded through Razorpay, to where it came from", cancel2.ok && cancel2.refunded === 400 && cancel2.kept === 0 && refundAsked?.amount === 40000 && cancel2.deposit.state === "refunded" && cancel2.deposit.status === "CANCELLED", { cancel2, refundAsked });
    const refundRow = cancel2.ok && cancel2.refundId ? await db.customerRefund.findUnique({ where: { id: cancel2.refundId }, select: { amount: true, gatewayId: true, reason: true } }) : null;
    ok("  an ordinary customer refund, through the gateway, saying why", Number(refundRow?.amount) === 400 && !!refundRow?.gatewayId && /Plans changed/.test(refundRow?.reason ?? ""));
    ok("  cancelled again: refused", !(await deposits.cancelDeposit({ depositId: d2!.id, reason: "Again", userId: counter.id })).ok);

    // A late cancellation: 1,000 booked 5 hours ahead, paid by hand → 25% kept.
    const made5 = await deposits.createDeposit({ companyId: walkInId, amount: 1000, purpose: "Private dining", forAt: new Date(Date.now() + 5 * HOUR), byUserId: counter.id });
    const d5 = made5.ok ? made5.deposit : null;
    await deposits.recordDepositPaidByHand(d5!.id, { method: "UPI", reference: "UPI 123" }, counter.id);
    const cancel5 = await deposits.cancelDeposit({ depositId: d5!.id, reason: "Cancelled on the day", userId: counter.id });
    ok("cancelled late: 750 back, recorded as paid back by UPI, 250 kept on account", cancel5.ok && cancel5.refunded === 750 && cancel5.kept === 250 && cancel5.deposit.state === "cancelled" && cancel5.deposit.left === 250 && cancel5.deposit.kept === 250, cancel5);
    const refund5 = cancel5.ok && cancel5.refundId ? await db.customerRefund.findUnique({ where: { id: cancel5.refundId }, select: { method: true, gatewayId: true } }) : null;
    ok("  by hand, the way it was paid", refund5?.method === "UPI" && refund5.gatewayId === null);
    const charge = await invoice(walkInId, 250);
    const keptSettled = await deposits.settleDeposit({ depositId: d5!.id, invoiceId: charge.id, userId: counter.id });
    ok("  the kept part settles the invoice for the cancellation charge", keptSettled.ok && keptSettled.applied === 250 && keptSettled.deposit.left === 0);

    // A no-show keeps it all; an override gives some back.
    const made6 = await deposits.createDeposit({ companyId: walkInId, amount: 600, purpose: "Table for 6", forAt: new Date(Date.now() - HOUR), byUserId: counter.id });
    const d6 = made6.ok ? made6.deposit : null;
    await deposits.recordDepositPaidByHand(d6!.id, { method: "CARD" }, counter.id);
    const noShow = await deposits.cancelDeposit({ depositId: d6!.id, reason: "Didn't come", noShow: true, userId: counter.id });
    ok("a no-show: nothing refunded, all of it kept", noShow.ok && noShow.refunded === 0 && noShow.kept === 600 && noShow.refundId === null);
    const made7 = await deposits.createDeposit({ companyId: walkInId, amount: 600, purpose: "Table for 6 again", forAt: new Date(Date.now() - HOUR), byUserId: counter.id });
    await deposits.recordDepositPaidByHand(made7.ok ? made7.deposit.id : "", { method: "CASH" }, counter.id);
    const goodwill = await deposits.cancelDeposit({ depositId: made7.ok ? made7.deposit.id : "", reason: "Regular, let off", noShow: true, keepOverride: 100, userId: counter.id });
    ok("  the business decides to keep only 100: 500 back", goodwill.ok && goodwill.refunded === 500 && goodwill.kept === 100);

    // Cancelled before it's paid: its link closed, and it can't be paid after.
    const made8 = await deposits.createDeposit({ companyId: walkInId, amount: 200, purpose: "Table for 2, Sun", forAt: new Date(Date.now() + 30 * HOUR), byUserId: null });
    const d8 = made8.ok ? made8.deposit : null;
    await deposits.depositPayLink(d8!.id, null);
    const link8 = await db.paymentLink.findFirstOrThrow({ where: { depositId: d8!.id } });
    const cancel8 = await deposits.cancelDeposit({ depositId: d8!.id, reason: "Booking cancelled", userId: counter.id });
    ok("cancelled before it was paid: its link closed at Razorpay, nothing refunded", cancel8.ok && cancel8.refunded === 0 && cancel8.deposit.state === "cancelled" && fake.links.get(link8.providerLinkId)?.status === "cancelled");
    ok("  and no link is made for it again", !(await deposits.depositPayLink(d8!.id, null)).ok);
    // Paid just as it was cancelled: recorded, and cancelled as a paid one under its terms.
    const made9 = await deposits.createDeposit({ companyId: walkInId, amount: 200, purpose: "Table for 2, Mon", forAt: new Date(Date.now() + 30 * HOUR), byUserId: null });
    const d9 = made9.ok ? made9.deposit : null;
    await deposits.depositPayLink(d9!.id, null);
    payAtGateway((await db.paymentLink.findFirstOrThrow({ where: { depositId: d9!.id } })).providerLinkId);
    const cancel9 = await deposits.cancelDeposit({ depositId: d9!.id, reason: "Changed their mind", userId: counter.id });
    ok("paid at the moment it was cancelled: the payment recorded, then refunded under its terms", cancel9.ok && cancel9.refunded === 200 && cancel9.deposit.paymentId !== null && cancel9.deposit.state === "refunded", cancel9);

    section("Reservations (Phase 0 B) through these, for real");
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { RESERVATION_HOOKS } = require("../src/lib/reservations/hooks") as typeof import("../src/lib/reservations/hooks");
    const bookings = require("../src/lib/reservations/deposits") as typeof import("../src/lib/reservations/deposits");
    const { linkGuest } = require("../src/lib/reservations/guests") as typeof import("../src/lib/reservations/guests");
    /* eslint-enable @typescript-eslint/no-require-imports */
    const hooks = [RESERVATION_HOOKS.findOrCreateWalkIn, RESERVATION_HOOKS.createDeposit, RESERVATION_HOOKS.depositPayLink, RESERVATION_HOOKS.confirmDeposit, RESERVATION_HOOKS.cancelDeposit];
    ok("reservations' hooks are filled with these, and a paid deposit tells its reservation", hooks.every((h) => typeof h === "function") && typeof DEPOSIT_PAID.reservation === "function");
    const tableAt = new Date(Date.now() + 72 * HOUR);
    const booking = await db.reservation.create({
      data: { source: "ONLINE", startsAt: tableAt, endsAt: new Date(tableAt.getTime() + 90 * 60_000), partySize: 4, guestName: "Anil Kapoor", guestPhone: "+91 99887 76655", guestConsent: { marketing: false, whatsapp: true, how: "FORM" } },
      select: { id: true },
    });
    const linkedGuest = await linkGuest(booking.id, null);
    const guestWalkIn = await walkIns.findWalkInByPhone("99887 76655");
    ok(
      "a booking's guest becomes a walk-in: by the booking page, WhatsApp yes, offers no, the booking as evidence",
      !!linkedGuest && linkedGuest.companyId === guestWalkIn?.companyId && guestWalkIn.consent.whatsapp.status === "GIVEN" && guestWalkIn.consent.marketing.status === "NOT_GIVEN" && /Reservation R-\d+/.test(guestWalkIn.consent.whatsapp.evidence ?? ""),
      guestWalkIn,
    );
    const askedFor = await bookings.askDeposit(booking.id, 800, null);
    const depositRef = (await db.reservation.findUniqueOrThrow({ where: { id: booking.id }, select: { depositRef: true } })).depositRef;
    const tableDeposit = depositRef ? await deposits.getDeposit(depositRef) : null;
    ok(
      "its deposit asked: a deposit for the booking on the guest's account, its link in the business's Razorpay",
      askedFor?.amount === 800 && !!askedFor.payUrl?.startsWith("https://rzp.io/") && tableDeposit?.source?.type === "reservation" && tableDeposit.source.id === booking.id && tableDeposit.companyId === guestWalkIn?.companyId && /^Table for 4/.test(tableDeposit.purpose),
      { askedFor, tableDeposit },
    );
    const tableLink = await db.paymentLink.findFirstOrThrow({ where: { depositId: depositRef! } });
    payAtGateway(tableLink.providerLinkId);
    await db.paymentLink.update({ where: { id: tableLink.id }, data: { checkedAt: new Date(Date.now() - 60_000) } });
    await notice({ event: "payment_link.paid", payload: { payment_link: { entity: { id: tableLink.providerLinkId } } } });
    ok("paid at Razorpay: the deposit paid, and the booking says so", (await deposits.getDeposit(depositRef!))?.status === "PAID" && !!(await db.reservation.findUniqueOrThrow({ where: { id: booking.id } })).depositPaidAt);
    const refundsBefore = fake.refunds.size;
    const dropped = await bookings.dropDeposit(booking.id, "Guest cancelled", false, counter.id);
    ok("the booking cancelled three days ahead: all 800 back through Razorpay", dropped?.refunded === 800 && dropped.kept === 0 && fake.refunds.size === refundsBefore + 1 && [...fake.refunds.values()].at(-1)?.amount === 80000, dropped);

    const soonAt = new Date(Date.now() + 2 * HOUR);
    const booking2 = await db.reservation.create({
      data: { startsAt: soonAt, endsAt: new Date(soonAt.getTime() + 90 * 60_000), partySize: 2, guestName: "Anil Kapoor", guestPhone: "+91 99887 76655", companyId: guestWalkIn!.companyId, contactId: guestWalkIn!.contactId },
      select: { id: true },
    });
    await bookings.askDeposit(booking2.id, 400, counter.id);
    const deposit2 = (await db.reservation.findUniqueOrThrow({ where: { id: booking2.id }, select: { depositRef: true } })).depositRef!;
    const cashPaid = await deposits.recordDepositPaidByHand(deposit2, { method: "CASH" }, counter.id);
    ok("paid in cash at the desk: the booking says so too", cashPaid.ok && !!(await db.reservation.findUniqueOrThrow({ where: { id: booking2.id } })).depositPaidAt);
    const dropped2 = await bookings.dropDeposit(booking2.id, "Cancelled on the day", false, counter.id);
    const cashBack = await db.customerRefund.findFirst({ where: { paymentId: cashPaid.ok ? cashPaid.deposit.paymentId! : "" }, select: { method: true, gatewayId: true, amount: true } });
    ok(
      "cancelled two hours ahead, paid in cash: 25% kept, the rest recorded as paid back in cash — there's no gateway to send it through",
      dropped2?.refunded === 300 && dropped2.kept === 100 && cashBack?.method === "CASH" && cashBack.gatewayId === null && Number(cashBack.amount) === 300 && fake.refunds.size === refundsBefore + 1,
      { dropped2, cashBack },
    );

    section("3. B2B as before");
    const b2bInvoice = await invoice(business.id, 11800);
    const b2bLink = await payLinks.payLinkFor(b2bInvoice.id, boss.id);
    const b2bRow = await db.paymentLink.findFirstOrThrow({ where: { documentId: b2bInvoice.id } });
    ok("an invoice's pay-now link: for its balance, its document, no deposit", b2bLink.ok && b2bLink.link.amount === 11800 && b2bRow.documentId === b2bInvoice.id && (await db.paymentLink.findUniqueOrThrow({ where: { id: b2bRow.id }, select: { depositId: true } })).depositId === null);
    payAtGateway(b2bRow.providerLinkId);
    await db.paymentLink.update({ where: { id: b2bRow.id }, data: { checkedAt: new Date(Date.now() - 60_000) } });
    await notice({ event: "payment_link.paid", payload: { payment_link: { entity: { id: b2bRow.providerLinkId } } } });
    await syncInvoiceStatus(b2bInvoice.id);
    const b2bPaid = await db.tradeDocument.findUniqueOrThrow({ where: { id: b2bInvoice.id }, select: { status: true, payments: { select: { amount: true } } } });
    ok("  paid, and recorded against the invoice as it always was", b2bPaid.status === "PAID" && b2bPaid.payments.length === 1 && Number(b2bPaid.payments[0]!.amount) === 11800, b2bPaid);
    ok("  no deposit made for it, no walk-in made of the business", (await db.customerDeposit.count({ where: { companyId: business.id } })) === 0 && (await db.walkInCustomer.count({ where: { companyId: business.id } })) === 0);
    const gatewayId = (await db.paymentGateway.findFirstOrThrow()).id;
    const orphan = await db.$executeRawUnsafe(`INSERT INTO "payment_links" ("id", "gatewayId", "companyId", "providerLinkId", "url", "amount") VALUES ('zz-orphan', '${gatewayId}', '${business.id}', 'plink_orphan', 'https://rzp.io/x', 1)`).then(
      () => "inserted",
      (err: unknown) => String(err),
    );
    ok("a link with neither a document nor a deposit can't be stored", /payment_links_document_or_deposit/.test(orphan), orphan);
  } finally {
    await close?.().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`).catch(() => {});
    await admin.$disconnect();
  }
}

main()
  .catch((err) => {
    console.error(err);
    failures += 1;
  })
  .finally(() => {
    console.log(`\n${passes} passed, ${failures} failed`);
    process.exit(failures ? 1 : 0);
  });
