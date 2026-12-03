import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { draftAnswer, setTestTicketWriter } from "@/lib/tickets/kabir";
import { receiveEmail } from "@/lib/support-mail/receive";
import { ticketSeqFromSubject } from "@/lib/support-mail/rules";
import { agentMayRead, mailReadingEnabled } from "@/lib/mail-reading/server";
import { isFreeMailbox } from "@/lib/email-verification";

/**
 * Support reading customers' emails in the mailboxes an admin lets it read (owner, 23 Nov 2026: "Support tickets next" —
 * phase four of src/lib/mail-reading). A customer who answers a ticket to the person they know — not the helpdesk
 * address — still has their answer on the ticket:
 *
 *   · **Only an email whose subject carries a ticket's number** — [TCK-000123] — and only when that ticket exists (owner,
 *     29 Nov 2026: "it should get the mails with that particular ticket id marked", not read every mail in the mailbox).
 *     Nothing else in the mailbox is opened, and no ticket is made from an email's words. It goes through the helpdesk's
 *     own receiver (src/lib/support-mail/receive.ts) as though it had come to the helpdesk address: a reply on its ticket
 *     from somebody already on it, else the Support inbox. Nothing is sent to the customer — the email went to a person,
 *     who may have answered already — and the ticket's email says whose mailbox it came from. Attachments stay in the
 *     mailbox.
 *   · **Kabir drafts the answer**, kept with the ticket beside its reply box (src/lib/tickets/kabir.ts), written from the
 *     workspace's AI Knowledge files shared with customers (feature "tickets.draft", charged to the mailbox's owner).
 *     Never sent; an agent checks it and answers with Reply by email. No draft when Deskzo AI isn't on for the owner.
 *
 * Only customers (a client or reseller, or a company that is also a customer); never an email Arjun took as money mail
 * or Tara as a lead's reply. Each email once, even copied to several mailboxes; every read logged.
 */

const PER_TICK = 20;
const DAY = 86_400_000;

type Drafter = (input: { system: string; question: string; chargedTo: string }) => Promise<string | null>;

/** For the checks: Kabir's drafts come from here instead of a model. Null puts the gateway back. */
export function setTestTicketDrafter(drafter: Drafter | null) {
  setTestTicketWriter(drafter ? ({ system, question, chargedTo }) => drafter({ system, question, chargedTo }) : null);
}

/**
 * Whether another teammate already took this email: Arjun as money mail, Tara as a nurtured lead's reply or an answer to
 * her check-in. Tara noting an email on an open lead's activity doesn't take it — a customer with a deal open still gets
 * their problem a ticket.
 */
async function takenElsewhere(messageId: string): Promise<boolean> {
  const logs = await db.mailReadLog.findMany({ where: { messageId, agent: { in: ["arjun", "tara"] } }, select: { purpose: true } });
  return logs.some((l) => !l.purpose.includes("passed") && !l.purpose.startsWith("bill:") && !l.purpose.includes("on its activity"));
}

export async function supportReadsMail(now = new Date()): Promise<{ tickets: number; replies: number; inbox: number; drafts: number } | null> {
  try {
    if (!(await mailReadingEnabled())) return null;
    const owners = (await db.mailReadGrant.findMany({ where: { agent: "support", user: { active: true } }, select: { userId: true } })).map((g) => g.userId);
    const out = { tickets: 0, replies: 0, inbox: 0, drafts: 0 };
    if (!owners.length) return out;
    const rows = await db.mailMessage.findMany({
      where: {
        userId: { in: owners },
        direction: "IN",
        sentAt: { gte: new Date(now.getTime() - 14 * DAY) },
        // Only an email marked with a ticket's number — nothing else in the mailbox is read.
        subject: { contains: "TCK-", mode: "insensitive" },
        company: { OR: [{ relationshipType: { in: ["CLIENT", "RESELLER"] } }, { alsoCustomer: true }] },
      },
      orderBy: { sentAt: "asc" },
      take: 200,
      select: {
        id: true,
        userId: true,
        companyId: true,
        fromEmail: true,
        fromName: true,
        toEmails: true,
        ccEmails: true,
        subject: true,
        bodyText: true,
        snippet: true,
        hasAttachments: true,
        sentAt: true,
        user: { select: { name: true } },
      },
    });
    const done = new Set((await db.mailReadLog.findMany({ where: { messageId: { in: rows.map((r) => r.id) }, agent: "support" }, select: { messageId: true } })).map((l) => l.messageId));
    // Our own people (owner, 29 Nov 2026 — "pawan is our staff"): anybody at the workspace's own email domains — the
    // domains its users' addresses are at, a free mail service's never counted — is staff, not a customer, even when not a
    // Deskzo user. Their email on a ticket's thread is the team talking, not the customer answering.
    const users = await db.user.findMany({ select: { email: true } });
    const staffAddresses = new Set(users.map((u) => u.email.toLowerCase()));
    const staffDomains = new Set(users.map((u) => u.email.toLowerCase().split("@")[1] ?? "").filter((d) => d && !isFreeMailbox(d)));
    const isStaff = (address: string) => {
      const a = address.toLowerCase();
      return staffAddresses.has(a) || staffDomains.has(a.split("@")[1] ?? "");
    };
    let handled = 0;
    for (const m of rows) {
      if (handled >= PER_TICK) break;
      if (done.has(m.id)) continue;
      const seq = ticketSeqFromSubject(m.subject);
      if (seq === null) continue;
      if (isStaff(m.fromEmail)) {
        await db.mailReadLog.create({ data: { messageId: m.id, agent: "support", purpose: "ticket: from our own staff — passed" } });
        continue;
      }
      // A number that isn't one of this workspace's tickets: left alone — never a new ticket.
      if (!(await db.ticket.findUnique({ where: { ticketSeq: seq }, select: { id: true } }))) {
        await db.mailReadLog.create({ data: { messageId: m.id, agent: "support", purpose: "ticket: no such ticket — passed" } });
        continue;
      }
      if (await takenElsewhere(m.id)) {
        await db.mailReadLog.create({ data: { messageId: m.id, agent: "support", purpose: "ticket: another teammate's — passed" } });
        continue;
      }
      if (!(await agentMayRead("support", [m.id], "ticket: a customer's email on a ticket")).length) continue;
      handled += 1;
      // The same email in two mailboxes (one copied in) is one ticket: the helpdesk sees one Message-ID.
      const messageId = `<mailbox-${createHash("sha256").update(`${m.companyId}|${m.fromEmail}|${m.subject}|${Math.floor(m.sentAt.getTime() / 60_000)}`).digest("hex").slice(0, 32)}@mail-reading.deskzo>`;
      const text = (m.bodyText || m.snippet) + (m.hasAttachments ? `\n\n[Its attachments are in ${m.user.name}'s mailbox.]` : "");
      const got = await receiveEmail(
        {
          from: { address: m.fromEmail, name: m.fromName },
          to: m.toEmails,
          cc: m.ccEmails,
          subject: m.subject,
          text,
          messageId,
          inReplyTo: null,
          references: [],
          automated: null,
          attachments: [],
          // It arrived in a real mailbox through the provider's own checks, from somebody already in Deskzo.
          senderVerified: true,
          senderCheck: "Read from a connected mailbox",
        },
        now,
        { acknowledge: false, via: `Came to ${m.user.name}'s mailbox` },
      );
      if (got.state === "NEW_TICKET") out.tickets += 1;
      else if (got.state === "REPLY") out.replies += 1;
      else if (got.state === "INBOX") out.inbox += 1;
      if ((got.state === "NEW_TICKET" || got.state === "REPLY") && got.ticketSeq) {
        if (await kabirDrafts(got.ticketSeq, m.userId)) out.drafts += 1;
      }
    }
    return out;
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

/**
 * Kabir's draft answer, kept with the ticket beside its reply box (owner, 29 Nov 2026 — src/lib/tickets/kabir.ts, which
 * drafts every ticket's now). Charged to the mailbox's owner, at once. Never throws; false when there's none.
 */
async function kabirDrafts(ticketSeq: number, chargedTo: string): Promise<boolean> {
  try {
    const ticket = await db.ticket.findUnique({ where: { ticketSeq }, select: { id: true } });
    return ticket ? (await draftAnswer(ticket.id, chargedTo)).ok : false;
  } catch (err) {
    console.error("[mail-reading] Kabir couldn't draft a ticket's answer", err instanceof Error ? err.message : err);
    return false;
  }
}
