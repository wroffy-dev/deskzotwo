import { Prisma, type LoyaltyApplicationKind } from "@prisma/client";
import { db } from "@/lib/db";
import { computeDocument, type LineInput, type OfferInput, type SupplyType } from "@/lib/gst-engine";
import { branchIdentity } from "@/lib/branches/identity";
import { approvalAfterEdit } from "@/lib/documents/approval";
import { notMigratedYet } from "@/lib/not-migrated";
import { debit, memberFor, program, restore, type Program } from "@/lib/loyalty/ledger";
import { normaliseCode, offerInput, offerRefusal, pointsInput, pointsWorth, redeemRefusal, redeemablePoints, type OfferRules } from "@/lib/loyalty/rules";

/**
 * Loyalty at billing (Phase 0 C): points, a coupon or a reward taken off a draft sales invoice, before tax, as one more
 * step in its totals (src/lib/gst-engine.ts `offers`). A bill with none is worked out exactly as before — every function
 * here starts from the bill's applications, and a bill without any is left alone.
 *
 *   · On a draft invoice only, raised in the workspace's own currency. Issued, it keeps what was taken off.
 *   · One code (a coupon or a personal code) and one points redemption a bill; rewards each once.
 *   · Points are taken from the balance when applied, and put back when the application is released: taken off by
 *     hand, or the bill cancelled, deleted, or moved to another customer.
 *
 * Not a "use server" module: src/actions/loyalty.ts checks who may.
 */

type Tx = Prisma.TransactionClient;
type Client = Tx | typeof db;

const appSelect = {
  id: true,
  kind: true,
  companyId: true,
  documentId: true,
  points: true,
  amount: true,
  entryId: true,
  codeId: true,
  createdAt: true,
  code: { select: { code: true } },
  offer: { select: { id: true, kind: true, name: true, code: true, discountKind: true, discountValue: true, maxDiscount: true, minBill: true, pointsCost: true, validFrom: true, validUntil: true, usageLimit: true, perCustomerLimit: true, active: true } },
} as const;

export type LiveApplication = Prisma.LoyaltyApplicationGetPayload<{ select: typeof appSelect }>;
type OfferRow = NonNullable<LiveApplication["offer"]>;

export function offerRules(o: OfferRow): OfferRules {
  return {
    kind: o.kind,
    name: o.name,
    discountKind: o.discountKind,
    discountValue: Number(o.discountValue),
    maxDiscount: o.maxDiscount == null ? null : Number(o.maxDiscount),
    minBill: o.minBill == null ? null : Number(o.minBill),
    pointsCost: o.pointsCost,
    validFrom: o.validFrom,
    validUntil: o.validUntil,
    usageLimit: o.usageLimit,
    perCustomerLimit: o.perCustomerLimit,
    active: o.active,
  };
}

/** A bill's applications not taken off again, in the order the totals take them: offers first, then points. */
export async function liveApplications(client: Client, documentId: string): Promise<LiveApplication[]> {
  const rows = await client.loyaltyApplication.findMany({ where: { documentId, releasedAt: null }, select: appSelect, orderBy: { createdAt: "asc" } });
  return [...rows.filter((r) => r.kind === "OFFER"), ...rows.filter((r) => r.kind === "POINTS")];
}

/** The applications as the totals take them. */
export function offerInputs(apps: readonly LiveApplication[], rules: Pick<Program, "pointValue">): OfferInput[] {
  return apps.map((a) => (a.kind === "POINTS" ? pointsInput(pointsWorth(a.points, rules)) : offerInput(offerRules(a.offer!))));
}

/** "Coupon WELCOME10", "250 points", "Free coffee (reward)". */
export function applicationLabel(a: LiveApplication): string {
  if (a.kind === "POINTS") return `${a.points} points`;
  const o = a.offer!;
  if (o.kind === "REWARD") return `${o.name} (reward, ${a.points} points)`;
  return `${o.name} · ${a.code?.code ?? o.code ?? ""}`.replace(/ · $/, "");
}

/**
 * For an edit of a draft through the document form (src/actions/trade-document.ts `updateTradeDocument`): the offers
 * its totals keep. None for a bill with no applications — the save is then exactly what it always was — and none when
 * the bill is moving to another customer, whose applications `afterBillSaved` releases.
 */
export async function offersForSave(documentId: string, save: { companyId: string; exchangeRate: number }): Promise<{ offers: OfferInput[] | undefined; apps: LiveApplication[] }> {
  // A workspace whose database hasn't had the loyalty migration yet saves as it always has.
  const apps = await liveApplications(db, documentId).catch((err) => {
    if (notMigratedYet(err)) return [] as LiveApplication[];
    throw err;
  });
  if (!apps.length || !keeps(apps, save)) return { offers: undefined, apps };
  return { offers: offerInputs(apps, await program()), apps };
}

/** Whether a saved bill keeps its applications: the same customer, still in the workspace's own currency. */
const keeps = (apps: readonly LiveApplication[], save: { companyId: string; exchangeRate: number }) => save.exchangeRate === 1 && apps.every((a) => a.companyId === save.companyId);

/** After that save: each application's amount as the new totals worked it out — or, if it no longer fits, released. */
export async function afterBillSaved(save: { companyId: string; exchangeRate: number }, apps: readonly LiveApplication[], amounts: readonly number[] | undefined): Promise<void> {
  if (!apps.length) return;
  if (!keeps(apps, save)) {
    const why = apps.some((a) => a.companyId !== save.companyId) ? "The bill moved to another customer" : "The bill is no longer in the workspace's own currency";
    await db.$transaction(async (tx) => {
      for (const a of apps) await release(tx, a, why);
    });
    return;
  }
  await db.$transaction(async (tx) => {
    for (const [i, a] of apps.entries()) await tx.loyaltyApplication.update({ where: { id: a.id }, data: { amount: new Prisma.Decimal(amounts?.[i] ?? 0) } });
  });
}

/** Takes an application off: its points back to the customer, and it no longer counts as a use. */
async function release(tx: Tx, a: Pick<LiveApplication, "id" | "entryId">, why: string, userId: string | null = null) {
  if (a.entryId) await restore(tx, a.entryId, why, userId);
  await tx.loyaltyApplication.update({ where: { id: a.id }, data: { releasedAt: new Date(), releasedWhy: why } });
}

// ─── Working a saved draft's totals out again ───────────────────────────────────────────────────────────

const billSelect = {
  id: true,
  docNumber: true,
  docType: true,
  direction: true,
  status: true,
  companyId: true,
  branchId: true,
  exchangeRate: true,
  approvalStatus: true,
  shippingCharge: true,
  shippingTaxRatePercent: true,
  withholdingMode: true,
  withholdingRatePercent: true,
  adjustment: true,
  igstAmount: true,
  lines: {
    select: { id: true, quantity: true, unitPrice: true, discountMode: true, discountValue: true, taxRatePercent: true, igstAmount: true, cgstAmount: true },
    orderBy: { sortOrder: "asc" },
  },
} as const;
type Bill = Prisma.TradeDocumentGetPayload<{ select: typeof billSelect }>;

/** Why points or an offer can't go on this document, or null when they can. */
export function billRefusal(bill: Pick<Bill, "docType" | "direction" | "status" | "exchangeRate"> | null): string | null {
  if (!bill) return "That bill no longer exists.";
  if (bill.docType !== "INVOICE" || bill.direction !== "SALES") return "Points and offers go on a sales invoice.";
  if (bill.status !== "DRAFT") return "The bill is issued — points and offers go on a draft.";
  if (Number(bill.exchangeRate) !== 1) return "Points and offers go on a bill in the workspace's own currency.";
  return null;
}

const lineInputs = (bill: Bill): LineInput[] =>
  bill.lines.map((l) => ({ quantity: Number(l.quantity), unitPrice: Number(l.unitPrice), discountMode: l.discountMode, discountValue: Number(l.discountValue), taxRatePercent: Number(l.taxRatePercent) }));

/**
 * The split the bill was saved with: IGST anywhere is inter-state. A bill with no IGST and no tax at all comes out the
 * same either way.
 */
const supplyOf = (bill: Bill): SupplyType => (Number(bill.igstAmount) !== 0 || bill.lines.some((l) => Number(l.igstAmount) !== 0) ? "INTER_STATE" : "INTRA_STATE");

async function totalsFor(bill: Bill, offers: OfferInput[]) {
  const identity = await branchIdentity(bill.branchId);
  return computeDocument(lineInputs(bill), supplyOf(bill), {
    shippingCharge: Number(bill.shippingCharge),
    shippingTaxRatePercent: Number(bill.shippingTaxRatePercent),
    withholdingMode: bill.withholdingMode,
    withholdingRatePercent: Number(bill.withholdingRatePercent),
    adjustment: Number(bill.adjustment),
    roundOff: identity.roundOffTotals,
    offers,
  });
}

/** The lines' value before tax, after their own discounts and these offers — what the next offer is worked on. */
async function baseAfter(bill: Bill, offers: OfferInput[]): Promise<number> {
  const t = await totalsFor(bill, offers);
  return Math.round(t.lines.reduce((s, l) => s + l.taxableValue, 0) * 100) / 100;
}

/** Writes a draft's lines and totals again with its live applications, and each application's part. */
async function retotal(tx: Tx, bill: Bill, rules: Program) {
  const apps = await liveApplications(tx, bill.id);
  const t = await totalsFor(bill, offerInputs(apps, rules));
  for (const [i, line] of bill.lines.entries()) {
    const c = t.lines[i]!;
    await tx.tradeDocumentLine.update({
      where: { id: line.id },
      data: {
        discountAmount: new Prisma.Decimal(c.discountAmount),
        taxableValue: new Prisma.Decimal(c.taxableValue),
        cgstAmount: new Prisma.Decimal(c.cgstAmount),
        sgstAmount: new Prisma.Decimal(c.sgstAmount),
        igstAmount: new Prisma.Decimal(c.igstAmount),
        lineTotal: new Prisma.Decimal(c.lineTotal),
      },
    });
  }
  await tx.tradeDocument.update({
    where: { id: bill.id },
    data: {
      subtotal: new Prisma.Decimal(t.subtotal),
      discountTotal: new Prisma.Decimal(t.discountTotal),
      taxableValue: new Prisma.Decimal(t.taxableValue),
      cgstAmount: new Prisma.Decimal(t.cgstAmount),
      sgstAmount: new Prisma.Decimal(t.sgstAmount),
      igstAmount: new Prisma.Decimal(t.igstAmount),
      withholdingAmount: new Prisma.Decimal(t.withholdingAmount),
      roundOff: new Prisma.Decimal(t.roundOff),
      total: new Prisma.Decimal(t.total),
      // As an edit does (src/actions/trade-document.ts): an approved bill whose total changed isn't what was approved.
      approvalStatus: approvalAfterEdit(bill.approvalStatus),
      ...(bill.approvalStatus === "APPROVED" ? { approvedById: null, approvedAt: null, approvalNote: null, submittedById: null, submittedAt: null } : {}),
    },
  });
  for (const [i, a] of apps.entries()) await tx.loyaltyApplication.update({ where: { id: a.id }, data: { amount: new Prisma.Decimal(t.offerAmounts?.[i] ?? 0) } });
  return t;
}

/**
 * Claims the draft for this change, as an edit does (SEC-11): an issue landing meanwhile wins, and this is refused.
 * Returns the bill, or why not.
 */
async function claimDraft(tx: Tx, documentId: string): Promise<Bill | string> {
  const claimed = await tx.tradeDocument.updateMany({ where: { id: documentId, status: "DRAFT" }, data: { updatedAt: new Date() } });
  const bill = await tx.tradeDocument.findUnique({ where: { id: documentId }, select: billSelect });
  const refusal = billRefusal(bill) ?? (claimed.count === 0 ? "The bill is issued — points and offers go on a draft." : null);
  return refusal ?? bill!;
}

type Outcome = { ok: true; label: string; total: number } | { ok: false; error: string };

async function applying(documentId: string, work: (tx: Tx, bill: Bill, rules: Program) => Promise<string | { label: string }>): Promise<Outcome> {
  const rules = await program();
  return db.$transaction(
    async (tx) => {
      const bill = await claimDraft(tx, documentId);
      if (typeof bill === "string") throw new Refused(bill);
      const done = await work(tx, bill, rules);
      if (typeof done === "string") throw new Refused(done);
      const t = await retotal(tx, bill, rules);
      return { ok: true as const, label: done.label, total: t.total };
    },
    { timeout: 20_000 },
  ).catch((err) => {
    if (err instanceof Refused) return { ok: false as const, error: err.message };
    throw err;
  });
}

/** A refusal found inside the transaction: thrown so nothing it did is kept. */
class Refused extends Error {}

/** Redeems points on a draft bill — instead of any redeemed on it before. */
export async function applyPoints(documentId: string, points: number, userId: string): Promise<Outcome> {
  return applying(documentId, async (tx, bill, rules) => {
    const apps = await liveApplications(tx, bill.id);
    for (const a of apps.filter((x) => x.kind === "POINTS")) await release(tx, a, "Replaced by another redemption", userId);
    const others = apps.filter((x) => x.kind !== "POINTS");
    const base = await baseAfter(bill, offerInputs(others, rules));
    const member = await memberFor(tx, bill.companyId);
    const balance = (await tx.loyaltyMember.findUnique({ where: { id: member.id }, select: { pointsBalance: true } }))!.pointsBalance;
    const refusal = redeemRefusal(points, base, balance, rules);
    if (refusal) return refusal;
    const entry = await debit(tx, member.id, "REDEEM", points, { documentId: bill.id, note: `Redeemed on bill ${bill.docNumber}`, createdById: userId });
    if (!entry) return "Some of those points have expired — try fewer.";
    await tx.loyaltyApplication.create({ data: { documentId: bill.id, companyId: bill.companyId, kind: "POINTS", points, amount: new Prisma.Decimal(pointsWorth(points, rules)), entryId: entry.id, createdById: userId } });
    return { label: `${points} points` };
  });
}

/** Uses of an offer not taken off again: in all, and by one customer. Under the offer's lock, so a limit holds. */
async function usesOf(tx: Tx, offerId: string, companyId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`loyalty-offer:${offerId}`}))`;
  const [all, byCustomer] = await Promise.all([
    tx.loyaltyApplication.count({ where: { offerId, releasedAt: null } }),
    tx.loyaltyApplication.count({ where: { offerId, companyId, releasedAt: null } }),
  ]);
  return { all, byCustomer };
}

/** A coupon's code, or a personal code, on a draft bill. */
export async function applyCode(documentId: string, typed: string, userId: string): Promise<Outcome> {
  const code = normaliseCode(typed);
  if (!code) return { ok: false, error: "Type the code." };
  return applying(documentId, async (tx, bill) => {
    const now = new Date();
    const personal = await tx.loyaltyCode.findUnique({ where: { code }, select: { id: true, memberId: true, validUntil: true, offer: { select: appSelect.offer.select } } });
    const offer = personal?.offer ?? (await tx.loyaltyOffer.findUnique({ where: { code }, select: appSelect.offer.select }));
    if (!offer || (!personal && offer.kind !== "COUPON")) return `There's no offer with the code ${code}.`;
    const apps = await liveApplications(tx, bill.id);
    if (apps.some((a) => a.kind === "OFFER" && (a.codeId || a.offer?.kind === "COUPON"))) return "This bill already has a code — take it off first.";
    const member = await memberFor(tx, bill.companyId);
    if (personal) {
      if (personal.memberId !== member.id) return `${code} is another customer's code.`;
      if (personal.validUntil && now > personal.validUntil) return `${code} ended on ${personal.validUntil.toISOString().slice(0, 10)}.`;
      if (await tx.loyaltyApplication.count({ where: { codeId: personal.id, releasedAt: null } })) return `${code} has been used.`;
    }
    const used = await usesOf(tx, offer.id, bill.companyId);
    const base = await baseAfter(bill, []);
    const refusal = offerRefusal(offerRules(offer), now, used, base, member.pointsBalance);
    if (refusal) return refusal;
    await tx.loyaltyApplication.create({ data: { documentId: bill.id, companyId: bill.companyId, kind: "OFFER", offerId: offer.id, codeId: personal?.id ?? null, createdById: userId } });
    return { label: `${offer.name} · ${code}` };
  });
}

/** A reward, bought with the customer's points, on a draft bill. */
export async function applyReward(documentId: string, offerId: string, userId: string): Promise<Outcome> {
  return applying(documentId, async (tx, bill) => {
    const offer = await tx.loyaltyOffer.findUnique({ where: { id: offerId }, select: appSelect.offer.select });
    if (!offer || offer.kind !== "REWARD") return "That reward no longer exists.";
    const apps = await liveApplications(tx, bill.id);
    if (apps.some((a) => a.offer?.id === offer.id)) return `${offer.name} is on this bill already.`;
    const member = await memberFor(tx, bill.companyId);
    const used = await usesOf(tx, offer.id, bill.companyId);
    const base = await baseAfter(bill, []);
    const balance = (await tx.loyaltyMember.findUnique({ where: { id: member.id }, select: { pointsBalance: true } }))!.pointsBalance;
    const refusal = offerRefusal(offerRules(offer), new Date(), used, base, balance);
    if (refusal) return refusal;
    const cost = offer.pointsCost ?? 0;
    const entry = cost > 0 ? await debit(tx, member.id, "REDEEM", cost, { documentId: bill.id, note: `${offer.name} on bill ${bill.docNumber}`, createdById: userId }) : null;
    if (cost > 0 && !entry) return "Some of their points have expired — they don't have enough now.";
    await tx.loyaltyApplication.create({ data: { documentId: bill.id, companyId: bill.companyId, kind: "OFFER", offerId: offer.id, points: cost, entryId: entry?.id ?? null, createdById: userId } });
    return { label: offer.name };
  });
}

/** Takes points or an offer off a draft bill again. */
export async function removeApplication(documentId: string, applicationId: string, userId: string): Promise<Outcome> {
  const app = await db.loyaltyApplication.findFirst({ where: { id: applicationId, documentId, releasedAt: null }, select: appSelect });
  if (!app) return { ok: false, error: "That's no longer on the bill." };
  return applying(documentId, async (tx) => {
    // Still on it once the draft is claimed: two people taking it off at once restore its points once.
    if (!(await tx.loyaltyApplication.count({ where: { id: app.id, releasedAt: null } }))) return "That's no longer on the bill.";
    await release(tx, app, "Taken off the bill", userId);
    return { label: applicationLabel(app) };
  });
}

/**
 * Applications on bills that are gone, cancelled or now another customer's: released, so their points go back and
 * they stop counting as uses. A cancelled or issued bill's totals stay as they were; a draft's are worked out again.
 * For the daily job, and before a customer's balance is shown.
 */
export async function releaseStale(companyId?: string): Promise<number> {
  const live = await db.loyaltyApplication.findMany({ where: { releasedAt: null, ...(companyId ? { companyId } : {}) }, select: { documentId: true }, distinct: ["documentId"], take: 5_000 });
  if (!live.length) return 0;
  const docs = new Map(
    (await db.tradeDocument.findMany({ where: { id: { in: live.map((l) => l.documentId) } }, select: { id: true, status: true, companyId: true } })).map((d) => [d.id, d]),
  );
  let released = 0;
  for (const { documentId } of live) {
    const doc = docs.get(documentId);
    const apps = await liveApplications(db, documentId);
    const stale = apps.filter((a) => !doc || doc.status === "CANCELLED" || a.companyId !== doc.companyId);
    if (!stale.length) continue;
    const why = !doc ? "The bill was deleted" : doc.status === "CANCELLED" ? "The bill was cancelled" : "The bill moved to another customer";
    const rules = await program();
    await db.$transaction(async (tx) => {
      for (const a of stale) await release(tx, a, why);
      if (doc?.status === "DRAFT") {
        const bill = await tx.tradeDocument.findUnique({ where: { id: documentId }, select: billSelect });
        if (bill && !billRefusal(bill)) await retotal(tx, bill, rules);
      }
    });
    released += stale.length;
  }
  return released;
}

// ─── What the bill's panel shows ────────────────────────────────────────────────────────────────────────

export type BillLoyalty = {
  /** Why nothing can be applied now (an issued bill), or null. */
  closed: string | null;
  customer: { companyId: string; balance: number; memberId: string | null };
  pointValue: number;
  minRedeemPoints: number;
  /** The most points this bill can take now, besides any redeemed on it. */
  redeemable: number;
  applied: { id: string; kind: LoyaltyApplicationKind; label: string; amount: number; points: number }[];
  rewards: { id: string; name: string; pointsCost: number; description: string | null }[];
  /** Points this bill earned, once paid. */
  earned: number | null;
};

export async function billLoyalty(documentId: string): Promise<BillLoyalty | null> {
  const bill = await db.tradeDocument.findUnique({ where: { id: documentId }, select: billSelect });
  if (!bill || bill.docType !== "INVOICE" || bill.direction !== "SALES") return null;
  await releaseStale(bill.companyId);
  const rules = await program();
  const [member, apps, earn, rewards] = await Promise.all([
    db.loyaltyMember.findUnique({ where: { companyId: bill.companyId }, select: { id: true, pointsBalance: true } }),
    liveApplications(db, documentId),
    db.loyaltyEntry.findUnique({ where: { key: `earn:${documentId}` }, select: { points: true } }),
    db.loyaltyOffer.findMany({ where: { kind: "REWARD", active: true }, select: { id: true, name: true, pointsCost: true, description: true }, orderBy: { pointsCost: "asc" }, take: 50 }),
  ]);
  const balance = member?.pointsBalance ?? 0;
  const closed = billRefusal(bill);
  const pointsApp = apps.find((a) => a.kind === "POINTS");
  const others = apps.filter((a) => a.kind !== "POINTS");
  const base = closed ? 0 : await baseAfter(bill, offerInputs(others, rules));
  return {
    closed,
    customer: { companyId: bill.companyId, balance, memberId: member?.id ?? null },
    pointValue: rules.pointValue,
    minRedeemPoints: rules.minRedeemPoints,
    // What they could redeem if the redemption on it now were put back first.
    redeemable: redeemablePoints(base, balance + (pointsApp?.points ?? 0), rules),
    applied: apps.map((a) => ({ id: a.id, kind: a.kind, label: applicationLabel(a), amount: Number(a.amount), points: a.points })),
    rewards: rewards.filter((r) => (r.pointsCost ?? 0) <= balance).map((r) => ({ id: r.id, name: r.name, pointsCost: r.pointsCost ?? 0, description: r.description })),
    earned: earn?.points ?? null,
  };
}
