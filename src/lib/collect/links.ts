import { randomBytes } from "crypto";
import { Prisma, type PaymentGatewayProvider, type PaymentLink } from "@prisma/client";
import { db } from "@/lib/db";
import { GatewayError } from "@/lib/billing/gateway";
import { GATEWAY_NAMES, gatewayApi, roundIn, type GatewayLink } from "@/lib/collect/gateway-api";
import { gatewayFor, gatewayKeys } from "@/lib/collect/gateways";
import { invoiceBalance } from "@/lib/collect/balance";
import { chargeAfterPayment, chargeForDocument, chargesFor, chargeTotal, gatewayChargePercent, saveLinkCharge } from "@/lib/collect/charges";
import { advanceTotal, applyProformaAdvances, proformaAdvances } from "@/lib/receivables/proforma-advance";
import { postPaymentToLedger } from "@/lib/ledger/journal";
import { emitPaymentReceived } from "@/lib/automate/emit-records";
import { recordPaymentOnInvoice } from "@/lib/receivables/record";
import { lockSettlement } from "@/lib/finance/settlement-lock";
import { syncInvoiceStatus } from "@/lib/receivables/sync";
import { settlePromisesFor } from "@/lib/collections/promises";
import { ensureHeadOffice } from "@/lib/branches/identity";
import { automationUserId } from "@/lib/automation-user";
import { recordAudit } from "@/lib/audit";
import { notifyUser } from "@/lib/notify";
import { tenantOrigin } from "@/lib/tenancy/resolve";
import { getOrganisation } from "@/lib/organisation";
import { STILL_THERE } from "@/lib/contacts/left";
import { withConfirmed } from "@/lib/contacts/unconfirmed";
import { formatMoney, isBaseCurrency } from "@/lib/currency";
import { recordDepositLinkPayment } from "@/lib/deposits/record";
import { documentPath, tradeDocumentLabels } from "@/lib/trade-documents";
import { notMigratedYet } from "@/lib/not-migrated";
import { bankCurrencies } from "@/lib/finance/bank-currency";
import { rateFor } from "@/lib/finance/rates";
import { workspaceClock } from "@/lib/time/workspace";

/**
 * Pay-now links (owner, 23 Oct 2026): one for an invoice's whole balance, made in the business's own gateway
 * (src/lib/collect/gateway-api.ts), handed out by the invoice page, every reminder and the customer portal.
 *
 *   · One active link an invoice, for exactly its balance. A balance that has changed — part paid by hand —
 *     retires the old link before a new one is made, so a customer is never asked twice for the same money.
 *   · Paid is what the gateway says when asked with the business's keys — never what a notice says. A notice
 *     (src/app/api/collect/[provider]/route.ts) only makes us ask sooner; the sweep asks anyway.
 *   · A paid link is recorded once, as the Automation account, through the same path as Record payment
 *     (src/lib/receivables/record.ts): a payment, applied up to the invoice's balance, posted to the books,
 *     the promise to pay kept, and the salesperson told. Money beyond the balance stays on account.
 *   · An invoice in another currency (owner, 30 Oct 2026): a link in that currency for its balance in that
 *     currency, only where the gateway takes international payments (src/lib/collect/gateways.ts `gatewayFor`).
 *     Paid, it is a payment in that currency at the day's rate, and the existing settlement posts the realised
 *     exchange difference against the invoice's own rate. A gateway that reports a different currency from the
 *     one asked is never recorded by itself: the link is held for a person (`heldReason`).
 *   · A proforma (owner, 30 Nov 2026): a link for what is still to receive on it — its total less the advances against
 *     it — in rupees. Paid, the money is the proforma's advance (src/lib/receivables/proforma-advance.ts), applied to
 *     the tax invoice raised from it as any advance is.
 *   · A gateway charge (owner, 30 Nov 2026 — src/lib/collect/charges.ts): where an admin sets one, a rupee link adds
 *     that % of what is owed and GST on it, and the charge becomes a draft debit note once paid. With none set, and on
 *     a link in another currency, the link is for exactly what is owed.
 *   · A deposit's link (owner, 5 Dec 2026 — Phase 0 A, src/lib/deposits): money asked before there's an invoice, made by
 *     src/lib/deposits/server.ts, with no document. Asked about, swept and closed here like any other; paid, it's
 *     recorded as the deposit's payment on account (src/lib/deposits/record.ts). Every link with a document is as before.
 */

export const LINK_DAYS = 30;
/** A link this close to lapsing isn't handed out again: a reminder could reach someone after it lapsed. */
const FRESH_FOR_MS = 3 * 86_400_000;
/** How long the sweep leaves an open link before asking the gateway again. */
const RECHECK_MS = 10 * 60_000;

/** `charge` is the gateway charge and its GST within `amount` (src/lib/collect/charges.ts) — 0 for none. */
export type PayLink = { url: string; amount: number; currency: string; provider: PaymentGatewayProvider; expiresAt: Date | null; charge: number };
export type PayLinkResult = { ok: true; link: PayLink } | { ok: false; error: string };
export type LinkOutcome = "paid" | "open" | "expired" | "cancelled" | "missing" | "error";

const shape = (link: Pick<PaymentLink, "url" | "amount" | "currency" | "expiresAt">, provider: PaymentGatewayProvider, charge = 0): PayLink => ({
  url: link.url,
  amount: Number(link.amount),
  currency: link.currency,
  provider,
  expiresAt: link.expiresAt,
  charge,
});

/** A proforma that takes an advance — as src/actions/proforma-advance.ts records one by hand. */
const TAKES_ADVANCE = ["ISSUED", "ACCEPTED", "PARTIALLY_PAID", "PAID"];

/**
 * What a link for this document asks for, before any gateway charge: an issued invoice's (or debit note's) balance, or
 * what is still to receive on a live proforma — its total less the advances against it (owner, 30 Nov 2026).
 */
export async function owedOnDocument(documentId: string): Promise<{ owed: number; currency: string; proforma: boolean } | { error: string }> {
  const doc = await db.tradeDocument.findUnique({ where: { id: documentId }, select: { docType: true, status: true, total: true, currency: true } });
  if (doc?.docType === "PROFORMA") {
    if (!TAKES_ADVANCE.includes(doc.status)) return { error: doc.status === "DRAFT" ? "Issue the proforma before making a pay-now link for it." : "This proforma is no longer live, so it can't be paid online." };
    // An advance is in rupees (src/actions/proforma-advance.ts): another currency's is recorded and applied by hand.
    if (!isBaseCurrency(doc.currency)) return { error: `Pay-now links on a proforma are in rupees, and this one is in ${doc.currency}.` };
    const received = advanceTotal(await proformaAdvances(documentId), doc.currency);
    return { owed: Math.round((Number(doc.total) - received) * 100) / 100, currency: doc.currency, proforma: true };
  }
  const due = await invoiceBalance(documentId);
  if (!due) return { error: "Pay-now links are for issued tax invoices and proformas." };
  return { owed: due.balance, currency: due.currency, proforma: false };
}

async function noteGatewayError(gatewayId: string, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  await db.paymentGateway.update({ where: { id: gatewayId }, data: { lastError: message.slice(0, 500), checkedAt: new Date() } }).catch(() => {});
}

/** Who the link is made out to: the person who receives documents (else the primary contact), for the gateway's page. */
async function payer(companyId: string): Promise<{ email: string | null; phone: string | null }> {
  // Security audit round two, 13 Nov 2026 (R2-14): never somebody a website form added to the company and staff
  // haven't confirmed — anybody can type a customer's name (src/lib/contacts/unconfirmed.ts).
  const people = await withConfirmed((confirmed) =>
    db.contact.findMany({
      where: { companyId, ...STILL_THERE, ...confirmed },
      orderBy: [{ receivesDocuments: "desc" }, { isPrimary: "desc" }, { name: "asc" }],
      select: { email: true, phone: true },
      take: 20,
    }),
  );
  const withEmail = people.find((p) => p.email?.trim());
  const withPhone = withEmail?.phone?.trim() ? withEmail : people.find((p) => p.phone?.trim());
  return { email: withEmail?.email?.trim() ?? null, phone: withPhone?.phone?.trim() ?? null };
}

/**
 * The link to pay this invoice's balance: the open one if it's still right, else a new one. `by` is whoever
 * asked — a person, or null for a reminder or the portal.
 */
export async function payLinkFor(invoiceId: string, by: string | null, depth = 0): Promise<PayLinkResult> {
  const owing = await owedOnDocument(invoiceId);
  if ("error" in owing) return { ok: false, error: owing.error };
  const due = { balance: owing.owed, currency: owing.currency };
  // An invoice in another currency is paid in it, where the gateway takes international payments (owner, 30 Oct 2026).
  const chosen = await gatewayFor(due.currency);
  if (!chosen.ok) return { ok: false, error: chosen.error };
  const gateway = chosen.gateway;
  const balance = roundIn(due.balance, due.currency);
  if (balance < 1) return { ok: false, error: owing.proforma ? "The whole proforma has been received already." : "Nothing is left to pay on this invoice." };
  // The gateway charge on top, where an admin set one (src/lib/collect/charges.ts): rupee links only.
  const charge = await chargeForDocument(invoiceId, balance, due.currency, await gatewayChargePercent());
  const asked = roundIn(balance + chargeTotal(charge), due.currency);
  // A payment the gateway took but we wouldn't record (another currency than asked) waits for a person: until the
  // balance moves — they record it by hand, or settle it otherwise — no new link asks the customer again.
  const held = await heldLinkFor(invoiceId);
  if (held && (Math.abs(held.amount - balance) < 0.005 || Math.abs(held.amount - asked) < 0.005)) return { ok: false, error: held.reason };

  const open = await db.paymentLink.findMany({ where: { documentId: invoiceId, status: "ACTIVE" }, orderBy: { createdAt: "desc" } });
  const right = open.find(
    (l) =>
      l.gatewayId === gateway.id &&
      l.currency === due.currency &&
      Math.abs(Number(l.amount) - asked) < 0.005 &&
      (!l.expiresAt || l.expiresAt.getTime() - Date.now() > FRESH_FOR_MS),
  );
  if (right) return { ok: true, link: shape(right, gateway.provider, chargeTotal((await chargesFor([right.id])).get(right.id) ?? null)) };
  // Any other open link is retired first. One paid in between is recorded instead, and the balance read again.
  for (const link of open) {
    const outcome = await retireLink(link.id);
    if (outcome === "paid") return depth < 3 ? payLinkFor(invoiceId, by, depth + 1) : { ok: false, error: "A payment just came in for this invoice. Try again in a moment." };
    if (outcome === "error") return { ok: false, error: "An earlier link for this invoice couldn't be closed at the gateway, so a new one wasn't made. Try again in a few minutes." };
  }

  const keys = await gatewayKeys(gateway.id);
  if (!keys) return { ok: false, error: "The gateway's keys are missing. An admin reconnects it under Settings › Payment collection." };
  const doc = await db.tradeDocument.findUnique({ where: { id: invoiceId }, select: { docType: true, docNumber: true, companyId: true, company: { select: { name: true } } } });
  if (!doc) return { ok: false, error: "That invoice no longer exists." };
  const [contact, org, origin] = await Promise.all([payer(doc.companyId), getOrganisation(), tenantOrigin().catch(() => null)]);
  const number = doc.docNumber ?? "INVOICE";
  const reference = `${number.replace(/[^A-Za-z0-9]/g, "-").slice(0, 30)}-${randomBytes(4).toString("hex")}`;
  const expiresAt = new Date(Date.now() + LINK_DAYS * 86_400_000);
  let made: GatewayLink;
  try {
    made = await gatewayApi(keys.provider).create(keys, {
      reference,
      amount: asked,
      currency: due.currency,
      purpose: `${tradeDocumentLabels[doc.docType]} ${number} from ${org.tradeName || org.legalName || "us"}${charge ? `, with ${charge.percent}% gateway charges and GST` : ""}`,
      customer: { name: doc.company.name, email: contact.email, phone: contact.phone },
      expiresAt,
      // Cashfree is told where to say it was paid; it takes only https. Razorpay's is set on its dashboard.
      notifyUrl: origin?.startsWith("https://") ? `${origin}/api/collect/cashfree` : null,
      notes: { invoice: number, deskzo_invoice: invoiceId },
    });
  } catch (err) {
    await noteGatewayError(gateway.id, err);
    return { ok: false, error: err instanceof GatewayError ? err.message : "The gateway couldn't make the link just now. Try again in a few minutes." };
  }
  const row = await db.paymentLink.create({
    data: {
      gatewayId: gateway.id,
      documentId: invoiceId,
      companyId: doc.companyId,
      providerLinkId: made.providerLinkId,
      url: made.url,
      amount: asked,
      currency: due.currency,
      expiresAt,
      createdByUserId: by,
    },
  });
  if (charge) await saveLinkCharge(row.id, charge);
  await recordAudit({
    userId: by ?? (await automationUserId()),
    action: "CREATE",
    entityType: "TradeDocument",
    entityId: invoiceId,
    entityLabel: `Pay-now link for ${formatMoney(asked, due.currency)} on ${number}${charge ? ` (${formatMoney(chargeTotal(charge), due.currency)} of it gateway charges and GST)` : ""}, through ${GATEWAY_NAMES[keys.provider]}`,
  });
  return { ok: true, link: shape(row, gateway.provider, chargeTotal(charge)) };
}

/** Records a paid link's payment, once: the claim and the payment are one transaction. Null when another run got there first. */
async function recordLinkPayment(
  link: Pick<PaymentLink, "id" | "providerLinkId" | "currency"> & { documentId: string; gateway: { provider: PaymentGatewayProvider; bankAccountId: string | null } },
  remote: GatewayLink,
): Promise<string | null> {
  const doc = await db.tradeDocument.findUnique({
    where: { id: link.documentId },
    select: {
      id: true,
      docType: true,
      docNumber: true,
      companyId: true,
      branchId: true,
      salespersonId: true,
      exchangeRate: true,
      company: { select: { name: true, ownerUserId: true, assignedToUserId: true } },
    },
  });
  if (!doc) return null;
  const proforma = doc.docType === "PROFORMA";
  const [branchId, userId] = await Promise.all([doc.branchId ? Promise.resolve(doc.branchId) : ensureHeadOffice().then((b) => b.id), automationUserId()]);
  const first = remote.payments[0];
  const paidAt = first?.at ?? new Date();
  // The payment is in the link's currency — the invoice's (owner, 30 Oct 2026); confirmLink held any link the gateway
  // reported in another.
  const currency = link.currency;
  const amount = roundIn(remote.amountPaid, currency);
  const name = GATEWAY_NAMES[link.gateway.provider];
  // At the day's rate where it came in. The invoice's own rate stands in where no rate is known for the day (none
  // kept and none to be looked up): the payment is then recorded with no exchange difference, rather than not at
  // all — whoever reconciles the gateway's settlement corrects the rate as on any payment.
  let rate = 1;
  if (!isBaseCurrency(currency)) {
    const day = (await workspaceClock()).calendarDate(paidAt).toISOString().slice(0, 10);
    const known = await rateFor(currency, day).catch(() => null);
    rate = known?.rate ?? (Number(doc.exchangeRate) || 1);
  }
  // Rupees never land in a foreign-currency (EEFC) account (owner, 30 Oct 2026): a gateway pointed at one pays into the default.
  // The same holds for a link paid in dollars or yen: an Indian gateway converts and settles rupees to the business, so
  // the payment — in the invoice's currency, at the day's rate — goes to a rupee account all the same.
  const gatewayBank = link.gateway.bankAccountId;
  const bankAccountId = gatewayBank && (await bankCurrencies([gatewayBank])).get(gatewayBank) ? null : gatewayBank;

  const payment = await db.$transaction(async (tx) => {
    const claimed = await tx.paymentLink.updateMany({
      where: { id: link.id, status: "ACTIVE", paymentId: null },
      data: { status: "PAID", paidAt, providerPaymentId: first?.id ?? null, checkedAt: new Date() },
    });
    if (claimed.count !== 1) return null;
    // Settled up to what's left now; more than that stays on account. Read under the invoice's settlement lock
    // (security audit, 11 Nov 2026, SEC-12), so a payment recorded by hand at the same moment isn't counted twice.
    // A proforma's link: all of it the proforma's advance, on account until its tax invoice takes it — as an advance
    // recorded by hand is (src/actions/proforma-advance.ts).
    if (proforma) {
      const made = await tx.payment.create({
        data: {
          companyId: doc.companyId,
          branchId,
          amount: new Prisma.Decimal(amount),
          paidOn: paidAt,
          method: first?.method ?? "OTHER",
          reference: first?.id ?? link.providerLinkId,
          notes: `Advance against proforma ${doc.docNumber ?? ""}, paid online through ${name} by its pay-now link.`,
          bankAccountId,
          recordedByUserId: userId,
        },
        select: { id: true },
      });
      await tx.proformaAdvance.create({ data: { paymentId: made.id, proformaId: doc.id } });
      await postPaymentToLedger(tx, made.id, userId);
      await emitPaymentReceived(tx, made.id, userId);
      await tx.paymentLink.update({ where: { id: link.id }, data: { paymentId: made.id } });
      return { id: made.id, applied: 0 };
    }
    await lockSettlement(tx, { documents: [doc.id] });
    const due = await invoiceBalance(doc.id, tx);
    const applied = roundIn(Math.max(0, Math.min(amount, due?.balance ?? 0)), currency);
    const made = await recordPaymentOnInvoice(tx, {
      invoiceId: doc.id,
      companyId: doc.companyId,
      branchId,
      amount,
      applied,
      currency,
      rate,
      paidOn: paidAt,
      method: first?.method ?? "OTHER",
      reference: first?.id ?? link.providerLinkId,
      notes: `Paid online through ${name}, by the pay-now link for ${doc.docNumber ?? "the invoice"}.`,
      bankAccountId,
      userId,
    });
    await tx.paymentLink.update({ where: { id: link.id }, data: { paymentId: made.id } });
    return { id: made.id, applied };
  });
  if (!payment) return null;

  if (proforma) {
    // An invoice raised from the proforma and issued already takes it now, as one recorded by hand does; then its charge.
    const issued = await db.tradeDocument.findMany({
      where: { sourceDocumentId: doc.id, docType: "INVOICE", status: { in: ["ISSUED", "PARTIALLY_PAID"] } },
      orderBy: { issueDate: "asc" },
      select: { id: true },
    });
    for (const invoice of issued) await applyProformaAdvances(invoice.id, userId).catch(() => undefined);
    if (issued[0]) await chargeAfterPayment(link.id, issued[0].id);
  } else {
    await syncInvoiceStatus(doc.id);
    await settlePromisesFor({ documentIds: [doc.id] }).catch(() => undefined);
    // The gateway charge paid with it: on account now, a draft debit note for someone to issue.
    if (doc.docType === "INVOICE") await chargeAfterPayment(link.id, doc.id);
  }
  const extra = roundIn(amount - payment.applied, currency);
  await recordAudit({
    userId,
    action: "CREATE",
    entityType: "Payment",
    entityId: payment.id,
    entityLabel: proforma
      ? `${formatMoney(amount, currency)} paid online through ${name} as an advance against proforma ${doc.docNumber ?? ""}`
      : `${formatMoney(amount, currency)} paid online through ${name} against ${doc.docNumber ?? "an invoice"}${extra > 0 ? ` — ${formatMoney(extra, currency)} more than was left, kept on account` : ""}`,
    subject: { companyId: doc.companyId },
  });
  // The salesperson and whoever looks after the account are told, once each.
  const told = [...new Set([doc.salespersonId, doc.company.assignedToUserId ?? doc.company.ownerUserId].filter((id): id is string => !!id))];
  for (const person of told) {
    await notifyUser({
      userId: person,
      type: "PAYMENT_RECEIVED_ONLINE",
      title: `${formatMoney(amount, currency)} paid online`,
      message: `${doc.company.name} paid ${doc.docNumber ?? "an invoice"} through ${name}.`,
      link: documentPath(doc.id),
    });
  }
  return payment.id;
}

/** Asks the gateway where a link stands, and acts on it: records a payment, or notes it lapsed or was closed. */
export async function confirmLink(linkId: string): Promise<LinkOutcome> {
  const link = await db.paymentLink.findUnique({
    where: { id: linkId },
    select: { id: true, status: true, documentId: true, providerLinkId: true, currency: true, gatewayId: true, gateway: { select: { provider: true, bankAccountId: true } } },
  });
  if (!link) return "missing";
  if (link.status !== "ACTIVE") return link.status === "PAID" ? "paid" : link.status === "EXPIRED" ? "expired" : "cancelled";
  const keys = await gatewayKeys(link.gatewayId);
  if (!keys) return "error";
  let remote: GatewayLink;
  try {
    remote = await gatewayApi(keys.provider).fetch(keys, link.providerLinkId, link.currency);
  } catch (err) {
    await db.paymentLink.update({ where: { id: link.id }, data: { checkedAt: new Date() } });
    await noteGatewayError(link.gatewayId, err);
    return "error";
  }
  if (remote.amountPaid > 0 && (remote.status === "PAID" || remote.status === "PARTIALLY_PAID")) {
    // A deposit's link (Phase 0 A): no document — recorded, or held, as the deposit's payment.
    if (link.documentId === null) return (await recordDepositLinkPayment(link.id, remote)) ? "paid" : "error";
    const forDocument = { ...link, documentId: link.documentId };
    // Paid in a currency other than the one asked (owner, 30 Oct 2026): the amount can't be trusted as the invoice's,
    // so it isn't recorded by itself — held for a person, as a payment nobody can state isn't guessed at.
    if (remote.currency && remote.currency !== link.currency) {
      return (await holdLinkPayment(forDocument, remote)) ? "paid" : "error";
    }
    await recordLinkPayment(forDocument, remote);
    return "paid";
  }
  if (remote.status === "EXPIRED" || remote.status === "CANCELLED") {
    await db.paymentLink.updateMany({ where: { id: link.id, status: "ACTIVE" }, data: { status: remote.status, checkedAt: new Date() } });
    return remote.status === "EXPIRED" ? "expired" : "cancelled";
  }
  await db.paymentLink.update({ where: { id: link.id }, data: { checkedAt: new Date() } });
  return "open";
}

/**
 * A paid link not recorded (owner, 30 Oct 2026): the gateway says it was paid in another currency than the link's.
 * Marked paid with no payment and the reason, so the sweep stops asking and no new link asks the customer again;
 * the salesperson and whoever looks after the account are told to check it and record it by hand. False where the
 * workspace can't hold it yet (not migrated) — the link stays open and the gateway's answer is noted on it.
 */
async function holdLinkPayment(
  link: Pick<PaymentLink, "id" | "currency" | "gatewayId"> & { documentId: string; gateway: { provider: PaymentGatewayProvider } },
  remote: GatewayLink,
): Promise<boolean> {
  const name = GATEWAY_NAMES[link.gateway.provider];
  const first = remote.payments[0];
  const reported = remote.currency ?? link.currency;
  const reason = `${name} reports this invoice's pay-now link paid in ${reported} (${formatMoney(remote.amountPaid, reported)}), but the link was for ${link.currency}. It wasn't recorded by itself: check the payment at ${name} and record it by hand.`;
  let claimed: number;
  try {
    claimed = (
      await db.paymentLink.updateMany({
        where: { id: link.id, status: "ACTIVE", paymentId: null },
        data: { status: "PAID", paidAt: first?.at ?? new Date(), providerPaymentId: first?.id ?? null, checkedAt: new Date(), heldReason: reason },
      })
    ).count;
  } catch (err) {
    if (!notMigratedYet(err)) throw err;
    await db.paymentLink.update({ where: { id: link.id }, data: { checkedAt: new Date() } });
    await noteGatewayError(link.gatewayId, new Error(reason));
    return false;
  }
  if (claimed !== 1) return true;
  const doc = await db.tradeDocument.findUnique({
    where: { id: link.documentId },
    select: { docNumber: true, salespersonId: true, company: { select: { name: true, ownerUserId: true, assignedToUserId: true } } },
  });
  const userId = await automationUserId();
  await recordAudit({ userId, action: "UPDATE", entityType: "TradeDocument", entityId: link.documentId, entityLabel: `Pay-now link held, not recorded: ${reason}` });
  const told = [...new Set([doc?.salespersonId, doc?.company.assignedToUserId ?? doc?.company.ownerUserId].filter((id): id is string => !!id))];
  for (const person of told) {
    await notifyUser({
      userId: person,
      type: "PAYMENT_RECEIVED_ONLINE",
      title: `Paid online in ${reported} — needs checking`,
      message: `${doc?.company.name ?? "A customer"} paid ${doc?.docNumber ?? "an invoice"} through ${name} in ${reported}, not ${link.currency}. Check it and record the payment by hand.`,
      link: documentPath(link.documentId),
    });
  }
  return true;
}

/** The link on an invoice held for a person, if any — its amount and why — for the invoice page and payLinkFor. */
export async function heldLinkFor(invoiceId: string): Promise<{ amount: number; currency: string; reason: string } | null> {
  try {
    const row = await db.paymentLink.findFirst({
      where: { documentId: invoiceId, status: "PAID", paymentId: null, heldReason: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { amount: true, currency: true, heldReason: true },
    });
    return row ? { amount: Number(row.amount), currency: row.currency, reason: row.heldReason ?? "" } : null;
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

/** Closes an open link at the gateway — unless it turns out to have been paid, which is recorded instead. */
export async function retireLink(linkId: string): Promise<LinkOutcome> {
  const before = await confirmLink(linkId);
  if (before !== "open") return before === "error" ? "error" : before;
  const link = await db.paymentLink.findUnique({ where: { id: linkId }, select: { gatewayId: true, providerLinkId: true } });
  const keys = link ? await gatewayKeys(link.gatewayId) : null;
  if (!link || !keys) return "error";
  try {
    await gatewayApi(keys.provider).cancel(keys, link.providerLinkId);
  } catch (err) {
    // It may have been paid in the moment between: asked once more before giving up.
    const again = await confirmLink(linkId);
    if (again === "paid" || again === "expired" || again === "cancelled") return again;
    await noteGatewayError(link.gatewayId, err);
    return "error";
  }
  await db.paymentLink.updateMany({ where: { id: linkId, status: "ACTIVE" }, data: { status: "CANCELLED", checkedAt: new Date() } });
  return "cancelled";
}

/**
 * Every few minutes (src/lib/marketing/heartbeat.ts): open links asked about again — the ones whose notice
 * never came — and a link whose invoice was since settled some other way closed, so it can't be paid twice.
 */
export async function sweepPayLinks(now: Date = new Date(), limit = 40): Promise<{ checked: number; paid: number; retired: number }> {
  const report = { checked: 0, paid: 0, retired: 0 };
  let rows: { id: string; documentId: string | null; amount: unknown }[];
  try {
    rows = await db.paymentLink.findMany({
      where: { status: "ACTIVE", OR: [{ checkedAt: null }, { checkedAt: { lt: new Date(now.getTime() - RECHECK_MS) } }] },
      orderBy: [{ checkedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
      take: limit,
      select: { id: true, documentId: true, amount: true },
    });
  } catch (err) {
    if (notMigratedYet(err)) return report;
    throw err;
  }
  for (const row of rows) {
    report.checked += 1;
    const outcome = await confirmLink(row.id);
    if (outcome === "paid") {
      report.paid += 1;
      continue;
    }
    if (outcome !== "open") continue;
    // A deposit's link has no document to have been settled; src/lib/deposits closes it when the deposit is.
    if (!row.documentId) continue;
    // Against what the link asked before its gateway charge (src/lib/collect/charges.ts).
    const owing = await owedOnDocument(row.documentId);
    const asked = Number(row.amount) - chargeTotal((await chargesFor([row.id])).get(row.id) ?? null);
    if ("error" in owing || owing.owed < asked - 0.005) {
      if ((await retireLink(row.id)) === "cancelled") report.retired += 1;
    }
  }
  return report;
}

/** The open link for an invoice, for its page — without asking the gateway. */
export async function openLinkFor(invoiceId: string): Promise<(PayLink & { createdAt: Date }) | null> {
  try {
    const link = await db.paymentLink.findFirst({
      where: { documentId: invoiceId, status: "ACTIVE" },
      orderBy: { createdAt: "desc" },
      select: { id: true, url: true, amount: true, currency: true, expiresAt: true, createdAt: true, gateway: { select: { provider: true } } },
    });
    if (!link) return null;
    const charge = chargeTotal((await chargesFor([link.id])).get(link.id) ?? null);
    return { ...shape(link, link.gateway.provider, charge), createdAt: link.createdAt };
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}
