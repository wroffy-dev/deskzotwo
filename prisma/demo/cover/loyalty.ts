import type { Prisma, PrismaClient } from "@prisma/client";
import type { DemoContext } from "../context";
import { chance, daysAgo, daysAhead, int, log, pick, some } from "../shared";
import { DEFAULT_PROGRAM, expiryFrom, newCode, pointsFor } from "../../../src/lib/loyalty/rules";

/**
 * Loyalty & offers (Phase 0 C — src/lib/loyalty): the programme at its defaults, started when the company's year did; a
 * coupon, a reward and a birthday treat; and the customers whose invoices were paid as members, each paid invoice
 * earning as the app would have (`earn:<invoice>`), some points spent, a few referrals, and birthdays — some in the
 * coming week, so Automate's "A customer's birthday is coming up" has somebody to send to.
 *
 * The module is sold separately and waits to be installed (src/lib/modules.ts), so none of this shows until a plan
 * with the add-on installs it from Settings › Marketplace. Members go with their company on a reset; running it again
 * adds nothing twice.
 */
export default async function seedLoyalty(db: PrismaClient, ctx: DemoContext) {
  const started = daysAgo(365);
  const offer = async (name: string, data: Omit<Prisma.LoyaltyOfferUncheckedCreateInput, "name">) =>
    (await db.loyaltyOffer.findFirst({ where: { name }, select: { id: true } })) ?? db.loyaltyOffer.create({ data: { name, createdById: ctx.admin.id, ...data }, select: { id: true } });

  await offer("Welcome 10% off", { kind: "COUPON", code: "WELCOME10", description: "For a customer's first visit.", discountKind: "PERCENT", discountValue: 10, maxDiscount: 500, minBill: 1000, perCustomerLimit: 1 });
  await offer("Service week ₹500 off", { kind: "COUPON", code: "SERVICE500", discountKind: "AMOUNT", discountValue: 500, minBill: 5000, validFrom: daysAgo(10), validUntil: daysAhead(20), usageLimit: 50, perCustomerLimit: 1 });
  await offer("Free health check", { kind: "REWARD", description: "A free health check of one machine.", discountKind: "AMOUNT", discountValue: 1500, pointsCost: 400 });
  const birthday = await offer("Birthday treat", { kind: "COUPON", description: "₹1,000 off, the week of a contact's birthday.", discountKind: "AMOUNT", discountValue: 1000, minBill: 3000, codeValidDays: 14 });
  await db.loyaltyProgram.upsert({ where: { id: "default" }, create: { id: "default", startedAt: started, birthdayOfferId: birthday.id }, update: {} });

  const rules = DEFAULT_PROGRAM;
  const paid = await db.tradeDocument.findMany({
    where: { docType: "INVOICE", direction: "SALES", status: "PAID", companyId: { in: ctx.companies.map((c) => c.id) }, issueDate: { gte: started } },
    orderBy: { issueDate: "asc" },
    select: { id: true, docNumber: true, companyId: true, taxableValue: true, exchangeRate: true, issueDate: true },
  });
  const byCompany = new Map<string, typeof paid>();
  for (const doc of paid) byCompany.set(doc.companyId, [...(byCompany.get(doc.companyId) ?? []), doc]);
  const chosen = some([...byCompany.keys()], 30);

  let members = 0;
  let entries = 0;
  const memberIds: string[] = [];
  for (const companyId of chosen) {
    const member =
      (await db.loyaltyMember.findUnique({ where: { companyId }, select: { id: true } })) ??
      (await db.loyaltyMember.create({ data: { companyId, referralCode: newCode("REF"), createdAt: byCompany.get(companyId)![0]!.issueDate }, select: { id: true } }));
    memberIds.push(member.id);
    members += 1;
    let earned = 0;
    let balance = 0;
    const lots: { id: string; remaining: number }[] = [];
    for (const doc of byCompany.get(companyId)!) {
      const key = `earn:${doc.id}`;
      const at = new Date(doc.issueDate.getTime() + int(1, 20) * 86400000);
      const points = pointsFor(Number(doc.taxableValue) * Number(doc.exchangeRate), rules);
      if (points <= 0 || (await db.loyaltyEntry.findUnique({ where: { key }, select: { id: true } }))) continue;
      const lot = await db.loyaltyEntry.create({
        data: { memberId: member.id, kind: "EARN", points, remaining: points, expiresAt: expiryFrom(at, rules), documentId: doc.id, key, note: `Bill ${doc.docNumber} paid`, createdAt: at },
        select: { id: true, remaining: true },
      });
      lots.push(lot);
      earned += points;
      balance += points;
      entries += 1;
    }
    // Some points spent on a later bill, from the oldest lot first.
    const spendable = lots.reduce((t, l) => t + l.remaining, 0);
    if (spendable >= rules.minRedeemPoints * 2 && chance(0.6)) {
      let spend = Math.floor(spendable * pick([0.25, 0.4, 0.5]));
      const taken: { id: string; points: number }[] = [];
      for (const lot of lots) {
        if (spend <= 0) break;
        const take = Math.min(lot.remaining, spend);
        await db.loyaltyEntry.update({ where: { id: lot.id }, data: { remaining: { decrement: take } } });
        taken.push({ id: lot.id, points: take });
        spend -= take;
      }
      const points = taken.reduce((t, x) => t + x.points, 0);
      await db.loyaltyEntry.create({ data: { memberId: member.id, kind: "REDEEM", points: -points, lots: taken, note: "Redeemed on a bill", createdById: pick(ctx.people).id, createdAt: daysAgo(int(5, 60)) } });
      balance -= points;
      entries += 1;
    }
    // A birthday for some, a few of them this coming week.
    const soon = chance(0.25);
    const day = soon ? daysAhead(int(0, 6)) : daysAgo(int(0, 364));
    const typed = chance(0.7) ? new Date(Date.UTC(int(1965, 1998), day.getUTCMonth(), Math.min(day.getUTCDate(), 28))) : null;
    await db.loyaltyMember.update({ where: { id: member.id }, data: { pointsEarned: earned, pointsBalance: balance, birthday: typed } });
  }

  // A few customers who came on another's code, rewarded when their first bill was paid.
  let referrals = 0;
  for (let i = 1; i + 1 < memberIds.length && referrals < 4; i += 7) {
    const [referrer, friend] = [memberIds[i - 1]!, memberIds[i]!];
    const key = `referral:${friend}`;
    if (await db.loyaltyEntry.findUnique({ where: { key }, select: { id: true } })) continue;
    const at = daysAgo(int(20, 200));
    await db.loyaltyEntry.create({ data: { memberId: referrer, kind: "REFERRAL", points: rules.referrerPoints, remaining: rules.referrerPoints, expiresAt: expiryFrom(at, rules), key, note: "Referred a customer whose first bill was paid", createdAt: at } });
    await db.loyaltyMember.update({ where: { id: referrer }, data: { pointsBalance: { increment: rules.referrerPoints }, pointsEarned: { increment: rules.referrerPoints } } });
    await db.loyaltyMember.update({ where: { id: friend }, data: { referredById: referrer, referralRewardedAt: at } });
    referrals += 1;
  }

  log("Loyalty & offers", `${members} members, ${entries} point entries, ${referrals} referrals, 4 offers — shown once the add-on is installed`);
}
