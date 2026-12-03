import { db } from "@/lib/db";
import { isFreeMailbox } from "@/lib/email-verification";
import { companiesByDomain, emailDomain } from "@/lib/support-mail/domain-match";
import { companyNamedLike } from "@/lib/companies/by-name";
import { domainOf } from "@/lib/companies/duplicates";
import { orgDomain } from "@/lib/email-contacts/parse";

/**
 * Which company Deskzo already has for a sender (owner, 30 Nov 2026 — "do you check with company domain if the email
 * domain is added in existing company… so better we avoid creation of duplicate company"). In order:
 *
 *   1. their domain is one a company's contacts write from (src/lib/support-mail/domain-match.ts);
 *   2. their domain is a company's website — manjeet@vlccgroup.com and a company whose website is vlccgroup.com, or
 *      www.vlccgroup.com, or a page on it; mail.vlccgroup.com counts as vlccgroup.com;
 *   3. the company their signature names, under any legal form of the name or a name it went by (`companyNamedLike`).
 *
 * Each only when it points to exactly one company: two companies on one website is for a person to choose. Never a
 * free mail service's domain, nor the workspace's own.
 */

export type MatchedCompany = { id: string; name: string; companySeq: number; by: "domain" | "website" | "name" };

const usable = (domain: string | null): domain is string => !!domain && !isFreeMailbox(domain);

/** For each address, the companies whose website is on its domain — by the organisation's domain, so "www." and mail subdomains agree. */
export async function companiesByWebsite(addresses: string[]): Promise<Map<string, { id: string; name: string; companySeq: number }[]>> {
  const out = new Map<string, { id: string; name: string; companySeq: number }[]>();
  const orgOf = new Map<string, string>();
  for (const a of addresses) {
    const d = emailDomain(a);
    if (usable(d)) orgOf.set(a, orgDomain(d));
  }
  const orgs = [...new Set(orgOf.values())];
  if (!orgs.length) return out;
  const rows = await db.company.findMany({
    where: { OR: orgs.map((o) => ({ website: { contains: o, mode: "insensitive" as const } })) },
    select: { id: true, name: true, companySeq: true, website: true },
    take: 500,
  });
  const byOrg = new Map<string, { id: string; name: string; companySeq: number }[]>();
  for (const r of rows) {
    const site = r.website ? domainOf(r.website) : null;
    if (!site) continue;
    const org = orgDomain(site);
    if (!orgs.includes(org)) continue;
    byOrg.set(org, [...(byOrg.get(org) ?? []), { id: r.id, name: r.name, companySeq: r.companySeq }]);
  }
  for (const [address, org] of orgOf) if (byOrg.has(org)) out.set(address, byOrg.get(org)!);
  return out;
}

/**
 * Every company already on this sender's domain — its contacts write from it, else its website is on it — when there's
 * more than one (owner, 30 Nov 2026: two L&T companies at ltts.com). A new company is never made beside them.
 */
export async function companiesOnDomain(address: string): Promise<{ id: string; name: string }[]> {
  const viaContacts = (await companiesByDomain([address])).get(address)?.companies ?? [];
  if (viaContacts.length) return viaContacts;
  return (await companiesByWebsite([address])).get(address) ?? [];
}

/** The one company Deskzo has for this sender, and how it was found — or null. */
export async function companyForSender(address: string, signatureCompany?: string | null): Promise<MatchedCompany | null> {
  const viaContacts = (await companiesByDomain([address])).get(address);
  if (viaContacts && viaContacts.companies.length === 1) {
    const c = viaContacts.companies[0]!;
    const seq = await db.company.findUnique({ where: { id: c.id }, select: { companySeq: true } });
    if (seq) return { id: c.id, name: c.name, companySeq: seq.companySeq, by: "domain" };
  }
  // Contacts at more than one company use this domain: a person chooses — not a website or a name over them.
  if (viaContacts && viaContacts.companies.length > 1) return null;
  const viaWebsite = (await companiesByWebsite([address])).get(address) ?? [];
  if (viaWebsite.length === 1) return { ...viaWebsite[0]!, by: "website" };
  if (viaWebsite.length > 1) return null;
  const name = signatureCompany?.trim();
  if (name) {
    const c = await companyNamedLike(name).catch(() => null);
    if (c) {
      const seq = await db.company.findUnique({ where: { id: c.id }, select: { companySeq: true } });
      if (seq) return { id: c.id, name: c.name, companySeq: seq.companySeq, by: "name" };
    }
  }
  return null;
}
