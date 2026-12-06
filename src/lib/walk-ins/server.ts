import { Prisma, type ConsentSource, type ConsentStatus, type MarketingTopic, type MessageChannel, type WalkInChannel } from "@prisma/client";
import { db } from "@/lib/db";
import { normalisePhone, splitPhone, DEFAULT_PHONE_COUNTRY } from "@/lib/phone";
import { normalizeCompanyName } from "@/lib/company-name";
import { automationUserId } from "@/lib/automation-user";
import { recordAudit } from "@/lib/audit";
import { notMigratedYet } from "@/lib/not-migrated";

/**
 * Walk-in customers (owner, 5 Dec 2026 — Phase 0 A): a person a café, salon or hotel knows by their phone number, found or
 * added at the counter, a QR menu, a booking page or a check-in.
 *
 *   · Kept as a Company whose one address is a CONSUMER one (GST: a bill to a person), with them as its one contact — the
 *     owner's decision, so every screen, document, payment and campaign takes them as it takes any customer.
 *   · One a number: the number in full, normalised as every phone field keeps it (src/lib/phone.ts, +91 when it has no
 *     code), is unique in `walk_in_customers`. Asked under a lock on the number too, so two counters typing it at once
 *     find one walk-in, not two.
 *   · A number already on a consumer's contact added by hand is taken as that walk-in; one on a business customer's
 *     contact is not — the person billed at the counter isn't their employer.
 *   · Consent (DPDP, and WhatsApp's opt-in) in Marketing's own records (`ContactConsent`), so campaigns, suppression and
 *     reminders already obey it: offers and news on SMS, WhatsApp and email; service messages on WhatsApp. Given is
 *     SUBSCRIBED, with when, how and the evidence. Not given is UNSUBSCRIBED — so somebody who said no, or was never
 *     asked, gets no marketing even where a workspace doesn't ask for an opt-in.
 *
 * Server-side, for other modules to call behind their own permission checks (the interface: phase0-a-interface.md).
 */

export type { WalkInChannel };

export type WalkInConsentInput = {
  /** DPDP consent to offers and news. */
  marketing: boolean;
  /** WhatsApp opt-in: confirmations, reminders and receipts on WhatsApp. */
  whatsapp: boolean;
  /** Told staff, or ticked a box on a page. */
  how: "VERBAL" | "FORM";
  /** What can be pointed to if asked. Defaults to where and who asked. */
  evidence?: string;
};

export type ConsentState = {
  status: "GIVEN" | "NOT_GIVEN" | "WITHDRAWN" | "NOT_ASKED";
  at: string | null;
  how: string | null;
  evidence: string | null;
};

export type WalkInConsent = { marketing: ConsentState; whatsapp: ConsentState };

export type WalkIn = {
  walkInId: string;
  companyId: string;
  contactId: string;
  /** The person's name, or their number when none was given. */
  name: string;
  /** "+91 98765 43210". */
  phone: string;
  email: string | null;
  /** Made by this call. */
  created: boolean;
  consent: WalkInConsent;
};

export type FindOrCreateWalkInInput = {
  phone: string;
  /** The country a number typed without its code is in; India when not given. */
  country?: string;
  name?: string | null;
  email?: string | null;
  via: WalkInChannel;
  /** Required for a new number; for one already known, left out leaves what they said before. */
  consent?: WalkInConsentInput;
  /** The person at the counter, or null on a public page. */
  byUserId: string | null;
  /** Who looks after the account; whoever added it unless given (nobody, on a public page). */
  ownerUserId?: string | null;
};

export type WalkInResult = { ok: true; walkIn: WalkIn } | { ok: false; error: string };

/** Offers and news: what "marketing" covers. */
export const MARKETING_TOPICS: MarketingTopic[] = ["OFFERS", "PRODUCT_NEWS", "EVENTS", "NEWSLETTER"];
/** What the WhatsApp opt-in covers besides marketing: confirmations, reminders, receipts. */
export const WHATSAPP_SERVICE_TOPICS: MarketingTopic[] = ["SERVICE", "RENEWALS"];

const CHANNEL_WORDS: Record<WalkInChannel, string> = {
  COUNTER: "At the counter",
  QR_MENU: "On the QR menu",
  BOOKING: "On the booking page",
  CHECK_IN: "At check-in",
  WEBSITE: "On the website",
  OTHER: "Asked in person",
};

const HOW_WORDS: Record<string, string> = { VERBAL: "Told us", FORM: "Form" };

/** The number in full, digits only with its calling code — "919876543210" — or null for one too short to be a phone. */
export function walkInPhoneKey(phone: string, country: string = DEFAULT_PHONE_COUNTRY): string | null {
  const normal = normalisePhone(phone, country);
  if (!normal) return null;
  const { country: code, national } = splitPhone(normal, country);
  const digits = national.replace(/\D/g, "");
  // An Indian mobile is ten digits; elsewhere, at least six.
  if (code === "IN" ? digits.length !== 10 : digits.length < 6 || digits.length > 14) return null;
  return normal.replace(/\D/g, "");
}

const tidy = (value: string | null | undefined, max: number) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function stateOf(row: { status: ConsentStatus; source: ConsentSource; evidence: string | null; capturedAt: Date; withdrawnAt: Date | null } | undefined): ConsentState {
  if (!row || row.status === "PENDING") return { status: "NOT_ASKED", at: null, how: null, evidence: null };
  const status = row.status === "SUBSCRIBED" ? "GIVEN" : row.withdrawnAt ? "WITHDRAWN" : "NOT_GIVEN";
  return { status, at: (row.withdrawnAt ?? row.capturedAt).toISOString(), how: HOW_WORDS[row.source] ?? row.source, evidence: row.evidence };
}

/**
 * What a walk-in agreed to. Marketing is read from offers by SMS, written for every walk-in asked; WhatsApp from service
 * messages on WhatsApp. Somebody who later turned one channel off (a campaign's unsubscribe link) is held back on it
 * by the consent row there, whatever this summary says.
 */
export async function walkInConsent(contactId: string): Promise<WalkInConsent> {
  const rows = await db.contactConsent.findMany({
    where: { contactId, OR: [{ channel: "SMS", topic: "OFFERS" }, { channel: "WHATSAPP", topic: "SERVICE" }] },
    select: { channel: true, topic: true, status: true, source: true, evidence: true, capturedAt: true, withdrawnAt: true },
  });
  return {
    marketing: stateOf(rows.find((r) => r.channel === "SMS")),
    whatsapp: stateOf(rows.find((r) => r.channel === "WHATSAPP")),
  };
}

/** One consent row set to given or not given, without overwriting an earlier refusal's date. */
async function setConsent(contactId: string, channel: MessageChannel, topic: MarketingTopic, given: boolean, source: ConsentSource, evidence: string, byUserId: string | null, now: Date) {
  const where = { contactId_channel_topic: { contactId, channel, topic } };
  const before = await db.contactConsent.findUnique({ where, select: { status: true } });
  if (given) {
    const data = { status: "SUBSCRIBED" as const, source, evidence, capturedAt: now, capturedById: byUserId, withdrawnAt: null };
    await db.contactConsent.upsert({ where, create: { contactId, channel, topic, ...data }, update: data });
    return;
  }
  // Already not given: kept as it was, with its own date.
  if (before?.status === "UNSUBSCRIBED") return;
  // Given before and refused now: withdrawn today. Never given: not given, which is no withdrawal.
  const data = { status: "UNSUBSCRIBED" as const, source, evidence, capturedAt: now, capturedById: byUserId, withdrawnAt: before?.status === "SUBSCRIBED" ? now : null };
  await db.contactConsent.upsert({ where, create: { contactId, channel, topic, ...data }, update: data });
}

/**
 * Records what a walk-in agreed to, or no longer does. Only what's given changes: `{ whatsapp: false }` leaves their
 * marketing consent as it was (but stops marketing on WhatsApp, which needs both).
 */
export async function recordWalkInConsent(
  contactId: string,
  consent: Partial<Pick<WalkInConsentInput, "marketing" | "whatsapp">> & Pick<WalkInConsentInput, "how" | "evidence">,
  byUserId: string | null,
  via: WalkInChannel = "OTHER",
): Promise<WalkInConsent> {
  const contact = await db.contact.findUnique({ where: { id: contactId }, select: { email: true } });
  if (!contact) return walkInConsent(contactId);
  const now = new Date();
  const source: ConsentSource = consent.how === "FORM" ? "FORM" : "VERBAL";
  const who = byUserId ? (await db.user.findUnique({ where: { id: byUserId }, select: { name: true } }))?.name ?? null : null;
  const said = (given: boolean) =>
    tidy(consent.evidence, 900) ||
    `${CHANNEL_WORDS[via]}: ${given ? (source === "FORM" ? "ticked the box" : "agreed") : source === "FORM" ? "left the box unticked" : "didn't agree when asked"}${who ? `, with ${who}` : ""}.`;
  const current = await walkInConsent(contactId);
  const whatsapp = consent.whatsapp ?? current.whatsapp.status === "GIVEN";
  const marketing = consent.marketing ?? current.marketing.status === "GIVEN";

  if (consent.whatsapp !== undefined) {
    for (const topic of WHATSAPP_SERVICE_TOPICS) await setConsent(contactId, "WHATSAPP", topic, whatsapp, source, said(whatsapp), byUserId, now);
  }
  if (consent.marketing !== undefined || consent.whatsapp !== undefined) {
    for (const topic of MARKETING_TOPICS) {
      // Offers on WhatsApp need both: agreeing to offers isn't agreeing to WhatsApp.
      if (consent.marketing !== undefined || consent.whatsapp !== undefined) await setConsent(contactId, "WHATSAPP", topic, marketing && whatsapp, source, said(marketing && whatsapp), byUserId, now);
      if (consent.marketing !== undefined) {
        await setConsent(contactId, "SMS", topic, marketing, source, said(marketing), byUserId, now);
        if (contact.email) await setConsent(contactId, "EMAIL", topic, marketing, source, said(marketing), byUserId, now);
      }
    }
  }
  return walkInConsent(contactId);
}

const WALK_IN_SELECT = {
  id: true,
  companyId: true,
  contactId: true,
  contact: { select: { name: true, phone: true, email: true } },
} as const;

async function view(row: Prisma.WalkInCustomerGetPayload<{ select: typeof WALK_IN_SELECT }>, created: boolean): Promise<WalkIn> {
  return {
    walkInId: row.id,
    companyId: row.companyId,
    contactId: row.contactId,
    name: row.contact.name,
    phone: row.contact.phone ?? "",
    email: row.contact.email,
    created,
    consent: await walkInConsent(row.contactId),
  };
}

/** The walk-in with this number, or null — never made by asking. */
export async function findWalkInByPhone(phone: string, country: string = DEFAULT_PHONE_COUNTRY): Promise<WalkIn | null> {
  const key = walkInPhoneKey(phone, country);
  if (!key) return null;
  try {
    const row = await db.walkInCustomer.findUnique({ where: { phoneKey: key }, select: WALK_IN_SELECT });
    return row ? view(row, false) : null;
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

/** The walk-in a company is, or null for one that isn't (any business customer). */
export async function walkInForCompany(companyId: string): Promise<WalkIn | null> {
  try {
    const row = await db.walkInCustomer.findUnique({ where: { companyId }, select: WALK_IN_SELECT });
    return row ? view(row, false) : null;
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

type Tx = Prisma.TransactionClient;

/**
 * A consumer added by hand before walk-ins existed, with this number on their contact: taken as the walk-in rather than
 * made again. Only a company whose address is a CONSUMER one, not a walk-in already, and a contact still there.
 */
async function adoptable(tx: Tx, phone: string, key: string, country: string): Promise<{ companyId: string; contactId: string } | null> {
  const lastTen = key.slice(-10);
  const hits = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "contacts"
    WHERE "phone" IS NOT NULL AND right(regexp_replace("phone", '[^0-9]', '', 'g'), 10) = ${lastTen}`;
  if (!hits.length) return null;
  const contacts = await tx.contact.findMany({
    where: { id: { in: hits.map((h) => h.id) }, leftAt: null, walkIn: null, company: { walkIn: null, relationshipType: "CLIENT", locations: { some: { gstTreatment: "CONSUMER" } } } },
    orderBy: { createdAt: "asc" },
    select: { id: true, companyId: true, phone: true },
  });
  const same = contacts.find((c) => normalisePhone(c.phone, country) === phone);
  return same ? { companyId: same.companyId, contactId: same.id } : null;
}

/** A company name nobody has: the person's name, then with the number's last four digits, then the whole number. */
async function freeName(tx: Tx, name: string, phone: string): Promise<string> {
  const digits = phone.replace(/\D/g, "");
  const tries = name === phone ? [phone, `${phone} (walk-in)`] : [name, `${name} (${digits.slice(-4)})`, `${name} (${phone})`];
  for (const candidate of tries) {
    const taken = await tx.company.findUnique({ where: { normalizedName: normalizeCompanyName(candidate) }, select: { id: true } });
    if (!taken) return candidate;
  }
  return `${tries.at(-1)} ${Math.random().toString(36).slice(2, 6)}`;
}

const isUniqueClash = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/**
 * The walk-in with this number, made if there's none. A new number needs their consent asked (DPDP): refused without it.
 * A returning one is found as they are, their name or email filled in where it was missing, and their consent recorded
 * again if it's given.
 */
export async function findOrCreateWalkIn(input: FindOrCreateWalkInInput): Promise<WalkInResult> {
  const country = input.country && /^[A-Z]{2}$/.test(input.country) ? input.country : DEFAULT_PHONE_COUNTRY;
  const key = walkInPhoneKey(input.phone ?? "", country);
  if (!key) return { ok: false, error: country === "IN" ? "Enter a 10-digit mobile number." : "Enter the customer's phone number with its country code." };
  const phone = normalisePhone(input.phone, country);
  const name = tidy(input.name, 120);
  const emailTyped = tidy(input.email, 200).toLowerCase();
  const email = emailTyped && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTyped) ? emailTyped : null;
  if (emailTyped && !email) return { ok: false, error: "That email address doesn't look right." };

  try {
    const known = await db.walkInCustomer.findUnique({ where: { phoneKey: key }, select: WALK_IN_SELECT });
    if (known) return { ok: true, walkIn: await returning(known, { name, email, input }) };
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: "Walk-in customers need this workspace's database updated first." };
    throw err;
  }
  if (!input.consent) return { ok: false, error: "Ask whether they agree to offers, and to messages on WhatsApp, before adding them." };

  const automation = await automationUserId();
  const by = input.byUserId;
  let outcome: { id: string; made: "new" | "adopted" | "found" } | null = null;
  for (let attempt = 0; attempt < 4 && !outcome; attempt += 1) {
    try {
      outcome = await db.$transaction(async (tx) => {
        // One number at a time: whoever comes second finds the first one's walk-in.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`walk-in:${key}`}))`;
        const again = await tx.walkInCustomer.findUnique({ where: { phoneKey: key }, select: { id: true } });
        if (again) return { id: again.id, made: "found" as const };
        const existing = await adoptable(tx, phone, key, country);
        if (existing) {
          const row = await tx.walkInCustomer.create({ data: { phoneKey: key, companyId: existing.companyId, contactId: existing.contactId, firstVia: input.via, createdByUserId: by }, select: { id: true } });
          return { id: row.id, made: "adopted" as const };
        }
        const companyName = await freeName(tx, name || phone, phone);
        const company = await tx.company.create({
          data: {
            name: companyName,
            normalizedName: normalizeCompanyName(companyName),
            relationshipType: "CLIENT",
            stage: "CUSTOMER",
            paymentTerms: "DUE_ON_RECEIPT",
            tags: ["Walk-in"],
            createdById: by ?? automation,
            ownerUserId: input.ownerUserId !== undefined ? input.ownerUserId : by,
            contacts: { create: [{ name: name || phone, phone, email, isPrimary: true, receivesDocuments: true, createdByUserId: by }] },
            // A bill to a person: GST's consumer, at no address — the place of supply is the business's own.
            locations: { create: [{ label: "Customer", gstTreatment: "CONSUMER", isPrimary: true, isBilling: true, isShipping: true }] },
          },
          select: { id: true, contacts: { select: { id: true } } },
        });
        const row = await tx.walkInCustomer.create({ data: { phoneKey: key, companyId: company.id, contactId: company.contacts[0]!.id, firstVia: input.via, createdByUserId: by }, select: { id: true } });
        return { id: row.id, made: "new" as const };
      });
    } catch (err) {
      // Somebody else made one this instant (the number, or a name taken between the check and the write): asked again.
      if (!isUniqueClash(err)) throw err;
    }
  }
  if (!outcome) return { ok: false, error: "The customer couldn't be added just now. Try again." };
  const row = await db.walkInCustomer.findUniqueOrThrow({ where: { id: outcome.id }, select: WALK_IN_SELECT });
  if (outcome.made === "found") return { ok: true, walkIn: await returning(row, { name, email, input }) };

  await recordWalkInConsent(row.contactId, input.consent, by, input.via);
  await recordAudit({
    userId: by ?? automation,
    action: "CREATE",
    entityType: "Company",
    entityId: row.companyId,
    entityLabel:
      outcome.made === "new"
        ? `Walk-in customer ${row.contact.name} (${phone}), ${CHANNEL_WORDS[input.via].toLowerCase()}`
        : `${row.contact.name} (${phone}) taken as a walk-in customer, ${CHANNEL_WORDS[input.via].toLowerCase()}`,
    subject: { companyId: row.companyId },
  });
  return { ok: true, walkIn: await view(row, outcome.made === "new") };
}

/** A returning walk-in: seen now, a name or email that was missing filled in, consent recorded if given. */
async function returning(
  row: Prisma.WalkInCustomerGetPayload<{ select: typeof WALK_IN_SELECT }>,
  given: { name: string; email: string | null; input: FindOrCreateWalkInInput },
): Promise<WalkIn> {
  const { name, email, input } = given;
  await db.walkInCustomer.update({ where: { id: row.id }, data: { lastSeenAt: new Date() } });
  // Known only by their number until now, and a name given: the company and the contact take it.
  const namedByNumber = row.contact.name === row.contact.phone;
  if (name && namedByNumber) {
    await db.$transaction(async (tx) => {
      const companyName = await freeName(tx, name, row.contact.phone ?? "");
      await tx.company.update({ where: { id: row.companyId }, data: { name: companyName, normalizedName: normalizeCompanyName(companyName) } });
      await tx.contact.update({ where: { id: row.contactId }, data: { name } });
    }).catch((err: unknown) => {
      // A name taken this instant: they keep their number as their name, and it can be changed on the company.
      if (!isUniqueClash(err)) throw err;
    });
  }
  if (email && !row.contact.email) await db.contact.update({ where: { id: row.contactId }, data: { email } });
  if (input.consent) await recordWalkInConsent(row.contactId, input.consent, input.byUserId, input.via);
  const fresh = await db.walkInCustomer.findUniqueOrThrow({ where: { id: row.id }, select: WALK_IN_SELECT });
  return view(fresh, false);
}

/**
 * Whether walk-ins belong in this workspace's pickers: one has been added already, or a module made for consumer businesses
 * (one that's off until installed from the Marketplace) is installed. A B2B workspace has neither, so it sees no change.
 */
export async function walkInsOffered(): Promise<boolean> {
  try {
    if (await db.walkInCustomer.findFirst({ select: { id: true } })) return true;
  } catch (err) {
    if (notMigratedYet(err)) return false;
    throw err;
  }
  const { MODULE_REGISTRY } = await import("@/lib/modules");
  const { switchedOn } = await import("@/lib/modules-access");
  for (const def of MODULE_REGISTRY) {
    if (def.offUntilInstalled && (await switchedOn(def.key))) return true;
  }
  return false;
}
