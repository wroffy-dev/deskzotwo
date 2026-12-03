"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { notMigratedYet } from "@/lib/not-migrated";
import { isFreeMailbox } from "@/lib/email-verification";
import { canViewContacts } from "@/lib/authz/contact-access";
import { companiesByDomain, emailDomain } from "@/lib/support-mail/domain-match";
import { addContact, createCompany, type ActionResult } from "@/actions/company";
import { guessFor, skipEntry } from "@/lib/email-contacts/server";
import { companyNamedLike } from "@/lib/companies/by-name";
import { companiesByWebsite, companiesOnDomain, companyForSender } from "@/lib/email-contacts/company-match";
import { orgDomain, skipMatch } from "@/lib/email-contacts/parse";

/**
 * Contacts › Suggested from email (owner, 27 Nov 2026 — src/lib/email-contacts): the senders "Contacts from email" read
 * in the mailboxes an admin lets it read, waiting to be added in one click — the company and the contact, or the
 * contact alone at a company Deskzo has by their domain. Made through `createCompany` and `addContact`, so every rule of
 * those holds: who may add them, the workspace's required fields, the same name twice refused.
 *
 * Who sees a suggestion: the people in whose mailbox it was read, and whoever manages the workspace's settings. The Skip
 * List is the admins' to take entries off; anybody who sees a suggestion may add its sender or domain to it.
 */

export type EmailSuggestion = {
  id: string;
  email: string;
  fullName: string | null;
  company: string | null;
  designation: string | null;
  mobile: string | null;
  officePhone: string | null;
  website: string | null;
  linkedIn: string | null;
  address: string | null;
  emails: number;
  lastSeenAt: string;
  lastSubject: string | null;
  /** The company Deskzo has by their domain — the contact is added to it. */
  existing: { id: string; name: string; companySeq: number } | null;
  /**
   * How it was found (owner, 30 Nov 2026 — src/lib/email-contacts/company-match.ts): the domain its contacts write
   * from, its website, or the name in the signature. Null when there's none.
   */
  matchedBy: "domain" | "website" | "name" | null;
  /**
   * More than one company already has this domain — its contacts write from it, or its website is on it (owner, 30 Nov
   * 2026: ltts.com at "L&T Technology Services Ltd" and "L&t Technology Services Limited"): offered to pick from, and no
   * new company is made beside them. Empty when there's one company, or none.
   */
  candidates: { id: string; name: string; companySeq: number; by: "domain" | "website" }[];
  /** Customer or vendor, by what their emails said — null where they didn't say. */
  guess: "CLIENT" | "VENDOR" | null;
  /** Whose mailboxes it was read in, by name — for an admin. */
  seenIn: string[];
};

const PAGE = 200;

async function viewer() {
  const user = await requireUser();
  return { user, admin: await can(user.id, "settings.manage") };
}

/**
 * The companies Deskzo already has by these names — the same name, another legal form of it, or a name it went by
 * (`companyNamedLike`, the check `createCompany` refuses a duplicate with). Owner, 30 Nov 2026: a signature naming
 * "REDINGTON LIMITED" offered "Add company and contact", and the add was refused as a duplicate.
 */
async function companiesByName(names: string[]): Promise<Map<string, { id: string; name: string; companySeq: number }>> {
  const found = await Promise.all(names.map(async (n) => [n, await companyNamedLike(n).catch(() => null)] as const));
  const ids = found.flatMap(([, c]) => (c ? [c.id] : []));
  if (ids.length === 0) return new Map();
  const seqs = new Map((await db.company.findMany({ where: { id: { in: ids } }, select: { id: true, companySeq: true } })).map((c) => [c.id, c.companySeq]));
  return new Map(found.flatMap(([n, c]) => (c && seqs.has(c.id) ? [[n, { id: c.id, name: c.name, companySeq: seqs.get(c.id)! }] as const] : [])));
}

/** The suggestions this person may see: the open ones read in their mailbox — every one, for an admin. */
async function visible(userId: string, admin: boolean): Promise<Prisma.EmailContactSuggestionWhereInput> {
  // Their phones and emails: for whoever works with contacts at all.
  if (!(await canViewContacts(userId))) return { id: { in: [] } };
  return { status: "OPEN", ...(admin ? {} : { seenBy: { has: userId } }) };
}

export async function listEmailSuggestions(): Promise<{ rows: EmailSuggestion[]; total: number; admin: boolean } | null> {
  const { user, admin } = await viewer();
  try {
    const where = await visible(user.id, admin);
    const [rows, total] = await Promise.all([
      db.emailContactSuggestion.findMany({ where, orderBy: { lastSeenAt: "desc" }, take: PAGE, include: { company_: { select: { id: true, name: true, companySeq: true } } } }),
      db.emailContactSuggestion.count({ where }),
    ]);
    const guesses = await guessFor(rows.map((r) => r.typeKey));
    // Not matched when it was read: by the domain its contacts write from now — a contact added since at L&T makes
    // ltts.com theirs (owner, 30 Nov 2026) — else a company's website on it, else the company their signature names.
    const unmatched = rows.filter((r) => !r.company_).map((r) => r.email);
    const [byContacts, byWebsite] = await Promise.all([companiesByDomain(unmatched), companiesByWebsite(unmatched)]);
    const contactSeqs = new Map(
      (await db.company.findMany({ where: { id: { in: [...byContacts.values()].flatMap((m) => (m ? m.companies.map((c) => c.id) : [])) } }, select: { id: true, companySeq: true } })).map((c) => [c.id, c.companySeq]),
    );
    const domainOf = (email: string) => {
      const m = byContacts.get(email);
      const c = m && m.companies.length === 1 ? m.companies[0]! : null;
      return c && contactSeqs.has(c.id) ? { id: c.id, name: c.name, companySeq: contactSeqs.get(c.id)! } : null;
    };
    // Contacts at several companies use the domain: a person chooses, not a website or a name over them.
    const shared = (email: string) => (byContacts.get(email)?.companies.length ?? 0) > 1;
    const websiteOf = (email: string) => {
      const found = byWebsite.get(email) ?? [];
      return found.length === 1 && !domainOf(email) && !shared(email) ? found[0]! : null;
    };
    // Several companies on the domain: each one, to pick from — those its contacts write from, else those on its website.
    const candidatesOf = (email: string): EmailSuggestion["candidates"] => {
      const viaContacts = byContacts.get(email)?.companies ?? [];
      if (viaContacts.length > 1) return viaContacts.flatMap((c) => (contactSeqs.has(c.id) ? [{ id: c.id, name: c.name, companySeq: contactSeqs.get(c.id)!, by: "domain" as const }] : []));
      const viaSite = byWebsite.get(email) ?? [];
      return viaContacts.length === 0 && viaSite.length > 1 ? viaSite.map((c) => ({ ...c, by: "website" as const })) : [];
    };
    const byName = await companiesByName([...new Set(rows.filter((r) => !r.company_ && !domainOf(r.email) && !shared(r.email) && !websiteOf(r.email) && r.company?.trim()).map((r) => r.company!.trim()))]);
    const names = admin ? new Map((await db.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => r.seenBy))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name])) : new Map<string, string>();
    return {
      admin,
      total,
      rows: rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.fullName,
        company: r.company,
        designation: r.designation,
        mobile: r.mobile,
        officePhone: r.officePhone,
        website: r.website,
        linkedIn: r.linkedIn,
        address: r.address,
        emails: r.emails,
        lastSeenAt: r.lastSeenAt.toISOString(),
        lastSubject: r.lastSubject,
        existing: r.company_ ?? domainOf(r.email) ?? websiteOf(r.email) ?? byName.get(r.company?.trim() ?? "") ?? null,
        candidates: r.company_ ? [] : candidatesOf(r.email).slice(0, 6),
        matchedBy: r.company_ || domainOf(r.email) ? "domain" : websiteOf(r.email) ? "website" : byName.has(r.company?.trim() ?? "") ? "name" : null,
        guess: guesses.get(r.typeKey) ?? null,
        seenIn: r.seenBy.map((id) => names.get(id)).filter((n): n is string => !!n),
      })),
    };
  } catch (err) {
    if (notMigratedYet(err)) return { rows: [], total: 0, admin };
    throw err;
  }
}

/** How many wait for this person — for the Contacts page's link. */
export async function emailSuggestionCount(): Promise<number> {
  const { user, admin } = await viewer();
  return db.emailContactSuggestion.count({ where: await visible(user.id, admin) }).catch(() => 0);
}

async function mine(id: string) {
  const { user, admin } = await viewer();
  const row = typeof id === "string" && id ? await db.emailContactSuggestion.findFirst({ where: { id, ...(await visible(user.id, admin)) } }) : null;
  return { user, admin, row };
}

/** A company's name when the signature gave none: the domain's own word ("acmetech.example" → "Acmetech"), or the person's. */
function companyNameFor(email: string, fullName: string | null): string {
  const domain = emailDomain(email) ?? "";
  if (domain && !isFreeMailbox(domain)) {
    const word = orgDomain(domain).split(".")[0] ?? "";
    if (word.length >= 2) return word.charAt(0).toUpperCase() + word.slice(1);
  }
  return fullName || email;
}

const webLink = (v: string | null) => (v ? (/^https?:\/\//i.test(v) ? v : `https://${v}`) : "");

/**
 * Adds one: the contact at the company Deskzo has by their domain, or the company — a customer or a vendor, as the person
 * chose (the guess is only offered) — with them as its first contact.
 */
export async function addEmailSuggestion(id: string, kind: "CLIENT" | "VENDOR"): Promise<ActionResult<{ companyId: string; companySeq?: number }>> {
  const { user, row } = await mine(id);
  if (await refuseWhileViewingAs()) return { ok: false, error: "Not while viewing as somebody else." };
  if (!row) return { ok: false, error: "That suggestion has been dealt with already." };
  if (kind !== "CLIENT" && kind !== "VENDOR") return { ok: false, error: "Choose customer or vendor." };
  const person = {
    name: row.fullName || row.email.split("@")[0]!,
    email: row.email,
    phone: row.mobile || row.officePhone || "",
    designationName: row.designation || "",
    linkedinUrl: webLink(row.linkedIn),
    isPrimary: !row.companyId,
  };

  let companyId: string;
  let companySeq: number | undefined;
  let contactId: string;
  // The company it would make, and whether Deskzo has it already (owner, 30 Nov 2026) — by its contacts' domain, its
  // website or that name (src/lib/email-contacts/company-match.ts) — then the contact goes to it, never a second one.
  const name = row.company || companyNameFor(row.email, row.fullName);
  const already = row.companyId ? null : await companyForSender(row.email, name);
  const atCompany = row.companyId ?? already?.id ?? null;
  // Several companies on their domain already: one of them is theirs — never a new one beside them.
  if (!atCompany) {
    const on = await companiesOnDomain(row.email);
    if (on.length > 1) return { ok: false, error: `${on.length} companies in Deskzo are already on ${emailDomain(row.email)} (${on.map((c) => c.name).join(", ")}) — add them to one of those.` };
  }
  if (atCompany) {
    const added = await addContact(atCompany, { ...person, isPrimary: false });
    if (!added.ok) return added;
    companyId = atCompany;
    contactId = added.data.id;
  } else {
    const made = await createCompany({
      name,
      relationshipType: kind,
      website: webLink(row.website),
      source: "OTHER",
      ...(row.address ? { location: { label: "Head Office", address: row.address, isBilling: true, isShipping: true, gstTreatment: "UNREGISTERED" } } : {}),
      contacts: [person],
    });
    if (!made.ok) return made;
    companyId = made.data.id;
    companySeq = made.data.companySeq;
    contactId = made.data.contacts[0]?.id ?? "";
  }
  await db.emailContactSuggestion.update({ where: { id: row.id }, data: { status: "ADDED", contactId: contactId || null, companyId, decidedById: user.id, decidedAt: new Date() } });
  // Others from the same company now find it by their domain.
  const domain = emailDomain(row.email);
  if (domain && !isFreeMailbox(domain)) {
    await db.emailContactSuggestion.updateMany({ where: { status: "OPEN", companyId: null, email: { endsWith: `@${domain}`, mode: "insensitive" } }, data: { companyId } });
  }
  await recordAudit({ userId: user.id, action: "CREATE", entityType: "Contact", entityId: contactId || companyId, entityLabel: `${person.name} added from an email signature (Contacts › Suggested from email)` });
  revalidatePath("/contacts/suggested");
  revalidatePath("/contacts");
  return { ok: true, data: { companyId, companySeq } };
}

/**
 * Adds the sender as a contact at a company the person picked (owner, 30 Nov 2026 — "option to add contact in existing
 * company"): any company, whether or not Deskzo matched one — as `addContact`, so only where they may add contacts.
 */
export async function addEmailSuggestionTo(id: string, companyId: string): Promise<ActionResult<{ companyId: string; companySeq: number; name: string }>> {
  const { user, row } = await mine(id);
  if (await refuseWhileViewingAs()) return { ok: false, error: "Not while viewing as somebody else." };
  if (!row) return { ok: false, error: "That suggestion has been dealt with already." };
  const company = typeof companyId === "string" && companyId ? await db.company.findUnique({ where: { id: companyId }, select: { id: true, name: true, companySeq: true } }) : null;
  if (!company) return { ok: false, error: "Choose the company." };
  const added = await addContact(company.id, {
    name: row.fullName || row.email.split("@")[0]!,
    email: row.email,
    phone: row.mobile || row.officePhone || "",
    designationName: row.designation || "",
    linkedinUrl: webLink(row.linkedIn),
    isPrimary: false,
  });
  if (!added.ok) return added;
  await db.emailContactSuggestion.update({ where: { id: row.id }, data: { status: "ADDED", contactId: added.data.id, companyId: company.id, decidedById: user.id, decidedAt: new Date() } });
  // Others from the same domain now find it by their contacts' domain.
  const domain = emailDomain(row.email);
  if (domain && !isFreeMailbox(domain)) {
    await db.emailContactSuggestion.updateMany({ where: { status: "OPEN", companyId: null, email: { endsWith: `@${domain}`, mode: "insensitive" } }, data: { companyId: company.id } });
  }
  await recordAudit({ userId: user.id, action: "CREATE", entityType: "Contact", entityId: added.data.id, entityLabel: `${row.fullName || row.email} added to ${company.name} from an email signature (Contacts › Suggested from email)` });
  revalidatePath("/contacts/suggested");
  revalidatePath("/contacts");
  return { ok: true, data: { companyId: company.id, companySeq: company.companySeq, name: company.name } };
}

/** "Not now": off the list; their emails are still read, and a contact made later by hand is filled from them. */
export async function dismissEmailSuggestion(id: string): Promise<ActionResult<null>> {
  const { user, row } = await mine(id);
  if (await refuseWhileViewingAs()) return { ok: false, error: "Not while viewing as somebody else." };
  if (!row) return { ok: false, error: "That suggestion has been dealt with already." };
  await db.emailContactSuggestion.update({ where: { id: row.id }, data: { status: "DISMISSED", decidedById: user.id, decidedAt: new Date() } });
  revalidatePath("/contacts/suggested");
  return { ok: true, data: null };
}

/** On the Skip List: the address, or its whole domain — never read as a contact again, and gone from the list. */
export async function skipEmailSuggestion(id: string, scope: "address" | "domain"): Promise<ActionResult<{ entry: string; removed: number }>> {
  const { user, row } = await mine(id);
  if (await refuseWhileViewingAs()) return { ok: false, error: "Not while viewing as somebody else." };
  if (!row) return { ok: false, error: "That suggestion has been dealt with already." };
  const domain = emailDomain(row.email) ?? "";
  if (scope === "domain" && (!domain || isFreeMailbox(domain))) return { ok: false, error: "A free-mail domain is everybody's — skip the address instead." };
  const entry = scope === "domain" ? domain : row.email;
  return addSkip(entry, user.id);
}

async function addSkip(raw: string, userId: string): Promise<ActionResult<{ entry: string; removed: number }>> {
  const entry = skipEntry(raw);
  if (entry.length < 3) return { ok: false, error: "Type an address, a domain or a word of three letters or more." };
  await db.emailContactSkip.upsert({ where: { entry }, create: { entry, createdById: userId }, update: {} });
  // As the Excel sheet did: what is already on the list from it goes too.
  const open = await db.emailContactSuggestion.findMany({ where: { status: "OPEN" }, select: { id: true, email: true } });
  const gone = open.filter((s) => skipMatch(s.email, [entry])).map((s) => s.id);
  if (gone.length) await db.emailContactSuggestion.deleteMany({ where: { id: { in: gone } } });
  await recordAudit({ userId, action: "CREATE", entityType: "EmailContactSkip", entityId: entry, entityLabel: `Added ${entry} to the Skip List of Contacts from email` });
  revalidatePath("/contacts/suggested");
  return { ok: true, data: { entry, removed: gone.length } };
}

export async function listEmailSkips(): Promise<{ id: string; entry: string }[] | null> {
  const { admin } = await viewer();
  if (!admin) return null;
  return db.emailContactSkip.findMany({ orderBy: { entry: "asc" }, select: { id: true, entry: true } }).catch(() => []);
}

/** An admin's own entry on the Skip List. */
export async function addEmailSkip(entry: string): Promise<ActionResult<{ entry: string; removed: number }>> {
  const { user, admin } = await viewer();
  if (await refuseWhileViewingAs()) return { ok: false, error: "Not while viewing as somebody else." };
  if (!admin) return { ok: false, error: "Only whoever manages the workspace's settings keeps the Skip List." };
  return addSkip(String(entry ?? ""), user.id);
}

export async function removeEmailSkip(id: string): Promise<ActionResult<null>> {
  const { user, admin } = await viewer();
  if (await refuseWhileViewingAs()) return { ok: false, error: "Not while viewing as somebody else." };
  if (!admin) return { ok: false, error: "Only whoever manages the workspace's settings keeps the Skip List." };
  const row = typeof id === "string" ? await db.emailContactSkip.findUnique({ where: { id } }) : null;
  if (!row) return { ok: false, error: "It's off the list already." };
  await db.emailContactSkip.delete({ where: { id } });
  await recordAudit({ userId: user.id, action: "DELETE", entityType: "EmailContactSkip", entityId: row.entry, entityLabel: `Took ${row.entry} off the Skip List of Contacts from email` });
  revalidatePath("/contacts/suggested");
  return { ok: true, data: null };
}
