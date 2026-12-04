import { createHmac, timingSafeEqual } from "node:crypto";
import { normalisePhone } from "@/lib/phone";

/**
 * Twilio's REST API (owner, 4 Dec 2026 — twilio.com/docs/messaging/api): an account checked, a sender checked, an SMS
 * sent, and the signature on what Twilio posts back.
 *
 *   · **The account.** Every call carries the Account SID and Auth Token as HTTP Basic auth. A pair Twilio doesn't know
 *     is a 401 (its code 20003).
 *   · **The sender.** One of the account's numbers — `IncomingPhoneNumbers.json?PhoneNumber=` finds it, with whether it
 *     can send SMS — or a Messaging Service (MG…), read on messaging.twilio.com.
 *   · **A send.** `POST /Accounts/{sid}/Messages.json`, form-encoded: To, Body, From or MessagingServiceSid, and the
 *     StatusCallback address. Twilio answers 201 with the message's sid and status, or 4xx with `{code, message}`.
 *   · **What Twilio posts back.** Each status of a message, form-encoded, to that StatusCallback, signed in
 *     `X-Twilio-Signature`: HMAC-SHA1 under the Auth Token of the address followed by every field, sorted by name, each
 *     name followed by its value — in base64.
 *
 * Nothing here touches the database: the caller passes the account and gets an answer or why not, in words.
 */

const API = "https://api.twilio.com/2010-04-01";
const MESSAGING = "https://messaging.twilio.com/v1";
const TIMEOUT_MS = 15_000;

export type Fetcher = typeof fetch;
export type TwilioAnswer<T> = { ok: true; data: T } | { ok: false; error: string; /** Twilio refused the SID and token themselves. */ unauthorised?: boolean };

/** The account's two halves, as every call needs them. */
export type TwilioCredentials = { accountSid: string; authToken: string };
/** What an SMS goes from: one of the account's numbers, or a Messaging Service. */
export type TwilioSender = { kind: "number"; number: string } | { kind: "service"; sid: string };

export const isAccountSid = (v: string): boolean => /^AC[0-9a-f]{32}$/i.test(v);
export const isAuthToken = (v: string): boolean => /^[0-9a-f]{32}$/i.test(v);
export const isMessagingServiceSid = (v: string): boolean => /^MG[0-9a-f]{32}$/i.test(v);
export const isMessageSid = (v: string): boolean => /^(SM|MM)[0-9a-f]{32}$/i.test(v);

/**
 * A number as Twilio wants it: + and the digits with the country's code — the workspace's country's when it has none,
 * as every number in the app is read (src/lib/phone.ts). Null when it can't be one.
 */
export function twilioNumber(phone: string, country: string): string | null {
  const digits = normalisePhone(phone, country).replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
}

/** What an admin typed as the sender: a Messaging Service SID, or a number. Null when it's neither. */
export function readSender(typed: string, country: string): TwilioSender | null {
  const text = typed.trim();
  if (/^MG/i.test(text)) return isMessagingServiceSid(text) ? { kind: "service", sid: `MG${text.slice(2).toLowerCase()}` } : null;
  if (!/\d/.test(text) || /[a-z]/i.test(text)) return null;
  const number = twilioNumber(text, country);
  return number ? { kind: "number", number } : null;
}

// ─── The signature ──────────────────────────────────────────────────────────────────────────────────────────────

/** Twilio's signature for a form it posts: the address, then each field's name and value, sorted by name. Pure. */
export function twilioSignature(authToken: string, url: string, fields: readonly (readonly [string, string])[]): string {
  const sorted = [...fields].sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0));
  const data = url + sorted.map(([name, value]) => `${name}${value}`).join("");
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

/** Whether the signature Twilio sent is its signature for any of these addresses — compared in constant time. */
export function signatureMatches(authToken: string, signature: string, urls: readonly string[], fields: readonly (readonly [string, string])[]): boolean {
  const given = Buffer.from(signature.trim(), "utf8");
  if (!given.length || !authToken) return false;
  return urls.some((url) => {
    const expected = Buffer.from(twilioSignature(authToken, url, fields), "utf8");
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}

// ─── Statuses ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * How far along each of Twilio's statuses is. They may arrive out of order — a "sent" after its "delivered" — and a
 * later one never gives way to an earlier one.
 */
const STAGE: Record<string, number> = {
  scheduled: 1,
  accepted: 1,
  queued: 1,
  sending: 2,
  sent: 3,
  delivered: 4,
  undelivered: 4,
  failed: 4,
  canceled: 4,
  partially_delivered: 4,
  read: 5,
};
export const TWILIO_STATUSES: readonly string[] = Object.keys(STAGE);
export const statusStage = (status: string): number => STAGE[status] ?? 0;
export const isTwilioStatus = (status: string): boolean => status in STAGE;
export const deliveredStatus = (status: string): boolean => status === "delivered" || status === "read";
export const failedStatus = (status: string): boolean => status === "failed" || status === "undelivered" || status === "canceled";

/** What Twilio's commonest error codes mean, in words; its own number otherwise. Pure. */
export function twilioErrorWords(code: string | null | undefined): string | null {
  if (!code) return null;
  const words: Record<string, string> = {
    "21211": "the number isn't a valid phone number",
    "21408": "the account isn't allowed to send SMS to that country (Twilio Console › Messaging › Geo permissions)",
    "21608": "a trial account sends only to numbers verified on it",
    "21610": "they replied STOP to this sender, so Twilio won't send to them",
    "21612": "the sender can't reach that number",
    "21614": "the number can't receive SMS",
    "30003": "the phone was unreachable — off or out of coverage",
    "30004": "the number blocks messages",
    "30005": "the number doesn't exist",
    "30006": "the number is a landline, or can't receive SMS",
    "30007": "the operator filtered it as spam — or, in India, it didn't match a DLT-registered template",
    "30008": "the operator gave no reason",
    "30034": "the sender isn't registered for A2P 10DLC in the US",
  };
  return words[code] ? `${words[code]} (Twilio error ${code})` : `Twilio error ${code}`;
}

// ─── Calls ──────────────────────────────────────────────────────────────────────────────────────────────────────

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);

const UNAUTHORISED = "Twilio doesn't accept this Account SID and Auth Token. Copy both again from the Twilio Console, under Account Info.";

async function call(
  account: TwilioCredentials,
  url: string,
  init: { method: "GET" | "POST"; form?: URLSearchParams },
  fetcher: Fetcher,
): Promise<TwilioAnswer<Record<string, unknown>> & { status?: number; code?: string | null }> {
  let res: Response;
  try {
    res = await fetcher(url, {
      method: init.method,
      headers: {
        authorization: `Basic ${Buffer.from(`${account.accountSid}:${account.authToken}`).toString("base64")}`,
        accept: "application/json",
        ...(init.form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      },
      ...(init.form ? { body: init.form.toString() } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    return { ok: false, error: "Twilio couldn't be reached. Try again in a minute." };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const b = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const code = text(b.code);
  if (res.status === 401 || code === "20003") return { ok: false, unauthorised: true, error: UNAUTHORISED, status: res.status, code };
  if (!res.ok) {
    const said = text(b.message);
    return { ok: false, error: `Twilio refused it${said ? `: ${said}` : ` (${res.status}).`}${code && said ? ` (error ${code})` : ""}`, status: res.status, code };
  }
  return { ok: true, data: b, status: res.status };
}

export type TwilioAccountInfo = { name: string | null; trial: boolean };

/** The account, as Twilio has it — how a SID and token are checked. A suspended or closed one is refused. */
export async function checkAccount(account: TwilioCredentials, fetcher: Fetcher = fetch): Promise<TwilioAnswer<TwilioAccountInfo>> {
  const out = await call(account, `${API}/Accounts/${encodeURIComponent(account.accountSid)}.json`, { method: "GET" }, fetcher);
  if (!out.ok) return out.status === 404 ? { ok: false, unauthorised: true, error: UNAUTHORISED } : out;
  const status = text(out.data.status) ?? "active";
  if (status !== "active") return { ok: false, error: `This Twilio account is ${status}, so it can't send. Reopen it on Twilio first.` };
  return { ok: true, data: { name: text(out.data.friendly_name), trial: /trial/i.test(text(out.data.type) ?? "") } };
}

/** The sender, checked on the account: a number it has that can send SMS, or a Messaging Service it has. Its name, if any. */
export async function checkSender(account: TwilioCredentials, sender: TwilioSender, fetcher: Fetcher = fetch): Promise<TwilioAnswer<{ name: string | null }>> {
  if (sender.kind === "service") {
    const out = await call(account, `${MESSAGING}/Services/${encodeURIComponent(sender.sid)}`, { method: "GET" }, fetcher);
    if (!out.ok) return out.status === 404 ? { ok: false, error: `This Twilio account has no Messaging Service ${sender.sid}.` } : out;
    return { ok: true, data: { name: text(out.data.friendly_name) } };
  }
  const query = new URLSearchParams({ PhoneNumber: sender.number });
  const out = await call(account, `${API}/Accounts/${encodeURIComponent(account.accountSid)}/IncomingPhoneNumbers.json?${query}`, { method: "GET" }, fetcher);
  if (!out.ok) return out;
  const rows = Array.isArray(out.data.incoming_phone_numbers) ? (out.data.incoming_phone_numbers as Record<string, unknown>[]) : [];
  const row = rows.find((r) => text(r.phone_number) === sender.number);
  if (!row) return { ok: false, error: `${sender.number} isn't one of this Twilio account's numbers. Use a number listed under Phone Numbers › Active numbers, or a Messaging Service SID.` };
  const capabilities = row.capabilities && typeof row.capabilities === "object" ? (row.capabilities as Record<string, unknown>) : {};
  if (capabilities.sms === false || capabilities.SMS === false) return { ok: false, error: `${sender.number} can't send SMS on Twilio. Choose a number that can, or a Messaging Service.` };
  return { ok: true, data: { name: text(row.friendly_name) } };
}

/** One SMS. Twilio's id for it and where it is, when Twilio took it. */
export async function sendMessage(
  account: TwilioCredentials,
  input: { to: string; body: string; sender: TwilioSender; statusCallback: string | null },
  fetcher: Fetcher = fetch,
): Promise<TwilioAnswer<{ sid: string; status: string }>> {
  const form = new URLSearchParams({ To: input.to, Body: input.body });
  if (input.sender.kind === "service") form.set("MessagingServiceSid", input.sender.sid);
  else form.set("From", input.sender.number);
  if (input.statusCallback) form.set("StatusCallback", input.statusCallback);
  const out = await call(account, `${API}/Accounts/${encodeURIComponent(account.accountSid)}/Messages.json`, { method: "POST", form }, fetcher);
  if (!out.ok) return { ok: false, error: out.error, unauthorised: out.unauthorised };
  const sid = text(out.data.sid);
  if (!sid || !isMessageSid(sid)) return { ok: false, error: "Twilio answered without the message's id, so it can't be followed." };
  return { ok: true, data: { sid, status: text(out.data.status) ?? "queued" } };
}
