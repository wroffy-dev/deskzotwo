import { Prisma, type PaymentMethod } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { refundedFrom } from "@/lib/receivables/refunded";
import { takenFromPayment } from "@/lib/ledger/posting";
import { lockSettlement, SettlementRefused } from "@/lib/finance/settlement-lock";
import { ensureChartOfAccounts, postRefundToLedger, reverseRefundPosting } from "@/lib/ledger/journal";
import { gatewayKeys } from "@/lib/collect/gateways";
import { razorpayRefunds, type GatewayRefund } from "@/lib/collect/gateway-api";
import { GatewayError } from "@/lib/billing/gateway";
import { notifyUser } from "@/lib/notify";
import { recordAudit } from "@/lib/audit";
import { automationUserId } from "@/lib/automation-user";
import { formatMoney } from "@/lib/currency";
import { companyPath } from "@/lib/record-links";

/**
 * Refunds to customers (owner, 29 Nov 2026): money paid back out of what's left of a payment — the part not set against
 * any invoice or order. A refund of money set against an invoice is two steps, as the books need it: take it off the
 * invoice (or settle the invoice with a credit note), then refund what that leaves on the payment.
 *
 *   · By hand — a bank transfer, UPI, cash: recorded, posted Dr AR / Cr the pot the payment went into.
 *   · Through Razorpay — a payment taken by a Razorpay pay-now link: Razorpay is asked to send it back to the card,
 *     UPI or bank it came from (src/lib/collect/gateway-api.ts `razorpayRefunds`). Recorded and posted as it's asked;
 *     PENDING until Razorpay says processed. Razorpay refusing it, or failing it later, reverses the entry on that day
 *     and tells whoever asked. An answer lost on the way (a timeout) is found again by our id in the refund's notes.
 *   · Counted against the payment wherever what's left of it is worked out (`refundedFrom`), unless it failed — every
 *     reader asks in a separate query, so a workspace not migrated yet reads none.
 *   · At the payment's own rate: a refund of dollars takes back the rupees they came in as, so it carries no exchange
 *     difference.
 *
 * Cashfree's refunds aren't asked for: a Cashfree payment is refunded at Cashfree and recorded here by hand.
 */

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/** A gateway that hasn't said within this long whether it has a refund it was asked for: it hasn't. */
const LOST_AFTER_MS = 60 * 60_000;
/** How long the sweep leaves a pending refund before asking again. */
const RECHECK_MS = 10 * 60_000;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** What's left of one payment to set against something or refund: its amount, less what's set against things and refunded. */
export async function leftOnPayment(client: Tx | typeof db, paymentId: string): Promise<{ left: number; refunded: number } | null> {
  const payment = await client.payment.findUnique({ where: { id: paymentId }, select: { amount: true, allocations: { select: { amount: true, paymentAmount: true } } } });
  if (!payment) return null;
  const refunded = (await refundedFrom([paymentId], client)).get(paymentId) ?? 0;
  return { left: round2(Number(payment.amount) - payment.allocations.reduce((t, a) => t + takenFromPayment(a), 0) - refunded), refunded };
}

/** The Razorpay pay-now link a payment came in by, if it can be refunded through Razorpay: switched on, and the payment's id known. */
export async function razorpayRoute(paymentId: string): Promise<{ gatewayId: string; providerPaymentId: string } | null> {
  try {
    const link = await db.paymentLink.findFirst({
      where: { paymentId, providerPaymentId: { not: null }, gateway: { provider: "RAZORPAY", active: true } },
      select: { gatewayId: true, providerPaymentId: true },
    });
    return link?.providerPaymentId ? { gatewayId: link.gatewayId, providerPaymentId: link.providerPaymentId } : null;
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

export { refundedFrom };

export type RefundRow = {
  id: string;
  amount: number;
  currency: string;
  refundedOn: string;
  method: PaymentMethod;
  reference: string | null;
  reason: string;
  status: string;
  throughGateway: boolean;
  failureReason: string | null;
};

/** A payment's refunds, newest first. */
export async function refundsOfPayment(paymentId: string): Promise<RefundRow[]> {
  try {
    const rows = await db.customerRefund.findMany({ where: { paymentId }, orderBy: { createdAt: "desc" } });
    return rows.map((r) => ({
      id: r.id,
      amount: Number(r.amount),
      currency: r.currency,
      refundedOn: r.refundedOn.toISOString().slice(0, 10),
      method: r.method,
      reference: r.reference,
      reason: r.reason,
      status: r.status,
      throughGateway: !!r.gatewayId,
      failureReason: r.failureReason,
    }));
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
}

export type RefundInput = {
  paymentId: string;
  amount: number;
  refundedOn: Date;
  /** How it went back, for one paid by hand; one through the gateway goes back the way it came. */
  method: PaymentMethod;
  reference: string | null;
  reason: string;
  throughGateway: boolean;
  /** Post to the books: false where Accounting is off. */
  books: boolean;
  userId: string;
};

export type RefundOutcome = { id: string; status: string; note: string | null };

/**
 * Records a refund, posts it and — through the gateway — asks Razorpay for it. Refused (SettlementRefused, or the
 * gateway's words) when there isn't that much left on the payment, or Razorpay says no.
 */
export async function makeRefund(input: RefundInput): Promise<{ ok: true; data: RefundOutcome } | { ok: false; error: string }> {
  const amount = round2(input.amount);
  if (!(amount > 0)) return { ok: false, error: "Give the amount to refund." };
  const route = input.throughGateway ? await razorpayRoute(input.paymentId) : null;
  if (input.throughGateway && !route) return { ok: false, error: "This payment didn't come in through a Razorpay pay-now link that's still connected — refund it at the gateway or bank, and record it here by hand." };

  if (input.books) await ensureChartOfAccounts();
  let created: { id: string; currency: string; label: string; companyId: string };
  try {
    created = await db.$transaction(
      async (tx) => {
        // As an allocation does (SEC-12): the payment locked and what's left read again, so a refund and an allocation —
        // or two refunds — at the same moment can't spend the same money twice.
        await lockSettlement(tx, { payments: [input.paymentId] });
        const payment = await tx.payment.findUnique({
          where: { id: input.paymentId },
          select: { id: true, paymentSeq: true, direction: true, companyId: true, currency: true, exchangeRate: true, method: true, clearedOn: true, paidOn: true, company: { select: { name: true } } },
        });
        if (!payment || payment.direction !== "RECEIVED") throw new SettlementRefused("Only a payment received from a customer can be refunded.");
        if (payment.method === "CHEQUE" && !payment.clearedOn) throw new SettlementRefused("The cheque hasn't cleared yet — mark it cleared first, then refund.");
        if (input.refundedOn < new Date(payment.paidOn.toISOString().slice(0, 10) + "T00:00:00Z")) throw new SettlementRefused("A refund can't be dated before the payment it comes out of.");
        const left = await leftOnPayment(tx, payment.id);
        if (!left || amount > left.left + 0.005) {
          throw new SettlementRefused(
            (left?.left ?? 0) < 0.01
              ? "Nothing is left on this payment to refund — it's all set against invoices or orders. Take it off one first, or settle the invoice with a credit note."
              : `Only ${formatMoney(left!.left, payment.currency)} is left on this payment to refund.`,
          );
        }
        const row = await tx.customerRefund.create({
          data: {
            paymentId: payment.id,
            companyId: payment.companyId,
            amount: new Prisma.Decimal(amount),
            currency: payment.currency,
            exchangeRate: payment.exchangeRate,
            refundedOn: input.refundedOn,
            method: route ? payment.method : input.method,
            reference: input.reference,
            reason: input.reason,
            status: route ? "PENDING" : "DONE",
            gatewayId: route?.gatewayId ?? null,
            providerPaymentId: route?.providerPaymentId ?? null,
            createdById: input.userId,
          },
          select: { id: true },
        });
        if (input.books) {
          const entry = await postRefundToLedger(tx, row.id, input.userId);
          await tx.customerRefund.update({ where: { id: row.id }, data: { journalEntryId: entry.id } });
        }
        return { id: row.id, currency: payment.currency, label: `payment #${payment.paymentSeq} from ${payment.company.name}`, companyId: payment.companyId };
      },
      { timeout: 60_000 },
    );
  } catch (err) {
    if (err instanceof SettlementRefused) return { ok: false, error: err.message };
    throw err;
  }
  await recordAudit({
    userId: input.userId,
    action: "CREATE",
    entityType: "Payment",
    entityId: input.paymentId,
    entityLabel: `Refund of ${formatMoney(amount, created.currency)} out of ${created.label}${route ? ", asked of Razorpay" : ""} — ${input.reason}`,
  });
  if (!route) return { ok: true, data: { id: created.id, status: "DONE", note: null } };

  // Asked of Razorpay after the refund is recorded: a refund Razorpay made is never one we have no record of.
  const keys = await gatewayKeys(route.gatewayId);
  if (!keys) {
    await failRefund(created.id, "Razorpay's keys couldn't be read — connect Razorpay again.", input.userId);
    return { ok: false, error: "Razorpay's keys couldn't be read — connect Razorpay again in Settings › Payment collection." };
  }
  let remote: GatewayRefund;
  try {
    remote = await razorpayRefunds.create(keys, route.providerPaymentId, amount, created.currency, created.id);
  } catch (err) {
    // Razorpay answered no (a 4xx: more than it can refund, the balance too low, too old): nothing was refunded.
    if (err instanceof GatewayError && err.status !== null && err.status >= 400 && err.status < 500) {
      await failRefund(created.id, err.message, input.userId);
      return { ok: false, error: `${err.message} Nothing was refunded.` };
    }
    // No answer: it may or may not have been made. Left pending, and found by our id on the next look.
    await db.customerRefund.update({ where: { id: created.id }, data: { checkedAt: new Date() } });
    return { ok: true, data: { id: created.id, status: "PENDING", note: "Razorpay didn't answer just now. Deskzo asks again in a few minutes and records what it says." } };
  }
  await applyRemote(created.id, remote, input.userId);
  const status = remote.status === "FAILED" ? "FAILED" : remote.status;
  if (status === "FAILED") return { ok: false, error: "Razorpay failed the refund. Nothing was refunded." };
  return { ok: true, data: { id: created.id, status, note: status === "PENDING" ? "Razorpay has it — it usually reaches the customer in 5–7 working days. The refund is marked done when Razorpay says so." : null } };
}

/** Razorpay's word on a refund, written down: processed, still pending, or failed (the entry reversed). */
async function applyRemote(refundId: string, remote: GatewayRefund, userId: string | null): Promise<string> {
  if (remote.status === "FAILED") {
    await db.customerRefund.update({ where: { id: refundId }, data: { providerRefundId: remote.id } });
    await failRefund(refundId, "Razorpay failed the refund.", userId);
    return "FAILED";
  }
  await db.customerRefund.updateMany({ where: { id: refundId, status: "PENDING" }, data: { providerRefundId: remote.id, status: remote.status, checkedAt: new Date() } });
  return remote.status;
}

/**
 * A refund that didn't happen: no longer counted against the payment, its entry reversed on the day, and whoever asked
 * for it told. Once only.
 */
export async function failRefund(refundId: string, reason: string, userId: string | null): Promise<void> {
  const by = userId ?? (await automationUserId());
  const now = new Date();
  const today = new Date(now.toISOString().slice(0, 10) + "T00:00:00Z");
  const row = await db.$transaction(async (tx) => {
    const claimed = await tx.customerRefund.updateMany({ where: { id: refundId, status: { in: ["PENDING", "DONE"] } }, data: { status: "FAILED", failureReason: reason.slice(0, 500), failedAt: now, checkedAt: now } });
    if (claimed.count !== 1) return null;
    const r = await tx.customerRefund.findUniqueOrThrow({ where: { id: refundId }, select: { journalEntryId: true, paymentId: true, companyId: true, amount: true, currency: true, createdById: true } });
    // Never before the refund's own entry: a failure noticed on the day is reversed on the day.
    if (r.journalEntryId) await reverseRefundPosting(tx, r.journalEntryId, today, by, "refund failed");
    return r;
  });
  if (!row) return;
  const company = await db.company.findUnique({ where: { id: row.companyId }, select: { name: true, companySeq: true } });
  await recordAudit({ userId: by, action: "UPDATE", entityType: "Payment", entityId: row.paymentId, entityLabel: `Refund of ${formatMoney(Number(row.amount), row.currency)} to ${company?.name ?? "a customer"} failed: ${reason}` });
  await notifyUser({
    userId: row.createdById,
    type: "PAYMENT_RECEIVED_ONLINE",
    title: `Refund to ${company?.name ?? "a customer"} failed`,
    message: `The refund of ${formatMoney(Number(row.amount), row.currency)} didn't go through: ${reason} The money is back on the payment.`,
    link: company ? `${companyPath(company.companySeq)}?tab=payments` : undefined,
  });
}

/** Asks Razorpay about one pending refund and writes down what it says. */
export async function checkRefund(refundId: string): Promise<string> {
  const r = await db.customerRefund.findUnique({ where: { id: refundId }, select: { id: true, status: true, gatewayId: true, providerPaymentId: true, providerRefundId: true, currency: true, createdAt: true } });
  if (!r) return "missing";
  if (r.status !== "PENDING" || !r.gatewayId || !r.providerPaymentId) return r.status;
  const keys = await gatewayKeys(r.gatewayId);
  if (!keys) return "PENDING";
  let remote: GatewayRefund | null;
  try {
    remote = r.providerRefundId
      ? await razorpayRefunds.fetch(keys, r.providerRefundId, r.currency)
      : ((await razorpayRefunds.ofPayment(keys, r.providerPaymentId, r.currency)).find((x) => x.ours === r.id) ?? null);
  } catch {
    await db.customerRefund.update({ where: { id: r.id }, data: { checkedAt: new Date() } });
    return "PENDING";
  }
  if (!remote) {
    // Asked, and Razorpay has no such refund an hour on: the ask never reached it.
    if (Date.now() - r.createdAt.getTime() > LOST_AFTER_MS) {
      await failRefund(r.id, "Razorpay has no record of the refund — the request never reached it.", null);
      return "FAILED";
    }
    await db.customerRefund.update({ where: { id: r.id }, data: { checkedAt: new Date() } });
    return "PENDING";
  }
  return applyRemote(r.id, remote, null);
}

/** The heartbeat's look at refunds still pending at Razorpay. */
export async function sweepRefunds(now: Date = new Date(), limit = 20): Promise<{ checked: number; processed: number; failed: number }> {
  let rows: { id: string }[];
  try {
    rows = await db.customerRefund.findMany({
      where: { status: "PENDING", OR: [{ checkedAt: null }, { checkedAt: { lt: new Date(now.getTime() - RECHECK_MS) } }] },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: { id: true },
    });
  } catch (err) {
    if (notMigratedYet(err)) return { checked: 0, processed: 0, failed: 0 };
    throw err;
  }
  const out = { checked: 0, processed: 0, failed: 0 };
  for (const row of rows) {
    const status = await checkRefund(row.id);
    out.checked += 1;
    if (status === "PROCESSED") out.processed += 1;
    if (status === "FAILED") out.failed += 1;
  }
  return out;
}

/**
 * A Razorpay notice about a refund (refund.processed, refund.failed): the refund it names, asked about at once — never
 * believed. Only a refund of ours still pending is asked about, so a flood of notices is a handful of calls at most.
 */
export async function refundNoticed(providerRefundId: string): Promise<string | null> {
  let row: { id: string } | null;
  try {
    row = await db.customerRefund.findFirst({ where: { providerRefundId, status: "PENDING" }, select: { id: true } });
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
  if (!row) return null;
  return checkRefund(row.id);
}
