import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { partyDetails } from "@/lib/proposals/party";
import { tradeDocumentSchema } from "@/lib/validation/trade-document";
import { createDraftDocument } from "@/lib/documents/create-draft";
import { workspaceClock } from "@/lib/time/workspace";
import { formatMoney, isBaseCurrency } from "@/lib/currency";
import { lockSettlement } from "@/lib/finance/settlement-lock";
import { takenFromPayment } from "@/lib/ledger/posting";
import { refundedFrom } from "@/lib/receivables/refunded";
import { syncInvoiceStatus } from "@/lib/receivables/sync";
import { automationUserId } from "@/lib/automation-user";
import { recordAudit } from "@/lib/audit";
import { notifyUser } from "@/lib/notify";
import { documentPath } from "@/lib/trade-documents";
import { computeDocument, type SupplyType } from "@/lib/gst-engine";
import { branchIdentity } from "@/lib/branches/identity";

/**
 * Gateway charges on pay-now links (owner, 30 Nov 2026: "there should be option to add payment gateway charges like 2% -
 * 3% etc which Payment gateway charges from customer"). Off unless an admin sets a % under Settings › Payment collection.
 *
 *   · The link asks for what is owed plus the charge (that % of it) plus GST on the charge at 18% — the owner's choice of
 *     "income + 18% GST". Rupee links only: a link in another currency is for exactly what is owed, as before.
 *   · Paid, the money is recorded as it always was — applied to the invoice up to its balance, the rest on account; for
 *     a proforma, all of it as the proforma's advance. The charge is then raised as a DRAFT debit note against the tax
 *     invoice ("Payment gateway charges", 18%, the invoice's main HSN/SAC), as "Charge interest" raises one
 *     (src/lib/collect/charge.ts): never issued here — somebody checks it and issues it, which numbers it, posts the
 *     income and output GST, and files it with GSTR-1 like any debit note. When it is issued, the money already received
 *     for it is applied to it (`applyChargePayment`, called from issueTradeDocument).
 *   · A proforma's link has no tax invoice yet: its charge waits until the invoice raised from that proforma is issued,
 *     and the debit note is drafted against that invoice then (`draftProformaCharges`).
 */

export const CHARGE_LINE = "Payment gateway charges";
/** GST on the charge (owner, 30 Nov 2026). */
export const CHARGE_TAX_RATE = 18;
/** The most a link may add, so a typo (20 for 2.0) can't ask a customer for a fifth more. */
export const MAX_CHARGE_PERCENT = 10;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The % set under Settings › Payment collection; 0 for none, and for a workspace not migrated yet. */
export async function gatewayChargePercent(): Promise<number> {
  try {
    const row = await db.collectionSettings.findUnique({ where: { id: "default" }, select: { gatewayChargePercent: true } });
    const n = Number(row?.gatewayChargePercent ?? 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch (err) {
    if (notMigratedYet(err)) return 0;
    throw err;
  }
}

/** Saves it; 0 switches it off. The caller has checked who may. */
export async function saveGatewayChargePercent(percent: number, userId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!Number.isFinite(percent) || percent < 0 || percent > MAX_CHARGE_PERCENT) {
    return { ok: false, error: `The gateway charge is a % between 0 and ${MAX_CHARGE_PERCENT}.` };
  }
  const value = percent > 0 ? new Prisma.Decimal(round2(percent)) : null;
  try {
    await db.collectionSettings.upsert({
      where: { id: "default" },
      create: { id: "default", gatewayChargePercent: value, updatedByUserId: userId },
      update: { gatewayChargePercent: value, updatedByUserId: userId },
      select: { id: true },
    });
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: "This workspace is still being updated for gateway charges. Try again in a few minutes." };
    throw err;
  }
  return { ok: true };
}

export type LinkCharge = { percent: number; charge: number; taxRatePercent: number; tax: number };

/** What a link for `owed` adds at `percent`: the charge and its GST. Null for none — no %, nothing owed, not rupees. */
export function chargeOn(owed: number, percent: number, currency: string): LinkCharge | null {
  if (!(percent > 0) || !(owed > 0) || !isBaseCurrency(currency)) return null;
  const charge = round2((owed * percent) / 100);
  if (charge < 0.01) return null;
  return { percent, charge, taxRatePercent: CHARGE_TAX_RATE, tax: round2((charge * CHARGE_TAX_RATE) / 100) };
}

/** The charge and its GST together. */
export const chargeTotal = (c: LinkCharge | null) => (c ? round2(c.charge + c.tax) : 0);

/**
 * `chargeOn` for this document's link, with `tax` made exactly what its debit note will carry on top of the charge — the
 * GST split as the document's own lines are (CGST+SGST or IGST, each rounded), and the whole-rupee round-off where the
 * branch rounds totals. So the money received for the charge is exactly the note's total, and nothing is left on account.
 */
export async function chargeForDocument(documentId: string, owed: number, currency: string, percent: number): Promise<LinkCharge | null> {
  const c = chargeOn(owed, percent, currency);
  if (!c) return null;
  const doc = await db.tradeDocument.findUnique({ where: { id: documentId }, select: { branchId: true, lines: { select: { igstAmount: true } } } });
  const supplyType: SupplyType = doc?.lines.some((l) => Number(l.igstAmount) > 0) ? "INTER_STATE" : "INTRA_STATE";
  const identity = await branchIdentity(doc?.branchId ?? null);
  const note = computeDocument([{ quantity: 1, unitPrice: c.charge, discountMode: "PERCENT", discountValue: 0, taxRatePercent: c.taxRatePercent }], supplyType, {
    roundOff: identity.roundOffTotals,
  });
  return { ...c, tax: round2(note.total - c.charge) };
}

/** The charge recorded on these links, by link. Empty for a workspace not migrated yet. */
export async function chargesFor(linkIds: string[]): Promise<Map<string, LinkCharge & { debitNoteId: string | null }>> {
  if (!linkIds.length) return new Map();
  try {
    const rows = await db.paymentLinkCharge.findMany({ where: { linkId: { in: linkIds } } });
    return new Map(
      rows.map((r) => [r.linkId, { percent: Number(r.percent), charge: Number(r.charge), taxRatePercent: Number(r.taxRatePercent), tax: Number(r.tax), debitNoteId: r.debitNoteId }]),
    );
  } catch (err) {
    if (notMigratedYet(err)) return new Map();
    throw err;
  }
}

/** Records the charge a link was made with. */
export async function saveLinkCharge(linkId: string, c: LinkCharge): Promise<void> {
  await db.paymentLinkCharge.create({
    data: { linkId, percent: new Prisma.Decimal(c.percent), charge: new Prisma.Decimal(c.charge), taxRatePercent: new Prisma.Decimal(c.taxRatePercent), tax: new Prisma.Decimal(c.tax) },
  });
}

/**
 * The draft debit note for a paid link's charge, against `invoiceId` — once: a charge that has one already keeps it.
 * Its id, or why not (told to the people looking after the account, who can raise it by hand).
 */
export async function draftChargeDebitNote(linkId: string, invoiceId: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const c = (await chargesFor([linkId])).get(linkId);
  if (!c) return { ok: false, error: "No charge on that link." };
  if (c.debitNoteId) return { ok: true, id: c.debitNoteId };
  const link = await db.paymentLink.findUnique({ where: { id: linkId }, select: { documentId: true, document: { select: { docNumber: true, docType: true } } } });
  const invoice = await db.tradeDocument.findUnique({
    where: { id: invoiceId },
    select: {
      docType: true,
      docNumber: true,
      companyId: true,
      currency: true,
      salespersonId: true,
      company: { select: { name: true } },
      location: { select: { id: true, address: true, city: true, state: true, pincode: true, country: true, gstNumber: true, gstTreatment: true } },
      lines: { select: { hsnCode: true, taxableValue: true } },
    },
  });
  if (!invoice || invoice.docType !== "INVOICE") return { ok: false, error: "The charge goes on a debit note against a tax invoice." };
  if (!invoice.location) return { ok: false, error: "The invoice has no customer site to raise the debit note to." };
  const party = partyDetails(invoice.location, invoice.company.name);
  if (!party.ok) return party;
  // The supply's own code, as interest is charged (src/lib/collect/charge.ts): the charge goes with what was sold.
  const main = [...invoice.lines].sort((a, b) => Number(b.taxableValue) - Number(a.taxableValue))[0];
  const paidFor = link?.document?.docType === "PROFORMA" ? `proforma ${link.document?.docNumber ?? ""}`.trim() : (invoice.docNumber ?? "the invoice");
  const issueDate = (await workspaceClock()).today();

  const parsed = tradeDocumentSchema.safeParse({
    docType: "DEBIT_NOTE",
    companyId: invoice.companyId,
    locationId: party.data.locationId,
    docNumber: "",
    placeOfSupplyCode: party.data.placeOfSupplyCode,
    gstTreatment: party.data.gstTreatment,
    buyerGstin: party.data.gstin,
    reverseCharge: false,
    currency: "INR",
    exchangeRate: 1,
    issueDate,
    dueDate: "",
    validUntil: "",
    reference: `Against ${invoice.docNumber ?? "the invoice"}`.slice(0, 120),
    salespersonId: invoice.salespersonId ?? "",
    notes: `Payment gateway charges of ${c.percent}% on the online payment for ${paidFor}, with GST at ${c.taxRatePercent}%. Already received with that payment.`,
    terms: "",
    dispatchFromAddress: "",
    billing: party.data.address,
    shippingSameAsBilling: true,
    shipping: party.data.address,
    shippingGstin: "",
    shippingCharge: 0,
    shippingTaxRatePercent: 0,
    withholdingMode: "NONE",
    withholdingSection: "",
    withholdingRatePercent: 0,
    adjustmentLabel: "",
    adjustment: 0,
    sourceDocumentId: "",
    leadId: "",
    againstDocumentId: invoiceId,
    lines: [
      {
        itemId: "",
        companyProductId: "",
        name: CHARGE_LINE,
        description: `${c.percent}% for paying ${paidFor} online`,
        servicePeriodFrom: "",
        servicePeriodTo: "",
        hsnCode: main?.hsnCode ?? "",
        unit: "",
        quantity: 1,
        unitPrice: c.charge,
        discountMode: "PERCENT",
        discountValue: 0,
        taxRatePercent: c.taxRatePercent,
      },
    ],
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "The debit note didn't validate." };
  const actor = await automationUserId();
  const made = await createDraftDocument({ id: actor }, parsed.data, "MANUAL");
  if (!made.ok) return made;
  await db.paymentLinkCharge.update({ where: { linkId }, data: { debitNoteId: made.data.id } });
  await recordAudit({
    userId: actor,
    action: "CREATE",
    entityType: "TradeDocument",
    entityId: made.data.id,
    entityLabel: `Draft debit note for ${formatMoney(chargeTotal(c), "INR")} of payment gateway charges, paid online with ${paidFor}`,
  });
  return { ok: true, id: made.data.id };
}

/**
 * Drafts the debit note for a paid link's charge, and tells whoever looks after the invoice to issue it — or, where it
 * couldn't be drafted, to raise it by hand. Never throws: the payment is recorded whatever happens here.
 */
export async function chargeAfterPayment(linkId: string, invoiceId: string): Promise<void> {
  try {
    const c = (await chargesFor([linkId])).get(linkId);
    if (!c) return;
    const made = await draftChargeDebitNote(linkId, invoiceId);
    const invoice = await db.tradeDocument.findUnique({
      where: { id: invoiceId },
      select: { docNumber: true, salespersonId: true, company: { select: { name: true, ownerUserId: true, assignedToUserId: true } } },
    });
    const told = [...new Set([invoice?.salespersonId, invoice?.company.assignedToUserId ?? invoice?.company.ownerUserId].filter((id): id is string => !!id))];
    const amount = formatMoney(chargeTotal(c), "INR");
    for (const person of told) {
      await notifyUser({
        userId: person,
        type: "PAYMENT_RECEIVED_ONLINE",
        title: made.ok ? `Issue the debit note for ${amount} of gateway charges` : `Raise a debit note for ${amount} of gateway charges`,
        message: made.ok
          ? `${invoice?.company.name ?? "The customer"} paid gateway charges online with ${invoice?.docNumber ?? "an invoice"}. A draft debit note is ready: issue it and the money already received is applied to it.`
          : `${invoice?.company.name ?? "The customer"} paid gateway charges online with ${invoice?.docNumber ?? "an invoice"}, but the debit note couldn't be drafted (${made.error}). Raise it by hand; the money is on their account.`,
        link: documentPath(made.ok ? made.id : invoiceId),
      });
    }
  } catch (err) {
    console.error("[collect] drafting the gateway charge's debit note failed", err);
  }
}

/**
 * A tax invoice raised from a proforma has been issued: each charge paid with that proforma's links, not yet on a debit
 * note, gets its draft now, against this invoice. Called from issueTradeDocument after the advances are applied.
 */
export async function draftProformaCharges(invoiceId: string): Promise<number> {
  const invoice = await db.tradeDocument.findUnique({ where: { id: invoiceId }, select: { docType: true, sourceDocument: { select: { id: true, docType: true } } } });
  if (invoice?.docType !== "INVOICE" || invoice.sourceDocument?.docType !== "PROFORMA") return 0;
  const links = await db.paymentLink.findMany({ where: { documentId: invoice.sourceDocument.id, status: "PAID", paymentId: { not: null } }, select: { id: true } });
  const charges = await chargesFor(links.map((l) => l.id));
  let drafted = 0;
  for (const [linkId, c] of charges) {
    if (c.debitNoteId) continue;
    await chargeAfterPayment(linkId, invoiceId);
    drafted += 1;
  }
  return drafted;
}

/**
 * A debit note has been issued: where it is a link's gateway charge, what is still unapplied of the payment that link
 * recorded is applied to it, up to what the note is owed. Never throws: the note is issued already, and the money can
 * always be applied by hand.
 */
export async function applyChargePayment(debitNoteId: string, userId: string): Promise<{ applied: number }> {
  try {
    let rows: { linkId: string }[];
    try {
      rows = await db.paymentLinkCharge.findMany({ where: { debitNoteId }, select: { linkId: true } });
    } catch (err) {
      if (notMigratedYet(err)) return { applied: 0 };
      throw err;
    }
    if (!rows.length) return { applied: 0 };
    const links = await db.paymentLink.findMany({ where: { id: { in: rows.map((r) => r.linkId) }, paymentId: { not: null } }, select: { paymentId: true } });
    const paymentIds = links.map((l) => l.paymentId!).filter(Boolean);
    if (!paymentIds.length) return { applied: 0 };

    const note = await db.tradeDocument.findUnique({ where: { id: debitNoteId }, select: { companyId: true, status: true, total: true, docNumber: true } });
    if (!note || note.status === "DRAFT" || note.status === "CANCELLED") return { applied: 0 };

    const total = await db.$transaction(async (tx) => {
      await lockSettlement(tx, { documents: [debitNoteId], payments: paymentIds });
      const now = await tx.tradeDocument.findUnique({ where: { id: debitNoteId }, select: { total: true, payments: { select: { amount: true } } } });
      let owed = round2(Number(now?.total ?? 0) - (now?.payments ?? []).reduce((t, p) => t + Number(p.amount), 0));
      let applied = 0;
      for (const paymentId of paymentIds) {
        if (owed < 0.01) break;
        const payment = await tx.payment.findUnique({
          where: { id: paymentId },
          select: { amount: true, currency: true, companyId: true, direction: true, allocations: { select: { amount: true, paymentAmount: true } } },
        });
        if (!payment || payment.companyId !== note.companyId || payment.direction !== "RECEIVED" || !isBaseCurrency(payment.currency)) continue;
        const refunded = (await refundedFrom([paymentId], tx)).get(paymentId) ?? 0;
        const left = round2(Number(payment.amount) - payment.allocations.reduce((t, a) => t + takenFromPayment(a), 0) - refunded);
        const amount = round2(Math.min(left, owed));
        if (amount < 0.01) continue;
        await tx.paymentAllocation.create({ data: { paymentId, documentId: debitNoteId, amount: new Prisma.Decimal(amount), allocatedByUserId: userId } });
        applied = round2(applied + amount);
        owed = round2(owed - amount);
      }
      return applied;
    });
    if (total > 0) {
      await syncInvoiceStatus(debitNoteId);
      await recordAudit({
        userId,
        action: "UPDATE",
        entityType: "TradeDocument",
        entityId: debitNoteId,
        entityLabel: `${formatMoney(total, "INR")} of the online payment applied to debit note ${note.docNumber ?? ""} for its gateway charges`,
      });
    }
    return { applied: total };
  } catch (err) {
    console.error("[collect] applying the gateway charge's payment failed", err);
    return { applied: 0 };
  }
}
