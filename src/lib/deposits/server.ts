import { randomBytes } from "crypto";
import { Prisma, type PaymentMethod } from "@prisma/client";
import { db } from "@/lib/db";
import { GatewayError } from "@/lib/billing/gateway";
import { GATEWAY_NAMES, gatewayApi, roundIn, type GatewayLink } from "@/lib/collect/gateway-api";
import { gatewayFor, gatewayKeys } from "@/lib/collect/gateways";
import { confirmLink, LINK_DAYS, retireLink } from "@/lib/collect/links";
import { makeRefund } from "@/lib/receivables/refunds";
import { refundedFrom } from "@/lib/receivables/refunded";
import { takenFromPayment } from "@/lib/ledger/posting";
import { postExchangeDifferenceToLedger } from "@/lib/ledger/journal";
import { firstOpenDate } from "@/lib/ledger/period";
import { lockSettlement, SettlementRefused } from "@/lib/finance/settlement-lock";
import { settlementOf, syncInvoiceStatus } from "@/lib/receivables/sync";
import { writeOffsFor } from "@/lib/receivables/write-off";
import { bookOnFirstPayment } from "@/lib/orders/handoff";
import { settlePromisesFor } from "@/lib/collections/promises";
import { ensureHeadOffice } from "@/lib/branches/identity";
import { automationUserId } from "@/lib/automation-user";
import { recordAudit } from "@/lib/audit";
import { getOrganisation } from "@/lib/organisation";
import { tenantOrigin } from "@/lib/tenancy/resolve";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { formatMoney } from "@/lib/currency";
import { notMigratedYet } from "@/lib/not-migrated";
import { workspaceClock } from "@/lib/time/workspace";
import { afterDepositPaid, DepositRefused, takeDepositPayment } from "@/lib/deposits/record";
import { DEFAULT_TERMS, depositRef, depositView, depositViews, type DepositTerms, type DepositView } from "@/lib/deposits/view";

/**
 * Deposits and advances — payments without an invoice (owner, 5 Dec 2026 — Phase 0 A).
 *
 * A table booking's deposit, a course's advance: money asked of a customer before there's anything to invoice.
 *
 *   · Asked for with `createDeposit`, on the terms of the business's refund policy (DepositPolicy), copied onto the
 *     deposit then — what the customer agreed to is what's applied, whatever the policy says later.
 *   · Paid by a pay-now link in the business's own gateway (`depositPayLink`): a PaymentLink with no document and the
 *     deposit instead, made, asked about, swept and closed by the existing machinery (src/lib/collect/links.ts), the
 *     gateway's notice only a nudge — or at the counter (`recordDepositPaidByHand`). Either way it is a Payment on the
 *     customer's account (src/lib/deposits/record.ts).
 *   · Settled against an invoice later (`settleDeposit`), as a proforma's advance is: an allocation, under the settlement
 *     lock, the invoice's status and promises updated.
 *   · Cancelled (`cancelDeposit`): before it's paid, its link closed; after, refunded under its terms through the existing
 *     refunds (src/lib/receivables/refunds.ts — Razorpay sends it back, or it's recorded as paid back by hand), and what
 *     the business keeps stays on account — settled against an invoice for it, where the business charges for it.
 *
 * Rupees only for now. Gateway charges (Settings › Payment collection) aren't added to a deposit's link: they become a
 * debit note against an invoice, and a deposit has none.
 *
 * Server-side, for other modules to call behind their own permission checks (the interface: phase0-a-interface.md).
 */

export type { DepositTerms, DepositView };

type Fail = { ok: false; error: string };
const round2 = (n: number) => Math.round(n * 100) / 100;
const tidy = (value: string | null | undefined, max: number) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const METHODS: PaymentMethod[] = ["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "CARD", "OTHER"];
/** The most a deposit asks: ₹10 lakh. */
const MOST = 1_000_000;
/** A link with less than this left isn't handed out again. */
const FRESH_FOR_MS = 10 * 60_000;
/** The soonest a link may lapse: Razorpay wants at least 15 minutes. */
const SOONEST_MS = 20 * 60_000;

// ── The policy ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** How a change to the policy reads in Activity. */
const TERM_LABELS: Record<keyof DepositTerms, string> = {
  freeCancelHours: "All refunded up to (hours before)",
  lateCancelKeepPercent: "Kept on a late cancellation (%)",
  noShowKeepPercent: "Kept for a no-show (%)",
};

function termsError(t: DepositTerms): string | null {
  if (![t.freeCancelHours, t.lateCancelKeepPercent, t.noShowKeepPercent].every((n) => Number.isInteger(n))) return "Give whole numbers.";
  if (t.freeCancelHours < 0 || t.freeCancelHours > 24 * 60) return "Free cancellation is between 0 hours and 60 days before.";
  if (t.lateCancelKeepPercent < 0 || t.lateCancelKeepPercent > 100 || t.noShowKeepPercent < 0 || t.noShowKeepPercent > 100) return "What's kept is between 0% and 100%.";
  return null;
}

/** The business's deposit terms: its saved policy, or the defaults (24 hours free, then half kept, all kept for a no-show). */
export async function depositPolicy(): Promise<DepositTerms> {
  try {
    const row = await db.depositPolicy.findUnique({ where: { id: "default" }, select: { freeCancelHours: true, lateCancelKeepPercent: true, noShowKeepPercent: true } });
    return row ?? { ...DEFAULT_TERMS };
  } catch (err) {
    if (notMigratedYet(err)) return { ...DEFAULT_TERMS };
    throw err;
  }
}

/** Saves the business's policy, for deposits asked from now on. The caller checks the right to change settings. */
export async function saveDepositPolicy(terms: DepositTerms, userId: string): Promise<{ ok: true } | Fail> {
  const t = { freeCancelHours: Number(terms.freeCancelHours), lateCancelKeepPercent: Number(terms.lateCancelKeepPercent), noShowKeepPercent: Number(terms.noShowKeepPercent) };
  const error = termsError(t);
  if (error) return { ok: false, error };
  const before = await depositPolicy();
  await db.depositPolicy.upsert({ where: { id: "default" }, create: { id: "default", ...t, updatedByUserId: userId }, update: { ...t, updatedByUserId: userId } });
  await recordAudit({
    userId,
    action: "UPDATE",
    entityType: "DepositPolicy",
    entityId: "default",
    entityLabel: `Deposit refund policy: all back up to ${t.freeCancelHours} hours before, ${t.lateCancelKeepPercent}% kept later, ${t.noShowKeepPercent}% for a no-show`,
    changes: (Object.keys(t) as (keyof DepositTerms)[]).filter((k) => before[k] !== t[k]).map((k) => ({ field: k, label: TERM_LABELS[k], from: String(before[k]), to: String(t[k]) })),
  });
  return { ok: true };
}

/**
 * What a deposit's terms give back if it's cancelled at `at` — and what the business keeps — with the rule in a sentence,
 * for the confirmation. A no-show, or a cancellation after the time booked, keeps the no-show share; one with no time
 * booked gives it all back.
 */
export function refundDue(deposit: Pick<DepositView, "amount" | "forAt" | "terms">, at: Date, noShow = false): { refund: number; keep: number; rule: string } {
  const { terms, amount } = deposit;
  const split = (percent: number, rule: string) => {
    const keep = round2((amount * percent) / 100);
    return { refund: round2(amount - keep), keep, rule };
  };
  if (noShow) return split(terms.noShowKeepPercent, `Didn't turn up: ${terms.noShowKeepPercent}% is kept.`);
  if (!deposit.forAt) return split(0, "No time was booked: all of it is refunded.");
  const hours = (Date.parse(deposit.forAt) - at.getTime()) / 3_600_000;
  if (hours <= 0) return split(terms.noShowKeepPercent, `Cancelled after the time booked: ${terms.noShowKeepPercent}% is kept, as for a no-show.`);
  const before = hours >= 48 ? `${Math.floor(hours / 24)} days` : `${Math.floor(hours)} hours`;
  if (hours >= terms.freeCancelHours) return split(0, `Cancelled ${before} before, at least ${terms.freeCancelHours} hours ahead: all of it is refunded.`);
  return split(terms.lateCancelKeepPercent, `Cancelled ${before} before, less than ${terms.freeCancelHours} hours ahead: ${terms.lateCancelKeepPercent}% is kept.`);
}

// ── Asking for one ────────────────────────────────────────────────────────────────────────────────────────────────────

export type CreateDepositInput = {
  companyId: string;
  contactId?: string | null;
  amount: number;
  purpose: string;
  source?: { type: string; id: string } | null;
  forAt?: Date | null;
  terms?: Partial<DepositTerms>;
  branchId?: string | null;
  byUserId: string | null;
};

/** Asks a customer for a deposit — nothing is sent: hand out `depositPayLink`, or record it paid at the counter. */
export async function createDeposit(input: CreateDepositInput): Promise<{ ok: true; deposit: DepositView } | Fail> {
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount < 1) return { ok: false, error: "A deposit is at least ₹1." };
  if (amount > MOST) return { ok: false, error: `A deposit is at most ${formatMoney(MOST, "INR")}.` };
  const purpose = tidy(input.purpose, 200);
  if (purpose.length < 3) return { ok: false, error: "Say what the deposit is for — the customer sees it when they pay." };
  const source = input.source ? { type: tidy(input.source.type, 40).toLowerCase(), id: tidy(input.source.id, 100) } : null;
  if (source && (!/^[a-z][a-z0-9_-]*$/.test(source.type) || !source.id)) return { ok: false, error: "A deposit's source is a module's word and the record's id." };
  const forAt = input.forAt instanceof Date && !Number.isNaN(input.forAt.getTime()) ? input.forAt : null;
  const terms = { ...(await depositPolicy()), ...Object.fromEntries(Object.entries(input.terms ?? {}).filter(([, v]) => v !== undefined)) } as DepositTerms;
  const termsWrong = termsError(terms);
  if (termsWrong) return { ok: false, error: termsWrong };

  const company = await db.company.findUnique({ where: { id: input.companyId }, select: { id: true, name: true } });
  if (!company) return { ok: false, error: "That customer no longer exists." };
  let contactId = input.contactId ?? null;
  if (contactId) {
    const contact = await db.contact.findFirst({ where: { id: contactId, companyId: company.id }, select: { id: true } });
    if (!contact) return { ok: false, error: "That person isn't one of the customer's contacts." };
  } else {
    contactId =
      (await db.contact.findFirst({ where: { companyId: company.id, leftAt: null }, orderBy: [{ isPrimary: "desc" }, { receivesDocuments: "desc" }, { createdAt: "asc" }], select: { id: true } }))?.id ?? null;
  }
  if (input.branchId && !(await db.branch.findUnique({ where: { id: input.branchId }, select: { id: true } }))) return { ok: false, error: "That branch no longer exists." };

  const row = await db.customerDeposit.create({
    data: {
      companyId: company.id,
      contactId,
      amount: new Prisma.Decimal(amount),
      purpose,
      sourceType: source?.type ?? null,
      sourceId: source?.id ?? null,
      forAt,
      ...terms,
      branchId: input.branchId ?? null,
      createdByUserId: input.byUserId,
    },
    select: { id: true, depositSeq: true },
  });
  await recordAudit({
    userId: input.byUserId ?? (await automationUserId()),
    action: "CREATE",
    entityType: "CustomerDeposit",
    entityId: row.id,
    entityLabel: `Deposit ${depositRef(row.depositSeq)} of ${formatMoney(amount, "INR")} asked of ${company.name}: ${purpose}`,
    subject: { companyId: company.id },
  });
  return { ok: true, deposit: (await depositView(row.id))! };
}

// ── Paying it ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export type DepositLink = { url: string; amount: number; currency: string; provider: "RAZORPAY" | "CASHFREE" | "STRIPE"; expiresAt: Date | null };

const STATUS_WORDS = { PAID: "This deposit has been paid.", CANCELLED: "This deposit was cancelled." } as const;

/** When a link lapses: as asked, or at the time booked when that's over half an hour away, else in two days — within 30 days. */
function lapseAt(forAt: Date | null, asked: Date | undefined, now = Date.now()): Date {
  const wanted = asked?.getTime() ?? (forAt && forAt.getTime() - now > 30 * 60_000 ? forAt.getTime() : now + 2 * 86_400_000);
  return new Date(Math.min(Math.max(wanted, now + SOONEST_MS), now + LINK_DAYS * 86_400_000));
}

/**
 * The link to pay a deposit: its open one if it's still good, else a new one in the business's default gateway — the
 * open ones closed first, and one found paid in between recorded instead. Refused where no gateway is connected.
 */
export async function depositPayLink(depositId: string, byUserId: string | null, opts: { expiresAt?: Date } = {}): Promise<{ ok: true; link: DepositLink } | Fail> {
  const deposit = await db.customerDeposit.findUnique({
    where: { id: depositId },
    select: { id: true, depositSeq: true, status: true, amount: true, currency: true, purpose: true, forAt: true, companyId: true, contactId: true, company: { select: { name: true } } },
  });
  if (!deposit) return { ok: false, error: "That deposit no longer exists." };
  if (deposit.status !== "REQUESTED") return { ok: false, error: STATUS_WORDS[deposit.status] };
  const chosen = await gatewayFor(deposit.currency);
  if (!chosen.ok) return { ok: false, error: chosen.error };
  const gateway = chosen.gateway;
  const amount = roundIn(Number(deposit.amount), deposit.currency);

  const open = await db.paymentLink.findMany({
    where: { depositId: deposit.id, status: "ACTIVE" },
    orderBy: { createdAt: "desc" },
    select: { id: true, gatewayId: true, url: true, amount: true, currency: true, expiresAt: true },
  });
  const right = open.find((l) => l.gatewayId === gateway.id && Math.abs(Number(l.amount) - amount) < 0.005 && (!l.expiresAt || l.expiresAt.getTime() - Date.now() > FRESH_FOR_MS) && !opts.expiresAt);
  if (right) return { ok: true, link: { url: right.url, amount, currency: right.currency, provider: gateway.provider, expiresAt: right.expiresAt } };
  for (const link of open) {
    const outcome = await retireLink(link.id);
    if (outcome === "paid") return { ok: false, error: "This deposit has just been paid." };
    if (outcome === "error") return { ok: false, error: "An earlier link for this deposit couldn't be closed at the gateway, so a new one wasn't made. Try again in a few minutes." };
  }

  const keys = await gatewayKeys(gateway.id);
  if (!keys) return { ok: false, error: "The gateway's keys are missing. An admin reconnects it under Settings › Payment collection." };
  const contact = deposit.contactId ? await db.contact.findUnique({ where: { id: deposit.contactId }, select: { email: true, phone: true } }) : null;
  const [org, origin] = await Promise.all([getOrganisation(), tenantOrigin().catch(() => null)]);
  const ref = depositRef(deposit.depositSeq);
  const reference = `${ref}-${randomBytes(4).toString("hex")}`;
  const expiresAt = lapseAt(deposit.forAt, opts.expiresAt);
  let made: GatewayLink;
  try {
    made = await gatewayApi(keys.provider).create(keys, {
      reference,
      amount,
      currency: deposit.currency,
      purpose: `Deposit: ${deposit.purpose} — ${org.tradeName || org.legalName || "us"}`.slice(0, 250),
      customer: { name: deposit.company.name, email: contact?.email?.trim() || null, phone: contact?.phone?.trim() || null },
      expiresAt,
      notifyUrl: origin?.startsWith("https://") ? `${origin}/api/collect/cashfree` : null,
      notes: { deposit: ref, deskzo_deposit: deposit.id },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db.paymentGateway.update({ where: { id: gateway.id }, data: { lastError: message.slice(0, 500), checkedAt: new Date() } }).catch(() => {});
    return { ok: false, error: err instanceof GatewayError ? err.message : "The gateway couldn't make the link just now. Try again in a few minutes." };
  }
  const row = await db.paymentLink.create({
    data: {
      gatewayId: gateway.id,
      documentId: null,
      depositId: deposit.id,
      companyId: deposit.companyId,
      providerLinkId: made.providerLinkId,
      url: made.url,
      amount,
      currency: deposit.currency,
      expiresAt,
      createdByUserId: byUserId,
    },
    select: { url: true, expiresAt: true },
  });
  await recordAudit({
    userId: byUserId ?? (await automationUserId()),
    action: "CREATE",
    entityType: "CustomerDeposit",
    entityId: deposit.id,
    entityLabel: `Pay-now link for deposit ${ref}, ${formatMoney(amount, deposit.currency)}, through ${GATEWAY_NAMES[keys.provider]}`,
    subject: { companyId: deposit.companyId },
  });
  return { ok: true, link: { url: row.url, amount, currency: deposit.currency, provider: gateway.provider, expiresAt: row.expiresAt } };
}

/**
 * Asks the gateway about the deposit's open links now — for the page a customer comes back to after paying. The gateway's
 * notice and the sweep do the same anyway.
 */
export async function confirmDeposit(depositId: string): Promise<DepositView | null> {
  const open = await db.paymentLink.findMany({ where: { depositId, status: "ACTIVE" }, select: { id: true } });
  for (const link of open) await confirmLink(link.id);
  return depositView(depositId);
}

/** Paid at the counter or over the phone: recorded as its payment, any open link closed first. */
export async function recordDepositPaidByHand(
  depositId: string,
  paid: { method: PaymentMethod; paidOn?: Date; reference?: string | null; bankAccountId?: string | null },
  userId: string,
): Promise<{ ok: true; deposit: DepositView } | Fail> {
  if (!METHODS.includes(paid.method)) return { ok: false, error: "Say how it was paid." };
  const paidOn = paid.paidOn instanceof Date && !Number.isNaN(paid.paidOn.getTime()) ? paid.paidOn : new Date();
  if (paidOn.getTime() > Date.now() + 86_400_000) return { ok: false, error: "A payment can't be dated ahead of today." };
  const deposit = await db.customerDeposit.findUnique({ where: { id: depositId }, select: { status: true, depositSeq: true, amount: true, purpose: true, branchId: true } });
  if (!deposit) return { ok: false, error: "That deposit no longer exists." };
  if (deposit.status !== "REQUESTED") return { ok: false, error: STATUS_WORDS[deposit.status] };
  if (paid.bankAccountId && !(await db.bankAccount.findUnique({ where: { id: paid.bankAccountId }, select: { id: true } }))) return { ok: false, error: "That bank account no longer exists." };
  const open = await db.paymentLink.findMany({ where: { depositId, status: "ACTIVE" }, select: { id: true } });
  for (const link of open) {
    const outcome = await retireLink(link.id);
    if (outcome === "paid") return { ok: false, error: "This deposit has just been paid online, so it wasn't recorded again." };
    if (outcome === "error") return { ok: false, error: "Its pay-now link couldn't be closed at the gateway, so the payment wasn't recorded — it could still be paid there. Try again in a few minutes." };
  }
  const branchId = deposit.branchId ?? (await ensureHeadOffice()).id;
  const ref = depositRef(deposit.depositSeq);
  let taken: { paymentId: string; attached: boolean };
  try {
    taken = await db.$transaction((tx) =>
      takeDepositPayment(tx, {
        depositId,
        amount: Number(deposit.amount),
        paidOn,
        method: paid.method,
        reference: tidy(paid.reference, 120) || null,
        notes: `Deposit ${ref}: ${deposit.purpose}.`,
        bankAccountId: paid.bankAccountId ?? null,
        branchId,
        userId,
        mustAttach: true,
      }),
    );
  } catch (err) {
    if (err instanceof DepositRefused) return { ok: false, error: err.message };
    throw err;
  }
  await afterDepositPaid(depositId, taken.paymentId, taken.attached, { online: null, userId });
  return { ok: true, deposit: (await depositView(depositId))! };
}

// ── Settling it ───────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Sets what's left of a deposit against an issued tax invoice of the same customer, up to what the invoice still owes —
 * as a proforma's advance is applied (src/lib/receivables/proforma-advance.ts). A cancelled deposit's kept part settles
 * the same way, against the invoice for it.
 */
export async function settleDeposit(input: { depositId: string; invoiceId: string; userId: string }): Promise<{ ok: true; applied: number; deposit: DepositView } | Fail> {
  const deposit = await db.customerDeposit.findUnique({ where: { id: input.depositId }, select: { id: true, depositSeq: true, companyId: true, paymentId: true, currency: true } });
  if (!deposit) return { ok: false, error: "That deposit no longer exists." };
  if (!deposit.paymentId) return { ok: false, error: "This deposit hasn't been paid, so there's nothing to settle." };
  const invoice = await db.tradeDocument.findUnique({
    where: { id: input.invoiceId },
    select: { id: true, docType: true, direction: true, status: true, companyId: true, currency: true, issueDate: true, docNumber: true },
  });
  if (!invoice || invoice.docType !== "INVOICE" || invoice.direction !== "SALES") return { ok: false, error: "A deposit settles a tax invoice." };
  if (invoice.status === "DRAFT" || invoice.status === "CANCELLED") return { ok: false, error: "Issue the invoice before settling a deposit against it." };
  if (invoice.companyId !== deposit.companyId) return { ok: false, error: "That invoice is another customer's." };
  if (invoice.currency !== deposit.currency) return { ok: false, error: `The deposit is in ${deposit.currency} and the invoice in ${invoice.currency}.` };
  const paymentId = deposit.paymentId;
  const writtenOff = (await writeOffsFor([invoice.id])).get(invoice.id) ?? 0;

  let applied: number;
  try {
    applied = await db.$transaction(async (tx) => {
      // As every settlement is (security audit SEC-12): the invoice and the payment locked, and both balances read again.
      await lockSettlement(tx, { documents: [invoice.id], payments: [paymentId] });
      const now = await tx.tradeDocument.findUnique({
        where: { id: invoice.id },
        select: { total: true, status: true, paidBefore: true, payments: { select: { amount: true } }, creditsReceived: { select: { amount: true } } },
      });
      if (!now || now.status === "CANCELLED") throw new SettlementRefused("That invoice was cancelled.");
      const owed = round2(settlementOf({ ...now, writtenOff }).balance);
      if (owed < 0.01) throw new SettlementRefused("Nothing is owed on that invoice.");
      const payment = await tx.payment.findUnique({ where: { id: paymentId }, select: { amount: true, paidOn: true, allocations: { select: { amount: true, paymentAmount: true } } } });
      if (!payment) throw new SettlementRefused("The deposit's payment no longer exists.");
      const left = round2(Number(payment.amount) - payment.allocations.reduce((t, a) => t + takenFromPayment(a), 0) - ((await refundedFrom([paymentId], tx)).get(paymentId) ?? 0));
      if (left < 0.01) throw new SettlementRefused("Nothing is left of this deposit to settle.");
      const amount = round2(Math.min(left, owed));
      await tx.paymentAllocation.create({ data: { paymentId, documentId: invoice.id, amount: new Prisma.Decimal(amount), allocatedByUserId: input.userId } });
      // An invoice raised for an in-hand order: the order counts as booked from its first payment (O-D2).
      await bookOnFirstPayment(tx, { documentLines: { some: { documentId: invoice.id } } }, new Date());
      const lock = await tx.ledgerLock.findUnique({ where: { id: "global" }, select: { lockedUntil: true } });
      const settledOn = payment.paidOn.getTime() > invoice.issueDate.getTime() ? payment.paidOn : invoice.issueDate;
      await postExchangeDifferenceToLedger(tx, { paymentId, documentId: invoice.id, allocatedAmount: amount, paymentAmount: null, date: firstOpenDate(settledOn, lock?.lockedUntil), userId: input.userId });
      return amount;
    });
  } catch (err) {
    if (err instanceof SettlementRefused) return { ok: false, error: err.message };
    throw err;
  }
  await syncInvoiceStatus(invoice.id);
  await settlePromisesFor({ documentIds: [invoice.id] });
  await recordAudit({
    userId: input.userId,
    action: "UPDATE",
    entityType: "TradeDocument",
    entityId: invoice.id,
    entityLabel: `${formatMoney(applied, invoice.currency)} of deposit ${depositRef(deposit.depositSeq)} settled against ${invoice.docNumber ?? "the invoice"}`,
    subject: { companyId: invoice.companyId },
  });
  return { ok: true, applied, deposit: (await depositView(deposit.id))! };
}

// ── Cancelling it ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type CancelDepositInput = {
  depositId: string;
  reason: string;
  at?: Date;
  noShow?: boolean;
  /**
   * How what's due back goes back: `throughGateway`, through Razorpay to where it came from when it was paid by a Razorpay
   * link (`refundsOnline`) — a deposit paid any other way is then recorded as paid back by `method`, as it is without it.
   */
  refund?: { throughGateway?: boolean; method?: PaymentMethod; reference?: string | null; refundedOn?: Date };
  /** Rupees the business keeps instead of what the terms say: 0 refunds all that's left. */
  keepOverride?: number;
  userId: string;
};

/**
 * Calls a deposit off. Not paid yet: its link closed, and that's all. Paid: what its terms give back is refunded out of
 * what's left on its payment, and the rest kept on the customer's account.
 */
export async function cancelDeposit(input: CancelDepositInput): Promise<{ ok: true; refunded: number; kept: number; refundId: string | null; deposit: DepositView } | Fail> {
  const reason = tidy(input.reason, 300);
  if (reason.length < 3) return { ok: false, error: "Say why it's cancelled." };
  const at = input.at instanceof Date && !Number.isNaN(input.at.getTime()) ? input.at : new Date();
  let deposit = await depositView(input.depositId);
  if (!deposit) return { ok: false, error: "That deposit no longer exists." };
  if (deposit.status === "CANCELLED") return { ok: false, error: STATUS_WORDS.CANCELLED };
  const ref = deposit.ref;

  if (deposit.status === "REQUESTED") {
    const open = await db.paymentLink.findMany({ where: { depositId: deposit.id, status: "ACTIVE" }, select: { id: true } });
    for (const link of open) {
      const outcome = await retireLink(link.id);
      if (outcome === "error") return { ok: false, error: "Its pay-now link couldn't be closed at the gateway, so it wasn't cancelled — it could still be paid there. Try again in a few minutes." };
    }
    const closed = await db.customerDeposit.updateMany({ where: { id: deposit.id, status: "REQUESTED" }, data: { status: "CANCELLED", cancelledAt: at, cancelReason: reason } });
    if (closed.count === 1) {
      await recordAudit({ userId: input.userId, action: "UPDATE", entityType: "CustomerDeposit", entityId: deposit.id, entityLabel: `Deposit ${ref} cancelled before it was paid: ${reason}`, subject: { companyId: deposit.companyId } });
      return { ok: true, refunded: 0, kept: 0, refundId: null, deposit: (await depositView(deposit.id))! };
    }
    // Paid as its link was closed: cancelled as a paid one.
    deposit = (await depositView(deposit.id))!;
    if (deposit.status !== "PAID") return { ok: false, error: STATUS_WORDS.CANCELLED };
  }

  const paymentId = deposit.paymentId!;
  const due = refundDue(deposit, at, input.noShow === true);
  const keep = input.keepOverride !== undefined ? round2(Math.max(0, Math.min(Number(input.keepOverride) || 0, deposit.paid))) : due.keep;
  const refund = round2(Math.max(0, Math.min(deposit.paid - keep, deposit.left)));
  let refundId: string | null = null;
  if (refund >= 0.01) {
    const payment = await db.payment.findUnique({ where: { id: paymentId }, select: { method: true } });
    const method = input.refund?.method && METHODS.includes(input.refund.method) ? input.refund.method : (payment?.method ?? "OTHER");
    const clock = await workspaceClock();
    const refundedOn = input.refund?.refundedOn instanceof Date ? input.refund.refundedOn : new Date(`${clock.today()}T00:00:00Z`);
    const made = await makeRefund({
      paymentId,
      amount: refund,
      refundedOn,
      method,
      reference: tidy(input.refund?.reference, 120) || null,
      reason: `Deposit ${ref} cancelled: ${reason}`.slice(0, 300),
      // Back the way it came: through Razorpay when it was paid by its link, else recorded as paid back by hand.
      throughGateway: input.refund?.throughGateway === true && deposit.refundsOnline,
      books: await moduleAvailableForTenant("accounting"),
      userId: input.userId,
    });
    if (!made.ok) return { ok: false, error: made.error };
    refundId = made.data.id;
  }
  const after = await depositView(deposit.id);
  const kept = round2(Math.max(0, after?.left ?? 0));
  await db.customerDeposit.update({ where: { id: deposit.id }, data: { status: "CANCELLED", cancelledAt: at, cancelReason: reason, keptAmount: new Prisma.Decimal(kept) } });
  await recordAudit({
    userId: input.userId,
    action: "UPDATE",
    entityType: "CustomerDeposit",
    entityId: deposit.id,
    entityLabel: `Deposit ${ref} cancelled: ${reason}. ${refund >= 0.01 ? `${formatMoney(refund, deposit.currency)} refunded` : "Nothing refunded"}${kept >= 0.01 ? `, ${formatMoney(kept, deposit.currency)} kept on account` : ""}. ${input.keepOverride !== undefined ? "Kept as decided by hand." : due.rule}`,
    subject: { companyId: deposit.companyId },
  });
  return { ok: true, refunded: refund, kept, refundId, deposit: (await depositView(deposit.id))! };
}

// ── Reading them ──────────────────────────────────────────────────────────────────────────────────────────────────────

export async function getDeposit(depositId: string): Promise<DepositView | null> {
  try {
    return await depositView(depositId);
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

/** The deposits asked for each of a module's records, newest first. */
export async function depositsFor(source: { type: string; ids: string[] }): Promise<Map<string, DepositView[]>> {
  const found = new Map<string, DepositView[]>();
  if (!source.ids.length) return found;
  let rows: DepositView[];
  try {
    rows = await depositViews({ sourceType: source.type, sourceId: { in: source.ids } });
  } catch (err) {
    if (notMigratedYet(err)) return found;
    throw err;
  }
  for (const d of rows) found.set(d.source!.id, [...(found.get(d.source!.id) ?? []), d]);
  return found;
}

/** A customer's paid deposits with money still on account — for a bill screen to settle. */
export async function openDepositsFor(companyId: string): Promise<DepositView[]> {
  try {
    return (await depositViews({ companyId, paymentId: { not: null } }, { createdAt: "asc" })).filter((d) => d.left >= 0.01);
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
}
