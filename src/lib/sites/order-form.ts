/**
 * A published website's orders and appointment requests (roadmap Phase 1, 6 Dec 2026): what the checkout, the pickup
 * order and the booking journey send, and how it is read — the same in the visitor's browser and on the server
 * (src/lib/sites/site-orders.ts, src/app/site-public/[slug]/order.json and booking.json).
 *
 * Like the enquiry form (./enquiry-form.ts) each posts to one address on the site's own host, with a dot no page
 * address can have, so neither ever hides a page (src/proxy.ts). The browser sends what was chosen — product ids,
 * options, quantities, a day and a time — and never a price: the server works every amount out again from the site's
 * business data, and checks the day and time against the hours and notice the visitor was shown.
 *
 * Plain functions, client-safe.
 */

import { emailOk, phoneOk } from "@/lib/sites/enquiry-form";

export const ORDER_PATH = "/order.json";
export const BOOKING_PATH = "/booking.json";

/** The most an order's body may be: thirty lines with their options fit several times over. */
export const ORDER_MAX_BODY = 24_000;
export const BOOKING_MAX_BODY = 6_000;

/** Sent sooner than this after the page was shown: a script, not a person. */
export const ORDER_MIN_FILL_MS = 4_000;

/** Orders or bookings one sender may place with one workspace's websites in an hour, and one site may take in a day. */
export const ORDER_SENDER_PER_HOUR = 6;
export const ORDER_SITE_PER_DAY = 500;

/** Lines in one order, and how many of one line — the bag's own limits (src/components/sites/studio/demo/store.tsx). */
export const ORDER_MAX_LINES = 30;
export const ORDER_MAX_QTY = 20;

export const ORDER_LIMITS = { name: 120, phone: 20, email: 200, line1: 200, city: 80, pin: 6, note: 240, choice: 120 } as const;

/** How the visitor pays: online through the business's own gateway, or when it arrives or is collected. */
export type OrderPay = "online" | "cod" | "counter";

export type OrderLineIn = { product: string; qty: number; choices: Record<string, string | boolean> };

export type OrderBody = {
  /** A shop's delivery or a bakery's order to collect. */
  kind: "delivery" | "pickup";
  /** The page's address ("" for home) and the checkout or pickup section's id on it. */
  page: string;
  section: string;
  lines: OrderLineIn[];
  name: string;
  phone: string;
  email: string;
  note: string;
  /** Delivery only. */
  address: { line1: string; city: string; pin: string };
  method: string;
  /** Pickup only: "YYYY-MM-DD" and "HH:MM", on India's clock. */
  date: string;
  time: string;
  pay: OrderPay;
  /** The visitor ticked "send me updates about this order" (email, and WhatsApp where the business has it). */
  updates: boolean;
  /** Made once per checkout in the browser: the same key sent twice is the same order, not a second one. */
  key: string;
  /** The total the visitor was shown, in paise: a different one worked out here places nothing. */
  seen: number;
  trap: string;
  shownMs: number;
};

export type BookingBody = {
  page: string;
  section: string;
  service: string;
  /** A person's id, or "" for whoever is free. */
  person: string;
  date: string;
  time: string;
  name: string;
  phone: string;
  email: string;
  /** Their first visit. */
  first: boolean;
  note: string;
  updates: boolean;
  key: string;
  trap: string;
  shownMs: number;
};

export type FieldErrors = Record<string, string>;

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(CONTROL, "").trim().slice(0, max) : "");
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PAGE = /^[a-z0-9/-]{0,200}$/;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const KEY = /^[A-Za-z0-9_-]{16,64}$/;
const SECTION_ID = /^[A-Za-z0-9_-]{1,64}$/;

function object(raw: string): Record<string, unknown> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
}

const id = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : "");
const page = (v: unknown) => {
  const p = text(v, 200).replace(/^\/+|\/+$/g, "");
  return PAGE.test(p) ? p : "";
};
const shown = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
const key = (v: unknown) => (typeof v === "string" && KEY.test(v) ? v : "");
const section = (v: unknown) => (typeof v === "string" && SECTION_ID.test(v) ? v : "");

function lines(v: unknown): OrderLineIn[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, ORDER_MAX_LINES + 1).flatMap((raw) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [];
    const o = raw as Record<string, unknown>;
    const product = id(o.product);
    const qty = typeof o.qty === "number" && Number.isInteger(o.qty) ? o.qty : 0;
    if (!product || qty < 1) return [];
    const choices: Record<string, string | boolean> = {};
    if (typeof o.choices === "object" && o.choices !== null && !Array.isArray(o.choices)) {
      for (const [k, c] of Object.entries(o.choices as Record<string, unknown>).slice(0, 12)) {
        if (!ID.test(k)) continue;
        if (typeof c === "boolean") choices[k] = c;
        else if (typeof c === "string") choices[k] = text(c, ORDER_LIMITS.choice);
      }
    }
    return [{ product, qty: Math.min(qty, ORDER_MAX_QTY + 1), choices }];
  });
}

/** The body a checkout or a pickup order sent, read and trimmed. Null when it isn't one. */
export function readOrderBody(raw: string): OrderBody | null {
  const o = object(raw);
  if (!o) return null;
  const a = typeof o.address === "object" && o.address !== null ? (o.address as Record<string, unknown>) : {};
  const pay = o.pay === "online" || o.pay === "cod" || o.pay === "counter" ? o.pay : "counter";
  const date = text(o.date, 10);
  const time = text(o.time, 5);
  return {
    kind: o.kind === "delivery" ? "delivery" : "pickup",
    page: page(o.page),
    section: section(o.section),
    lines: lines(o.lines),
    name: text(o.name, ORDER_LIMITS.name),
    phone: text(o.phone, ORDER_LIMITS.phone),
    email: text(o.email, ORDER_LIMITS.email).toLowerCase(),
    note: text(o.note, ORDER_LIMITS.note),
    address: { line1: text(a.line1, ORDER_LIMITS.line1), city: text(a.city, ORDER_LIMITS.city), pin: text(a.pin, 10) },
    method: id(o.method),
    date: DATE.test(date) ? date : "",
    time: TIME.test(time) ? time : "",
    pay,
    updates: o.updates === true,
    key: key(o.key),
    seen: typeof o.seen === "number" && Number.isInteger(o.seen) && o.seen >= 0 ? o.seen : -1,
    trap: text(o.website, 200),
    shownMs: shown(o.shownMs),
  };
}

/** The body a booking sent, read and trimmed. Null when it isn't one. */
export function readBookingBody(raw: string): BookingBody | null {
  const o = object(raw);
  if (!o) return null;
  const date = text(o.date, 10);
  const time = text(o.time, 5);
  return {
    page: page(o.page),
    section: section(o.section),
    service: id(o.service),
    person: id(o.person),
    date: DATE.test(date) ? date : "",
    time: TIME.test(time) ? time : "",
    name: text(o.name, ORDER_LIMITS.name),
    phone: text(o.phone, ORDER_LIMITS.phone),
    email: text(o.email, ORDER_LIMITS.email).toLowerCase(),
    first: o.first === true,
    note: text(o.note, ORDER_LIMITS.note),
    updates: o.updates === true,
    key: key(o.key),
    trap: text(o.website, 200),
    shownMs: shown(o.shownMs),
  };
}

/** A ten-digit Indian mobile number, with or without +91 and spaces. */
export const mobileOk = (v: string) => /^(\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$/.test(v.trim()) && phoneOk(v);

/** What's wrong with the contact and address of an order, in words for the visitor; empty when nothing is. */
export function orderErrors(b: Pick<OrderBody, "kind" | "name" | "phone" | "email" | "address">): FieldErrors {
  const e: FieldErrors = {};
  if (!b.name.trim()) e.name = b.kind === "delivery" ? "Enter the name to deliver to." : "Enter the name for the order.";
  if (!mobileOk(b.phone)) e.phone = "Enter a 10-digit mobile number.";
  if (b.kind === "delivery") {
    if (!emailOk(b.email)) e.email = "Enter an email address, like name@example.com.";
    if (!b.address.line1.trim()) e.line1 = "Enter the street address.";
    if (!b.address.city.trim()) e.city = "Enter the town or city.";
    if (!/^\d{6}$/.test(b.address.pin.trim())) e.pin = "Enter the 6-digit PIN code.";
  } else if (b.email && !emailOk(b.email)) e.email = "Enter an email address, like name@example.com, or leave it empty.";
  return e;
}

/** What's wrong with a booking's details, in words for the visitor; empty when nothing is. */
export function bookingErrors(b: Pick<BookingBody, "name" | "phone" | "email">): FieldErrors {
  const e: FieldErrors = {};
  if (!b.name.trim()) e.name = "Enter the patient's name.";
  if (!mobileOk(b.phone)) e.phone = "Enter a 10-digit mobile number.";
  if (b.email.trim() && !emailOk(b.email)) e.email = "Enter an email address, like name@example.com, or leave it empty.";
  return e;
}

/** What a site's host answers an order or a booking. */
export type PlaceResult =
  | { ok: true; reference: string; /** Where to go to pay, for an online payment. */ payUrl?: string }
  | {
      ok: false;
      message: string;
      errors?: FieldErrors;
      /** The server's prices or times differ from the page's. */
      stale?: boolean;
      /** Each line's price now, in the order sent, when only the prices changed. */
      units?: number[];
    };

/** A key for one checkout, made in the browser. */
export function newPlaceKey(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
