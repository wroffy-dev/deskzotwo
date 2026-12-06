/**
 * A website's enquiry form (owner, 6 Dec 2026 — Website › Enquiries): what it sends and how it is checked, the same in
 * the visitor's browser and on the server (src/lib/sites/enquiries.ts, src/app/site-public/[slug]/enquiry.json).
 *
 * The form posts to one address on the site's own host, `/enquiry.json` — a dot no page address can have, so it never
 * hides a page. Nothing else on a site's host takes a POST (src/proxy.ts).
 *
 * Plain functions, client-safe.
 */

/** Where a published site's enquiry form posts, on the site's own host. */
export const ENQUIRY_PATH = "/enquiry.json";

/** The most a form's body may be. Four short fields and the form's names fit many times over. */
export const ENQUIRY_MAX_BODY = 8_000;

/** Sent sooner than this after the form was shown: a script, not a person. */
export const ENQUIRY_MIN_FILL_MS = 2_500;

/** Enquiries one sender may send to one workspace's websites in an hour, and one website may take in a day. */
export const ENQUIRY_SENDER_PER_HOUR = 5;
export const ENQUIRY_SITE_PER_DAY = 300;

export const ENQUIRY_LIMITS = { name: 120, phone: 20, email: 200, message: 2_000 } as const;

export type EnquiryFields = { name: string; phone: string; email: string; message: string };

export type EnquiryBody = EnquiryFields & {
  /** The form section's id on the page, and the page's address ("" for home). */
  section: string;
  page: string;
  /** The field people never see: anything in it is a script's. */
  trap: string;
  /** How long the form was on screen before it was sent, in milliseconds. */
  shownMs: number;
};

export type EnquiryErrors = Partial<Record<keyof EnquiryFields, string>>;

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(CONTROL, "").trim().slice(0, max) : "");

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A phone number: 7 to 15 digits, with spaces, dashes, brackets or a leading + between them. */
export function phoneOk(v: string): boolean {
  const t = v.trim();
  if (!/^\+?[\d\s\-()]+$/.test(t)) return false;
  const digits = t.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}
export const emailOk = (v: string) => EMAIL.test(v.trim()) && v.trim().length <= ENQUIRY_LIMITS.email;

/** What's wrong with the fields, in words for the visitor; empty when nothing is. */
export function enquiryErrors(f: EnquiryFields, opts: { askMessage: boolean }): EnquiryErrors {
  const errors: EnquiryErrors = {};
  if (!f.name.trim()) errors.name = "Enter your name.";
  const phone = f.phone.trim();
  const email = f.email.trim();
  if (phone && !phoneOk(phone)) errors.phone = "Enter a phone number we can call, such as 98765 43210.";
  if (email && !emailOk(email)) errors.email = "Enter an email address, such as name@example.com.";
  if (!phone && !email) errors.phone = "Enter a phone number or an email address, so we can reply.";
  if (opts.askMessage && f.message.trim().length > ENQUIRY_LIMITS.message) errors.message = `Keep it under ${ENQUIRY_LIMITS.message} characters.`;
  return errors;
}

/** A section id or a page address as a form sends them: anything else is read as nothing. */
const SECTION_ID = /^[A-Za-z0-9_-]{1,64}$/;
const PAGE = /^[a-z0-9/-]{0,200}$/;

/** The body a form sent, read and trimmed. Null when it isn't one: not JSON, or not an object. */
export function readEnquiryBody(raw: string): EnquiryBody | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const o = parsed as Record<string, unknown>;
  const section = text(o.section, 64);
  const page = text(o.page, 200).replace(/^\/+|\/+$/g, "");
  const shown = typeof o.shownMs === "number" && Number.isFinite(o.shownMs) ? Math.max(0, Math.floor(o.shownMs)) : 0;
  return {
    section: SECTION_ID.test(section) ? section : "",
    page: PAGE.test(page) ? page : "",
    name: text(o.name, ENQUIRY_LIMITS.name),
    phone: text(o.phone, ENQUIRY_LIMITS.phone),
    email: text(o.email, ENQUIRY_LIMITS.email).toLowerCase(),
    message: text(o.message, ENQUIRY_LIMITS.message + 1),
    trap: text(o.website, 200),
    shownMs: shown,
  };
}

/** What the visitor is told when it's done, unless the form says otherwise. */
export const ENQUIRY_THANKS = "Thank you. We've got your message and will be in touch soon.";
