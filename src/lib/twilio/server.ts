import type { MessageStatus, SmsProvider } from "@prisma/client";
import { db } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { notMigratedYet } from "@/lib/not-migrated";
import { integrationSwitchedOn } from "@/lib/integrations/switches";
import { credentialLinkOrigin, currentTenant, tenantOrigin } from "@/lib/tenancy/resolve";
import {
  checkAccount,
  checkSender,
  deliveredStatus,
  failedStatus,
  isAccountSid,
  isAuthToken,
  isMessageSid,
  isTwilioStatus,
  readSender,
  sendMessage,
  signatureMatches,
  statusStage,
  TWILIO_STATUSES,
  twilioErrorWords,
  twilioNumber,
  type Fetcher,
  type TwilioCredentials,
  type TwilioSender,
} from "@/lib/twilio/api";

/**
 * SMS through the company's Twilio account (owner, 4 Dec 2026 — src/lib/twilio/api.ts), in place of MSG91: the
 * connection, which of the two SMS goes through, a send, and the statuses Twilio posts back.
 *
 *   · **The account.** The Account SID and Auth Token are checked with Twilio before they're kept, with the sender — one
 *     of the account's numbers, or a Messaging Service. The token is kept encrypted with the workspace's key.
 *   · **Which one.** Settings › SMS messages chooses MSG91 or Twilio; with nothing chosen, MSG91, as before. Every use
 *     sends through the one chosen (sendSmsUse, src/lib/msg91/server.ts) — Twilio with the words written for it there.
 *   · **Switched off.** `twilioAccount` is where every send loads the account, and it answers nothing while Twilio is
 *     switched off in Settings › Integrations: nothing goes. The statuses Twilio posts then are refused too.
 *   · **Statuses.** Each SMS Twilio accepts is kept by its id, with the address its statuses go to. Twilio posts each
 *     one there, signed with the token; an unsigned or wrongly signed one is refused, and a good one is kept on the
 *     message and its line on the customer's mail log.
 */

// ─── The connection ─────────────────────────────────────────────────────────────────────────────────────────────

export type TwilioSetup = {
  connected: boolean;
  accountSid: string | null;
  accountName: string | null;
  trial: boolean;
  fromNumber: string | null;
  messagingServiceSid: string | null;
  senderName: string | null;
  error: string | null;
  checkedAt: Date | null;
  connectedAt: Date | null;
};
const NOT_CONNECTED: TwilioSetup = {
  connected: false,
  accountSid: null,
  accountName: null,
  trial: false,
  fromNumber: null,
  messagingServiceSid: null,
  senderName: null,
  error: null,
  checkedAt: null,
  connectedAt: null,
};

export async function twilioSetup(): Promise<TwilioSetup> {
  try {
    const row = await db.twilioConnection.findUnique({ where: { id: "default" } });
    if (!row?.active) return NOT_CONNECTED;
    return {
      connected: true,
      accountSid: row.accountSid,
      accountName: row.accountName,
      trial: row.trial,
      fromNumber: row.fromNumber,
      messagingServiceSid: row.messagingServiceSid,
      senderName: row.senderName,
      error: row.lastError,
      checkedAt: row.checkedAt,
      connectedAt: row.connectedAt,
    };
  } catch (err) {
    if (notMigratedYet(err)) return NOT_CONNECTED;
    throw err;
  }
}

/** Everything a send needs: the account and what it goes from. */
export type TwilioAccount = TwilioCredentials & { sender: TwilioSender };

/**
 * The account, where Twilio is connected and the company hasn't switched it off; null otherwise. The narrowest
 * chokepoint: every SMS through Twilio — a reminder, the test — loads the account here.
 */
export async function twilioAccount(): Promise<TwilioAccount | null> {
  if (!(await integrationSwitchedOn("twilio"))) return null;
  const row = await db.twilioConnection.findUnique({ where: { id: "default" } }).catch((err) => {
    if (notMigratedYet(err)) return null;
    throw err;
  });
  if (!row?.active || !row.authTokenEnc) return null;
  const sender: TwilioSender | null = row.messagingServiceSid ? { kind: "service", sid: row.messagingServiceSid } : row.fromNumber ? { kind: "number", number: row.fromNumber } : null;
  if (!sender) return null;
  return { accountSid: row.accountSid, authToken: await decryptSecret(row.authTokenEnc), sender };
}

/**
 * Checks the SID and token with Twilio, and the sender on that account, and keeps them. A blank token keeps the one
 * already kept for the same account — so the sender can be changed without pasting the token again.
 */
export async function connectTwilio(
  input: { accountSid: string; authToken: string; sender: string },
  userId: string,
  fetcher?: Fetcher,
): Promise<{ ok: true; setup: TwilioSetup } | { ok: false; error: string }> {
  const accountSid = input.accountSid.trim();
  let authToken = input.authToken.trim();
  if (!accountSid) return { ok: false, error: "Paste your Twilio Account SID." };
  if (!isAccountSid(accountSid)) return { ok: false, error: "That doesn't look like an Account SID — it starts AC and has 34 characters. Copy it again from the Twilio Console, under Account Info." };
  if (!authToken) {
    const kept = await db.twilioConnection.findUnique({ where: { id: "default" }, select: { accountSid: true, authTokenEnc: true, active: true } });
    if (!kept?.active || kept.accountSid !== accountSid || !kept.authTokenEnc) return { ok: false, error: "Paste your Twilio Auth Token." };
    authToken = await decryptSecret(kept.authTokenEnc);
  } else if (!isAuthToken(authToken)) {
    return { ok: false, error: "That doesn't look like an Auth Token — it has 32 letters and digits. Copy it again from the Twilio Console, under Account Info." };
  }
  const sender = readSender(input.sender, (await currentTenant()).country);
  if (!sender) return { ok: false, error: "Enter the number SMS go from, as Twilio shows it (+1 415 555 0100), or a Messaging Service SID (MG…)." };

  const credentials = { accountSid, authToken };
  const account = await checkAccount(credentials, fetcher);
  if (!account.ok) return { ok: false, error: account.error };
  const from = await checkSender(credentials, sender, fetcher);
  if (!from.ok) return { ok: false, error: from.error };

  const now = new Date();
  const data = {
    accountSid,
    authTokenEnc: await encryptSecret(authToken),
    accountName: account.data.name,
    trial: account.data.trial,
    fromNumber: sender.kind === "number" ? sender.number : null,
    messagingServiceSid: sender.kind === "service" ? sender.sid : null,
    senderName: from.data.name,
    active: true,
    lastError: null,
    checkedAt: now,
    connectedById: userId,
    connectedAt: now,
  };
  await db.twilioConnection.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data, select: { id: true } });
  return { ok: true, setup: await twilioSetup() };
}

/**
 * Forgets the account. SMS goes through MSG91 again, if Twilio was the one chosen — so nothing waits on an account
 * that's gone. The words written for each use stay, for when it's connected again; the messages sent stay on the log.
 */
export async function disconnectTwilio(userId: string): Promise<{ wasChosen: boolean }> {
  const wasChosen = (await smsProvider()) === "TWILIO";
  await db.twilioConnection.deleteMany({ where: { id: "default" } });
  if (wasChosen) await setSmsProvider("MSG91", userId);
  return { wasChosen };
}

/** What happened the last time Twilio was asked: null when it went right. */
export async function noteTwilio(error: string | null): Promise<void> {
  await db.twilioConnection.updateMany({ where: { id: "default" }, data: { lastError: error?.slice(0, 300) ?? null, checkedAt: new Date() } }).catch(() => undefined);
}

// ─── Which one SMS goes through ─────────────────────────────────────────────────────────────────────────────────

/** MSG91 or Twilio. Nothing chosen — or a workspace not migrated yet — is MSG91, as before Twilio. */
export async function smsProvider(): Promise<SmsProvider> {
  try {
    const row = await db.smsSettings.findUnique({ where: { id: "default" }, select: { provider: true } });
    return row?.provider ?? "MSG91";
  } catch (err) {
    if (notMigratedYet(err)) return "MSG91";
    throw err;
  }
}

export async function setSmsProvider(provider: SmsProvider, userId: string): Promise<void> {
  await db.smsSettings.upsert({ where: { id: "default" }, create: { id: "default", provider, updatedById: userId }, update: { provider, updatedById: userId }, select: { id: true } });
}

// ─── A send ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** The path Twilio posts each message's statuses to (src/app/api/twilio/status/route.ts). */
export const STATUS_PATH = "/api/twilio/status";

/**
 * Where Twilio posts the statuses: the workspace's own platform subdomain, never a custom domain whose DNS is in
 * somebody else's hands — a status carries the customer's number.
 */
export async function statusCallbackUrl(): Promise<string> {
  return `${await credentialLinkOrigin()}${STATUS_PATH}`;
}

export type TwilioSent = { ok: true; sid: string; status: string } | { ok: false; error: string; unauthorised?: boolean };

/**
 * One SMS through the account, to a number already in Twilio's shape (+…). Kept, once Twilio takes it, by its id — with
 * the address its statuses come to. A SID and token Twilio stops accepting show on the settings page until a send goes
 * right.
 */
export async function sendThroughTwilio(account: TwilioAccount, input: { to: string; body: string; useKey: string }, fetcher?: Fetcher): Promise<TwilioSent> {
  const callbackUrl = await statusCallbackUrl();
  const out = await sendMessage(account, { to: input.to, body: input.body, sender: account.sender, statusCallback: callbackUrl }, fetcher);
  if (!out.ok) {
    if (out.unauthorised) await noteTwilio(out.error);
    return { ok: false, error: out.error, unauthorised: out.unauthorised };
  }
  await noteTwilio(null);
  const at = new Date().toISOString();
  await db.twilioMessage.create({
    data: { sid: out.data.sid, useKey: input.useKey, toPhone: input.to, status: out.data.status, callbackUrl, history: [{ status: out.data.status, errorCode: null, at }] },
    select: { sid: true },
  });
  return { ok: true, sid: out.data.sid, status: out.data.status };
}

/** The SMS's line on the customer's mail log, once there is one. */
export async function linkTwilioMessage(sid: string, marketingMessageId: string): Promise<void> {
  await db.twilioMessage.updateMany({ where: { sid }, data: { marketingMessageId } });
}

// ─── What Twilio posts back ─────────────────────────────────────────────────────────────────────────────────────

type HistoryEntry = { status: string; errorCode: string | null; at: string };

/** Where a status leaves its line on the mail log: delivered, failed with why, or sent. Earlier ones leave it be. */
function mailLogStatus(status: string): MessageStatus | null {
  if (deliveredStatus(status)) return "DELIVERED";
  if (failedStatus(status)) return "FAILED";
  if (status === "sent") return "SENT";
  return null;
}

/**
 * One status, kept: always in the message's history; as where it is only when it's as far along as what's known — a
 * late "sent" never undoes a "delivered". Unknown messages are let be.
 */
export async function recordTwilioStatus(fields: Record<string, string>): Promise<{ kept: boolean; reason?: string }> {
  const sid = (fields.MessageSid ?? fields.SmsSid ?? "").trim();
  const status = (fields.MessageStatus ?? fields.SmsStatus ?? "").trim().toLowerCase();
  if (!isMessageSid(sid) || !isTwilioStatus(status)) return { kept: false, reason: "not a message status" };
  const errorCode = /^\d{3,6}$/.test(fields.ErrorCode ?? "") ? fields.ErrorCode : null;
  const entry: HistoryEntry = { status, errorCode, at: new Date().toISOString() };
  // Appended in the database itself, so two statuses posted at once both stay.
  const appended = await db.$executeRaw`UPDATE "twilio_messages" SET "history" = "history" || ${JSON.stringify([entry])}::jsonb, "updatedAt" = now() WHERE "sid" = ${sid}`;
  if (!appended) return { kept: false, reason: "not a message sent from here" };

  // Where it is — only over a status no further along, in the same statement, so a late "sent" never undoes a "delivered".
  const error = failedStatus(status) ? (twilioErrorWords(errorCode) ?? `Twilio says it was ${status}.`) : null;
  const notFurther = TWILIO_STATUSES.filter((s) => statusStage(s) <= statusStage(status));
  const moved = await db.twilioMessage.updateMany({ where: { sid, status: { in: notFurther } }, data: { status, errorCode, error } });
  const logged = moved.count ? mailLogStatus(status) : null;
  if (logged) {
    await db.marketingMessage.updateMany({
      where: { channel: "SMS", providerMessageId: sid },
      data: { status: logged, error: logged === "FAILED" ? `Not delivered: ${error}`.slice(0, 300) : null },
    });
  }
  return { kept: true };
}

export type StatusAnswer = { status: number; body: Record<string, unknown> };

/**
 * A post to the status address, whole: refused (403) unless it carries Twilio's signature, under the kept Auth Token,
 * for the address it was posted to; kept only while Twilio is switched on, and only for this account's messages.
 *
 * The address Twilio signed is the one it was given with the message, kept on the message — so a proxy in between
 * changing how the request looks here can't make a good one fail. The address this request reached is tried too.
 */
export async function receiveTwilioStatus(input: { signature: string | null; fields: [string, string][]; requestUrl: string }): Promise<StatusAnswer> {
  const refuse: StatusAnswer = { status: 403, body: { ok: false, error: "Not signed by this workspace's Twilio account." } };
  if (!input.signature?.trim()) return refuse;
  const connection = await db.twilioConnection.findUnique({ where: { id: "default" }, select: { active: true, accountSid: true, authTokenEnc: true } }).catch((err) => {
    if (notMigratedYet(err)) return null;
    throw err;
  });
  if (!connection?.active || !connection.authTokenEnc) return refuse;

  const fields = Object.fromEntries(input.fields);
  const sid = (fields.MessageSid ?? fields.SmsSid ?? "").trim();
  const message = isMessageSid(sid) ? await db.twilioMessage.findUnique({ where: { sid }, select: { callbackUrl: true } }) : null;
  const reached = new URL(input.requestUrl);
  const path = `${reached.pathname}${reached.search}`;
  const urls = [...new Set([message?.callbackUrl, `${await credentialLinkOrigin()}${path}`, `${await tenantOrigin()}${path}`, input.requestUrl].filter((u): u is string => !!u))];
  if (!signatureMatches(await decryptSecret(connection.authTokenEnc), input.signature, urls, input.fields)) return refuse;

  // Signed — and answered 200 from here on, so Twilio doesn't try again.
  if (!(await integrationSwitchedOn("twilio"))) return { status: 200, body: { ok: true, ignored: "Twilio is switched off" } };
  if (fields.AccountSid !== connection.accountSid) return { status: 200, body: { ok: true, ignored: "another account's message" } };
  const done = await recordTwilioStatus(fields);
  return { status: 200, body: done.kept ? { ok: true } : { ok: true, ignored: done.reason } };
}

// ─── For the settings page ──────────────────────────────────────────────────────────────────────────────────────

export type TwilioMessageLine = { sid: string; useKey: string; toPhone: string; status: string; error: string | null; createdAt: Date; updatedAt: Date };

/** The latest SMS sent through Twilio, with where each is. */
export async function recentTwilioMessages(take = 10): Promise<TwilioMessageLine[]> {
  try {
    return await db.twilioMessage.findMany({
      orderBy: { createdAt: "desc" },
      take,
      select: { sid: true, useKey: true, toPhone: true, status: true, error: true, createdAt: true, updatedAt: true },
    });
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
}

/** A number for Twilio, read as every number in this workspace is: its country's code when it has none. */
export async function twilioNumberHere(phone: string): Promise<string | null> {
  return twilioNumber(phone, (await currentTenant()).country);
}
