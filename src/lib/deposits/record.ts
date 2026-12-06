import { Prisma, type PaymentMethod } from "@prisma/client";
import { db } from "@/lib/db";
import { GATEWAY_NAMES } from "@/lib/collect/gateway-names";
import { roundIn, type GatewayLink } from "@/lib/collect/gateway-api";
import { bankCurrencies } from "@/lib/finance/bank-currency";
import { postPaymentToLedger } from "@/lib/ledger/journal";
import { emitPaymentReceived } from "@/lib/automate/emit-records";
import { ensureHeadOffice } from "@/lib/branches/identity";
import { automationUserId } from "@/lib/automation-user";
import { recordAudit } from "@/lib/audit";
import { notifyUser } from "@/lib/notify";
import { formatMoney } from "@/lib/currency";
import { companyPath } from "@/lib/record-links";
import { DEPOSIT_PAID } from "@/lib/deposits/hooks";
import { depositRef, depositView } from "@/lib/deposits/view";

/**
 * A deposit's payment, recorded (owner, 5 Dec 2026 — Phase 0 A): an ordinary Payment on the customer's account, posted to
 * the books and told to Automate as any payment is (`payment.received`), set against nothing yet — the same as an advance
 * against a proforma (src/lib/collect/links.ts). Paid by its pay-now link (`recordDepositLinkPayment`, reached from
 * `confirmLink` for a link with no document) or at the counter (src/lib/deposits/server.ts `recordDepositPaidByHand`).
 *
 * Paid twice — online after it was paid at the counter, or after it was cancelled — the money is still recorded, on
 * account, and whoever asked for the deposit is told to refund it: money the gateway took is never left unrecorded.
 */

type Tx = Prisma.TransactionClient;

export class DepositRefused extends Error {}

/**
 * In the caller's transaction: the payment, posted, and the deposit marked paid with it — when it's still waiting for one.
 * `mustAttach` refuses (DepositRefused, rolling the payment back) where it isn't; otherwise the payment stays on account.
 */
export async function takeDepositPayment(
  tx: Tx,
  p: {
    depositId: string;
    amount: number;
    paidOn: Date;
    method: PaymentMethod;
    reference: string | null;
    notes: string;
    bankAccountId: string | null;
    branchId: string;
    userId: string;
    mustAttach: boolean;
  },
): Promise<{ paymentId: string; attached: boolean }> {
  const deposit = await tx.customerDeposit.findUnique({ where: { id: p.depositId }, select: { companyId: true, currency: true } });
  if (!deposit) throw new DepositRefused("That deposit no longer exists.");
  const payment = await tx.payment.create({
    data: {
      companyId: deposit.companyId,
      branchId: p.branchId,
      amount: new Prisma.Decimal(p.amount),
      currency: deposit.currency,
      paidOn: p.paidOn,
      method: p.method,
      reference: p.reference,
      notes: p.notes.slice(0, 1000),
      bankAccountId: p.bankAccountId,
      recordedByUserId: p.userId,
    },
    select: { id: true },
  });
  const attached = await tx.customerDeposit.updateMany({
    where: { id: p.depositId, status: "REQUESTED", paymentId: null },
    data: { status: "PAID", paymentId: payment.id, paidAt: p.paidOn },
  });
  if (attached.count !== 1 && p.mustAttach) throw new DepositRefused("This deposit isn't waiting for a payment any more.");
  await postPaymentToLedger(tx, payment.id, p.userId);
  await emitPaymentReceived(tx, payment.id, p.userId);
  return { paymentId: payment.id, attached: attached.count === 1 };
}

/**
 * After a deposit's payment is recorded: the audit entry, whoever asked for it and the account's manager told (online),
 * or told to refund a payment that came in twice, and the asking module's hook (src/lib/deposits/hooks.ts).
 */
export async function afterDepositPaid(depositId: string, paymentId: string, attached: boolean, how: { online: string | null; userId: string }): Promise<void> {
  const deposit = await db.customerDeposit.findUnique({
    where: { id: depositId },
    select: { depositSeq: true, purpose: true, createdByUserId: true, companyId: true, company: { select: { name: true, companySeq: true, ownerUserId: true, assignedToUserId: true } }, sourceType: true },
  });
  if (!deposit) return;
  const payment = await db.payment.findUnique({ where: { id: paymentId }, select: { amount: true, currency: true } });
  const money = payment ? formatMoney(Number(payment.amount), payment.currency) : "A payment";
  const ref = depositRef(deposit.depositSeq);
  await recordAudit({
    userId: how.userId,
    action: "CREATE",
    entityType: "Payment",
    entityId: paymentId,
    entityLabel: attached
      ? `${money} deposit ${ref} paid${how.online ? ` online through ${how.online}` : ""}: ${deposit.purpose}`
      : `${money} paid${how.online ? ` online through ${how.online}` : ""} for deposit ${ref}, which wasn't waiting for it — kept on account to refund`,
    subject: { companyId: deposit.companyId },
  });
  const automation = await automationUserId();
  const told = [...new Set([deposit.createdByUserId, deposit.company.assignedToUserId ?? deposit.company.ownerUserId].filter((id): id is string => !!id && id !== automation && id !== how.userId))];
  if (how.online || !attached) {
    for (const person of told) {
      await notifyUser({
        userId: person,
        type: "PAYMENT_RECEIVED_ONLINE",
        title: attached ? `${money} deposit paid` : `${money} paid twice for deposit ${ref}`,
        message: attached ? `${deposit.company.name} paid deposit ${ref}: ${deposit.purpose}.` : `${deposit.company.name} paid deposit ${ref} again, or after it was cancelled. It's on their account: refund it from Payments.`,
        link: companyPath(deposit.company.companySeq),
      });
    }
  }
  if (!attached || !deposit.sourceType) return;
  const hook = DEPOSIT_PAID[deposit.sourceType];
  if (!hook) return;
  try {
    const view = await depositView(depositId);
    if (view) await hook(view);
  } catch (err) {
    console.error(`deposit ${ref}: the ${deposit.sourceType} hook failed`, err);
  }
}

/**
 * A deposit's pay-now link the gateway says is paid (from `confirmLink`, src/lib/collect/links.ts): recorded once, the claim
 * and the payment one transaction. Paid in a currency other than the link's, it's held for a person instead, as an
 * invoice's link is. False where there's nothing to record (not a deposit's link).
 */
export async function recordDepositLinkPayment(linkId: string, remote: GatewayLink): Promise<boolean> {
  const link = await db.paymentLink.findUnique({
    where: { id: linkId },
    select: { id: true, depositId: true, providerLinkId: true, currency: true, gateway: { select: { provider: true, bankAccountId: true } } },
  });
  if (!link?.depositId) return false;
  const depositId = link.depositId;
  const name = GATEWAY_NAMES[link.gateway.provider];
  const first = remote.payments[0];
  const paidOn = first?.at ?? new Date();
  const userId = await automationUserId();
  const deposit = await db.customerDeposit.findUnique({ where: { id: depositId }, select: { depositSeq: true, purpose: true, branchId: true } });
  if (!deposit) return false;
  const ref = depositRef(deposit.depositSeq);

  if (remote.currency && remote.currency !== link.currency) {
    const reported = remote.currency;
    const reason = `${name} reports deposit ${ref}'s pay-now link paid in ${reported} (${formatMoney(remote.amountPaid, reported)}), but the link was for ${link.currency}. It wasn't recorded by itself: check the payment at ${name} and record it by hand.`;
    const held = await db.paymentLink.updateMany({
      where: { id: link.id, status: "ACTIVE", paymentId: null },
      data: { status: "PAID", paidAt: paidOn, providerPaymentId: first?.id ?? null, checkedAt: new Date(), heldReason: reason },
    });
    if (held.count === 1) await recordAudit({ userId, action: "UPDATE", entityType: "CustomerDeposit", entityId: depositId, entityLabel: `Pay-now link held, not recorded: ${reason}` });
    return true;
  }

  const amount = roundIn(remote.amountPaid, link.currency);
  // As an invoice's link: an Indian gateway settles rupees, so never into a foreign-currency (EEFC) account.
  const gatewayBank = link.gateway.bankAccountId;
  const bankAccountId = gatewayBank && (await bankCurrencies([gatewayBank])).get(gatewayBank) ? null : gatewayBank;
  const branchId = deposit.branchId ?? (await ensureHeadOffice()).id;
  const made = await db.$transaction(async (tx) => {
    const claimed = await tx.paymentLink.updateMany({
      where: { id: link.id, status: "ACTIVE", paymentId: null },
      data: { status: "PAID", paidAt: paidOn, providerPaymentId: first?.id ?? null, checkedAt: new Date() },
    });
    if (claimed.count !== 1) return null;
    const taken = await takeDepositPayment(tx, {
      depositId,
      amount,
      paidOn,
      method: first?.method ?? "OTHER",
      reference: first?.id ?? link.providerLinkId,
      notes: `Deposit ${ref}: ${deposit.purpose}. Paid online through ${name} by its pay-now link.`,
      bankAccountId,
      branchId,
      userId,
      mustAttach: false,
    });
    await tx.paymentLink.update({ where: { id: link.id }, data: { paymentId: taken.paymentId } });
    return taken;
  });
  if (made) await afterDepositPaid(depositId, made.paymentId, made.attached, { online: name, userId });
  return true;
}
