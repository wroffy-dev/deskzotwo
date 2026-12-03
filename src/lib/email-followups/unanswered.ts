import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { notifyUser } from "@/lib/notify";
import { mayAccess } from "@/lib/authz/access";
import { companyPath } from "@/lib/record-links";
import { workspaceClock } from "@/lib/time/workspace";
import { sendTimeFor } from "@/lib/nurture/replies";
import { activeManagerOf } from "@/lib/expenses/route";
import { agentMayRead, ourDomains } from "@/lib/mail-reading/server";
import { automatedReason, normalizeText, topMessage } from "@/lib/email-contacts/parse";
import { UNANSWERED_WINDOW_DAYS, needsNoReply, threadKey } from "@/lib/email-followups/rules";
import { followUpConfig, followUpMailboxes } from "@/lib/email-followups/settings";

/**
 * Customer emails waiting for a reply (owner, 27 Nov 2026 — email follow-ups, #3). In the mailboxes the "Follow-ups"
 * reader may read (src/lib/mail-reading), where an admin switched it on:
 *
 *   · An email from a customer or a prospect — not a vendor, not a colleague, not a reseller's customer — addressed to the
 *     mailbox's owner (not just copied), that isn't automated or a plain "thanks", waits for a reply.
 *   · It's answered by a reply in its thread, a reply to the sender about it from any mailbox Deskzo reads (a colleague's),
 *     an email or document sent to them from Deskzo, or a call to the company that got through — or it's taken over by a
 *     later email in the thread. An email to them about something else doesn't answer it.
 *   · Not answered N hours on (24 by default): its owner is reminded, once, in working hours. M hours on (48), and a while
 *     after the reminder: their manager is told, once — who wrote and when, never the subject.
 *   · A week on it's let go. Each email is looked at once, and that look is logged (MailReadLog) as every agent's is.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FRESH_PER_TICK = 100;
const OPEN_PER_TICK = 200;
const TOLD_PER_TICK = 40;

export type UnansweredRun = { looked: number; waiting: number; answered: number; nudged: number; escalated: number; reason?: string };

const MESSAGE = {
  id: true,
  userId: true,
  threadId: true,
  fromEmail: true,
  fromName: true,
  toEmails: true,
  subject: true,
  bodyText: true,
  sentAt: true,
  companyId: true,
  leadId: true,
} satisfies Prisma.MailMessageSelect;
type Message = Prisma.MailMessageGetPayload<{ select: typeof MESSAGE }>;

/** Its subject without the "Re:"s — the same conversation in another mailbox, whose thread ids are its own. */
function sameSubject(m: Message): Prisma.MailMessageWhereInput | null {
  const key = threadKey(m.subject);
  return key.length >= 4 ? { subject: { contains: key.slice(0, 120), mode: "insensitive" } } : null;
}

/** The same conversation in the same mailbox: its thread, else its subject. */
function sameThread(m: Message): Prisma.MailMessageWhereInput | null {
  return m.threadId ? { threadId: m.threadId } : sameSubject(m);
}

/** Why it needs no reply, or null when it does. */
async function noReplyNeeded(m: Message, mailbox: string, ours: Set<string>): Promise<string | null> {
  if (!m.companyId) return "Nobody known in Deskzo.";
  if (ours.has(m.fromEmail.slice(m.fromEmail.lastIndexOf("@") + 1))) return "From a colleague.";
  if (!m.toEmails.includes(mailbox)) return "Copied, not addressed to them.";
  const company = await db.company.findUnique({ where: { id: m.companyId }, select: { relationshipType: true, alsoCustomer: true, managedByResellerId: true } });
  if (!company) return "The company isn't there any more.";
  if (company.managedByResellerId) return "A reseller's customer.";
  if (company.relationshipType === "VENDOR" && !company.alsoCustomer) return "A vendor's email.";
  const top = topMessage(normalizeText(m.bodyText));
  const automated = automatedReason(m.fromEmail, m.subject, top);
  if (automated) return `${automated}.`;
  if (needsNoReply(top)) return "A thank-you or an OK — nothing asked.";
  return null;
}

/** What answered it, or took it over — or null while it still waits. */
async function settledBy(m: Message): Promise<{ outcome: "ANSWERED" | "PASSED"; reason: string } | null> {
  const thread = sameThread(m);
  const subject = sameSubject(m);
  const after = { gt: m.sentAt };
  if (thread && (await db.mailMessage.findFirst({ where: { userId: m.userId, direction: "OUT", sentAt: after, ...thread }, select: { id: true } }))) {
    return { outcome: "ANSWERED", reason: "Replied in the thread." };
  }
  // A colleague answering from their own mailbox: to the sender, about the same thing. An email to them about something
  // else doesn't answer this one.
  const toThem = { OR: [{ toEmails: { has: m.fromEmail } }, { ccEmails: { has: m.fromEmail } }] };
  if (subject && (await db.mailMessage.findFirst({ where: { direction: "OUT", sentAt: after, AND: [toThem, subject] }, select: { id: true } }))) {
    return { outcome: "ANSWERED", reason: "Somebody replied to them about it." };
  }
  // A document emailed to them from Deskzo since — very often the answer itself (the quote they asked for).
  if (await db.marketingMessage.findFirst({ where: { toEmail: { equals: m.fromEmail, mode: "insensitive" }, status: "SENT", messageClass: "TRANSACTIONAL", sentByUserId: { not: null }, sentAt: after }, select: { id: true } })) {
    return { outcome: "ANSWERED", reason: "Emailed from Deskzo since." };
  }
  if (m.companyId && (await db.callLog.findFirst({ where: { companyId: m.companyId, outcome: "CONNECTED", startedAt: after }, select: { id: true } }))) {
    return { outcome: "ANSWERED", reason: "A call to them got through since." };
  }
  if (thread && (await db.mailMessage.findFirst({ where: { userId: m.userId, direction: "IN", sentAt: after, id: { not: m.id }, ...thread }, select: { id: true } }))) {
    return { outcome: "PASSED", reason: "A later email in the thread took over." };
  }
  return null;
}

/** The heartbeat's turn: new emails looked at, open ones checked for a reply, and the reminders due sent. */
export async function runUnanswered(now = new Date()): Promise<UnansweredRun> {
  const out: UnansweredRun = { looked: 0, waiting: 0, answered: 0, nudged: 0, escalated: 0 };
  try {
    const config = await followUpConfig();
    if (!config.unansweredOn) return { ...out, reason: "off" };
    const mailboxes = await followUpMailboxes();
    if (!mailboxes.length) return { ...out, reason: "no mailbox may be read for follow-ups" };
    const connections = await db.mailConnection.findMany({ where: { userId: { in: mailboxes } }, select: { userId: true, mailbox: true } });
    const mailboxOf = new Map(connections.map((c) => [c.userId, c.mailbox.toLowerCase()]));
    const oursOf = new Map<string, Set<string>>();
    const ours = async (userId: string) => {
      if (!oursOf.has(userId)) oursOf.set(userId, await ourDomains(mailboxOf.get(userId) ?? ""));
      return oursOf.get(userId)!;
    };
    const windowStart = new Date(now.getTime() - UNANSWERED_WINDOW_DAYS * DAY);

    // 1. Emails old enough to remind about, not looked at yet: does each wait for a reply?
    const fresh = await db.mailMessage.findMany({
      where: { userId: { in: [...mailboxOf.keys()] }, direction: "IN", companyId: { not: null }, sentAt: { gte: windowStart, lte: new Date(now.getTime() - config.nudgeAfterHours * HOUR) }, unanswered: { is: null } },
      orderBy: { sentAt: "asc" },
      take: FRESH_PER_TICK,
      select: MESSAGE,
    });
    for (const m of fresh) {
      const mailbox = mailboxOf.get(m.userId)!;
      // Only an email the reader may read is read — and that look logged.
      if (!(await agentMayRead("followups", [m.id], "follow-ups: does a customer's email wait for a reply")).length) continue;
      out.looked += 1;
      const why = await noReplyNeeded(m, mailbox, await ours(m.userId));
      await db.emailUnanswered
        .create({ data: { messageId: m.id, userId: m.userId, companyId: m.companyId!, ...(why ? { outcome: "PASSED", reason: why.slice(0, 200), closedAt: now } : {}) } })
        .catch((err) => {
          if (!(err instanceof Error && "code" in err && (err as { code?: string }).code === "P2002")) throw err;
        });
    }

    // 2. The ones waiting: answered since? Reminders due?
    const clock = await workspaceClock();
    const working = sendTimeFor(now, clock.zone).getTime() <= now.getTime();
    const open = await db.emailUnanswered.findMany({ where: { outcome: null }, orderBy: { createdAt: "asc" }, take: OPEN_PER_TICK, include: { message: { select: MESSAGE } } });
    let told = 0;
    for (const row of open) {
      const m = row.message;
      const close = (outcome: "ANSWERED" | "PASSED", reason: string) => db.emailUnanswered.update({ where: { id: row.id }, data: { outcome, reason: reason.slice(0, 200), closedAt: now } });
      if (!mailboxOf.has(row.userId)) {
        await close("PASSED", "Its mailbox isn't read for follow-ups any more.");
        continue;
      }
      const settled = await settledBy(m);
      if (settled) {
        await close(settled.outcome, settled.reason);
        if (settled.outcome === "ANSWERED") out.answered += 1;
        continue;
      }
      if (m.sentAt < windowStart) {
        await close("PASSED", "A week old — no longer reminded about.");
        continue;
      }
      out.waiting += 1;
      if (!working || told >= TOLD_PER_TICK) continue;
      const company = await db.company.findUnique({ where: { id: row.companyId }, select: { name: true, companySeq: true } });
      if (!company) {
        await close("PASSED", "The company isn't there any more.");
        continue;
      }
      const who = m.fromName || m.fromEmail;
      if (!row.nudgedAt) {
        await notifyUser({
          userId: row.userId,
          type: "EMAIL_UNANSWERED",
          title: `${who} at ${company.name} is waiting for your reply`,
          message: `“${m.subject || "(no subject)"}” — received ${clock.dateTimeShort(m.sentAt)}. This stops by itself once you reply.`.slice(0, 500),
          link: companyPath(company.companySeq),
        });
        await db.emailUnanswered.update({ where: { id: row.id }, data: { nudgedAt: now } });
        out.nudged += 1;
        told += 1;
        continue;
      }
      // Their manager: once, after the hours set and a fair while after the reminder (a Friday evening's email isn't
      // escalated on Monday morning straight after it).
      const escalateAt = m.sentAt.getTime() + config.escalateAfterHours * HOUR;
      const gap = Math.max(2, config.escalateAfterHours - config.nudgeAfterHours) * HOUR;
      if (config.escalateAfterHours > 0 && !row.escalatedAt && now.getTime() >= escalateAt && now.getTime() - row.nudgedAt.getTime() >= gap) {
        const managerId = await activeManagerOf(row.userId);
        if (managerId) {
          const person = await db.user.findUnique({ where: { id: row.userId }, select: { name: true } });
          await notifyUser({
            userId: managerId,
            type: "EMAIL_UNANSWERED",
            title: `${person?.name ?? "Somebody"} hasn't replied to ${company.name} yet`,
            message: `An email from ${who} came in ${clock.dateTimeShort(m.sentAt)} and still waits for a reply, ${Math.round((now.getTime() - m.sentAt.getTime()) / HOUR)} hours on.`,
            ...((await mayAccess(managerId, "companies", "view", row.companyId)) ? { link: companyPath(company.companySeq) } : {}),
          });
          out.escalated += 1;
          told += 1;
        }
        await db.emailUnanswered.update({ where: { id: row.id }, data: { escalatedAt: now, managerId } });
      }
    }
    return out;
  } catch (err) {
    if (notMigratedYet(err)) return { ...out, reason: "not migrated" };
    throw err;
  }
}

export type UnansweredReport = { looked: number; nudged: number; escalated: number; answeredAfter: number; waitingNow: number };

/** The last 30 days, for Settings. */
export async function unansweredReport(now = new Date()): Promise<UnansweredReport> {
  const since = new Date(now.getTime() - 30 * DAY);
  try {
    const [looked, nudged, escalated, answeredAfter, waitingNow] = await Promise.all([
      db.emailUnanswered.count({ where: { createdAt: { gte: since } } }),
      db.emailUnanswered.count({ where: { nudgedAt: { gte: since } } }),
      db.emailUnanswered.count({ where: { escalatedAt: { gte: since }, managerId: { not: null } } }),
      db.emailUnanswered.count({ where: { nudgedAt: { gte: since }, outcome: "ANSWERED" } }),
      db.emailUnanswered.count({ where: { outcome: null } }),
    ]);
    return { looked, nudged, escalated, answeredAfter, waitingNow };
  } catch (err) {
    if (notMigratedYet(err)) return { looked: 0, nudged: 0, escalated: 0, answeredAfter: 0, waitingNow: 0 };
    throw err;
  }
}
