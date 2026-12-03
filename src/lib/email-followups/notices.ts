import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { STILL_THERE } from "@/lib/contacts/left";
import { notifyUser } from "@/lib/notify";
import { recordAudit } from "@/lib/audit";
import { companyPath } from "@/lib/record-links";
import { workspaceClock } from "@/lib/time/workspace";
import { deliveryNotice, leftCompanyHint } from "@/lib/email-followups/rules";

/**
 * Bounces and contacts who have left (owner, 27 Nov 2026 — email follow-ups, #5), read as a mailbox is read
 * (src/lib/mail-reading/server.ts `readOne`), where an admin switched it on and lets the "Follow-ups" reader read that
 * mailbox. Neither email is kept — a bounce comes from a mail server, not a customer — so what was done is in the audit.
 *
 *   · **A bounce** whose address doesn't work (src/lib/email-followups/rules.ts `deliveryNotice`): each contact still at
 *     their company with that address is marked not working (REPORTED), as a campaign's bounce marks it — documents,
 *     reminders and campaigns then leave it out until somebody fixes the address. Their account manager is told.
 *   · **An auto-reply saying they've left**: their account manager is told once, with any address it gave. Marking them
 *     left stays a person's decision (Company › Contacts) — an out-of-office can be worded loosely.
 */

type Mail = { fromEmail: string; fromName: string | null; subject: string; bodyText: string; sentAt: Date };
type Context = { userId: string; mailbox: string; ours: Set<string> };

/** Whoever looks after the company — its account manager while still here — else the mailbox's owner. */
async function whoToTell(ownerUserId: string | null, mailboxOwner: string): Promise<string> {
  if (ownerUserId) {
    const owner = await db.user.findUnique({ where: { id: ownerUserId }, select: { active: true } });
    if (owner?.active) return ownerUserId;
  }
  return mailboxOwner;
}

/** One email read from a mailbox: acted on when it's a bounce or a "has left" auto-reply. Never throws. */
export async function readDeliveryNotice(m: Mail, ctx: Context, now = new Date()): Promise<"bounce" | "left" | "none"> {
  try {
    const bounce = deliveryNotice({ fromEmail: m.fromEmail, fromName: m.fromName, subject: m.subject, text: m.bodyText }, ctx);
    if (bounce) return (await markBounced(bounce.failed, bounce.why, m, ctx, now)) ? "bounce" : "none";
    const left = leftCompanyHint({ fromEmail: m.fromEmail, subject: m.subject, text: m.bodyText }, ctx);
    if (left) return (await noteLeft(left, m, ctx, now)) ? "left" : "none";
    return "none";
  } catch (err) {
    if (!notMigratedYet(err)) console.error("[follow-ups] a delivery notice couldn't be read", err instanceof Error ? err.message : err);
    return "none";
  }
}

async function markBounced(addresses: string[], why: string, m: Mail, ctx: Context, now: Date): Promise<number> {
  const clock = await workspaceClock();
  let marked = 0;
  for (const address of addresses) {
    const contacts = await db.contact.findMany({
      where: { email: { equals: address, mode: "insensitive" }, ...STILL_THERE },
      select: { id: true, name: true, email: true, emailStatus: true, emailCheckedValue: true, company: { select: { name: true, companySeq: true, ownerUserId: true } } },
      take: 10,
    });
    for (const c of contacts) {
      if (!c.email) continue;
      // Already known not to work: nothing new to say.
      if (c.emailStatus === "INVALID" && c.emailCheckedValue?.toLowerCase() === c.email.toLowerCase()) continue;
      const detail = `Bounced: an email to it from ${ctx.mailbox} came back undelivered on ${clock.date(m.sentAt)}${why ? ` — ${why}` : "."}`.slice(0, 500);
      await db.contact.update({
        where: { id: c.id },
        data: { emailStatus: "INVALID", emailCheckedValue: c.email, emailCheckedAt: now, emailCheckMethod: "REPORTED", emailCheckDetail: detail },
      });
      await recordAudit({ userId: ctx.userId, action: "UPDATE", entityType: "Contact", entityId: c.id, entityLabel: `${c.name}'s email ${c.email} marked not working — a bounce in ${ctx.mailbox}`.slice(0, 500) });
      await notifyUser({
        userId: await whoToTell(c.company.ownerUserId, ctx.userId),
        type: "CONTACT_EMAIL_PROBLEM",
        title: `Email to ${c.name} at ${c.company.name} bounced`,
        message: `${c.email} doesn't work${why ? `: ${why}` : "."} Deskzo leaves it out of documents and emails until somebody puts the right address in.`.slice(0, 500),
        link: companyPath(c.company.companySeq),
      });
      marked += 1;
    }
  }
  return marked;
}

async function noteLeft(left: { said: string; others: string[] }, m: Mail, ctx: Context, now: Date): Promise<boolean> {
  const contact = await db.contact.findFirst({
    where: { email: { equals: m.fromEmail, mode: "insensitive" }, ...STILL_THERE },
    select: { id: true, name: true, company: { select: { name: true, companySeq: true, ownerUserId: true } } },
  });
  if (!contact) return false;
  if (await db.contactLeftHint.findUnique({ where: { contactId: contact.id }, select: { id: true } })) return false;
  const told = await whoToTell(contact.company.ownerUserId, ctx.userId);
  try {
    await db.contactLeftHint.create({ data: { contactId: contact.id, said: left.said, otherEmails: left.others, userId: ctx.userId, toldUserId: told, createdAt: now } });
  } catch (err) {
    // The same auto-reply read twice at once: the other one told them.
    if (err instanceof Error && "code" in err && (err as { code?: string }).code === "P2002") return false;
    throw err;
  }
  await notifyUser({
    userId: told,
    type: "CONTACT_EMAIL_PROBLEM",
    title: `${contact.name} may have left ${contact.company.name}`,
    message: `Their auto-reply says: “${left.said}”${left.others.length ? ` It gives ${left.others.join(", ")}.` : ""} If so, mark them as left on the company's Contacts.`.slice(0, 600),
    link: companyPath(contact.company.companySeq),
  });
  return true;
}
