import type { ConsentSource, ConsentStatus, MarketingTopic, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { TOPICS } from "@/lib/marketing/topics";
import { workspaceClock } from "@/lib/time/workspace";

/**
 * Consent per contact (owner, 28 Nov 2026 — the DPDP toolkit, phase 1): what somebody agreed to hear about, how, when and
 * on what evidence, and when they took it back — Marketing's own consent records (`ContactConsent`), shown and kept per
 * person, and in one register an auditor or the Board can be shown. Withdrawal is a date, never a deletion.
 */

export const SOURCE_LABELS: Record<ConsentSource, string> = {
  IMPORT: "Uploaded list",
  FORM: "Form",
  VERBAL: "Told us",
  CONTRACT: "Contract",
  PREFERENCE_CENTRE: "Their preferences page",
  CAMPAIGN_LINK: "Link in an email",
  NOTICE: "Privacy notice (existing contact)",
};

/** What a person may record by hand: how they agreed. */
export const HAND_SOURCES = ["VERBAL", "CONTRACT", "FORM"] as const satisfies readonly ConsentSource[];

export type ConsentRow = {
  id: string;
  contactId: string;
  contactName: string;
  email: string | null;
  company: string;
  topic: MarketingTopic;
  topicLabel: string;
  status: ConsentStatus;
  source: ConsentSource;
  sourceLabel: string;
  evidence: string | null;
  capturedAt: string;
  capturedBy: string | null;
  withdrawnAt: string | null;
};

export type RegisterFilter = { topic?: string; status?: string; source?: string; q?: string };

function registerWhere(f: RegisterFilter): Prisma.ContactConsentWhereInput {
  const topic = TOPICS.find((t) => t.key === f.topic)?.key;
  const status = ["SUBSCRIBED", "UNSUBSCRIBED", "PENDING"].includes(f.status ?? "") ? (f.status as ConsentStatus) : undefined;
  const source = Object.keys(SOURCE_LABELS).includes(f.source ?? "") ? (f.source as ConsentSource) : undefined;
  const q = String(f.q ?? "").trim().slice(0, 120);
  return {
    channel: "EMAIL",
    ...(topic ? { topic } : {}),
    ...(status ? { status } : {}),
    ...(source ? { source } : {}),
    ...(q ? { contact: { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { company: { name: { contains: q, mode: "insensitive" } } }] } } : {}),
  };
}

const SELECT = {
  id: true,
  topic: true,
  status: true,
  source: true,
  evidence: true,
  capturedAt: true,
  withdrawnAt: true,
  capturedBy: { select: { name: true } },
  contact: { select: { id: true, name: true, email: true, company: { select: { name: true } } } },
} as const;

type Raw = Prisma.ContactConsentGetPayload<{ select: typeof SELECT }>;

const asRow = (r: Raw): ConsentRow => ({
  id: r.id,
  contactId: r.contact.id,
  contactName: r.contact.name,
  email: r.contact.email,
  company: r.contact.company.name,
  topic: r.topic,
  topicLabel: TOPICS.find((t) => t.key === r.topic)?.label ?? r.topic,
  status: r.status,
  source: r.source,
  sourceLabel: SOURCE_LABELS[r.source] ?? r.source,
  evidence: r.evidence,
  capturedAt: r.capturedAt.toISOString(),
  capturedBy: r.capturedBy?.name ?? null,
  withdrawnAt: r.withdrawnAt?.toISOString() ?? null,
});

/** The register: a page of consent records, newest first, and how many match. */
export async function consentRegister(f: RegisterFilter, page = 1, pageSize = 100): Promise<{ rows: ConsentRow[]; total: number }> {
  const where = registerWhere(f);
  const [rows, total] = await Promise.all([
    db.contactConsent.findMany({ where, orderBy: [{ capturedAt: "desc" }, { id: "asc" }], skip: (Math.max(1, page) - 1) * pageSize, take: pageSize, select: SELECT }),
    db.contactConsent.count({ where }),
  ]);
  return { rows: rows.map(asRow), total };
}

/** Every matching record, for the download — in pages, so a big register doesn't sit in memory at once. */
export async function* consentRegisterAll(f: RegisterFilter): AsyncGenerator<ConsentRow[]> {
  const where = registerWhere(f);
  for (let skip = 0; ; skip += 2000) {
    const rows = await db.contactConsent.findMany({ where, orderBy: [{ capturedAt: "desc" }, { id: "asc" }], skip, take: 2000, select: SELECT });
    if (!rows.length) return;
    yield rows.map(asRow);
    if (rows.length < 2000) return;
  }
}

export type ContactPrivacy = {
  consents: ConsentRow[];
  notices: { version: number; status: string; reason: string | null; queuedAt: string; sentAt: string | null; origin: string }[];
};

/** One person's consents and the privacy notices owed and sent to them. */
export async function contactPrivacy(contactId: string): Promise<ContactPrivacy> {
  const [consents, notices] = await Promise.all([
    db.contactConsent.findMany({ where: { contactId, channel: "EMAIL" }, orderBy: { topic: "asc" }, select: SELECT }),
    db.privacyNoticeSend.findMany({ where: { contactId }, orderBy: { version: "desc" }, select: { version: true, status: true, reason: true, queuedAt: true, sentAt: true, origin: true } }).catch(() => []),
  ]);
  return {
    consents: consents.map(asRow),
    notices: notices.map((n) => ({ ...n, queuedAt: n.queuedAt.toISOString(), sentAt: n.sentAt?.toISOString() ?? null })),
  };
}

/** Consent recorded by hand: what they agreed to, how, and the evidence — over whatever was there, a withdrawal too. */
export async function recordConsent(contactId: string, topics: MarketingTopic[], source: (typeof HAND_SOURCES)[number], evidence: string, userId: string): Promise<number> {
  const now = new Date();
  for (const topic of topics) {
    const data = { status: "SUBSCRIBED" as const, source, evidence: evidence.slice(0, 1000), capturedAt: now, capturedById: userId, withdrawnAt: null };
    await db.contactConsent.upsert({ where: { contactId_channel_topic: { contactId, channel: "EMAIL", topic } }, create: { contactId, channel: "EMAIL", topic, ...data }, update: data });
  }
  return topics.length;
}

/** Withdrawn, by hand — as they asked: the topics named, or every one; from everything, their address held back too. */
export async function withdrawConsent(contactId: string, topics: MarketingTopic[] | "ALL", why: string, userId: string): Promise<number> {
  const now = new Date();
  const day = (await workspaceClock()).today(now);
  const all = topics === "ALL";
  const keys = all ? TOPICS.map((t) => t.key) : topics;
  const evidence = `Withdrawn on ${day}: ${why}`.slice(0, 1000);
  for (const topic of keys) {
    await db.contactConsent.upsert({
      where: { contactId_channel_topic: { contactId, channel: "EMAIL", topic } },
      create: { contactId, channel: "EMAIL", topic, status: "UNSUBSCRIBED", source: "VERBAL", evidence, capturedById: userId, withdrawnAt: now },
      update: { status: "UNSUBSCRIBED", withdrawnAt: now, evidence },
    });
  }
  if (all) {
    const c = await db.contact.findUnique({ where: { id: contactId }, select: { email: true } });
    const address = c?.email?.trim().toLowerCase();
    if (address) {
      await db.suppression.upsert({
        where: { scope_value: { scope: "EMAIL", value: address } },
        create: { scope: "EMAIL", value: address, reason: "UNSUBSCRIBED", note: evidence.slice(0, 500), createdById: userId },
        update: { reason: "UNSUBSCRIBED" },
      });
    }
    await db.journeyEnrolment.updateMany({ where: { contactId, status: "ACTIVE" }, data: { status: "EXITED", exitedAt: now, exitReason: "They withdrew consent", nextRunAt: null } });
  }
  return keys.length;
}
