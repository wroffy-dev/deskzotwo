import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { digestSecret } from "@/lib/crypto";
import { recordAudit } from "@/lib/audit";
import { automationUserId } from "@/lib/automation-user";
import { notifyUser } from "@/lib/notify";
import { istDay } from "@/lib/sites/enquiries";
import { clockText, deliveryFor, istInstant, priceWith, productById, rupees, slotOffered, type Product, type SiteData } from "@/lib/sites/studio/data";
import {
  bookingErrors,
  orderErrors,
  ORDER_MAX_LINES,
  ORDER_MAX_QTY,
  ORDER_SENDER_PER_HOUR,
  ORDER_SITE_PER_DAY,
  type BookingBody,
  type FieldErrors,
  type OrderBody,
  type OrderLineIn,
} from "@/lib/sites/order-form";
import type { SiteTakes } from "@/lib/sites/offline";

/**
 * A published website's orders and appointment requests (roadmap Phase 1, 6 Dec 2026): what its checkout, pickup order
 * and booking journey send (src/app/site-public/[slug]/order.json and booking.json), made real in the workspace.
 *
 *   · **Priced here, never by the browser.** The browser sends product ids, options and quantities; every amount is
 *     worked out again from the site's business data, with products linked to CRM items at the item's price
 *     (./item-prices.ts). Where it comes to a different total than the visitor was shown, nothing is placed: they are
 *     told the new prices and place it again.
 *   · **Times checked here.** A pickup or appointment time must be one the page offers — inside the opening hours, on
 *     the slot grid, with the notice the business and the longest-notice item need, within the days ahead — on India's
 *     clock (./studio/data.ts `slotOffered`).
 *   · **The customer is a CRM walk-in** (src/lib/walk-ins/server.ts), found or made by phone as the counter does: a
 *     Company with one contact, marked Website. Their "send me updates" is the WhatsApp consent recorded on it; not
 *     ticking it never withdraws a consent they gave before.
 *   · **Paying online** is a CRM deposit (src/lib/deposits/server.ts) with a link in the workspace's own gateway — only
 *     while that gateway is in test mode, until the owner allows live payments (`SITES_LIVE_PAYMENTS=on`). When paid,
 *     the money is on the customer's account like any deposit, and the order says paid (`onSiteOrderDepositPaid`).
 *     Pay on delivery or at the counter takes nothing.
 *   · **Not a CRM Orders order.** The CRM's Orders are one item each, approved by accounts and fulfilled through a
 *     vendor, for a business's resale; a bag of cakes is none of those. A website order is its own record, listed in
 *     Website › Orders, on its customer's CRM record through the walk-in and the deposit.
 *   · **An appointment request** waits for the business to confirm or decline it in Website › Bookings.
 *   · **Once, and within limits.** The checkout's key makes a retry the same order; a sender may place
 *     `ORDER_SENDER_PER_HOUR` an hour, and a site take `ORDER_SITE_PER_DAY` a day, of each.
 *   · **Told.** Everybody who manages the website (`site.publish`) is notified of each one. The customer is messaged
 *     only on WhatsApp, only with their consent, and only through templates an admin switched on: when a pickup order
 *     is ready and when an appointment is confirmed.
 *
 * Runs as the workspace (the routes call it inside `runAsTenant`).
 */

export const orderRef = (seq: number) => `W-${seq}`;
export const bookingRef = (seq: number) => `A-${seq}`;

const HOUR = 3_600_000;
const DAY = 86_400_000;

export type PlaceAnswer =
  | { ok: true; reference: string; payUrl?: string }
  | { ok: false; status: 400 | 409 | 429 | 500; message: string; errors?: FieldErrors; stale?: boolean; units?: number[] };

const isUniqueClash = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

// ── Pricing ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export type PricedLine = { productId: string; itemId: string | null; name: string; summary: string; choices: Record<string, string | boolean>; qty: number; unit: number; total: number; noticeHours: number };

export type Priced = { ok: true; lines: PricedLine[]; subtotal: number; noticeHours: number } | { ok: false; message: string };

/** One line's options as the product has them: what was chosen, in words, and what isn't right. */
function chosen(product: Product, sent: Record<string, string | boolean>): { choices: Record<string, string | boolean>; words: string[] } | string {
  const choices: Record<string, string | boolean> = {};
  const words: string[] = [];
  for (const opt of product.options) {
    const c = sent[opt.id];
    if (opt.kind === "choice") {
      const v = typeof c === "string" ? opt.values.find((x) => x.id === c) : undefined;
      if (!v) return `Choose ${opt.name.toLowerCase()} for ${product.name}.`;
      if (!v.available) return `${product.name} in ${v.label} is sold out just now.`;
      choices[opt.id] = v.id;
      words.push(v.label);
    } else if (opt.kind === "toggle") {
      if (c === true) {
        choices[opt.id] = true;
        words.push(opt.label);
      }
    } else if (typeof c === "string" && c.trim()) {
      if (c.trim().length > opt.maxLength) return `${opt.name} for ${product.name} is at most ${opt.maxLength} characters.`;
      choices[opt.id] = c.trim();
      words.push(`“${c.trim()}”`);
    }
  }
  return { choices, words };
}

/** A bag priced from the site's business data. */
export function priceOrder(data: SiteData, lines: OrderLineIn[]): Priced {
  if (!lines.length) return { ok: false, message: "Your bag is empty." };
  if (lines.length > ORDER_MAX_LINES) return { ok: false, message: `An order can have at most ${ORDER_MAX_LINES} different things.` };
  const out: PricedLine[] = [];
  for (const l of lines) {
    const product = productById(data, l.product);
    if (!product) return { ok: false, message: "Something in your bag is no longer sold here. Remove it to go on." };
    if (!product.available) return { ok: false, message: `${product.name} is sold out just now. Remove it from your bag to go on.` };
    if (l.qty > ORDER_MAX_QTY) return { ok: false, message: `At most ${ORDER_MAX_QTY} of one thing in an order.` };
    const got = chosen(product, l.choices);
    if (typeof got === "string") return { ok: false, message: got };
    const unit = priceWith(product, got.choices);
    out.push({ productId: product.id, itemId: product.itemId ?? null, name: product.name, summary: got.words.join(" · "), choices: got.choices, qty: l.qty, unit, total: unit * l.qty, noticeHours: product.noticeHours });
  }
  return { ok: true, lines: out, subtotal: out.reduce((n, l) => n + l.total, 0), noticeHours: out.reduce((n, l) => Math.max(n, l.noticeHours), 0) };
}

/** "13:30" as minutes past midnight. */
const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

// ── Online payment ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Whether a website may take payment online now: the workspace's default gateway is connected and in test mode — or
 * in live mode where the owner has allowed live website payments on this server (`SITES_LIVE_PAYMENTS=on`).
 */
export async function onlinePayReady(): Promise<{ ok: true } | { ok: false; why: string }> {
  const { gatewayFor } = await import("@/lib/collect/gateways");
  const chosen = await gatewayFor("INR").catch(() => null);
  if (!chosen?.ok) return { ok: false, why: "No payment gateway is connected. An admin connects one under Settings › Payment collection." };
  if (chosen.gateway.mode !== "TEST" && process.env.SITES_LIVE_PAYMENTS !== "on") return { ok: false, why: "Website payments run on the gateway's test keys only for now. Connect the gateway in test mode to try them." };
  return { ok: true };
}

/** What a published site takes, with online payment only while it can be taken. */
export async function takesNow(takes: SiteTakes): Promise<SiteTakes> {
  if (!takes.onlinePay) return takes;
  return { ...takes, onlinePay: (await onlinePayReady()).ok };
}

// ── The customer ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The CRM walk-in for this phone number, found or made. A new one records the consent they gave on the form (both no,
 * when the box wasn't ticked); a returning one is only given consent when they ticked it now. Null when it can't be made
 * (a workspace not updated yet, a number that isn't one): the order is kept all the same.
 */
async function customerFor(input: { name: string; phone: string; email: string; updates: boolean; evidence: string }): Promise<{ companyId: string; contactId: string } | null> {
  try {
    const { findOrCreateWalkIn, findWalkInByPhone } = await import("@/lib/walk-ins/server");
    const known = await findWalkInByPhone(input.phone);
    const consent = { whatsapp: input.updates, marketing: false, how: "FORM" as const, evidence: input.evidence };
    const found = await findOrCreateWalkIn({
      phone: input.phone,
      name: input.name,
      email: input.email || null,
      via: "WEBSITE",
      ...(known && !input.updates ? {} : { consent }),
      byUserId: null,
    });
    if (!found.ok) {
      console.warn(`[site orders] the customer couldn't be linked — ${found.error}`);
      return null;
    }
    return { companyId: found.walkIn.companyId, contactId: found.walkIn.contactId };
  } catch (err) {
    console.error("[site orders] the customer couldn't be linked", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Everybody who manages the website is told. Never fails what it's about. */
async function tellTeam(title: string, message: string, link: string): Promise<void> {
  try {
    const { can } = await import("@/lib/authz/resolve");
    const people = await db.user.findMany({ where: { active: true, kind: "MEMBER" }, select: { id: true }, take: 1000 });
    for (const p of people) {
      if (await can(p.id, "site.publish")) await notifyUser({ userId: p.id, type: "FORM_RESPONSE", title, message, link });
    }
  } catch (err) {
    console.error("[site orders] the team couldn't be told", err instanceof Error ? err.message : err);
  }
}

const adminLink = (path: string, siteKey: string) => `${path}${siteKey === "site" ? "" : `?site=${encodeURIComponent(siteKey)}`}`;

async function senderOf(kind: "order" | "booking", ip: string | null, now: Date): Promise<string> {
  return (await digestSecret(`site-${kind}|${ip ?? "unknown"}|${istDay(now)}`)).slice(0, 44);
}

const TOO_MANY = "Too many have been sent from here just now. Please try again in a little while, or call us.";

// ── Orders ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export type PlaceOrderInput = {
  site: { key: string; name: string };
  data: SiteData;
  takes: SiteTakes;
  body: OrderBody;
  ip: string | null;
  now?: Date;
};

/** The link to pay an order that's still waiting for its payment, made again if it lapsed. Null when there's none. */
async function payUrlFor(order: { depositId: string | null; payStatus: string }): Promise<string | null> {
  if (!order.depositId || order.payStatus !== "awaiting") return null;
  const { depositPayLink } = await import("@/lib/deposits/server");
  const link = await depositPayLink(order.depositId, null).catch(() => null);
  return link?.ok ? link.link.url : null;
}

/** One order from a published website: checked, priced, kept, its customer found or made, its payment asked. */
export async function placeSiteOrder(input: PlaceOrderInput): Promise<PlaceAnswer> {
  const now = input.now ?? new Date();
  const { body, data, site } = input;
  if (!body.key) return { ok: false, status: 400, message: "The order couldn't be read. Reload the page and try again." };
  const placeKey = `${site.key}:${body.key}`;

  const earlier = await db.siteOrder.findUnique({ where: { placeKey }, select: { seq: true, depositId: true, payStatus: true } });
  if (earlier) {
    const payUrl = await payUrlFor(earlier);
    return { ok: true, reference: orderRef(earlier.seq), ...(payUrl ? { payUrl } : {}) };
  }

  const senderHash = await senderOf("order", input.ip, now);
  const [fromSender, toSite] = await Promise.all([
    db.siteOrder.count({ where: { senderHash, createdAt: { gt: new Date(now.getTime() - HOUR) } } }),
    db.siteOrder.count({ where: { siteKey: site.key, createdAt: { gt: new Date(now.getTime() - DAY) } } }),
  ]);
  if (fromSender >= ORDER_SENDER_PER_HOUR || toSite >= ORDER_SITE_PER_DAY) return { ok: false, status: 429, message: TOO_MANY };

  const errors = orderErrors(body);
  if (Object.keys(errors).length) return { ok: false, status: 400, message: "Some details need fixing.", errors };

  const priced = priceOrder(data, body.lines);
  if (!priced.ok) return { ok: false, status: 409, message: priced.message, stale: true };

  let delivery = 0;
  let methodLabel: string | null = null;
  let pickupAt: Date | null = null;
  if (body.kind === "delivery") {
    const methods = data.shipping.methods;
    const method = methods.find((m) => m.id === body.method) ?? (methods.length && !body.method ? methods[0]! : null);
    if (methods.length && !method) return { ok: false, status: 409, message: "That delivery choice isn't offered any more. Choose another.", stale: true };
    delivery = deliveryFor(data, priced.subtotal, method?.id);
    methodLabel = method?.label ?? null;
    if (body.pay !== "online" && body.pay !== "cod") return { ok: false, status: 400, message: "Choose how you'll pay." };
  } else {
    const notice = Math.max(data.pickup.leadHours, priced.noticeHours);
    if (!body.date || !body.time || !slotOffered(data.hours, body.date, body.time, data.pickup, notice, now))
      return { ok: false, status: 409, message: "That pickup time can't be taken any more. Choose another.", stale: true, errors: { time: "Choose a pickup day, then a time." } };
    pickupAt = istInstant(body.date, minutesOf(body.time));
    if (body.pay !== "online" && body.pay !== "counter") return { ok: false, status: 400, message: "Choose how you'll pay." };
  }
  const total = priced.subtotal + delivery;
  if (total !== body.seen) {
    return {
      ok: false,
      status: 409,
      message: `Prices have changed since these went in your bag: the total is now ${rupees(total)}. Check it, then place the order again.`,
      stale: true,
      units: priced.lines.map((l) => l.unit),
    };
  }
  if (body.pay === "online") {
    const ready = input.takes.onlinePay ? await onlinePayReady() : ({ ok: false } as const);
    if (!ready.ok) return { ok: false, status: 409, message: `Paying online isn't available just now. Choose to pay ${body.kind === "delivery" ? "on delivery" : "when you collect it"}.`, stale: true };
    if (total < 100) return { ok: false, status: 409, message: `An order paid online is at least ${rupees(100)}.` };
  }

  // Customer first: the order is kept whether or not they can be.
  const customer = await customerFor({ name: body.name, phone: body.phone, email: body.email, updates: body.updates, evidence: `Website order on ${site.name}` });

  let order: { id: string; seq: number };
  try {
    order = await db.siteOrder.create({
      data: {
        siteKey: site.key,
        placeKey,
        kind: body.kind,
        page: body.page,
        pay: body.pay,
        payStatus: body.pay === "online" ? (customer ? "awaiting" : "none") : "later",
        lines: priced.lines.map((l) => ({ productId: l.productId, itemId: l.itemId, name: l.name, summary: l.summary, choices: l.choices, qty: l.qty, unit: l.unit, total: l.total })),
        subtotal: priced.subtotal,
        delivery,
        total,
        methodLabel,
        name: body.name,
        phone: body.phone,
        email: body.email || null,
        address: body.kind === "delivery" ? body.address : Prisma.DbNull,
        pickupAt,
        note: body.note || null,
        updates: body.updates,
        companyId: customer?.companyId ?? null,
        contactId: customer?.contactId ?? null,
        senderHash,
        createdAt: now,
      },
      select: { id: true, seq: true },
    });
  } catch (err) {
    // The same checkout sent twice at once: the other one is the order.
    if (!isUniqueClash(err)) throw err;
    const same = await db.siteOrder.findUnique({ where: { placeKey }, select: { seq: true } });
    if (!same) throw err;
    return { ok: true, reference: orderRef(same.seq) };
  }
  const reference = orderRef(order.seq);

  let payUrl: string | null = null;
  if (body.pay === "online" && customer) {
    payUrl = await askPayment(order.id, reference, site.name, total, customer, pickupAt);
    if (!payUrl) await db.siteOrder.update({ where: { id: order.id }, data: { payStatus: "none" } });
  }

  const when = pickupAt ? `to collect ${dayWords(body.date)} at ${clockText(body.time)}` : `for delivery to ${body.address.city}`;
  const items = priced.lines.reduce((n, l) => n + l.qty, 0);
  await tellTeam(`Website order ${reference} — ${rupees(total)}`, `${body.name} ordered ${items} ${items === 1 ? "item" : "items"} ${when}. ${PAY_WORDS[body.pay]}.`, adminLink("/site/orders", site.key));
  await recordAudit({
    userId: await automationUserId(),
    action: "CREATE",
    entityType: "SiteOrder",
    entityId: order.id,
    entityLabel: `Website order ${reference} of ${rupees(total)} from ${body.name} on ${site.name}`,
    subject: { companyId: customer?.companyId ?? null },
  }).catch(() => undefined);
  return { ok: true, reference, ...(payUrl ? { payUrl } : {}) };
}

const PAY_WORDS: Record<OrderBody["pay"], string> = { online: "Paying online", cod: "Paying on delivery", counter: "Paying at the counter" };

/** "Thu 12 Dec" from "2026-12-12". */
function dayWords(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** The order's deposit and its link in the workspace's gateway. Null when either can't be made. */
async function askPayment(orderId: string, reference: string, siteName: string, total: number, customer: { companyId: string; contactId: string }, forAt: Date | null): Promise<string | null> {
  try {
    const { createDeposit, depositPayLink } = await import("@/lib/deposits/server");
    const made = await createDeposit({ companyId: customer.companyId, contactId: customer.contactId, amount: total / 100, purpose: `Order ${reference} from ${siteName}`.slice(0, 200), source: { type: "site_order", id: orderId }, forAt, byUserId: null });
    if (!made.ok) {
      console.warn(`[site orders] ${reference}: no deposit — ${made.error}`);
      return null;
    }
    await db.siteOrder.update({ where: { id: orderId }, data: { depositId: made.deposit.id } });
    const link = await depositPayLink(made.deposit.id, null);
    if (!link.ok) {
      console.warn(`[site orders] ${reference}: no pay link — ${link.error}`);
      return null;
    }
    return link.link.url;
  } catch (err) {
    console.error(`[site orders] ${reference}: payment couldn't be asked`, err instanceof Error ? err.message : err);
    return null;
  }
}

/** For the deposits' DEPOSIT_PAID (`site_order`): the order is paid, however it was. Once. */
export async function onSiteOrderDepositPaid(d: { id: string; source: { type: string; id: string } | null; paidAt: string | null }): Promise<void> {
  if (d.source?.type !== "site_order") return;
  await db.siteOrder.updateMany({ where: { id: d.source.id, depositId: d.id, paidAt: null }, data: { payStatus: "paid", paidAt: d.paidAt ? new Date(d.paidAt) : new Date() } });
}

// ── Appointment requests ─────────────────────────────────────────────────────────────────────────────────────────────

export type PlaceBookingInput = { site: { key: string; name: string }; data: SiteData; body: BookingBody; ip: string | null; now?: Date };

/** One appointment request from a published website: checked against the hours and the team, kept to be confirmed. */
export async function placeSiteBooking(input: PlaceBookingInput): Promise<PlaceAnswer> {
  const now = input.now ?? new Date();
  const { body, data, site } = input;
  if (!body.key) return { ok: false, status: 400, message: "The request couldn't be read. Reload the page and try again." };
  const placeKey = `${site.key}:${body.key}`;
  const earlier = await db.siteBooking.findUnique({ where: { placeKey }, select: { seq: true } });
  if (earlier) return { ok: true, reference: bookingRef(earlier.seq) };

  const senderHash = await senderOf("booking", input.ip, now);
  const [fromSender, toSite] = await Promise.all([
    db.siteBooking.count({ where: { senderHash, createdAt: { gt: new Date(now.getTime() - HOUR) } } }),
    db.siteBooking.count({ where: { siteKey: site.key, createdAt: { gt: new Date(now.getTime() - DAY) } } }),
  ]);
  if (fromSender >= ORDER_SENDER_PER_HOUR || toSite >= ORDER_SITE_PER_DAY) return { ok: false, status: 429, message: TOO_MANY };

  const errors = bookingErrors(body);
  if (Object.keys(errors).length) return { ok: false, status: 400, message: "Some details need fixing.", errors };

  const offered = bookingOffered(data, body, now);
  if (!offered.ok) return { ok: false, status: 409, message: offered.message, stale: true };
  const { service, person, startsAt } = offered;
  if (person) {
    const taken = await db.siteBooking.count({ where: { siteKey: site.key, personId: person.id, startsAt, status: "confirmed" } });
    if (taken) return { ok: false, status: 409, message: `${person.name} is already booked at that time. Choose another.`, stale: true };
  }

  const customer = await customerFor({ name: body.name, phone: body.phone, email: body.email, updates: body.updates, evidence: `Appointment request on ${site.name}` });
  let row: { id: string; seq: number };
  try {
    row = await db.siteBooking.create({
      data: {
        siteKey: site.key,
        placeKey,
        page: body.page,
        serviceId: service.id,
        serviceName: service.name,
        personId: person?.id ?? null,
        personName: person?.name ?? null,
        startsAt,
        durationMin: service.durationMin,
        name: body.name,
        phone: body.phone,
        email: body.email || null,
        firstVisit: body.first,
        note: body.note || null,
        updates: body.updates,
        companyId: customer?.companyId ?? null,
        contactId: customer?.contactId ?? null,
        senderHash,
        createdAt: now,
      },
      select: { id: true, seq: true },
    });
  } catch (err) {
    if (!isUniqueClash(err)) throw err;
    const same = await db.siteBooking.findUnique({ where: { placeKey }, select: { seq: true } });
    if (!same) throw err;
    return { ok: true, reference: bookingRef(same.seq) };
  }
  const reference = bookingRef(row.seq);
  await tellTeam(
    `Appointment request ${reference}: ${service.name}`,
    `${body.name} asked for ${dayWords(body.date)} at ${clockText(body.time)}${person ? ` with ${person.name}` : ""}${body.first ? ", their first visit" : ""}. Confirm or decline it.`,
    adminLink("/site/bookings", site.key),
  );
  await recordAudit({
    userId: await automationUserId(),
    action: "CREATE",
    entityType: "SiteBooking",
    entityId: row.id,
    entityLabel: `Appointment request ${reference}: ${service.name} for ${body.name} on ${site.name}`,
    subject: { companyId: customer?.companyId ?? null },
  }).catch(() => undefined);
  return { ok: true, reference };
}

/** Whether a booking's treatment, person, day and time are ones the page offers now. */
export function bookingOffered(
  data: SiteData,
  b: Pick<BookingBody, "service" | "person" | "date" | "time">,
  now: Date,
): { ok: true; service: SiteData["services"][number]; person: SiteData["people"][number] | null; startsAt: Date } | { ok: false; message: string } {
  const service = data.services.find((s) => s.id === b.service);
  if (!service) return { ok: false, message: "That treatment isn't offered any more. Choose another." };
  const doing = data.people.filter((p) => p.services.length === 0 || p.services.includes(service.id));
  const person = b.person ? (doing.find((p) => p.id === b.person) ?? null) : null;
  if (b.person && !person) return { ok: false, message: "That person doesn't do this treatment any more. Choose another, or anyone available." };
  if (!b.date || !b.time) return { ok: false, message: "Choose a day, then a time." };
  const [y, m, d] = b.date.split("-").map(Number) as [number, number, number];
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const team = person ? [person] : doing;
  if (team.length && !team.some((p) => p.days.includes(weekday))) return { ok: false, message: "Nobody for that treatment works that day. Choose another day." };
  if (!slotOffered(data.hours, b.date, b.time, data.booking, data.booking.leadHours, now)) return { ok: false, message: "That time can't be booked any more. Choose another." };
  return { ok: true, service, person, startsAt: istInstant(b.date, minutesOf(b.time)) };
}
