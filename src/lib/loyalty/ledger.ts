import { Prisma, type LoyaltyEntryKind } from "@prisma/client";
import { db } from "@/lib/db";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { notMigratedYet } from "@/lib/not-migrated";
import { DEFAULT_PROGRAM, MODULE, expiryFrom, newCode, parseLots, pointsFor, takeFromLots, type ProgramRules } from "@/lib/loyalty/rules";

/**
 * The points ledger (Loyalty & offers, Phase 0 C — src/lib/loyalty/rules.ts has the rules). Every change to a member's
 * points is an entry; the member's `pointsBalance` is their sum, written in the same transaction. Not a "use server"
 * module: nothing here checks a permission, so nothing here may be an endpoint.
 */

type Tx = Prisma.TransactionClient;

export type Program = ProgramRules & { startedAt: Date; birthdayOfferId: string | null; anniversaryOfferId: string | null };

/** The programme's settings, made with the defaults the first time anything asks — that moment is when it started. */
export async function program(client: Tx | typeof db = db): Promise<Program> {
  const row =
    (await client.loyaltyProgram.findUnique({ where: { id: "default" } })) ??
    (await client.loyaltyProgram.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} }));
  return {
    pointsPer100: Number(row.pointsPer100),
    pointValue: Number(row.pointValue),
    minRedeemPoints: row.minRedeemPoints,
    maxRedeemPercent: row.maxRedeemPercent,
    expiryDays: row.expiryDays,
    referrerPoints: row.referrerPoints,
    referredPoints: row.referredPoints,
    startedAt: row.startedAt,
    birthdayOfferId: row.birthdayOfferId,
    anniversaryOfferId: row.anniversaryOfferId,
  };
}

export { DEFAULT_PROGRAM };

/** A company's membership, made when first needed with a referral code of its own. */
export async function memberFor(tx: Tx, companyId: string) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const found = await tx.loyaltyMember.findUnique({ where: { companyId } });
    if (found) return found;
    // ON CONFLICT DO NOTHING, so a clash doesn't abort the transaction: on the company, somebody made it a moment ago
    // (found next time round); on the code, the next round tries another.
    await tx.loyaltyMember.createMany({ data: [{ companyId, referralCode: newCode("REF") }], skipDuplicates: true });
  }
  throw new Error(`loyalty: couldn't make a membership for ${companyId}`);
}

/** Holds a member's row until the transaction ends, so two bills can't spend the same points. */
async function lockMember(tx: Tx, memberId: string) {
  await tx.$executeRaw`SELECT 1 FROM "loyalty_members" WHERE "id" = ${memberId} FOR UPDATE`;
}

type CreditOptions = { documentId?: string | null; key?: string | null; note?: string | null; createdById?: string | null; at?: Date };

/** Points in: a lot that lasts as the programme says. Null when its `key` was credited before. */
export async function credit(tx: Tx, memberId: string, kind: Extract<LoyaltyEntryKind, "EARN" | "REFERRAL" | "ADJUST">, points: number, rules: Pick<ProgramRules, "expiryDays">, opts: CreditOptions = {}) {
  if (!Number.isInteger(points) || points <= 0) return null;
  // Locked first: a second credit of the same key waits here, then finds the first.
  await lockMember(tx, memberId);
  if (opts.key && (await tx.loyaltyEntry.findUnique({ where: { key: opts.key }, select: { id: true } }))) return null;
  const at = opts.at ?? new Date();
  const entry = await tx.loyaltyEntry.create({
    data: {
      memberId,
      kind,
      points,
      remaining: points,
      expiresAt: expiryFrom(at, rules),
      documentId: opts.documentId ?? null,
      key: opts.key ?? null,
      note: opts.note ?? null,
      createdById: opts.createdById ?? null,
    },
  });
  await tx.loyaltyMember.update({ where: { id: memberId }, data: { pointsBalance: { increment: points }, pointsEarned: { increment: points } } });
  return entry;
}

/**
 * Points out — redeemed on a bill, or taken by hand — from the lots that expire soonest. Null when there aren't
 * enough unexpired points.
 */
export async function debit(tx: Tx, memberId: string, kind: Extract<LoyaltyEntryKind, "REDEEM" | "ADJUST">, points: number, opts: CreditOptions = {}) {
  if (!Number.isInteger(points) || points <= 0) return null;
  await lockMember(tx, memberId);
  const now = opts.at ?? new Date();
  const lots = await tx.loyaltyEntry.findMany({
    where: { memberId, remaining: { gt: 0 }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    select: { id: true, remaining: true, expiresAt: true, createdAt: true },
  });
  const taken = takeFromLots(lots, points);
  if (!taken) return null;
  for (const t of taken) await tx.loyaltyEntry.update({ where: { id: t.id }, data: { remaining: { decrement: t.points } } });
  const entry = await tx.loyaltyEntry.create({
    data: { memberId, kind, points: -points, documentId: opts.documentId ?? null, key: opts.key ?? null, lots: taken, note: opts.note ?? null, createdById: opts.createdById ?? null },
  });
  await tx.loyaltyMember.update({ where: { id: memberId }, data: { pointsBalance: { decrement: points } } });
  return entry;
}

/** Puts a REDEEM's points back into the lots they came from, once. An expired lot gives them up at the next sweep. */
export async function restore(tx: Tx, redeemEntryId: string, note: string, createdById: string | null = null) {
  const redeem = await tx.loyaltyEntry.findUnique({ where: { id: redeemEntryId } });
  if (!redeem || redeem.kind !== "REDEEM") return null;
  const key = `restore:${redeem.id}`;
  await lockMember(tx, redeem.memberId);
  if (await tx.loyaltyEntry.findUnique({ where: { key }, select: { id: true } })) return null;
  const lots = parseLots(redeem.lots);
  for (const l of lots) await tx.loyaltyEntry.updateMany({ where: { id: l.id }, data: { remaining: { increment: l.points } } });
  const points = -redeem.points;
  const entry = await tx.loyaltyEntry.create({ data: { memberId: redeem.memberId, kind: "RESTORE", points, documentId: redeem.documentId, key, note, createdById } });
  await tx.loyaltyMember.update({ where: { id: redeem.memberId }, data: { pointsBalance: { increment: points } } });
  return entry;
}

/** Every lot past its day gives up what is left of it. Returns how many points expired. */
export async function expireDue(now: Date = new Date()): Promise<number> {
  const due = await db.loyaltyEntry.findMany({ where: { remaining: { gt: 0 }, expiresAt: { lte: now } }, select: { id: true }, take: 5_000 });
  let expired = 0;
  for (const { id } of due) {
    expired += await db.$transaction(async (tx) => {
      const lot = await tx.loyaltyEntry.findUnique({ where: { id }, select: { memberId: true, remaining: true, expiresAt: true } });
      if (!lot || lot.remaining <= 0 || !lot.expiresAt || lot.expiresAt > now) return 0;
      await lockMember(tx, lot.memberId);
      await tx.loyaltyEntry.update({ where: { id }, data: { remaining: 0 } });
      await tx.loyaltyEntry.create({ data: { memberId: lot.memberId, kind: "EXPIRE", points: -lot.remaining, note: `Points from ${lot.expiresAt.toISOString().slice(0, 10)} expired` } });
      await tx.loyaltyMember.update({ where: { id: lot.memberId }, data: { pointsBalance: { decrement: lot.remaining } } });
      return lot.remaining;
    });
  }
  return expired;
}

// ─── Earning on paid bills ──────────────────────────────────────────────────────────────────────────────

/** A sales invoice's points, by what it came to before tax in the workspace's own currency. */
const earningSelect = { id: true, docNumber: true, docType: true, direction: true, status: true, companyId: true, taxableValue: true, exchangeRate: true, updatedAt: true } as const;

/**
 * An invoice was paid in full: its customer earns its points, once — and, on the customer's first paid bill, whoever
 * referred them earns theirs. Returns the points earned, or 0.
 */
export async function earnOnPaidInvoice(documentId: string, actorUserId: string | null = null): Promise<number> {
  const doc = await db.tradeDocument.findUnique({ where: { id: documentId }, select: earningSelect });
  if (!doc || doc.docType !== "INVOICE" || doc.direction !== "SALES" || doc.status !== "PAID") return 0;
  const rules = await program();
  const points = pointsFor(Number(doc.taxableValue) * Number(doc.exchangeRate), rules);
  return db.$transaction(async (tx) => {
    const member = await memberFor(tx, doc.companyId);
    const earned = await credit(tx, member.id, "EARN", points, rules, { documentId, key: `earn:${documentId}`, note: `Bill ${doc.docNumber} paid`, createdById: actorUserId });
    // A first paid bill (one that earned, or would have at 0 points) settles a referral.
    if (member.referredById && !member.referralRewardedAt && (earned || points === 0)) {
      await credit(tx, member.referredById, "REFERRAL", rules.referrerPoints, rules, { key: `referral:${member.id}`, documentId, note: `Referred a customer whose bill ${doc.docNumber} was paid` });
      await credit(tx, member.id, "REFERRAL", rules.referredPoints, rules, { key: `welcome:${member.id}`, documentId, note: "Welcome points for being referred" });
      await tx.loyaltyMember.update({ where: { id: member.id }, data: { referralRewardedAt: new Date() } });
    }
    return earned ? points : 0;
  });
}

/**
 * A paid invoice isn't any more (a payment deleted): what is left unspent of its points is taken back, and its key freed
 * so it earns again when paid again. Points already spent stay spent.
 */
export async function reverseUnpaidInvoice(documentId: string): Promise<number> {
  return db.$transaction(async (tx) => {
    const earn = await tx.loyaltyEntry.findUnique({ where: { key: `earn:${documentId}` } });
    if (!earn) return 0;
    await lockMember(tx, earn.memberId);
    const back = (await tx.loyaltyEntry.findUnique({ where: { id: earn.id }, select: { remaining: true } }))?.remaining ?? 0;
    await tx.loyaltyEntry.update({ where: { id: earn.id }, data: { key: null, remaining: 0 } });
    if (back > 0) {
      await tx.loyaltyEntry.create({ data: { memberId: earn.memberId, kind: "REVERSE", points: -back, documentId, note: "The bill is no longer paid in full" } });
      await tx.loyaltyMember.update({ where: { id: earn.memberId }, data: { pointsBalance: { decrement: back }, pointsEarned: { decrement: back } } });
    }
    return back;
  });
}

/**
 * Called where an invoice's paid status changes (src/lib/receivables/sync.ts): points for a bill paid, back for one that
 * no longer is. Nothing at all where Loyalty & offers isn't installed, and it never fails the payment it follows — a
 * point missed here is picked up by the daily sweep.
 */
export async function loyaltyAfterSettlement(documentId: string, paid: boolean): Promise<void> {
  try {
    if (!(await moduleAvailableForTenant(MODULE))) return;
    if (paid) await earnOnPaidInvoice(documentId);
    else await reverseUnpaidInvoice(documentId);
  } catch (err) {
    if (!notMigratedYet(err)) console.error("[loyalty] after settlement", documentId, err);
  }
}

/**
 * Paid invoices that earned nothing yet — paid while a gateway's webhook was retried, say — since the programme started,
 * looking back a week at most. For the daily job.
 */
export async function earnMissed(now: Date = new Date()): Promise<number> {
  const rules = await program();
  const since = new Date(Math.max(rules.startedAt.getTime(), now.getTime() - 7 * 86_400_000));
  const paid = await db.tradeDocument.findMany({
    where: { docType: "INVOICE", direction: "SALES", status: "PAID", updatedAt: { gte: since } },
    select: { id: true },
    take: 2_000,
  });
  if (!paid.length) return 0;
  const done = new Set(
    (await db.loyaltyEntry.findMany({ where: { key: { in: paid.map((p) => `earn:${p.id}`) } }, select: { key: true } })).map((e) => e.key),
  );
  let n = 0;
  for (const p of paid) if (!done.has(`earn:${p.id}`) && (await earnOnPaidInvoice(p.id)) > 0) n += 1;
  return n;
}
