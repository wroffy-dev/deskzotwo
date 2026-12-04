import { randomBytes } from "node:crypto";
import { Prisma, type CustomerNoticeKind, type MarketingTopic } from "@prisma/client";
import { db } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { notMigratedYet } from "@/lib/not-migrated";
import { integrationOffMessage, integrationSwitchedOn } from "@/lib/integrations/switches";
import { marketingSettings, resolveRecipients } from "@/lib/marketing/pipeline";
import type { UseOptions } from "@/lib/whatsapp-uses/catalogue";
import { fillTemplate, listTemplates, msg91Number, sendSms, templateVariables, type Fetcher, type Msg91TemplateDetail } from "@/lib/msg91/api";
import { smsInSentence, smsTemplateProblem, smsUseDefinition, smsValues, SMS_USES, type SmsUseKey } from "@/lib/msg91/uses";
import { linkTwilioMessage, sendThroughTwilio, smsProvider, twilioAccount, twilioNumberHere, type TwilioAccount } from "@/lib/twilio/server";
import { twilioWordsProblem } from "@/lib/twilio/words";

/**
 * SMS through the company's MSG91 account (owner, 4 Dec 2026 — src/lib/msg91/api.ts): the connection, what each use is
 * set to, and the one way any of them sends.
 *
 *   · **The key.** Checked with MSG91 before it's kept, then kept encrypted with the workspace's key. Switched off in
 *     Settings › Integrations, nothing goes, and the key stays for when it's switched back on.
 *   · **Off until switched on.** A use with no row is off. Switched on, it has the template it goes as, read from MSG91
 *     when it was chosen: its words, its `##variables##` in order, and its sender.
 *   · **To whom.** One contact, through the same rules as every customer message: a reseller's customer, a blocked
 *     number, and — for a renewal reminder — the person's own opt-outs stop it.
 *   · **Once.** An automatic one names what it is about (`claim`), and that key is taken before anything is sent.
 *   · **Seen.** Each goes on the customer's mail log as an SMS, sent or failed with why.
 *   · **Or Twilio.** Where the company chose Twilio in Settings › SMS messages (owner, 4 Dec 2026 — src/lib/twilio), every
 *     use goes through its Twilio account instead, as the words written for it there; MSG91 otherwise, as before. The
 *     rest — who it goes to, once, the mail log — is the same either way.
 */

// ─── The connection ─────────────────────────────────────────────────────────────────────────────────────────────

export type Msg91Setup = { connected: boolean; error: string | null; checkedAt: Date | null; connectedAt: Date | null };
const NOT_CONNECTED: Msg91Setup = { connected: false, error: null, checkedAt: null, connectedAt: null };

export async function msg91Setup(): Promise<Msg91Setup> {
  try {
    const row = await db.msg91Connection.findUnique({ where: { id: "default" }, select: { active: true, lastError: true, checkedAt: true, connectedAt: true } });
    if (!row?.active) return NOT_CONNECTED;
    return { connected: true, error: row.lastError, checkedAt: row.checkedAt, connectedAt: row.connectedAt };
  } catch (err) {
    if (notMigratedYet(err)) return NOT_CONNECTED;
    throw err;
  }
}

/** The auth key, where MSG91 is connected and the company hasn't switched it off; null otherwise. */
export async function msg91Key(): Promise<string | null> {
  if (!(await integrationSwitchedOn("msg91"))) return null;
  const row = await db.msg91Connection.findUnique({ where: { id: "default" }, select: { active: true, authKeyEnc: true } }).catch((err) => {
    if (notMigratedYet(err)) return null;
    throw err;
  });
  return row?.active ? decryptSecret(row.authKeyEnc) : null;
}

/** Checks the key with MSG91 — by listing its templates — and keeps it. */
export async function connectMsg91(authKey: string, userId: string, fetcher?: Fetcher): Promise<{ ok: true; templates: number } | { ok: false; error: string }> {
  const key = authKey.trim();
  if (!key) return { ok: false, error: "Paste your MSG91 auth key." };
  if (key.length > 200 || /\s/.test(key)) return { ok: false, error: "That doesn't look like an MSG91 auth key — copy it again from MSG91's dashboard, under Authkey." };
  const list = await listTemplates(key, fetcher);
  if (!list.ok) return { ok: false, error: list.error };
  const now = new Date();
  const data = { authKeyEnc: await encryptSecret(key), active: true, lastError: null, checkedAt: now, connectedById: userId, connectedAt: now };
  await db.msg91Connection.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data, select: { id: true } });
  return { ok: true, templates: list.data.length };
}

/** Forgets the key. What each use is set to stays, for when it's connected again. */
export async function disconnectMsg91(): Promise<void> {
  await db.msg91Connection.deleteMany({ where: { id: "default" } });
}

/** What happened the last time MSG91 was asked: null when it went right. */
export async function noteMsg91(error: string | null): Promise<void> {
  await db.msg91Connection.updateMany({ where: { id: "default" }, data: { lastError: error?.slice(0, 300) ?? null, checkedAt: new Date() } }).catch(() => undefined);
}

// ─── What each use is set to ────────────────────────────────────────────────────────────────────────────────────

export type SmsUseSetting = {
  key: SmsUseKey;
  enabled: boolean;
  templateId: string | null;
  templateName: string | null;
  variables: string[];
  text: string | null;
  senderId: string | null;
  dltTemplateId: string | null;
  options: UseOptions;
  /** The words it goes as through Twilio (src/lib/twilio/words.ts); null until written. */
  twilioText: string | null;
};

function readOptions(raw: Prisma.JsonValue | null | undefined): UseOptions {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return Array.isArray(o.hours) ? { hours: o.hours.filter((h): h is number => typeof h === "number") } : {};
}

/** Every use as saved; an unsaved one off. Null when the workspace isn't migrated yet. */
export async function smsUseSettings(): Promise<SmsUseSetting[] | null> {
  let rows: Awaited<ReturnType<typeof db.smsUse.findMany>>;
  try {
    rows = await db.smsUse.findMany();
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
  return SMS_USES.map((u) => {
    const row = rows.find((r) => r.key === u.key);
    if (!row) return { key: u.key, enabled: false, templateId: null, templateName: null, variables: [], text: null, senderId: null, dltTemplateId: null, options: {}, twilioText: null };
    return {
      key: u.key,
      enabled: row.enabled,
      templateId: row.templateId,
      templateName: row.templateName,
      variables: row.variables,
      text: row.text,
      senderId: row.senderId,
      dltTemplateId: row.dltTemplateId,
      options: readOptions(row.options),
      twilioText: row.twilioText,
    };
  });
}

export async function smsUseSetting(key: SmsUseKey): Promise<SmsUseSetting | null> {
  return (await smsUseSettings())?.find((u) => u.key === key) ?? null;
}

/**
 * Saves a use: the template as MSG91 described it when it was chosen, or none — and, where given, the words it goes as
 * through Twilio. Words not given stay as they were.
 */
export async function saveSmsUse(
  userId: string,
  key: SmsUseKey,
  input: { enabled: boolean; template: Msg91TemplateDetail | null; options: UseOptions; twilioText?: string | null },
): Promise<void> {
  const t = input.template;
  const data = {
    enabled: input.enabled,
    templateId: t?.id ?? null,
    templateName: t?.name ?? null,
    variables: t?.variables ?? [],
    text: t?.text ?? null,
    senderId: t?.senderId ?? null,
    dltTemplateId: t?.dltTemplateId ?? null,
    options: input.options as Prisma.InputJsonValue,
    ...(input.twilioText !== undefined ? { twilioText: input.twilioText?.trim() || null } : {}),
    updatedById: userId,
  };
  await db.smsUse.upsert({ where: { key }, create: { key, ...data }, update: data, select: { key: true } });
}

type ReadySms =
  | { ok: true; via: "msg91"; setting: SmsUseSetting & { templateId: string; text: string }; authKey: string }
  | { ok: true; via: "twilio"; setting: SmsUseSetting; account: TwilioAccount; text: string; variables: string[] }
  | { ok: false; error: string; off?: boolean };

/**
 * The account and words it goes as, when it's on and can: or why not, in words. Through the provider chosen in
 * Settings › SMS messages — MSG91 unless it's Twilio (src/lib/twilio).
 */
export async function readySms(key: SmsUseKey): Promise<ReadySms> {
  const setting = await smsUseSetting(key);
  const use = smsUseDefinition(key);
  if (!setting?.enabled) return { ok: false, off: true, error: `SMS for ${smsInSentence(use)} is off — an admin switches it on in Settings › SMS messages.` };
  if ((await smsProvider()) === "TWILIO") {
    if (!(await integrationSwitchedOn("twilio"))) return { ok: false, off: true, error: await integrationOffMessage("twilio") };
    const problem = twilioWordsProblem(use, setting.twilioText);
    if (problem) return { ok: false, error: `${problem} (Settings › SMS messages)` };
    const account = await twilioAccount();
    if (!account) return { ok: false, error: "Twilio isn't connected — connect it in Settings › Twilio." };
    const text = setting.twilioText!.trim();
    return { ok: true, via: "twilio", setting, account, text, variables: templateVariables(text) };
  }
  if (!(await integrationSwitchedOn("msg91"))) return { ok: false, off: true, error: await integrationOffMessage("msg91") };
  if (!setting.templateId || !setting.text) return { ok: false, error: `No MSG91 template is chosen for ${smsInSentence(use)} in Settings › SMS messages.` };
  const problem = smsTemplateProblem(use, { name: setting.templateName ?? setting.templateId, variables: setting.variables, approved: true });
  if (problem) return { ok: false, error: problem };
  const authKey = await msg91Key();
  if (!authKey) return { ok: false, error: "MSG91 isn't connected — connect it in Settings › SMS messages." };
  return { ok: true, via: "msg91", setting: { ...setting, templateId: setting.templateId, text: setting.text }, authKey };
}

// ─── A send ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type SmsUseSend = {
  key: SmsUseKey;
  /** The customer — what the message is logged against. Null for a booking with no company. */
  companyId: string | null;
  contactId: string | null;
  /** The number, where there's no contact (a booking's guest). */
  phone?: string | null;
  values: (string | null | undefined)[];
  /** Who pressed the button, or whose reminder it is; null for one that went by itself. */
  sentByUserId?: string | null;
  /** What it was about, for the logs. */
  label: string;
  tradeDocumentId?: string | null;
  companyProductId?: string | null;
  noticeKind?: CustomerNoticeKind | null;
  /** Goes once: this key is taken first, and a second send with it does nothing. */
  claim?: string;
};

export type SmsSent = { ok: true; to: string } | { ok: false; error: string; skipped?: boolean };

const TOPIC: Partial<Record<SmsUseKey, MarketingTopic>> = { "remind.renewal": "RENEWALS" };
/** Where the person's own opt-outs stop it too: a renewal reminder, as its email and WhatsApp are. */
const REMINDER: ReadonlySet<SmsUseKey> = new Set(["remind.renewal"]);

/** The one way any use sends an SMS — through MSG91, or Twilio where it's chosen. `fetcher` is for the checks' fakes. */
export async function sendSmsUse(input: SmsUseSend, fetcher?: Fetcher): Promise<SmsSent> {
  const ready = await readySms(input.key);
  if (!ready.ok) return { ok: false, error: ready.error, skipped: ready.off };

  // To whom: the contact as the rules allow, or the number given.
  let phone = input.phone ?? null;
  let name: string | null = null;
  if (input.contactId) {
    const [resolved] = await resolveRecipients({
      contactIds: [input.contactId],
      channel: "SMS",
      topic: TOPIC[input.key] ?? "SERVICE",
      messageClass: "TRANSACTIONAL",
      settings: await marketingSettings(),
      optOuts: REMINDER.has(input.key),
    });
    if (!resolved) return { ok: false, error: "That contact can't be found." };
    if (!resolved.verdict.ok) return { ok: false, error: `${resolved.recipient.name ?? "They"} can't be sent an SMS: ${resolved.verdict.detail}` };
    phone = resolved.recipient.phone ?? null;
    name = resolved.recipient.name ?? null;
  }
  const mobile = phone ? (ready.via === "twilio" ? await twilioNumberHere(phone) : msg91Number(phone)) : null;
  if (!phone || !mobile) return { ok: false, error: `${name ?? "They"} ${name ? "has" : "have"} no phone number an SMS can go to.` };

  if (input.claim) {
    try {
      await db.smsSend.create({ data: { key: input.claim, useKey: input.key } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { ok: false, error: "Sent already.", skipped: true };
      throw err;
    }
  }

  let values: Record<string, string>;
  let sent: { ok: true; providerMessageId: string | null } | { ok: false; error: string };
  let words: string;
  let subject: string;
  if (ready.via === "twilio") {
    // Through Twilio: the words written for it, filled; its statuses come back to src/app/api/twilio/status.
    values = smsValues(ready.variables, input.values);
    words = fillTemplate(ready.text, values);
    subject = smsUseDefinition(input.key).label;
    const out = await sendThroughTwilio(ready.account, { to: mobile, body: words, useKey: input.key }, fetcher);
    sent = out.ok ? { ok: true, providerMessageId: out.sid } : { ok: false, error: out.error };
  } else {
    values = smsValues(ready.setting.variables, input.values);
    words = fillTemplate(ready.setting.text, values);
    subject = ready.setting.templateName ?? ready.setting.templateId;
    const out = await sendSms(ready.authKey, { templateId: ready.setting.templateId, mobile, values }, fetcher);
    // A key MSG91 stopped accepting shows on the settings page until a send goes right.
    if (!out.ok && out.unauthorised) await noteMsg91(out.error);
    else if (out.ok) await noteMsg91(null);
    sent = out.ok ? { ok: true, providerMessageId: out.data.requestId } : { ok: false, error: out.error };
  }
  const error = sent.ok ? null : sent.error;
  if (input.claim) await db.smsSend.update({ where: { key: input.claim }, data: { ok: !error, error: error?.slice(0, 300) ?? null } }).catch(() => undefined);

  if (input.companyId) {
    const now = new Date();
    const logged = await db.marketingMessage.create({
      select: { id: true },
      data: {
        token: randomBytes(24).toString("base64url"),
        companyId: input.companyId,
        contactId: input.contactId,
        channel: "SMS",
        messageClass: "TRANSACTIONAL",
        subject,
        body: words,
        textBody: `${smsUseDefinition(input.key).label}: ${input.label}`,
        toPhone: phone,
        status: error ? "FAILED" : "SENT",
        error: error?.slice(0, 300) ?? null,
        scheduledFor: now,
        sentAt: error ? null : now,
        attempts: 1,
        sentByUserId: input.sentByUserId ?? null,
        providerMessageId: sent.ok ? sent.providerMessageId : null,
        tradeDocumentId: input.tradeDocumentId ?? null,
        companyProductId: input.companyProductId ?? null,
        noticeKind: input.noticeKind ?? null,
      },
    });
    if (ready.via === "twilio" && sent.ok && sent.providerMessageId) await linkTwilioMessage(sent.providerMessageId, logged.id);
  }
  if (error) return { ok: false, error };
  return { ok: true, to: name ?? phone };
}
