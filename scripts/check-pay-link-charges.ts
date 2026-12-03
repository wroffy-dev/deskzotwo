/**
 * check:pay-link-charges — pay-now links on proforma invoices, and gateway charges passed to the customer (owner,
 * 30 Nov 2026: "payment link generate on proforma invoice also.. also there should be option to add payment gateway
 * charges like 2% - 3% etc"; src/lib/collect/charges.ts, src/lib/collect/links.ts):
 *
 *   · the charge's arithmetic: that % of what is owed, 18% GST on it, rupees only;
 *   · no % set: a link is for exactly what is owed, as before;
 *   · an invoice's link at 2%: asks for the balance plus the charge and GST; paid, the invoice is settled, the charge
 *     sits on account, and a DRAFT debit note for it is raised against the invoice — 18%, the invoice's HSN; once
 *     issued, the money already received is applied to it and nothing is left on account;
 *   · the sweep leaves a charged link open (it asks more than the balance, by the charge);
 *   · a proforma's link: for what is still to receive on it plus the charge; paid, all of it is the proforma's advance;
 *     the tax invoice raised from it takes the advance, its charge is drafted as a debit note against that invoice, and
 *     issued, the note takes the rest;
 *   · issueTradeDocument calls both hooks.
 *
 * A fake Razorpay, a gateway connected only if none is, and its own customers and documents (ZZPROBE_PLC…), all removed
 * in a finally, with the charge % put back. Run against the full local database.
 *
 *   npm run check:pay-link-charges
 */
import "dotenv/config";
import Module from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { db } from "../src/lib/db";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const near = (a: number, b: number) => Math.abs(a - b) < 0.005;

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

// ── A fake Razorpay (as scripts/check-collect.ts): amounts in paise ──
type FakeLink = { id: string; amount: number; paid: number; status: string; paymentId: string };
const fake = new Map<string, FakeLink>();
let linkSeq = 0;
const realFetch = globalThis.fetch;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes("razorpay.com")) return realFetch(input, init);
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
  if (url.endsWith("/payment_links") && init?.method === "POST") {
    const id = `plink_zzplc${++linkSeq}_${Date.now()}`;
    fake.set(id, { id, amount: Number(body!.amount), paid: 0, status: "created", paymentId: `pay_zzplc${linkSeq}_${Date.now()}` });
    return json(200, { id, short_url: `https://rzp.io/i/zzplc${linkSeq}`, status: "created", amount: body!.amount, amount_paid: 0 });
  }
  const cancel = /\/payment_links\/([^/]+)\/cancel$/.exec(url);
  if (cancel) {
    const l = fake.get(decodeURIComponent(cancel[1]!));
    if (!l || l.status === "paid") return json(400, { error: { description: "cannot cancel" } });
    l.status = "cancelled";
    return json(200, { id: l.id, status: "cancelled" });
  }
  const get = /\/payment_links\/([^/?]+)$/.exec(url);
  if (get) {
    const l = fake.get(decodeURIComponent(get[1]!));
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
  return json(404, { error: { description: `the fake has no ${url}` } });
}) as typeof fetch;
const payAtGateway = (providerLinkId: string) => {
  const l = fake.get(providerLinkId)!;
  l.paid = l.amount;
  l.status = "paid";
};

const TAG = "ZZPROBE_PLC";

async function main() {
  const charges = await import("../src/lib/collect/charges");
  const links = await import("../src/lib/collect/links");
  const { applyProformaAdvances } = await import("../src/lib/receivables/proforma-advance");
  const { encryptSecret } = await import("../src/lib/crypto");

  // ── The arithmetic ──
  const c = charges.chargeOn(10000, 2, "INR");
  ok("2% on ₹10,000: a ₹200 charge and ₹36 GST", !!c && c.charge === 200 && c.tax === 36 && c.taxRatePercent === 18 && charges.chargeTotal(c) === 236, c);
  ok("  none at 0%, none on nothing, none in dollars", charges.chargeOn(10000, 0, "INR") === null && charges.chargeOn(0, 2, "INR") === null && charges.chargeOn(10000, 2, "USD") === null);
  ok("  2.5% on ₹1,234.56, to the paisa", charges.chargeOn(1234.56, 2.5, "INR")?.charge === 30.86 && charges.chargeOn(1234.56, 2.5, "INR")?.tax === 5.55);

  // ── issueTradeDocument's hooks ──
  const source = readFileSync(path.join(process.cwd(), "src/actions/trade-document.ts"), "utf8");
  ok("issuing a debit note applies its charge's payment; issuing an invoice drafts its proforma's charges", source.includes("applyChargePayment(id, user.id)") && source.includes("draftProformaCharges(id)"));

  const before = await db.collectionSettings.findUnique({ where: { id: "default" }, select: { gatewayChargePercent: true } });
  const madeGateway = (await db.paymentGateway.count()) === 0;
  const cleanup = { companies: [] as string[], docs: [] as string[], payments: [] as string[], links: [] as string[], users: [] as string[] };
  try {
    if (madeGateway) {
      await db.paymentGateway.create({ data: { provider: "RAZORPAY", mode: "TEST", keyId: "rzp_test_zzplc", secretEnc: await encryptSecret("zzsecret"), isDefault: true, active: true } as never });
    }
    const boss = await db.user.create({ data: { name: `${TAG} Boss`, email: `boss.${Date.now()}@zzprobe-plc.invalid`, role: "SALES", passwordHash: "!" } as never, select: { id: true } });
    cleanup.users.push(boss.id);
    const company = await db.company.create({
      data: { name: `${TAG} Customer Pvt Ltd`, normalizedName: `${TAG} customer pvt ltd`.toLowerCase(), relationshipType: "CLIENT", stage: "CUSTOMER", createdById: boss.id, ownerUserId: boss.id } as never,
      select: { id: true },
    });
    cleanup.companies.push(company.id);
    await db.contact.create({ data: { companyId: company.id, name: `${TAG} Accounts`, email: "accounts@zzprobe-plc.invalid", phone: "9810000099", receivesDocuments: true, isPrimary: true } as never });
    const site = await db.companyLocation.create({
      data: { companyId: company.id, label: "Head office", address: "1 Probe Road", city: "Gurugram", state: "Haryana", country: "India", pincode: "122001", gstNumber: "06AAACZ1234Z1Z5", gstTreatment: "REGISTERED_REGULAR", isPrimary: true, isBilling: true } as never,
      select: { id: true },
    });
    let seq = 0;
    const doc = async (docType: "INVOICE" | "PROFORMA", total: number, extra: Record<string, unknown> = {}) => {
      seq += 1;
      const taxable = Math.round((total / 1.18) * 100) / 100;
      const d = await db.tradeDocument.create({
        data: {
          docNumber: `${TAG}-${docType}-${seq}-${Date.now()}`,
          docType,
          direction: "SALES",
          status: "ISSUED",
          companyId: company.id,
          locationId: site.id,
          createdById: boss.id,
          salespersonId: boss.id,
          issueDate: new Date(),
          dueDate: new Date(Date.now() + 15 * 86_400_000),
          currency: "INR",
          exchangeRate: 1,
          subtotal: taxable,
          taxableValue: taxable,
          total,
          lines: { create: [{ sortOrder: 0, name: "Microsoft 365 Business Standard", hsnCode: "997331", quantity: 1, unitPrice: taxable, taxableValue: taxable, taxRatePercent: 18, lineTotal: total }] },
          ...extra,
        } as never,
        select: { id: true, docNumber: true },
      });
      cleanup.docs.push(d.id);
      return d;
    };
    const linkRow = (documentId: string) => db.paymentLink.findFirst({ where: { documentId }, orderBy: { createdAt: "desc" }, select: { id: true, providerLinkId: true, amount: true, status: true, paymentId: true } });

    // ── No charge set ──
    await charges.saveGatewayChargePercent(0, boss.id);
    const plain = await doc("INVOICE", 11800);
    const plainLink = await links.payLinkFor(plain.id, boss.id);
    ok("No % set: the link is for exactly the balance, with no charge", plainLink.ok && plainLink.link.amount === 11800 && plainLink.link.charge === 0, plainLink);
    const plainRow = await linkRow(plain.id);
    if (plainRow) cleanup.links.push(plainRow.id);

    // ── An invoice at 2% ──
    const saved = await charges.saveGatewayChargePercent(2, boss.id);
    ok("2% saved", saved.ok && (await charges.gatewayChargePercent()) === 2, saved);
    ok("  more than 10% refused", !(await charges.saveGatewayChargePercent(20, boss.id)).ok);

    const inv = await doc("INVOICE", 11800);
    const invLink = await links.payLinkFor(inv.id, boss.id);
    // 2% of 11,800 = 236; GST 42.48 — and the whole-rupee round-off the debit note will carry, where the branch rounds.
    const invCharge = invLink.ok ? invLink.link.charge : 0;
    ok("Invoice link: ₹11,800 + ₹236 charge + ₹42.48 GST (₹278, or ₹278.48 unrounded)", invLink.ok && (near(invCharge, 278) || near(invCharge, 278.48)) && near(invLink.link.amount, 11800 + invCharge), invLink);
    const invRow = await linkRow(inv.id);
    if (invRow) cleanup.links.push(invRow.id);
    const again = await links.payLinkFor(inv.id, boss.id);
    ok("  asked again: the same link, not a new one", again.ok && invLink.ok && again.link.url === invLink.link.url);
    const swept = await links.sweepPayLinks(new Date(Date.now() + 3600_000));
    ok("  the sweep leaves it open — it asks more than the balance only by the charge", (await linkRow(inv.id))?.status === "ACTIVE", swept);

    payAtGateway(invRow!.providerLinkId);
    ok("Paid at the gateway: recorded", (await links.confirmLink(invRow!.id)) === "paid");
    const paidRow = await linkRow(inv.id);
    if (paidRow?.paymentId) cleanup.payments.push(paidRow.paymentId);
    const payment = paidRow?.paymentId ? await db.payment.findUnique({ where: { id: paidRow.paymentId }, select: { amount: true, allocations: { select: { amount: true, documentId: true } } } }) : null;
    ok("  one payment of the whole link, ₹11,800 of it applied to the invoice", !!payment && near(Number(payment.amount), 11800 + invCharge) && payment.allocations.length === 1 && near(Number(payment.allocations[0]!.amount), 11800), payment);
    const charge = (await charges.chargesFor([invRow!.id])).get(invRow!.id);
    const note = charge?.debitNoteId
      ? await db.tradeDocument.findUnique({ where: { id: charge.debitNoteId }, select: { id: true, docType: true, status: true, againstDocumentId: true, total: true, lines: { select: { name: true, hsnCode: true, taxRatePercent: true, taxableValue: true } } } })
      : null;
    if (note) cleanup.docs.push(note.id);
    ok("  a DRAFT debit note against the invoice: ₹236 + 18%, the invoice's HSN, for exactly what the link added", !!note && note.docType === "DEBIT_NOTE" && note.status === "DRAFT" && note.againstDocumentId === inv.id && near(Number(note.total), invCharge) && note.lines[0]?.name === charges.CHARGE_LINE && note.lines[0]?.hsnCode === "997331" && Number(note.lines[0]?.taxRatePercent) === 18 && near(Number(note.lines[0]?.taxableValue), 236), note);

    // Issued — as issueTradeDocument does it, then its hook.
    if (note) {
      await db.tradeDocument.update({ where: { id: note.id }, data: { status: "ISSUED", issuedAt: new Date() } });
      const applied = await charges.applyChargePayment(note.id, boss.id);
      ok("Debit note issued: the charge on account is applied to it", near(applied.applied, invCharge), applied);
      const after = await db.payment.findUnique({ where: { id: paidRow!.paymentId! }, select: { amount: true, allocations: { select: { amount: true } } } });
      ok("  nothing left on account", !!after && near(Number(after.amount) - after.allocations.reduce((t, a) => t + Number(a.amount), 0), 0), after);
      ok("  applied once only", (await charges.applyChargePayment(note.id, boss.id)).applied === 0);
    }

    // ── A proforma at 2% ──
    const pi = await doc("PROFORMA", 10000);
    const piLink = await links.payLinkFor(pi.id, boss.id);
    ok("Proforma link: ₹10,000 + ₹200 + ₹36 = ₹10,236", piLink.ok && near(piLink.link.amount, 10236) && near(piLink.link.charge, 236), piLink);
    const piRow = await linkRow(pi.id);
    if (piRow) cleanup.links.push(piRow.id);
    payAtGateway(piRow!.providerLinkId);
    ok("  paid: recorded", (await links.confirmLink(piRow!.id)) === "paid");
    const piPaid = await linkRow(pi.id);
    if (piPaid?.paymentId) cleanup.payments.push(piPaid.paymentId);
    const advance = piPaid?.paymentId ? await db.proformaAdvance.findUnique({ where: { paymentId: piPaid.paymentId } }) : null;
    const advPayment = piPaid?.paymentId ? await db.payment.findUnique({ where: { id: piPaid.paymentId }, select: { amount: true, allocations: { select: { id: true } } } }) : null;
    ok("  all ₹10,236 the proforma's advance, unapplied", advance?.proformaId === pi.id && near(Number(advPayment?.amount ?? 0), 10236) && advPayment?.allocations.length === 0, { advance, advPayment });
    const noMore = await links.payLinkFor(pi.id, boss.id);
    ok("  no second link: the whole proforma has been received", !noMore.ok, noMore);
    ok("  and no debit note yet — there is no tax invoice", !(await charges.chargesFor([piRow!.id])).get(piRow!.id)?.debitNoteId);

    const fromPi = await doc("INVOICE", 10000, { sourceDocumentId: pi.id });
    const took = await applyProformaAdvances(fromPi.id, boss.id);
    ok("The tax invoice from the proforma takes ₹10,000 of the advance", near(took.applied, 10000), took);
    const drafted = await charges.draftProformaCharges(fromPi.id);
    const piCharge = (await charges.chargesFor([piRow!.id])).get(piRow!.id);
    const piNote = piCharge?.debitNoteId ? await db.tradeDocument.findUnique({ where: { id: piCharge.debitNoteId }, select: { id: true, status: true, againstDocumentId: true, total: true } }) : null;
    if (piNote) cleanup.docs.push(piNote.id);
    ok("  its charge drafted as a debit note against that invoice, ₹236", drafted === 1 && !!piNote && piNote.status === "DRAFT" && piNote.againstDocumentId === fromPi.id && near(Number(piNote.total), 236), { drafted, piNote });
    ok("  drafted once only", (await charges.draftProformaCharges(fromPi.id)) === 0);
    if (piNote) {
      await db.tradeDocument.update({ where: { id: piNote.id }, data: { status: "ISSUED", issuedAt: new Date() } });
      const applied = await charges.applyChargePayment(piNote.id, boss.id);
      ok("  issued, it takes the ₹236 left of the advance", near(applied.applied, 236), applied);
    }
  } finally {
    const linkIds = cleanup.links;
    const paymentIds = [...new Set(cleanup.payments)];
    const entries = (await db.journalEntry.findMany({ where: { paymentId: { in: paymentIds } }, select: { id: true } })).map((e) => e.id);
    await db.journalEntry.deleteMany({ where: { reversesId: { in: entries } } });
    await db.journalEntry.deleteMany({ where: { id: { in: entries } } });
    await db.paymentAllocation.deleteMany({ where: { paymentId: { in: paymentIds } } });
    await db.proformaAdvance.deleteMany({ where: { paymentId: { in: paymentIds } } });
    await db.paymentLinkCharge.deleteMany({ where: { linkId: { in: linkIds } } });
    await db.paymentLink.deleteMany({ where: { id: { in: linkIds } } });
    await db.payment.deleteMany({ where: { id: { in: paymentIds } } });
    const docs = [...new Set(cleanup.docs)];
    const docEntries = (await db.journalEntry.findMany({ where: { documentId: { in: docs } }, select: { id: true } }).catch(() => [])).map((e) => e.id);
    await db.journalEntry.deleteMany({ where: { id: { in: docEntries } } }).catch(() => undefined);
    await db.tradeDocument.deleteMany({ where: { id: { in: docs.filter((d) => d) }, docType: { in: ["DEBIT_NOTE"] } } });
    await db.tradeDocument.deleteMany({ where: { id: { in: docs }, docType: "INVOICE" } });
    await db.tradeDocument.deleteMany({ where: { id: { in: docs } } });
    await db.company.deleteMany({ where: { id: { in: cleanup.companies } } });
    await db.user.deleteMany({ where: { id: { in: cleanup.users } } }).catch(() => undefined);
    if (madeGateway) await db.paymentGateway.deleteMany({ where: { keyId: "rzp_test_zzplc" } });
    await db.collectionSettings.update({ where: { id: "default" }, data: { gatewayChargePercent: before?.gatewayChargePercent ?? null }, select: { id: true } }).catch(() => undefined);
    if (!before) await db.collectionSettings.delete({ where: { id: "default" } }).catch(() => undefined);
  }

  console.log(`\n${passes} passed, ${failures} failed`);
  await db.$disconnect();
  process.exit(failures ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await db.$disconnect();
  process.exit(1);
});
