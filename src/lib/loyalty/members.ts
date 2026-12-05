import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { credit, debit, memberFor, program } from "@/lib/loyalty/ledger";
import { releaseStale } from "@/lib/loyalty/bill";
import { describeOffer, newCode, normaliseCode } from "@/lib/loyalty/rules";

/**
 * A customer's membership as Loyalty's pages show and change it (Phase 0 C). Not a "use server" module:
 * src/actions/loyalty.ts checks who may.
 */

const DAY_MS = 86_400_000;
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export type MemberView = {
  companyId: string;
  name: string;
  phone: string | null;
  member: {
    id: string;
    balance: number;
    earned: number;
    referralCode: string;
    referredBy: { companyId: string; name: string } | null;
    referrals: number;
    birthday: string | null;
    anniversary: string | null;
    expiringSoon: { points: number; on: string } | null;
  } | null;
  entries: { id: string; kind: string; points: number; note: string | null; documentId: string | null; at: string; expiresAt: string | null }[];
  codes: { code: string; offer: string; reason: string; validUntil: string | null; used: boolean }[];
};

export async function memberView(companyId: string): Promise<MemberView | null> {
  const company = await db.company.findUnique({
    where: { id: companyId },
    select: { id: true, name: true, contacts: { where: { leftAt: null }, select: { phone: true }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1 } },
  });
  if (!company) return null;
  await releaseStale(companyId);
  const m = await db.loyaltyMember.findUnique({
    where: { companyId },
    select: {
      id: true,
      pointsBalance: true,
      pointsEarned: true,
      referralCode: true,
      birthday: true,
      anniversary: true,
      referredBy: { select: { companyId: true, company: { select: { name: true } } } },
      _count: { select: { referrals: true } },
      entries: { orderBy: { createdAt: "desc" }, take: 100, select: { id: true, kind: true, points: true, note: true, documentId: true, createdAt: true, expiresAt: true } },
      codes: { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, code: true, reason: true, validUntil: true, offer: { select: { name: true } }, applications: { where: { releasedAt: null }, select: { id: true } } } },
    },
  });
  const soon = m
    ? await db.loyaltyEntry.findFirst({ where: { memberId: m.id, remaining: { gt: 0 }, expiresAt: { gt: new Date(), lte: new Date(Date.now() + 30 * DAY_MS) } }, orderBy: { expiresAt: "asc" }, select: { remaining: true, expiresAt: true } })
    : null;
  return {
    companyId,
    name: company.name,
    phone: company.contacts[0]?.phone ?? null,
    member: m
      ? {
          id: m.id,
          balance: m.pointsBalance,
          earned: m.pointsEarned,
          referralCode: m.referralCode,
          referredBy: m.referredBy ? { companyId: m.referredBy.companyId, name: m.referredBy.company.name } : null,
          referrals: m._count.referrals,
          birthday: ymd(m.birthday),
          anniversary: ymd(m.anniversary),
          expiringSoon: soon?.expiresAt ? { points: soon.remaining, on: ymd(soon.expiresAt)! } : null,
        }
      : null,
    entries: (m?.entries ?? []).map((e) => ({ id: e.id, kind: e.kind, points: e.points, note: e.note, documentId: e.documentId, at: e.createdAt.toISOString(), expiresAt: ymd(e.expiresAt) })),
    codes: (m?.codes ?? []).map((c) => ({ code: c.code, offer: c.offer.name, reason: c.reason, validUntil: ymd(c.validUntil), used: c.applications.length > 0 })),
  };
}

/** Points given (positive) or taken (negative) by hand, with a reason. */
export async function adjustPoints(companyId: string, points: number, note: string, userId: string): Promise<string | null> {
  const rules = await program();
  return db.$transaction(async (tx) => {
    const member = await memberFor(tx, companyId);
    if (points > 0) {
      await credit(tx, member.id, "ADJUST", points, rules, { note, createdById: userId });
      return null;
    }
    const taken = await debit(tx, member.id, "ADJUST", -points, { note, createdById: userId });
    return taken ? null : "They don't have that many unexpired points.";
  });
}

/** Noted birthday and anniversary: typed days, or null to clear. */
export async function saveDates(companyId: string, birthday: string | null, anniversary: string | null): Promise<void> {
  const day = (v: string | null) => (v ? new Date(`${v}T00:00:00Z`) : null);
  await db.$transaction(async (tx) => {
    const member = await memberFor(tx, companyId);
    await tx.loyaltyMember.update({ where: { id: member.id }, data: { birthday: day(birthday), anniversary: day(anniversary) } });
  });
}

/**
 * Who referred this customer, by their referral code — only before the customer's first paid bill, never themselves,
 * and never somebody they referred.
 */
export async function setReferrer(companyId: string, typed: string): Promise<string | null> {
  const code = normaliseCode(typed);
  return db.$transaction(async (tx) => {
    const member = await memberFor(tx, companyId);
    if (member.referralRewardedAt || (await tx.loyaltyEntry.count({ where: { memberId: member.id, kind: "EARN" } })))
      return "A referral is noted before the customer's first paid bill.";
    if (!code) {
      await tx.loyaltyMember.update({ where: { id: member.id }, data: { referredById: null } });
      return null;
    }
    const referrer = await tx.loyaltyMember.findUnique({ where: { referralCode: code }, select: { id: true, referredById: true } });
    if (!referrer) return `No customer has the referral code ${code}.`;
    if (referrer.id === member.id) return "A customer can't refer themselves.";
    if (referrer.referredById === member.id) return "That customer was referred by this one.";
    await tx.loyaltyMember.update({ where: { id: member.id }, data: { referredById: referrer.id } });
    return null;
  });
}

/** A personal code for one customer, for an offer, used once. Returns the code. */
export async function giveCode(companyId: string, offerId: string, userId: string): Promise<{ code: string } | { error: string }> {
  const offer = await db.loyaltyOffer.findUnique({ where: { id: offerId }, select: { id: true, active: true, codeValidDays: true, name: true } });
  if (!offer?.active) return { error: "That offer is switched off or gone." };
  return db.$transaction(async (tx) => {
    const member = await memberFor(tx, companyId);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = newCode("GIFT");
      const made = await tx.loyaltyCode.createMany({
        data: [{ offerId: offer.id, memberId: member.id, code, reason: "GIVEN", validUntil: new Date(Date.now() + offer.codeValidDays * DAY_MS), createdById: userId }],
        skipDuplicates: true,
      });
      if (made.count) return { code };
    }
    return { error: "Couldn't make a code — try again." };
  });
}

// ─── Lists ──────────────────────────────────────────────────────────────────────────────────────────────

export type MemberRow = { companyId: string; name: string; balance: number; earned: number; birthday: string | null; joined: string };

export async function memberRows(search: string, take = 100): Promise<MemberRow[]> {
  const q = search.trim();
  const rows = await db.loyaltyMember.findMany({
    where: q
      ? { company: { OR: [{ name: { contains: q, mode: "insensitive" } }, { contacts: { some: { OR: [{ phone: { contains: q.replace(/\s+/g, "") } }, { name: { contains: q, mode: "insensitive" } }] } } }] } }
      : {},
    orderBy: [{ pointsBalance: "desc" }, { createdAt: "desc" }],
    take,
    select: { companyId: true, pointsBalance: true, pointsEarned: true, birthday: true, createdAt: true, company: { select: { name: true } } },
  });
  return rows.map((r) => ({ companyId: r.companyId, name: r.company.name, balance: r.pointsBalance, earned: r.pointsEarned, birthday: ymd(r.birthday), joined: r.createdAt.toISOString() }));
}

/** Customers who aren't members yet, by name or phone — to open one and note a birthday or a referrer. */
export async function customerMatches(search: string): Promise<{ companyId: string; name: string; phone: string | null; member: boolean }[]> {
  const q = search.trim();
  if (q.length < 2) return [];
  const rows = await db.company.findMany({
    where: { OR: [{ name: { contains: q, mode: "insensitive" } }, { contacts: { some: { phone: { contains: q.replace(/\s+/g, "") } } } }] },
    take: 10,
    orderBy: { name: "asc" },
    select: { id: true, name: true, loyaltyMember: { select: { id: true } }, contacts: { where: { leftAt: null }, select: { phone: true }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1 } },
  });
  return rows.map((r) => ({ companyId: r.id, name: r.name, phone: r.contacts[0]?.phone ?? null, member: !!r.loyaltyMember }));
}

export type Totals = { members: number; outstanding: number; earned30: number; redeemed30: number; liveOffers: number };

export async function programTotals(): Promise<Totals> {
  const since = new Date(Date.now() - 30 * DAY_MS);
  const [members, outstanding, earned30, redeemed30, liveOffers] = await Promise.all([
    db.loyaltyMember.count(),
    db.loyaltyMember.aggregate({ _sum: { pointsBalance: true } }),
    db.loyaltyEntry.aggregate({ where: { kind: { in: ["EARN", "REFERRAL"] }, createdAt: { gte: since } }, _sum: { points: true } }),
    db.loyaltyEntry.aggregate({ where: { kind: { in: ["REDEEM", "RESTORE"] }, createdAt: { gte: since } }, _sum: { points: true } }),
    db.loyaltyOffer.count({ where: { active: true, OR: [{ validUntil: null }, { validUntil: { gte: new Date() } }] } }),
  ]);
  return { members, outstanding: outstanding._sum.pointsBalance ?? 0, earned30: earned30._sum.points ?? 0, redeemed30: -(redeemed30._sum.points ?? 0), liveOffers };
}

// ─── Offers ─────────────────────────────────────────────────────────────────────────────────────────────

export type OfferRow = {
  id: string;
  kind: "COUPON" | "REWARD";
  name: string;
  description: string | null;
  code: string | null;
  discountKind: "PERCENT" | "AMOUNT";
  discountValue: number;
  maxDiscount: number | null;
  minBill: number | null;
  pointsCost: number | null;
  validFrom: string | null;
  validUntil: string | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  codeValidDays: number;
  active: boolean;
  uses: number;
  summary: string;
};

export async function offerRows(): Promise<OfferRow[]> {
  const offers = await db.loyaltyOffer.findMany({ orderBy: [{ active: "desc" }, { createdAt: "desc" }], take: 500 });
  const uses = new Map(
    (await db.loyaltyApplication.groupBy({ by: ["offerId"], where: { releasedAt: null, offerId: { in: offers.map((o) => o.id) } }, _count: { _all: true } })).map((g) => [g.offerId, g._count._all]),
  );
  const n = (d: Prisma.Decimal | null) => (d == null ? null : Number(d));
  return offers.map((o) => {
    const row = {
      id: o.id,
      kind: o.kind,
      name: o.name,
      description: o.description,
      code: o.code,
      discountKind: o.discountKind,
      discountValue: Number(o.discountValue),
      maxDiscount: n(o.maxDiscount),
      minBill: n(o.minBill),
      pointsCost: o.pointsCost,
      validFrom: ymd(o.validFrom),
      validUntil: ymd(o.validUntil),
      usageLimit: o.usageLimit,
      perCustomerLimit: o.perCustomerLimit,
      codeValidDays: o.codeValidDays,
      active: o.active,
      uses: uses.get(o.id) ?? 0,
    };
    return { ...row, summary: describeOffer(row) };
  });
}
