import { randomBytes } from "node:crypto";
import { Prisma, type CustomerNoticeKind, type MarketingTopic } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { approvedTemplates } from "@/lib/inbox/templates";
import { sendWhatsApp } from "@/lib/inbox/whatsapp";
import { addMessage } from "@/lib/inbox/server";
import { whatsappNumber } from "@/lib/marketing/providers/whatsapp";
import { deliverNow, marketingSettings, resolveRecipients } from "@/lib/marketing/pipeline";
import { fitValues, inSentence, templateProblem, whatsappUseDefinition, USES, type UseKey, type UseOptions } from "@/lib/whatsapp-uses/catalogue";
import { getModuleDefinition } from "@/lib/modules";
import { moduleAvailableForTenant } from "@/lib/modules-access";

/**
 * WhatsApp beyond the inbox (owner, 28 Nov 2026 — src/lib/whatsapp-uses/catalogue.ts): what each use is set to, and the
 * one way any of them sends.
 *
 *   · **Off until switched on.** A use with no row is off — but for payment reminders, whose template was set in
 *     Settings › Payment collection before this page existed: that one goes on as it did until a choice is saved here.
 *   · **From which number.** The Customer inbox's WhatsApp number — the sender's own for a button somebody pressed, else
 *     the one the team shares. Without one, the WhatsApp provider in Mail & messaging, which carries words only — so a
 *     document needs an inbox number.
 *   · **To whom.** One contact, through the same rules as every customer message: a bounced or blocked number, a
 *     reseller's customer, and — for a reminder — the person's own opt-outs stop it.
 *   · **Once.** An automatic one names what it is about (`claim`), and that key is taken before anything is sent.
 *   · **Seen.** Each goes on the customer's mail log (and the document's, for a document), where WhatsApp's delivered and
 *     read receipts move it on (src/lib/inbox/server.ts `applyCampaignStatus`), and in their inbox conversation if any.
 */

export type UseSetting = { key: UseKey; enabled: boolean; templateName: string | null; options: UseOptions; saved: boolean };

/**
 * The modules customer messages belong to (`modules` in the catalogue) that are installed here: in the plan, switched
 * on, and known to this build — a module still being built isn't, rather than counting as on as an unknown key would.
 * WhatsApp's and SMS's settings show a customer message only where one of its modules is.
 */
export async function installedUseModules(): Promise<Set<string>> {
  const keys = [...new Set(USES.flatMap((u) => u.modules ?? []))];
  const on = await Promise.all(keys.map(async (key) => (getModuleDefinition(key) ? moduleAvailableForTenant(key) : false)));
  return new Set(keys.filter((_, i) => on[i]));
}

function readOptions(raw: Prisma.JsonValue | null | undefined): UseOptions {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return Array.isArray(o.hours) ? { hours: o.hours.filter((h): h is number => typeof h === "number") } : {};
}

/** Every use as saved; an unsaved one off. Null when the workspace isn't migrated yet. */
export async function whatsappUseSettings(): Promise<UseSetting[] | null> {
  let rows: { key: string; enabled: boolean; templateName: string | null; options: Prisma.JsonValue }[];
  try {
    rows = await db.whatsAppUse.findMany();
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
  const legacy = await legacyPaymentTemplate();
  return USES.map((u) => {
    const row = rows.find((r) => r.key === u.key);
    if (row) return { key: u.key, enabled: row.enabled, templateName: row.templateName, options: readOptions(row.options), saved: true };
    if (u.key === "remind.payment" && legacy) return { key: u.key, enabled: true, templateName: legacy, options: {}, saved: false };
    return { key: u.key, enabled: false, templateName: null, options: {}, saved: false };
  });
}

async function legacyPaymentTemplate(): Promise<string | null> {
  const row = await db.collectionSettings.findFirst({ select: { whatsappTemplate: true } }).catch(() => null);
  return row?.whatsappTemplate?.trim() || null;
}

export async function whatsappUseSetting(key: UseKey): Promise<UseSetting | null> {
  return (await whatsappUseSettings())?.find((u) => u.key === key) ?? null;
}

export async function saveUseSetting(userId: string, key: UseKey, input: { enabled: boolean; templateName: string | null; options: UseOptions }): Promise<void> {
  const data = { enabled: input.enabled, templateName: input.templateName, options: input.options as Prisma.InputJsonValue, updatedById: userId };
  await db.whatsAppUse.upsert({ where: { key }, create: { key, ...data }, update: data, select: { key: true } });
}

/** The approved template it goes as, when it's on and can: or why not, in words. */
export async function readyUse(key: UseKey): Promise<{ ok: true; setting: UseSetting; template: { name: string; blanks: number } } | { ok: false; error: string; off?: boolean }> {
  const setting = await whatsappUseSetting(key);
  const use = whatsappUseDefinition(key);
  if (!setting?.enabled) return { ok: false, off: true, error: `WhatsApp for ${inSentence(use)} is off — an admin switches it on in Settings › WhatsApp messages.` };
  if (!setting.templateName) return { ok: false, error: `No template is chosen for ${inSentence(use)} in Settings › WhatsApp messages.` };
  const template = (await approvedTemplates()).find((t) => t.name === setting.templateName) ?? null;
  // A template typed before the inbox listed templates (payment reminders' old setting) is taken at its word.
  if (!template && !setting.saved) return { ok: true, setting, template: { name: setting.templateName, blanks: use.values.length } };
  const problem = templateProblem(use, template);
  if (problem) return { ok: false, error: problem };
  return { ok: true, setting, template: { name: template!.name, blanks: template!.blanks } };
}

type Channel = { id: string; phoneNumberId: string };

/** The sender's own WhatsApp number in the Customer inbox, else the one the team shares, else any. */
export async function inboxNumberFor(senderId: string | null): Promise<Channel | null> {
  const rows = await db.inboxChannel
    .findMany({ where: { kind: "WHATSAPP", active: true, phoneNumberId: { not: null } }, select: { id: true, phoneNumberId: true, ownerUserId: true }, orderBy: { createdAt: "asc" } })
    .catch((err) => {
      if (notMigratedYet(err)) return [];
      throw err;
    });
  const pick = (senderId ? rows.find((r) => r.ownerUserId === senderId) : null) ?? rows.find((r) => r.ownerUserId === null) ?? rows[0];
  return pick ? { id: pick.id, phoneNumberId: pick.phoneNumberId! } : null;
}

export type UseSend = {
  key: UseKey;
  /** The customer — what the message is logged against. Null for a booking with no company. */
  companyId: string | null;
  contactId: string | null;
  /** The number, where there's no contact (a booking's guest). */
  phone?: string | null;
  values: (string | null | undefined)[];
  document?: { bytes: Buffer; mime: string; name: string } | null;
  /** Who pressed the button; null for one that went by itself. */
  sentByUserId?: string | null;
  /** What it was about, for the logs. */
  label: string;
  tradeDocumentId?: string | null;
  companyProductId?: string | null;
  noticeKind?: CustomerNoticeKind | null;
  /** Goes once: this key is taken first, and a second send with it does nothing. */
  claim?: string;
};

export type UseSent = { ok: true; to: string } | { ok: false; error: string; skipped?: boolean };

const TOPIC: Partial<Record<UseKey, MarketingTopic>> = { "remind.renewal": "RENEWALS" };
/**
 * Where the person's own opt-outs stop it too: a renewal reminder, as its email is (src/lib/marketing/customer-notices.ts).
 * A payment reminder is business mail an unsubscribe doesn't stop, and an appointment is one they booked.
 */
const REMINDER: ReadonlySet<UseKey> = new Set(["remind.renewal"]);

export async function sendUse(input: UseSend): Promise<UseSent> {
  const ready = await readyUse(input.key);
  if (!ready.ok) return { ok: false, error: ready.error, skipped: ready.off };

  // To whom: the contact as the rules allow, or the number given.
  let phone = input.phone ?? null;
  let name: string | null = null;
  if (input.contactId) {
    const [resolved] = await resolveRecipients({
      contactIds: [input.contactId],
      channel: "WHATSAPP",
      topic: TOPIC[input.key] ?? "SERVICE",
      messageClass: "TRANSACTIONAL",
      settings: await marketingSettings(),
      optOuts: REMINDER.has(input.key),
    });
    if (!resolved) return { ok: false, error: "That contact can't be found." };
    if (!resolved.verdict.ok) return { ok: false, error: `${resolved.recipient.name ?? "They"} can't be sent a WhatsApp: ${resolved.verdict.detail}` };
    phone = resolved.recipient.phone ?? null;
    name = resolved.recipient.name ?? null;
  }
  const waId = phone ? whatsappNumber(phone) : null;
  if (!phone || !waId) return { ok: false, error: `${name ?? "They"} ${name ? "has" : "have"} no phone number WhatsApp can use.` };

  const channel = await inboxNumberFor(input.sentByUserId ?? null);
  if (input.document && !channel) return { ok: false, error: "A PDF goes on WhatsApp only from a number in the Customer inbox — connect one in Settings › Customer inbox." };

  if (input.claim) {
    try {
      await db.whatsAppUseSend.create({ data: { key: input.claim, useKey: input.key } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { ok: false, error: "Sent already.", skipped: true };
      throw err;
    }
  }

  const variables = fitValues(input.values, ready.template.blanks);
  let externalId: string | null = null;
  let error: string | null = null;
  if (channel) {
    const out = await sendWhatsApp({ phoneNumberId: channel.phoneNumberId, to: phone, template: { name: ready.template.name, variables, ...(input.document ? { document: input.document } : {}) } });
    if (out.ok) externalId = out.id;
    else error = out.error;
  } else {
    const out = await deliverNow({ to: phone, toName: name, subject: ready.template.name, html: variables.join("\n") }, "TRANSACTIONAL", { delivering: true, kind: "WHATSAPP" });
    if (!out.ok) error = out.error;
  }
  if (input.claim) await db.whatsAppUseSend.update({ where: { key: input.claim }, data: { ok: !error, error: error?.slice(0, 300) ?? null } }).catch(() => undefined);

  const now = new Date();
  const said = `${whatsappUseDefinition(input.key).label}: ${input.label}${input.document ? ` (with ${input.document.name})` : ""}`;
  if (input.companyId) {
    await db.marketingMessage.create({
      data: {
        token: randomBytes(24).toString("base64url"),
        companyId: input.companyId,
        contactId: input.contactId,
        channel: "WHATSAPP",
        messageClass: "TRANSACTIONAL",
        subject: ready.template.name,
        body: variables.join("\n"),
        textBody: said,
        toPhone: phone,
        status: error ? "FAILED" : "SENT",
        error: error?.slice(0, 300) ?? null,
        scheduledFor: now,
        sentAt: error ? null : now,
        attempts: 1,
        sentByUserId: input.sentByUserId ?? null,
        providerMessageId: externalId,
        tradeDocumentId: input.tradeDocumentId ?? null,
        companyProductId: input.companyProductId ?? null,
        noticeKind: input.noticeKind ?? null,
      },
    });
  }
  if (error) return { ok: false, error };
  // Their conversation on that number, if there is one, shows what was sent.
  if (channel) {
    const known = await db.conversation.findFirst({ where: { channelId: channel.id, waId }, orderBy: { createdAt: "desc" }, select: { id: true } }).catch(() => null);
    if (known) await addMessage(known.id, "AGENT", said, { userId: input.sentByUserId ?? null, templateName: ready.template.name, externalId, delivery: "SENT" }).catch(() => undefined);
  }
  return { ok: true, to: name ?? phone };
}
