/**
 * check:customer-refunds — refunds to customers (owner, 29 Nov 2026 — src/lib/receivables/refunds.ts, src/actions/refund.ts).
 *
 *   1. By hand, through the real actions: only what's left on a payment (not what's set against something) can be
 *      refunded; recorded, posted Dr AR the customer / Cr the payment's bank, and taken off what's left everywhere — the
 *      payment, the ageing's loader (as of a day), the receipts check, the statement's lines; refused before the payment's
 *      day, ahead of today, from a cheque not cleared, or past what's left.
 *   2. Through Razorpay, against a fake: asked in paise at normal speed with our id in its notes, pending until Razorpay
 *      says processed; refused by Razorpay — failed, the entry reversed, the money back on the payment, the asker told;
 *      no answer — left pending and found again by our id; a refund.failed notice — asked, failed and reversed; asked
 *      and never reaching Razorpay — failed after an hour.
 *   3. A payment with a refund can't be deleted.
 *
 * Its own customer (ZZRF …), payments and — where none is connected — a Razorpay gateway, as the super admin; removed in
 * a finally with their entries.
 *
 *   npm run check:customer-refunds
 */
import "dotenv/config";
import Module from "node:module";
import { db } from "../src/lib/db";
import { legacyTenant } from "../src/lib/tenancy/registry";
import { runAsTenant } from "../src/lib/tenancy/resolve";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const near = (a: number, b: number) => Math.abs(a - b) < 0.005;

const internals = Module as unknown as { _load(req: string, parent: unknown, isMain: boolean): unknown };
const originalLoad = internals._load;
let actorId = "";
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath: () => {}, revalidateTag: () => {} };
  if (request.endsWith("lib/session") || request === "@/lib/session") {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    const user = async () => ({ id: actorId, name: "Probe", role: "ADMIN" });
    return { ...real, requireUser: user, currentUser: user, viewAsContext: async () => null, refuseWhileViewingAs: async () => null };
  }
  if (request === "@/lib/modules-access" || request.endsWith("lib/modules-access")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    const user = async () => ({ id: actorId, name: "Probe", role: "ADMIN" });
    return { ...real, requireModuleUser: user, requireModuleAccess: user, moduleAvailableForTenant: async () => true };
  }
  if (request === "@/actions/module" || request.endsWith("actions/module")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return { ...real, isModuleEnabled: async () => true };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

// ─── A fake Razorpay ─────────────────────────────────────────────────────────────────────────────
type Call = { method: string; url: string; body: Record<string, unknown> | null };
const calls: Call[] = [];
let answer: (call: Call) => Response | Promise<Response> = () => new Response("{}", { status: 404 });
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith("https://api.razorpay.com/")) return realFetch(input, init);
  const call: Call = { method: init?.method ?? "GET", url, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null };
  calls.push(call);
  return answer(call);
}) as typeof fetch;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const TAG = "ZZRF";

async function main() {
  const admin = await db.user.findFirst({ where: { isSuperAdmin: true }, select: { id: true } });
  if (!admin) throw new Error("no super admin to act as");
  actorId = admin.id;
  const home = await legacyTenant();
  if (!home) throw new Error("no workspace to act as");

  const companyId = `zzrf_${Date.now()}`;
  const paymentIds: string[] = [];
  let gatewayMade: string | null = null;
  let gatewayWas: { id: string; active: boolean } | null = null;
  await runAsTenant(home, async () => {
    try {
      await db.$executeRaw`INSERT INTO "companies" ("id", "name", "normalizedName", "relationshipType", "createdById", "ownerUserId", "updatedAt") VALUES (${companyId}, ${`${TAG} Customer`}, ${`${TAG.toLowerCase()} customer`}, 'CLIENT'::"CompanyRelationshipType", ${admin.id}, ${admin.id}, now())`;
      const { ensureChartOfAccounts, postPaymentToLedger } = await import("../src/lib/ledger/journal");
      await ensureChartOfAccounts();
      const bank = await db.bankAccount.findFirst({ where: { isDefault: true, active: true }, select: { id: true, ledgerAccountId: true } });
      const payment = async (amount: number, extra: Record<string, unknown> = {}) => {
        const p = await db.payment.create({
          data: { companyId, direction: "RECEIVED", amount, paidOn: day("2026-11-20"), method: "BANK_TRANSFER", reference: `${TAG}-${paymentIds.length + 1}`, bankAccountId: bank?.id ?? null, recordedByUserId: admin.id, ...extra } as never,
          select: { id: true },
        });
        paymentIds.push(p.id);
        await db.$transaction((tx) => postPaymentToLedger(tx, p.id, admin.id));
        return p.id;
      };
      const a = await import("../src/actions/refund");
      const r = await import("../src/lib/receivables/refunds");
      const { subledgerAt } = await import("../src/lib/close/tieout");
      const { receiptsCheck } = await import("../src/lib/receivables/zoho-compare");
      const { refundLinesFor } = await import("../src/lib/receivables/refunded");
      const entryOf = async (refundId: string) => {
        const row = await db.customerRefund.findUniqueOrThrow({ where: { id: refundId }, select: { journalEntryId: true } });
        return row.journalEntryId ? db.journalEntry.findUnique({ where: { id: row.journalEntryId }, select: { id: true, source: true, date: true, reversedBy: { select: { id: true, date: true } }, lines: { select: { accountId: true, debit: true, credit: true, companyId: true } } } }) : null;
      };
      const ar = await db.ledgerAccount.findFirstOrThrow({ where: { systemKey: "AR" }, select: { id: true } });

      section("1. By hand");
      const p1 = await payment(1000);
      // 400 of it set against something (an allocation to nothing in particular is enough for what's left).
      await db.paymentAllocation.create({ data: { paymentId: p1, amount: 400, allocatedByUserId: admin.id } });
      const before = await receiptsCheck();
      const setup = await a.refundSetup(p1);
      ok("the dialog: 600 left of 1,000, no Razorpay, no refunds yet", setup.ok && setup.data.left === 600 && !setup.data.razorpay && setup.data.refunds.length === 0, setup);
      const tooMuch = await a.refundPayment({ paymentId: p1, amount: 700, refundedOn: "2026-11-25", method: "BANK_TRANSFER", reason: "Paid twice", throughRazorpay: false });
      ok("past what's left: refused, saying how much is left", !tooMuch.ok && tooMuch.error.includes("600"), tooMuch);
      const early = await a.refundPayment({ paymentId: p1, amount: 100, refundedOn: "2026-11-01", method: "BANK_TRANSFER", reason: "Paid twice", throughRazorpay: false });
      ok("dated before the payment: refused", !early.ok && early.error.includes("before the payment"), early);
      const ahead = await a.refundPayment({ paymentId: p1, amount: 100, refundedOn: "2099-01-01", method: "BANK_TRANSFER", reason: "Paid twice", throughRazorpay: false });
      ok("dated ahead of today: refused", !ahead.ok && ahead.error.includes("ahead of today"), ahead);
      const noWhy = await a.refundPayment({ paymentId: p1, amount: 100, refundedOn: "2026-11-25", method: "BANK_TRANSFER", reason: "", throughRazorpay: false });
      ok("no reason: refused", !noWhy.ok);
      const noGateway = await a.refundPayment({ paymentId: p1, amount: 100, refundedOn: "2026-11-25", method: "BANK_TRANSFER", reason: "Paid twice", throughRazorpay: true });
      ok("through Razorpay, for a payment that didn't come by a link: refused", !noGateway.ok && noGateway.error.includes("Razorpay"), noGateway);
      const made = await a.refundPayment({ paymentId: p1, amount: 250, refundedOn: "2026-11-25", method: "UPI", reference: "UTR123", reason: "Paid twice", throughRazorpay: false });
      ok("250 refunded by hand: done", made.ok && made.data.status === "DONE", made);
      const id1 = made.ok ? made.data.id : "";
      const left1 = await r.leftOnPayment(db, p1);
      ok("  350 left on the payment", left1?.left === 350 && left1.refunded === 250, left1);
      const e1 = await entryOf(id1);
      const arLine = e1?.lines.find((l) => l.accountId === ar.id);
      const bankLine = e1?.lines.find((l) => l.accountId !== ar.id);
      ok("  posted Dr AR the customer 250 / Cr the payment's bank 250, dated the 25th, source REFUND", e1?.source === "REFUND" && near(Number(arLine?.debit), 250) && arLine?.companyId === companyId && near(Number(bankLine?.credit), 250) && (!bank || bankLine?.accountId === bank.ledgerAccountId) && e1.date.toISOString().startsWith("2026-11-25"), e1);
      const after = await receiptsCheck();
      ok("  the receipts check: on account down by 250, received unchanged", near(before.onAccount - after.onAccount, 250) && near(after.received, before.received), { before: before.onAccount, after: after.onAccount });
      const atMonthEnd = (await subledgerAt("AR", day("2026-12-01"), { payments: { companyId } })).payments.find((p) => p.id === p1);
      const beforeIt = (await subledgerAt("AR", day("2026-11-24"), { payments: { companyId } })).payments.find((p) => p.id === p1);
      ok("  the ageing's loader: counted from its day, not before", atMonthEnd?.applied === 250 && beforeIt?.applied === 0, { atMonthEnd, beforeIt });
      const lines = await refundLinesFor([p1]);
      ok("  a line for the statement", lines.length === 1 && lines[0]!.amount === 250);
      const again = await a.refundPayment({ paymentId: p1, amount: 351, refundedOn: "2026-11-25", method: "UPI", reason: "Paid twice", throughRazorpay: false });
      ok("  a second refund past the 350 left: refused", !again.ok && again.error.includes("350"), again);
      const cheque = await payment(500, { method: "CHEQUE" });
      const chequeRefund = await a.refundPayment({ paymentId: cheque, amount: 100, refundedOn: "2026-11-25", method: "BANK_TRANSFER", reason: "Paid twice", throughRazorpay: false });
      ok("a cheque not cleared: refused", !chequeRefund.ok && chequeRefund.error.includes("cleared"), chequeRefund);

      section("2. Through Razorpay");
      const { encryptSecret } = await import("../src/lib/crypto");
      const existing = await db.paymentGateway.findUnique({ where: { provider: "RAZORPAY" }, select: { id: true, active: true } });
      let gatewayId: string;
      if (existing) {
        gatewayWas = existing;
        gatewayId = existing.id;
        if (!existing.active) await db.paymentGateway.update({ where: { id: gatewayId }, data: { active: true } });
      } else {
        gatewayId = (await db.paymentGateway.create({ data: { provider: "RAZORPAY", mode: "TEST", keyId: "rzp_test_zz", secretEnc: await encryptSecret("zz-secret"), bankAccountId: bank?.id ?? null }, select: { id: true } })).id;
        gatewayMade = gatewayId;
      }
      const invoice = await db.tradeDocument.create({
        data: { docType: "INVOICE", direction: "SALES", status: "PAID", companyId, docNumber: `${TAG}-${Date.now()}`, taxableValue: 1000, total: 1000, createdById: admin.id, issueDate: day("2026-11-20"), dueDate: day("2026-11-20") } as never,
        select: { id: true },
      });
      const linked = async (amount: number, n: number) => {
        const id = await payment(amount, { method: "UPI" });
        await db.paymentLink.create({ data: { gatewayId, documentId: invoice.id, companyId, providerLinkId: `plink_${TAG}_${Date.now()}_${n}`, url: "https://rzp.io/zz", amount, status: "PAID", paymentId: id, providerPaymentId: `pay_${TAG}_${n}` } });
        return id;
      };
      try {
        const p2 = await linked(800, 2);
        const s2 = await a.refundSetup(p2);
        ok("the dialog: Razorpay offered", s2.ok && s2.data.razorpay && s2.data.left === 800, s2);
        answer = (c) => json({ id: "rfnd_ZZ1", entity: "refund", status: "pending", amount: (c.body?.amount as number) ?? 0, currency: "INR", notes: c.body?.notes });
        const viaR = await a.refundPayment({ paymentId: p2, amount: 300, refundedOn: "", method: "", reason: "Order cancelled", throughRazorpay: true });
        const asked = calls.at(-1);
        ok("asked of Razorpay: POST /payments/pay_…_2/refund", asked?.method === "POST" && asked.url.endsWith(`/payments/pay_${TAG}_2/refund`), asked);
        ok("  in paise, at normal speed, with our id in its notes", asked?.body?.amount === 30000 && asked.body.speed === "normal" && (asked.body.notes as Record<string, string>)?.deskzo_refund === (viaR.ok ? viaR.data.id : "x"), asked?.body);
        ok("  pending until Razorpay says processed, with Razorpay's id kept", viaR.ok && viaR.data.status === "PENDING" && (await db.customerRefund.findUnique({ where: { id: viaR.ok ? viaR.data.id : "" }, select: { providerRefundId: true } }))?.providerRefundId === "rfnd_ZZ1", viaR);
        ok("  counted against the payment while pending: 500 left", (await r.leftOnPayment(db, p2))?.left === 500);
        answer = () => json({ id: "rfnd_ZZ1", status: "processed", amount: 30000, currency: "INR" });
        await db.customerRefund.update({ where: { id: viaR.ok ? viaR.data.id : "" }, data: { checkedAt: new Date(Date.now() - 60 * 60_000) } });
        const swept = await r.sweepRefunds();
        ok("the sweep asks again: processed", swept.processed >= 1 && (await db.customerRefund.findUnique({ where: { id: viaR.ok ? viaR.data.id : "" }, select: { status: true } }))?.status === "PROCESSED", swept);

        answer = () => json({ error: { code: "BAD_REQUEST_ERROR", description: "Your account does not have enough balance to carry out the refund operation." } }, 400);
        const refused = await a.refundPayment({ paymentId: p2, amount: 200, refundedOn: "", method: "", reason: "Order cancelled", throughRazorpay: true });
        ok("Razorpay says no: refused with its words, nothing refunded", !refused.ok && refused.error.includes("enough balance") && refused.error.includes("Nothing was refunded"), refused);
        const failedRow = await db.customerRefund.findFirst({ where: { paymentId: p2, status: "FAILED" }, select: { id: true, failureReason: true } });
        const failedEntry = failedRow ? await entryOf(failedRow.id) : null;
        ok("  recorded as failed, its entry reversed", !!failedRow && !!failedEntry?.reversedBy, { failedRow, failedEntry });
        ok("  the money back on the payment: still 500", (await r.leftOnPayment(db, p2))?.left === 500);
        const told = await db.notification.findFirst({ where: { userId: admin.id, title: { contains: `${TAG} Customer` } }, orderBy: { createdAt: "desc" }, select: { title: true } });
        ok("  the asker told", told?.title.includes("failed") === true, told);

        answer = () => {
          throw new TypeError("fetch failed");
        };
        const lost = await a.refundPayment({ paymentId: p2, amount: 100, refundedOn: "", method: "", reason: "Order cancelled", throughRazorpay: true });
        ok("no answer: left pending, said so", lost.ok && lost.data.status === "PENDING" && !!lost.data.note?.includes("didn't answer"), lost);
        const lostId = lost.ok ? lost.data.id : "";
        answer = (c) => (c.url.includes("/refunds?") ? json({ items: [{ id: "rfnd_ZZ3", status: "processed", amount: 10000, currency: "INR", notes: { deskzo_refund: lostId } }] }) : json({}, 404));
        ok("  found again by our id: processed, Razorpay's id kept", (await r.checkRefund(lostId)) === "PROCESSED" && (await db.customerRefund.findUnique({ where: { id: lostId }, select: { providerRefundId: true } }))?.providerRefundId === "rfnd_ZZ3");

        answer = () => json({ id: "rfnd_ZZ4", status: "pending", amount: 5000, currency: "INR" });
        const toFail = await a.refundPayment({ paymentId: p2, amount: 50, refundedOn: "", method: "", reason: "Order cancelled", throughRazorpay: true });
        const toFailId = toFail.ok ? toFail.data.id : "";
        answer = () => json({ id: "rfnd_ZZ4", status: "failed", amount: 5000, currency: "INR" });
        const noticed = await r.refundNoticed("rfnd_ZZ4");
        const e4 = await entryOf(toFailId);
        ok("a refund.failed notice: asked, failed, its entry reversed", noticed === "FAILED" && !!e4?.reversedBy, { noticed, e4 });
        ok("  a notice for a refund we don't know: nothing", (await r.refundNoticed("rfnd_unknown")) === null);
        const { POST } = await import("../src/app/api/collect/[provider]/route");
        answer = () => json({ id: "rfnd_ZZ5", status: "pending", amount: 1000, currency: "INR" });
        const viaNotice = await a.refundPayment({ paymentId: p2, amount: 10, refundedOn: "", method: "", reason: "Order cancelled", throughRazorpay: true });
        answer = () => json({ id: "rfnd_ZZ5", status: "processed", amount: 1000, currency: "INR" });
        const res = await POST(new Request("http://localhost/api/collect/razorpay", { method: "POST", body: JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { id: "rfnd_ZZ5" } } } }) }), { params: Promise.resolve({ provider: "razorpay" }) });
        ok("  the webhook route takes refund.processed: processed", res.status === 200 && (await db.customerRefund.findUnique({ where: { id: viaNotice.ok ? viaNotice.data.id : "" }, select: { status: true } }))?.status === "PROCESSED");

        answer = () => {
          throw new TypeError("fetch failed");
        };
        const never = await a.refundPayment({ paymentId: p2, amount: 20, refundedOn: "", method: "", reason: "Order cancelled", throughRazorpay: true });
        const neverId = never.ok ? never.data.id : "";
        await db.customerRefund.update({ where: { id: neverId }, data: { createdAt: new Date(Date.now() - 2 * 60 * 60_000) } });
        answer = (c) => (c.url.includes("/refunds?") ? json({ items: [] }) : json({}, 404));
        ok("asked, and Razorpay has no record an hour on: failed", (await r.checkRefund(neverId)) === "FAILED");
        const counted = await r.leftOnPayment(db, p2);
        ok("  what's left counts only the refunds that went through: 800 − 300 − 100 − 10 = 390", counted?.left === 390, counted);

        section("3. Deleting");
        const del = await (await import("../src/actions/payment")).deletePayment(p2);
        ok("a payment with a refund can't be deleted", !del.ok && del.error.includes("refund"), del);
      } finally {
        await db.paymentLink.deleteMany({ where: { companyId } });
        await db.tradeDocument.deleteMany({ where: { id: invoice.id } });
      }
    } finally {
      const refunds = await db.customerRefund.findMany({ where: { companyId }, select: { journalEntryId: true } });
      const originals = refunds.map((x) => x.journalEntryId).filter((v): v is string => !!v);
      const paymentEntries = (await db.journalEntry.findMany({ where: { paymentId: { in: paymentIds } }, select: { id: true } })).map((e) => e.id);
      await db.journalEntry.deleteMany({ where: { reversesId: { in: [...originals, ...paymentEntries] } } });
      await db.journalEntry.deleteMany({ where: { id: { in: [...originals, ...paymentEntries] } } });
      await db.customerRefund.deleteMany({ where: { companyId } });
      await db.notification.deleteMany({ where: { userId: admin.id, title: { contains: `${TAG} Customer` } } });
      await db.paymentAllocation.deleteMany({ where: { paymentId: { in: paymentIds } } });
      await db.payment.deleteMany({ where: { id: { in: paymentIds } } });
      if (gatewayMade) await db.paymentGateway.delete({ where: { id: gatewayMade } });
      if (gatewayWas && !gatewayWas.active) await db.paymentGateway.update({ where: { id: gatewayWas.id }, data: { active: false } });
      await db.company.deleteMany({ where: { id: companyId } });
    }
  });
}

main()
  .then(() => {
    globalThis.fetch = realFetch;
    console.log(`\n${passes} passed, ${failures} failed`);
    process.exit(failures ? 1 : 0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
