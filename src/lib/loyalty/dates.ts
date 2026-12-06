import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { program } from "@/lib/loyalty/ledger";
import { MODULE, OCCASION_AHEAD_DAYS, daysUntilNext, describeOffer, newCode, occasionYear } from "@/lib/loyalty/rules";

/**
 * Birthday and anniversary offers (Loyalty & offers, Phase 0 C): Automate's daily date check (src/lib/automate/dates.ts)
 * gives each member whose day is within a week an event, carrying `daysLeft` (0 on the day) — so a workflow sends on the
 * day, or a few days before, with a condition, as it does for a renewal.
 *
 * When Loyalty › Settings names an offer for the occasion, the event carries a personal code for it: made the first time
 * the occasion comes up that year, used once, and only by that customer. Codes are made only while a workflow listens,
 * and only where the module is installed.
 */

export const LOYALTY_BIRTHDAY = "loyalty.birthday";
export const LOYALTY_ANNIVERSARY = "loyalty.anniversary";
export const LOYALTY_DATE_TRIGGERS = [LOYALTY_BIRTHDAY, LOYALTY_ANNIVERSARY] as const;

type Row = { type: string; recordType: string; recordId: string; payload: Prisma.InputJsonValue };
type Occasion = "birthday" | "anniversary";

const CAP = 20_000;
const DAY_MS = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

const memberSelect = {
  id: true,
  companyId: true,
  pointsBalance: true,
  referralCode: true,
  birthday: true,
  anniversary: true,
  company: { select: { name: true, ownerUserId: true, contacts: { where: { leftAt: null }, select: { id: true, name: true, phone: true, email: true }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1 } } },
} satisfies Prisma.LoyaltyMemberSelect;
type Member = Prisma.LoyaltyMemberGetPayload<{ select: typeof memberSelect }>;

/** A member's occasion as an event's payload — also the builder's sample. */
export function occasionPayload(m: Member, occasion: Occasion, daysLeft: number, offer: { code: string; name: string; description: string; validUntil: string | null } | null) {
  const contact = m.company.contacts[0] ?? null;
  return {
    member: { id: m.id, points: m.pointsBalance, referralCode: m.referralCode, birthday: m.birthday ? ymd(m.birthday) : null, anniversary: m.anniversary ? ymd(m.anniversary) : null },
    company: { id: m.companyId, name: m.company.name, ownerUserId: m.company.ownerUserId },
    contact: contact ? { id: contact.id, name: contact.name, phone: contact.phone, email: contact.email } : null,
    offer,
    occasion,
    daysLeft,
  };
}

/** The personal code for a member's occasion this year — made now if it wasn't. Null without an offer for it. */
async function codeFor(m: Member, occasion: Occasion, year: number, offerId: string | null, day: Date, daysLeft: number) {
  if (!offerId) return null;
  const offer = await db.loyaltyOffer.findUnique({ where: { id: offerId }, select: { id: true, name: true, active: true, codeValidDays: true, discountKind: true, discountValue: true, maxDiscount: true, minBill: true } });
  if (!offer?.active) return null;
  const key = `${occasion}:${year}`;
  let code = await db.loyaltyCode.findUnique({ where: { memberId_occasion: { memberId: m.id, occasion: key } }, select: { code: true, validUntil: true } });
  for (let attempt = 0; !code && attempt < 5; attempt += 1) {
    // Lasts its days from the occasion itself, however early the first event about it came.
    const validUntil = new Date(day.getTime() + (daysLeft + offer.codeValidDays) * DAY_MS - 1);
    await db.loyaltyCode.createMany({
      data: [{ offerId: offer.id, memberId: m.id, code: newCode(occasion === "birthday" ? "BDAY" : "ANNIV"), reason: occasion === "birthday" ? "BIRTHDAY" : "ANNIVERSARY", occasion: key, validUntil }],
      skipDuplicates: true,
    });
    code = await db.loyaltyCode.findUnique({ where: { memberId_occasion: { memberId: m.id, occasion: key } }, select: { code: true, validUntil: true } });
  }
  if (!code) return null;
  const rules = { discountKind: offer.discountKind, discountValue: Number(offer.discountValue), maxDiscount: offer.maxDiscount == null ? null : Number(offer.maxDiscount), minBill: offer.minBill == null ? null : Number(offer.minBill) };
  return { code: code.code, name: offer.name, description: describeOffer(rules), validUntil: code.validUntil ? ymd(code.validUntil) : null };
}

/** Today's birthday and anniversary events, for the kinds somebody listens for. `day` is today, a typed day. */
export async function loyaltyOccasionRows(day: Date, wanted: ReadonlySet<string>, key: string): Promise<Row[]> {
  const kinds = ([["birthday", LOYALTY_BIRTHDAY], ["anniversary", LOYALTY_ANNIVERSARY]] as const).filter(([, type]) => wanted.has(type));
  if (!kinds.length || !(await moduleAvailableForTenant(MODULE))) return [];
  const rules = await program();
  const rows: Row[] = [];
  for (const [occasion, type] of kinds) {
    const members = await db.loyaltyMember.findMany({ where: { [occasion]: { not: null } }, select: memberSelect, take: CAP });
    const offerId = occasion === "birthday" ? rules.birthdayOfferId : rules.anniversaryOfferId;
    for (const m of members) {
      const on = m[occasion]!;
      const daysLeft = daysUntilNext(on, day);
      if (daysLeft > OCCASION_AHEAD_DAYS) continue;
      const offer = await codeFor(m, occasion, occasionYear(on, day), offerId, day, daysLeft);
      rows.push({ type, recordType: "company", recordId: `${m.companyId}@${key}:${occasion}`, payload: occasionPayload(m, occasion, daysLeft, offer) });
    }
  }
  return rows;
}

/** The builder's test run: the member whose occasion comes soonest, without making a code for it. */
export async function loyaltyOccasionSample(type: string, day: Date): Promise<{ payload: Record<string, unknown>; about: string } | null> {
  const occasion: Occasion | null = type === LOYALTY_BIRTHDAY ? "birthday" : type === LOYALTY_ANNIVERSARY ? "anniversary" : null;
  if (!occasion) return null;
  const members = await db.loyaltyMember.findMany({ where: { [occasion]: { not: null } }, select: memberSelect, take: 500 }).catch(() => []);
  const soonest = members.map((m) => ({ m, days: daysUntilNext(m[occasion]!, day) })).sort((a, b) => a.days - b.days)[0];
  if (!soonest) return null;
  const sample = { code: "BDAY-SAMPLE", name: "Your offer", description: "as Loyalty › Settings names it", validUntil: null };
  return { payload: occasionPayload(soonest.m, occasion, soonest.days, sample), about: `${soonest.m.company.name}'s ${occasion}, ${soonest.days === 0 ? "today" : `in ${soonest.days} days`}` };
}
