import type { LeadPayload } from "@/lib/lead-capture/intake";

/**
 * IndiaMART's Lead Manager, as its CRM APIs speak (owner, 4 Dec 2026 — help.indiamart.com, "Integration of IndiaMART's
 * Lead Manager Pull API with Third Party CRMs" and its Push API page). Plain and client-safe: no database, no network
 * of its own — server.ts fetches and keeps.
 *
 * What the Pull API allows, and what this is built to:
 *   · one call every five minutes — more than five in a minute blocks the key for fifteen;
 *   · a window of at most seven days, within the last 365;
 *   · times in IST, written DD-MM-YYYYHH:MM:SS;
 *   · a key unused for seven days expires (401), as does the old one when a new key is made.
 *
 * Every enquiry carries UNIQUE_QUERY_ID — the one thing that tells a repeat from a new one — and IndiaMART warns the
 * same buyer can come more than once, so that id, not the buyer, is what's kept once.
 */

export const PULL_URL = "https://mapi.indiamart.com/wservce/crm/crmListing/v2/";
/** IndiaMART refuses a second call within five minutes; asked every ten, as its own page advises. */
export const PULL_EVERY_MS = 10 * 60_000;
export const MIN_GAP_MS = 5 * 60_000;
export const MAX_WINDOW_MS = 7 * 86_400_000;
export const MAX_HISTORY_MS = 365 * 86_400_000;
/** Each read starts this far before the last one ended, for an enquiry IndiaMART lists a little late. Repeats are dropped. */
export const OVERLAP_MS = 15 * 60_000;

const IST_OFFSET_MS = 330 * 60_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** A moment as IndiaMART's start_time and end_time want it: IST, "DD-MM-YYYYHH:MM:SS". */
export function istStamp(at: Date): string {
  const t = new Date(at.getTime() + IST_OFFSET_MS);
  return `${pad(t.getUTCDate())}-${pad(t.getUTCMonth() + 1)}-${t.getUTCFullYear()}${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}`;
}

/** QUERY_TIME, "2024-04-10 11:17:14" — IndiaMART's own clock, IST. Null when it isn't that shape. */
export function readQueryTime(value: unknown): Date | null {
  const m = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(value.trim()) : null;
  if (!m) return null;
  const at = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}+05:30`);
  return Number.isNaN(at.getTime()) ? null : at;
}

export function pullUrl(key: string, from: Date, to: Date): string {
  const u = new URL(PULL_URL);
  u.searchParams.set("glusr_crm_key", key);
  u.searchParams.set("start_time", istStamp(from));
  u.searchParams.set("end_time", istStamp(to));
  return u.toString();
}

/** The window the next read asks for: from a little before the last one ended, at most seven days, never past now. */
export function nextWindow(pulledThrough: Date | null, now: Date): { from: Date; to: Date } {
  const earliest = now.getTime() - MAX_HISTORY_MS + 60_000;
  const start = pulledThrough ? pulledThrough.getTime() - OVERLAP_MS : now.getTime() - 86_400_000;
  const from = Math.max(start, earliest);
  return { from: new Date(from), to: new Date(Math.min(from + MAX_WINDOW_MS, now.getTime())) };
}

/** One enquiry, as IndiaMART sends it — every field optional, since a field it leaves out is simply absent. */
export type IndiamartLead = {
  UNIQUE_QUERY_ID?: string | number;
  QUERY_TYPE?: string;
  QUERY_TIME?: string;
  SENDER_NAME?: string;
  SENDER_MOBILE?: string;
  SENDER_EMAIL?: string;
  SUBJECT?: string;
  SENDER_COMPANY?: string;
  SENDER_ADDRESS?: string;
  SENDER_CITY?: string;
  SENDER_STATE?: string;
  SENDER_PINCODE?: string;
  SENDER_COUNTRY_ISO?: string;
  SENDER_MOBILE_ALT?: string;
  SENDER_PHONE?: string;
  SENDER_PHONE_ALT?: string;
  SENDER_EMAIL_ALT?: string;
  QUERY_PRODUCT_NAME?: string;
  QUERY_MESSAGE?: string;
  QUERY_MCAT_NAME?: string;
  CALL_DURATION?: string | number;
  RECEIVER_MOBILE?: string;
};

export type PullAnswer =
  | { kind: "leads"; leads: IndiamartLead[] }
  | { kind: "none" }
  /** 429: asked too soon — wait; nothing is wrong. */
  | { kind: "wait"; message: string }
  /** 401: the key is wrong, expired after seven days unused, or replaced by a newer one. */
  | { kind: "bad-key"; message: string }
  | { kind: "error"; message: string };

/** What a Pull API answer says — its CODE, whatever the HTTP status, since IndiaMART puts the meaning there. */
export function readPullAnswer(status: number, body: unknown): PullAnswer {
  const b = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const code = Number(b.CODE ?? status);
  const message = typeof b.MESSAGE === "string" && b.MESSAGE.trim() ? b.MESSAGE.trim() : `IndiaMART answered ${code}.`;
  const rows = Array.isArray(b.RESPONSE) ? (b.RESPONSE.filter((r) => r && typeof r === "object") as IndiamartLead[]) : [];
  if (code === 200) return rows.length ? { kind: "leads", leads: rows } : { kind: "none" };
  if (code === 204) return { kind: "none" };
  if (code === 429) return { kind: "wait", message };
  if (code === 401) return { kind: "bad-key", message };
  return { kind: "error", message };
}

/** A Push API body: { CODE, STATUS, RESPONSE: { …one enquiry… } }. Null when it carries none. */
export function readPushBody(body: unknown): IndiamartLead | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const response = (body as Record<string, unknown>).RESPONSE;
  const lead = Array.isArray(response) ? response[0] : response;
  return lead && typeof lead === "object" && !Array.isArray(lead) && queryIdOf(lead as IndiamartLead) ? (lead as IndiamartLead) : null;
}

export function queryIdOf(lead: IndiamartLead): string | null {
  const id = String(lead.UNIQUE_QUERY_ID ?? "").trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
}

export const QUERY_TYPES: Record<string, string> = {
  W: "Direct enquiry",
  B: "Buy-lead",
  P: "Call (PNS)",
  BIZ: "Catalogue view",
  WA: "WhatsApp enquiry",
};

export const queryTypeLabel = (type: string | undefined) => QUERY_TYPES[(type ?? "").trim().toUpperCase()] ?? "Enquiry";

const str = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "");

/** "+91-9876543210" → "+919876543210": the separators IndiaMART adds dropped, the rest kept. */
export function phoneOf(value: unknown): string {
  const raw = str(value, 40).replace(/[\s().-]/g, "");
  return /^\+?\d{6,15}$/.test(raw) ? raw : "";
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const emailOf = (value: unknown) => {
  const e = str(value, 200).toLowerCase();
  return EMAIL.test(e) ? e : "";
};

/** IndiaMART's "IN" as the country a lead's address carries; others by their code, as sent. */
const countryOf = (iso: unknown) => {
  const c = str(iso, 2).toUpperCase();
  return c === "IN" ? "India" : c;
};

/** The default name IndiaMART gives a buyer it has none for. */
const NO_NAME = "IndiaMART Buyer";

/**
 * One enquiry as the lead capture's payload (src/lib/lead-capture/intake.ts) — the same intake a website's enquiry goes
 * through, so it's matched to a company, assigned and scored the same way. What has no field of its own goes in the
 * message: the kind of enquiry, its category, a second number or email, a call's length.
 */
export function leadPayloadOf(lead: IndiamartLead): LeadPayload {
  const name = str(lead.SENDER_NAME, 120) || NO_NAME;
  const phone = phoneOf(lead.SENDER_MOBILE) || phoneOf(lead.SENDER_PHONE) || phoneOf(lead.SENDER_MOBILE_ALT) || phoneOf(lead.SENDER_PHONE_ALT);
  const email = emailOf(lead.SENDER_EMAIL) || emailOf(lead.SENDER_EMAIL_ALT);
  const product = str(lead.QUERY_PRODUCT_NAME, 200) || str(lead.QUERY_MCAT_NAME, 200);
  const pincode = str(lead.SENDER_PINCODE, 12);
  const country = countryOf(lead.SENDER_COUNTRY_ISO);
  const extras = [
    `${queryTypeLabel(lead.QUERY_TYPE)} on IndiaMART${queryIdOf(lead) ? ` (${queryIdOf(lead)})` : ""}.`,
    str(lead.SUBJECT, 300) && str(lead.SUBJECT, 300) !== product ? `Subject: ${str(lead.SUBJECT, 300)}` : "",
    str(lead.QUERY_MCAT_NAME, 200) && str(lead.QUERY_MCAT_NAME, 200) !== product ? `Category: ${str(lead.QUERY_MCAT_NAME, 200)}` : "",
    str(lead.SENDER_ADDRESS, 300) ? `Address: ${str(lead.SENDER_ADDRESS, 300)}` : "",
    [phoneOf(lead.SENDER_MOBILE_ALT), phoneOf(lead.SENDER_PHONE), phoneOf(lead.SENDER_PHONE_ALT)].filter((p) => p && p !== phone).length
      ? `Other numbers: ${[...new Set([phoneOf(lead.SENDER_MOBILE_ALT), phoneOf(lead.SENDER_PHONE), phoneOf(lead.SENDER_PHONE_ALT)].filter((p) => p && p !== phone))].join(", ")}`
      : "",
    emailOf(lead.SENDER_EMAIL_ALT) && emailOf(lead.SENDER_EMAIL_ALT) !== email ? `Other email: ${emailOf(lead.SENDER_EMAIL_ALT)}` : "",
    str(lead.CALL_DURATION, 10) && str(lead.CALL_DURATION, 10) !== "0" ? `Call length: ${str(lead.CALL_DURATION, 10)} seconds` : "",
    phoneOf(lead.RECEIVER_MOBILE) ? `Received on: ${phoneOf(lead.RECEIVER_MOBILE)}` : "",
  ].filter(Boolean);
  // QUERY_MESSAGE can carry \r, \t and backspaces (IndiaMART's own warning): kept as plain lines.
  const said = str(lead.QUERY_MESSAGE, 4000).replace(/\r\n?/g, "\n").replace(/[\t\b]/g, " ").trim();
  return {
    name,
    email,
    phone: phone.slice(0, 20),
    company: str(lead.SENDER_COMPANY, 160),
    city: str(lead.SENDER_CITY, 80),
    state: str(lead.SENDER_STATE, 80),
    // A postal code that isn't the country's shape would refuse the whole enquiry: left out — the address line has it.
    pincode: (!country || country === "India" ? /^\d{6}$/ : /^[A-Za-z0-9][A-Za-z0-9 -]{1,11}$/).test(pincode) ? pincode : "",
    country,
    product_interest: product,
    message: [said, extras.join("\n")].filter(Boolean).join("\n\n").slice(0, 5000),
    source: "INDIAMART",
  } as LeadPayload;
}
