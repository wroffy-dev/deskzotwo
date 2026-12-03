import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { contactAccess, documentAccess, leadAccess } from "@/lib/authz/access";
import { contactScope } from "@/lib/authz/contact-access";
import { contactMasker } from "@/lib/contacts/masking";
import { STILL_THERE } from "@/lib/contacts/left";
import { contactRoleLabel } from "@/lib/validation/company";
import { companyPath, leadPath } from "@/lib/record-links";
import { leadStages } from "@/lib/pipeline/server";
import { stageOfLead } from "@/lib/pipeline/rules";
import { tradeDocumentLabels } from "@/lib/trade-documents";
import { formatMoney } from "@/lib/currency";
import { notMigratedYet } from "@/lib/not-migrated";
import { contactActivity } from "@/lib/activity/timeline";
import type { ActivityItem } from "@/lib/activity/types";

/**
 * The contact card (owner, 29 Nov 2026: "a contact card which opens on clicking the contact person on lead or company or
 * in contact list"): who they are and how to reach them, and four tabs — their Activity, Notes about them, their Deals
 * (leads they're the contact on) and Docs (documents emailed to them).
 *
 * Everything is read as the person opening it: the contact only where Contacts reaches it (`contactScope`), its fields as
 * the contacts policy shows a contact in detail (masked, restricted), each tab by its own rule — leads by the leads rule,
 * documents by the documents rule, activity by the timeline's. Plain, not "use server": src/actions/contact-card.ts asks.
 */

export class CardRefusal extends Error {}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

export type ContactCard = {
  id: string;
  name: string;
  initials: string;
  role: string | null;
  company: { id: string; name: string; href: string };
  email: string | null;
  phone: string | null;
  /** The address stopped working — a bounce, or a check that failed. */
  emailBad: boolean;
  linkedin: string | null;
  primary: boolean;
  /** When they left the company, `yyyy-mm-dd`. */
  leftOn: string | null;
  /** The contact's own page: its company's Contacts tab. */
  href: string;
  mayEdit: boolean;
  mayNote: boolean;
  /** Others at the same company, still there. */
  colleagues: number;
  /** What field access masked for this person (src/lib/contacts/masking.ts), and whether they may show it today. */
  masked: { email: boolean; phone: boolean };
  revealable: boolean;
};

async function reachable(viewerId: string, id: string) {
  const contact = await db.contact.findFirst({
    where: { AND: [{ id }, await contactScope(viewerId)] },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      linkedinUrl: true,
      isPrimary: true,
      leftAt: true,
      emailStatus: true,
      designation: true,
      designationRef: { select: { name: true } },
      company: { select: { id: true, name: true, companySeq: true } },
    },
  });
  if (!contact) throw new CardRefusal("That contact isn't there, or isn't yours to see.");
  return contact;
}

export async function contactCard(viewerId: string, id: string): Promise<ContactCard> {
  const c = await reachable(viewerId, id);
  const [m, mayEdit, colleagues] = await Promise.all([
    contactMasker(viewerId, "detail", [c.id]),
    db.contact.count({ where: { AND: [{ id: c.id }, await contactAccess(viewerId, "edit")] } }).then((n) => n > 0),
    db.contact.count({ where: { AND: [{ companyId: c.company.id, id: { not: c.id }, ...STILL_THERE }, await contactScope(viewerId)] } }),
  ]);
  const name = m.present(c.id, "name", c.name) || "A contact";
  return {
    id: c.id,
    name,
    initials: initials(name),
    role: contactRoleLabel(c.designationRef?.name ?? null, c.designation),
    company: { id: c.company.id, name: c.company.name, href: `${companyPath(c.company.companySeq)}?tab=contacts` },
    email: m.present(c.id, "email", c.email),
    phone: m.present(c.id, "phone", c.phone),
    emailBad: c.emailStatus === "INVALID",
    linkedin: c.linkedinUrl,
    primary: c.isPrimary,
    leftOn: c.leftAt ? c.leftAt.toISOString().slice(0, 10) : null,
    href: `${companyPath(c.company.companySeq)}?tab=contacts`,
    mayEdit,
    mayNote: true,
    colleagues,
    masked: { email: !!c.email && m.masked(c.id, "email"), phone: !!c.phone && m.masked(c.id, "phone") },
    revealable: m.concealed(c.id) && m.revealable(c.id),
  };
}

// ─── The tabs ───────────────────────────────────────────────────────────────

export type CardNote = { id: string; body: string; at: string; by: string | null; mine: boolean; on: { label: string; href: string } | null };
export type CardDeal = { id: string; title: string; stage: string; closed: "WON" | "LOST" | null; value: string | null; owner: string | null; href: string };
export type CardDoc = { id: string; label: string; status: string; total: string; sentOn: string; href: string };

export async function contactCardActivity(viewerId: string, id: string): Promise<ActivityItem[]> {
  const c = await reachable(viewerId, id);
  return (await contactActivity(viewerId, { id: c.id, companyId: c.company.id }, { take: 25 })).items;
}

/** Their notes, and what was noted on their leads (by the leads rule), newest first. */
export async function contactCardNotes(viewerId: string, id: string): Promise<CardNote[]> {
  const c = await reachable(viewerId, id);
  const own = await db.contactNote
    .findMany({ where: { contactId: c.id }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, body: true, createdAt: true, authorId: true } })
    .catch((err) => {
      if (notMigratedYet(err)) return [];
      throw err;
    });
  const onLeads = await db.activity.findMany({
    where: { AND: [{ type: "NOTE", lead: { contactId: c.id } }, { lead: await leadAccess(viewerId, "view") }] },
    orderBy: { occurredAt: "desc" },
    take: 30,
    select: { id: true, notes: true, occurredAt: true, userId: true, lead: { select: { title: true, leadSeq: true } } },
  });
  const ids = [...new Set([...own.map((n) => n.authorId), ...onLeads.map((n) => n.userId)].filter((x): x is string => !!x))];
  const names = new Map((ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  return [
    ...own.map((n) => ({ id: n.id, body: n.body, at: n.createdAt.toISOString(), by: n.authorId ? (names.get(n.authorId) ?? null) : null, mine: n.authorId === viewerId, on: null })),
    ...onLeads.map((n) => ({
      id: n.id,
      body: n.notes ?? "",
      at: n.occurredAt.toISOString(),
      by: n.userId ? (names.get(n.userId) ?? null) : null,
      mine: n.userId === viewerId,
      on: { label: n.lead.title, href: leadPath(n.lead.leadSeq) },
    })),
  ]
    .filter((n) => n.body.trim())
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}

export async function addContactNote(viewerId: string, id: string, body: string): Promise<void> {
  const c = await reachable(viewerId, id);
  const text = body.trim();
  if (!text) throw new CardRefusal("Write a note first.");
  if (text.length > 5000) throw new CardRefusal("A note is 5,000 characters at most.");
  await db.contactNote.create({ data: { contactId: c.id, companyId: c.company.id, authorId: viewerId, body: text } });
}

/** Leads they're the contact on, by the leads rule: open first, then the newest. */
export async function contactCardDeals(viewerId: string, id: string): Promise<CardDeal[]> {
  const c = await reachable(viewerId, id);
  if (!(await can(viewerId, "leads.view"))) return [];
  const [leads, pipeline] = await Promise.all([
    db.lead.findMany({
      where: { AND: [{ contactId: c.id }, await leadAccess(viewerId, "view")] },
      orderBy: { updatedAt: "desc" },
      take: 30,
      select: { id: true, leadSeq: true, title: true, status: true, stageId: true, pipelineId: true, estimatedValue: true, owner: { select: { name: true } } },
    }),
    leadStages(),
  ]);
  const closedLast = (s: string) => (s === "WON" || s === "LOST" || s === "DISQUALIFIED" ? 1 : 0);
  return leads
    .sort((a, b) => closedLast(a.status) - closedLast(b.status))
    .map((l) => ({
      id: l.id,
      title: l.title,
      stage: stageOfLead(pipeline.stages, l).label,
      closed: l.status === "WON" ? "WON" : l.status === "LOST" || l.status === "DISQUALIFIED" ? "LOST" : null,
      value: l.estimatedValue ? formatMoney(Number(l.estimatedValue), "INR") : null,
      owner: l.owner?.name ?? null,
      href: leadPath(l.leadSeq),
    }));
}

/** Documents emailed to them (or sent on WhatsApp), by the documents rule — each once, the latest send. */
export async function contactCardDocs(viewerId: string, id: string): Promise<CardDoc[]> {
  const c = await reachable(viewerId, id);
  const sends = await db.marketingMessage.findMany({
    where: { contactId: c.id, tradeDocumentId: { not: null }, status: { notIn: ["FAILED", "SUPPRESSED"] }, tradeDocument: await documentAccess(viewerId, "view") },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { createdAt: true, tradeDocument: { select: { id: true, docType: true, docNumber: true, status: true, total: true, currency: true } } },
  });
  const seen = new Set<string>();
  const out: CardDoc[] = [];
  for (const s of sends) {
    const d = s.tradeDocument!;
    if (seen.has(d.id)) continue;
    seen.add(d.id);
    out.push({
      id: d.id,
      label: `${tradeDocumentLabels[d.docType]} ${d.docNumber}`,
      status: d.status.charAt(0) + d.status.slice(1).toLowerCase().replaceAll("_", " "),
      total: formatMoney(Number(d.total), d.currency),
      sentOn: s.createdAt.toISOString(),
      href: `/documents/${d.id}`,
    });
  }
  return out.slice(0, 30);
}
