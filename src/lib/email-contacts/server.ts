import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { notMigratedYet } from "@/lib/not-migrated";
import { STILL_THERE } from "@/lib/contacts/left";
import { designationData } from "@/lib/contacts/designations";
import { emailDomain } from "@/lib/support-mail/domain-match";
import { companyForSender } from "@/lib/email-contacts/company-match";
import { addressOf } from "@/lib/mail-reading/agents";
import type { ReadMail } from "@/lib/mail-reading/providers";
import { automatedReason, guessFromScores, normalizeText, parseSignature, scoreEmail, skipMatch, topMessage, typeKey, type ContactInfo } from "./parse";

/**
 * "Contacts from email" (owner, 27 Nov 2026): a mailbox reader (src/lib/mail-reading/agents.ts) that reads the signature
 * of every email received in the mailboxes an admin lets it read, with the reader of the Office Script the owner ran
 * over Outlook (./parse.ts) — its Skip List and its customer-or-vendor guess too.
 *
 *   · **Somebody already a contact**: their blank phone, designation and LinkedIn filled from it — never one already
 *     written over — and the change in the audit log.
 *   · **Somebody new**: kept on Contacts › Suggested from email, one row an address, each email from them adding what
 *     the last one lacked (or, a newer one with a clear signature, replacing it). One click makes the company and the
 *     contact, or the contact alone at a company Deskzo has by their domain.
 *   · **Never read as anybody**: the workspace's own people and domains, the mailbox itself, automated and bulk mail
 *     (no-reply, notifications, newsletters, auto-replies), and the Skip List.
 *
 * Only what the signature says is kept for a new sender — not the email. Who may see a suggestion: the people in whose
 * mailbox it was read, and admins.
 */

export type ReadOutcome = "filled" | "suggested" | "seen" | "skipped" | "none";

/** One field of a contact filled from a signature: what it was (always blank — only blanks are filled), what it became. */
export type FilledField = { field: "phone" | "linkedinUrl" | "designationId"; before: string | null; after: string; shown: string };

/** A fill, kept. A workspace without the table yet keeps none — the contact is filled all the same. */
async function recordFill(row: { contactId: string; companyId: string | null; mailboxUserId: string; fromEmail: string; subject: string | null; fields: FilledField[] }) {
  try {
    await db.emailContactFill.create({ data: { ...row, fields: row.fields } });
  } catch (err) {
    if (!notMigratedYet(err)) throw err;
  }
}

/** The Skip List, read once a page. */
export async function skipList(): Promise<string[]> {
  try {
    return (await db.emailContactSkip.findMany({ select: { entry: true } })).map((s) => s.entry.toLowerCase());
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
}

/** "Skip List" entries as they're kept: an address, a domain or a word, lower case, with "mailto:" and stray marks gone. */
export function skipEntry(v: string): string {
  return String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/^mailto:/, "")
    .replace(/^[*@.\s]+/, "")
    .replace(/[\s,;]+$/, "")
    .slice(0, 200);
}

const clip = (v: string, n = 300) => (v ? v.slice(0, n) : "");

/** The phone a contact takes: their mobile, else the office line. */
const phoneOf = (info: ContactInfo) => info.mobile || info.officePhone || "";

/** A LinkedIn address as contacts keep it. */
const linkedInOf = (v: string) => (v ? (/^https?:\/\//i.test(v) ? v : `https://${v}`) : "");

/** One email, read for its sender. `mailbox` is lower case; `ours` the workspace's own domains (src/lib/mail-reading/server.ts). */
export async function readContactFrom(mail: ReadMail, ctx: { userId: string; mailbox: string; ours: Set<string>; skips: string[] }): Promise<ReadOutcome> {
  const sender = addressOf(mail.fromEmail);
  if (!sender || sender === ctx.mailbox) return "none";
  const domain = emailDomain(sender) ?? "";
  if (ctx.ours.has(domain)) return "none";
  if (skipMatch(sender, ctx.skips)) return "skipped";
  const subject = (mail.subject || "").trim();
  const top = topMessage(normalizeText(mail.bodyText || ""));
  if (automatedReason(sender, subject, top)) return "skipped";

  const parsed = parseSignature(top, sender, mail.bodyHtml ?? "");
  const info = parsed.info;
  const key = typeKey(sender);
  const [customer, vendor] = scoreEmail(subject, top);
  if (customer || vendor) {
    await db.emailTypeScore.upsert({ where: { key }, create: { key, customer, vendor }, update: { customer: { increment: customer }, vendor: { increment: vendor } } });
  }

  // Somebody Deskzo has: their blanks filled.
  const known = await db.contact.findMany({
    where: { email: { equals: sender, mode: "insensitive" }, ...STILL_THERE },
    select: { id: true, name: true, companyId: true, phone: true, linkedinUrl: true, designationId: true, designation: true },
  });
  if (known.length) {
    let filled = false;
    for (const c of known) {
      const data: Record<string, unknown> = {};
      const phone = phoneOf(info);
      if (!c.phone && phone) data.phone = clip(phone, 100);
      if (!c.linkedinUrl && info.linkedIn) data.linkedinUrl = clip(linkedInOf(info.linkedIn), 2000);
      if (!c.designationId && c.designation === "OTHER" && info.designation) Object.assign(data, (await designationData(db, { designationName: clip(info.designation, 80) })) ?? {});
      const what = Object.keys(data).filter((k) => k !== "designation");
      if (!what.length) continue;
      await db.contact.update({ where: { id: c.id }, data });
      // Kept with what each field was, for Contacts › Updated from email and its Undo (owner, 29 Nov 2026).
      await recordFill({
        contactId: c.id,
        companyId: c.companyId,
        mailboxUserId: ctx.userId,
        fromEmail: sender,
        subject: clip(subject, 300) || null,
        fields: what.map((k): FilledField => ({
          field: k as FilledField["field"],
          before: null,
          after: String(data[k] ?? ""),
          shown: k === "designationId" ? clip(info.designation, 80) : String(data[k] ?? ""),
        })),
      });
      await recordAudit({
        userId: ctx.userId,
        action: "UPDATE",
        entityType: "Contact",
        entityId: c.id,
        entityLabel: `${c.name}: ${what.map((k) => ({ phone: "phone", linkedinUrl: "LinkedIn", designationId: "designation" })[k] ?? k).join(", ")} filled from an email signature (Contacts from email)`,
      });
      filled = true;
    }
    return filled ? "filled" : "seen";
  }

  // Somebody new: suggested, with the company Deskzo has by their domain when there is exactly one — the domain its
  // contacts write from, or its website (owner, 30 Nov 2026 — src/lib/email-contacts/company-match.ts).
  const companyId = (await companyForSender(sender))?.id ?? null;
  const at = Number.isNaN(mail.sentAt.getTime()) ? new Date() : mail.sentAt;
  const fields = {
    fullName: clip(info.fullName, 200),
    company: clip(info.company, 200),
    designation: clip(info.designation, 80),
    mobile: clip(info.mobile, 100),
    officePhone: clip(info.officePhone, 100),
    alternateEmail: clip(info.alternateEmail, 254),
    website: clip(info.website, 500),
    linkedIn: clip(linkedInOf(info.linkedIn), 500),
    address: clip(info.address, 1000),
  };
  const was = await db.emailContactSuggestion.findUnique({ where: { email: sender } });
  if (!was) {
    await db.emailContactSuggestion.create({
      data: { email: sender, ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v || null])), typeKey: key, companyId, seenBy: [ctx.userId], lastSubject: clip(subject, 300) || null, firstSeenAt: at, lastSeenAt: at },
    });
    return "suggested";
  }
  // As the Excel sheet did: a newer email with a clear signature replaces what it says; otherwise only blanks are filled.
  const newest = at >= was.lastSeenAt;
  const replace = newest && parsed.strong;
  const update: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v && (replace || !was[k as keyof typeof fields])) update[k] = v;
  }
  await db.emailContactSuggestion.update({
    where: { id: was.id },
    data: {
      ...update,
      emails: { increment: 1 },
      ...(newest ? { lastSeenAt: at, lastSubject: clip(subject, 300) || null } : {}),
      ...(at < was.firstSeenAt ? { firstSeenAt: at } : {}),
      ...(was.seenBy.includes(ctx.userId) ? {} : { seenBy: { push: ctx.userId } }),
      ...(!was.companyId && companyId ? { companyId } : {}),
    },
  });
  return "seen";
}

/** "Customer?" or "Vendor?" from the points every email from that company has given, or "". */
export async function guessFor(keys: string[]): Promise<Map<string, "CLIENT" | "VENDOR" | null>> {
  const out = new Map<string, "CLIENT" | "VENDOR" | null>();
  if (!keys.length) return out;
  const rows = await db.emailTypeScore.findMany({ where: { key: { in: [...new Set(keys)] } } });
  for (const r of rows) {
    const g = guessFromScores(r.customer, r.vendor);
    out.set(r.key, g === "Customer?" ? "CLIENT" : g === "Vendor?" ? "VENDOR" : null);
  }
  return out;
}
