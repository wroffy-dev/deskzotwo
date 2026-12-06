import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { digestSecret } from "@/lib/crypto";
import { companyNameFor, intakeLead, leadPayloadSchema } from "@/lib/lead-capture/intake";
import { leadCapacityError } from "@/lib/leads/limits";
import { LeadRuleRefused } from "@/lib/leads/intake-owner";
import { ENQUIRY_SENDER_PER_HOUR, ENQUIRY_SITE_PER_DAY, type EnquiryFields } from "@/lib/sites/enquiry-form";

/**
 * Website › Enquiries (owner, 6 Dec 2026): what a website's enquiry form sends becomes a lead, as an enquiry through the
 * lead capture API does (src/lib/lead-capture/intake.ts) — matched to a company, assigned by the lead assignment rules or
 * to the person Website › Settings names, scored and told about — and is kept here too, with the lead it made, so each
 * website lists its own.
 *
 *   · **Once.** The same enquiry sent twice the same day (a double click, a retry) has the same fingerprint, and is kept
 *     once.
 *   · **A limit per sender and per website.** At most `ENQUIRY_SENDER_PER_HOUR` an hour from one address, counted by a
 *     keyed digest of it (never the address), and `ENQUIRY_SITE_PER_DAY` a day for a website.
 *   · **No consent.** Asking a question isn't agreeing to be sent marketing: none is recorded, as with the API.
 *   · **Nobody raised it.** The website did: incentives on leads raised aren't paid on it.
 *
 * Runs as the workspace (the public site calls it inside `runAsTenant`). The form's own checks, the trap and the
 * site's host are the route's (src/app/site-public/[slug]/enquiry.json/route.ts).
 */

export type SiteEnquiryOutcome = "created" | "contact" | "reseller" | "refused" | "failed";

export const OUTCOME_WORDS: Record<string, string> = {
  created: "Lead made",
  contact: "Contact made",
  reseller: "Passed to a reseller",
  refused: "Not made into a lead",
  failed: "Couldn't be saved as a lead",
};

/** "2026-12-06", the day in India. */
export const istDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

/** The same enquiry the same day: what makes a second one the first again. */
export function enquiryFingerprint(siteKey: string, f: EnquiryFields, at: Date): string {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  return createHash("sha256")
    .update(JSON.stringify([siteKey, norm(f.name), f.phone.replace(/\D/g, ""), norm(f.email), norm(f.message), istDay(at)]))
    .digest("hex")
    .slice(0, 48);
}

const isUniqueClash = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

export type ReceiveAnswer = { ok: true; already?: true } | { ok: false; status: 429 | 500; error: string };

/**
 * One enquiry from a website's form, kept and made into a lead. `siteLabel` is what the lead says it came through
 * ("Website · Monsoon Atelier"); `ip` the sender's address as the proxy saw it, or null where it can't be told.
 */
export async function receiveSiteEnquiry(input: { siteKey: string; siteLabel: string; sectionId: string; page: string; fields: EnquiryFields; ip: string | null; now?: Date }): Promise<ReceiveAnswer> {
  const now = input.now ?? new Date();
  const { siteKey, fields } = input;
  const senderHash = (await digestSecret(`site-enquiry|${input.ip ?? "unknown"}|${istDay(now)}`)).slice(0, 44);

  const enquiryKey = enquiryFingerprint(siteKey, fields, now);
  if (await db.siteEnquiry.findUnique({ where: { enquiryKey }, select: { id: true } })) return { ok: true, already: true };

  const [fromSender, toSite] = await Promise.all([
    db.siteEnquiry.count({ where: { senderHash, receivedAt: { gt: new Date(now.getTime() - 3_600_000) } } }),
    db.siteEnquiry.count({ where: { siteKey, receivedAt: { gt: new Date(now.getTime() - 86_400_000) } } }),
  ]);
  if (fromSender >= ENQUIRY_SENDER_PER_HOUR || toSite >= ENQUIRY_SITE_PER_DAY) return { ok: false, status: 429, error: "Too many messages have been sent from here just now. Please try again later, or call us." };

  const record = {
    siteKey,
    enquiryKey,
    page: input.page.slice(0, 200),
    sectionId: input.sectionId.slice(0, 64),
    name: fields.name,
    phone: fields.phone || null,
    email: fields.email || null,
    message: fields.message || null,
    senderHash,
    receivedAt: now,
  };
  const note = async (outcome: SiteEnquiryOutcome, why: string) => {
    await db.siteEnquiry.create({ data: { ...record, outcome, note: why.slice(0, 500) } }).catch((err) => {
      if (!isUniqueClash(err)) throw err;
    });
  };

  const site = await db.site.findUnique({ where: { key: siteKey }, select: { enquiryOwnerUserId: true } });
  const owner = site?.enquiryOwnerUserId ? await db.user.findFirst({ where: { id: site.enquiryOwnerUserId, active: true }, select: { id: true } }) : null;

  const parsed = leadPayloadSchema.safeParse({
    name: fields.name,
    phone: fields.phone,
    email: fields.email,
    message: fields.message,
    source: "WEBSITE",
    product_interest: input.siteLabel.slice(0, 200),
  });
  if (!parsed.success) {
    await note("refused", parsed.error.issues.map((i) => i.message).join("; "));
    return { ok: true };
  }
  const p = parsed.data;
  try {
    const result = await intakeLead({ id: null, name: input.siteLabel, sourceLabel: input.siteLabel, createdById: null }, p, {
      ...(owner ? { ownerUserId: owner.id } : {}),
      leadTitle: `Website enquiry — ${companyNameFor(p)}`.slice(0, 200),
      notifyTitle: "A website enquiry was assigned to you",
      raisedBy: null,
      path: "site",
      inTransaction: async (tx, made) => {
        await tx.siteEnquiry.create({ data: { ...record, outcome: made.leadId ? "created" : "contact", leadId: made.leadId, contactId: made.contactId } });
      },
    });
    if (result.status === "reseller") await note("reseller", "A reseller's customer: passed to the reseller's account manager, as any website enquiry is.");
    else if (result.status === "duplicate") await note("created", "Already a lead.");
    return { ok: true };
  } catch (err) {
    if (isUniqueClash(err)) return { ok: true, already: true };
    const full = leadCapacityError(err);
    if (full || err instanceof LeadRuleRefused) {
      await note("refused", full ? full.message : (err as Error).message);
      return { ok: true };
    }
    console.error("site enquiry failed", err);
    // Kept, so it isn't lost: somebody can still reply from Website › Enquiries.
    await note("failed", err instanceof Error ? err.message : String(err)).catch(() => undefined);
    return { ok: true };
  }
}

export type SiteEnquiryRow = {
  id: string;
  seq: number;
  page: string;
  name: string;
  phone: string | null;
  email: string | null;
  message: string | null;
  outcome: string;
  note: string | null;
  receivedAt: Date;
  lead: { seq: number; title: string } | null;
};

export const ENQUIRIES_PER_PAGE = 50;

/** A website's enquiries, newest first, a page at a time, with the leads they made. */
export async function siteEnquiries(siteKey: string, page = 1): Promise<{ rows: SiteEnquiryRow[]; total: number }> {
  const skip = (Math.max(1, page) - 1) * ENQUIRIES_PER_PAGE;
  const [rows, total] = await Promise.all([
    db.siteEnquiry.findMany({ where: { siteKey }, orderBy: { receivedAt: "desc" }, skip, take: ENQUIRIES_PER_PAGE }),
    db.siteEnquiry.count({ where: { siteKey } }),
  ]);
  const leadIds = rows.flatMap((r) => (r.leadId ? [r.leadId] : []));
  const leads = leadIds.length ? await db.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, leadSeq: true, title: true } }) : [];
  const byId = new Map(leads.map((l) => [l.id, l]));
  return {
    total,
    rows: rows.map((r) => {
      const lead = r.leadId ? byId.get(r.leadId) : undefined;
      return { id: r.id, seq: r.seq, page: r.page, name: r.name, phone: r.phone, email: r.email, message: r.message, outcome: r.outcome, note: r.note, receivedAt: r.receivedAt, lead: lead ? { seq: lead.leadSeq, title: lead.title } : null };
    }),
  };
}

/** For the Overview: how many in the last 7 and 30 days, in all, and the latest few. */
export async function enquirySummary(siteKey: string, now = new Date()): Promise<{ week: number; month: number; total: number; latest: SiteEnquiryRow[] }> {
  const since = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const [week, month, latest] = await Promise.all([
    db.siteEnquiry.count({ where: { siteKey, receivedAt: { gte: since(7) } } }),
    db.siteEnquiry.count({ where: { siteKey, receivedAt: { gte: since(30) } } }),
    siteEnquiries(siteKey, 1),
  ]);
  return { week, month, total: latest.total, latest: latest.rows.slice(0, 5) };
}
