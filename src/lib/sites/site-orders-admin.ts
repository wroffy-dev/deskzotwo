import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { companyPath } from "@/lib/record-links";
import { clockFor } from "@/lib/time/zone";
import { rupees } from "@/lib/sites/studio/data";
import { bookingRef, orderRef } from "@/lib/sites/site-orders";
import { BOOKING_STATUS_WORDS, bookingMoves, isBookingStatus, isOrderStatus, ORDER_STATUS_WORDS, orderMoves, type BookingStatus, type OrderStatus } from "@/lib/sites/order-words";

/**
 * Website › Orders and Bookings (roadmap Phase 1, 6 Dec 2026): a website's orders and appointment requests, newest first,
 * and moving them on — an order confirmed, ready to collect, completed or cancelled; a request confirmed or declined.
 *
 *   · **The customer hears only what they asked to.** A pickup order marked ready, and a request confirmed, declined
 *     or cancelled, is sent on WhatsApp (src/lib/whatsapp-uses) only when the customer ticked "send me updates", only
 *     through a template an admin switched on in Settings › WhatsApp messages, and only to a number with WhatsApp
 *     consent. Each goes once.
 *   · **A cancelled order's payment.** One not paid yet has its deposit called off, closing the link. One paid stays on
 *     the customer's account as their deposit: refunding it is done there, as any deposit's is.
 *
 * Runs as the workspace, for somebody the action has checked (`site.publish`).
 */

export const SITE_ORDERS_PER_PAGE = 50;

export type SiteOrderRow = {
  id: string;
  reference: string;
  kind: string;
  status: string;
  pay: string;
  payStatus: string;
  lines: { name: string; summary: string; qty: number; unit: number; total: number }[];
  subtotal: number;
  delivery: number;
  total: number;
  methodLabel: string | null;
  name: string;
  phone: string;
  email: string | null;
  address: string | null;
  pickupAt: Date | null;
  note: string | null;
  updates: boolean;
  customer: { name: string; href: string } | null;
  createdAt: Date;
};

const linesOf = (raw: unknown): SiteOrderRow["lines"] =>
  Array.isArray(raw)
    ? raw.flatMap((l) => {
        if (!l || typeof l !== "object") return [];
        const o = l as Record<string, unknown>;
        const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
        return [{ name: typeof o.name === "string" ? o.name : "", summary: typeof o.summary === "string" ? o.summary : "", qty: num(o.qty), unit: num(o.unit), total: num(o.total) }];
      })
    : [];

const addressOf = (raw: unknown): string | null => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const a = raw as Record<string, unknown>;
  const parts = [a.line1, a.city, a.pin].filter((p): p is string => typeof p === "string" && !!p.trim());
  return parts.length ? parts.join(", ") : null;
};

async function customers(ids: string[]): Promise<Map<string, { name: string; href: string }>> {
  if (!ids.length) return new Map();
  const rows = await db.company.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, companySeq: true } });
  return new Map(rows.map((c) => [c.id, { name: c.name, href: companyPath(c.companySeq) }]));
}

export type OrderFilter = "open" | "all";

/** A website's orders, newest first, a page at a time: the open ones (new, confirmed, ready), or all. */
export async function siteOrders(siteKey: string, page = 1, filter: OrderFilter = "open"): Promise<{ rows: SiteOrderRow[]; total: number; open: number }> {
  const where = { siteKey, ...(filter === "open" ? { status: { in: ["new", "confirmed", "ready"] } } : {}) };
  const skip = (Math.max(1, page) - 1) * SITE_ORDERS_PER_PAGE;
  const [rows, total, open] = await Promise.all([
    db.siteOrder.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: SITE_ORDERS_PER_PAGE }),
    db.siteOrder.count({ where }),
    db.siteOrder.count({ where: { siteKey, status: { in: ["new", "confirmed", "ready"] } } }),
  ]);
  const byId = await customers(rows.flatMap((r) => (r.companyId ? [r.companyId] : [])));
  return {
    total,
    open,
    rows: rows.map((r) => ({
      id: r.id,
      reference: orderRef(r.seq),
      kind: r.kind,
      status: r.status,
      pay: r.pay,
      payStatus: r.payStatus,
      lines: linesOf(r.lines),
      subtotal: r.subtotal,
      delivery: r.delivery,
      total: r.total,
      methodLabel: r.methodLabel,
      name: r.name,
      phone: r.phone,
      email: r.email,
      address: addressOf(r.address),
      pickupAt: r.pickupAt,
      note: r.note,
      updates: r.updates,
      customer: r.companyId ? (byId.get(r.companyId) ?? null) : null,
      createdAt: r.createdAt,
    })),
  };
}

export type SiteBookingRow = {
  id: string;
  reference: string;
  status: string;
  serviceName: string;
  personName: string | null;
  startsAt: Date;
  durationMin: number;
  name: string;
  phone: string;
  email: string | null;
  firstVisit: boolean;
  note: string | null;
  updates: boolean;
  customer: { name: string; href: string } | null;
  createdAt: Date;
};

export type BookingFilter = "upcoming" | "all";

/** A website's appointment requests: the ones still to come (soonest first), or all (newest first). */
export async function siteBookings(siteKey: string, page = 1, filter: BookingFilter = "upcoming", now = new Date()): Promise<{ rows: SiteBookingRow[]; total: number; waiting: number }> {
  const where = { siteKey, ...(filter === "upcoming" ? { startsAt: { gte: new Date(now.getTime() - 3_600_000) }, status: { in: ["requested", "confirmed"] } } : {}) };
  const skip = (Math.max(1, page) - 1) * SITE_ORDERS_PER_PAGE;
  const [rows, total, waiting] = await Promise.all([
    db.siteBooking.findMany({ where, orderBy: filter === "upcoming" ? { startsAt: "asc" } : { createdAt: "desc" }, skip, take: SITE_ORDERS_PER_PAGE }),
    db.siteBooking.count({ where }),
    db.siteBooking.count({ where: { siteKey, status: "requested", startsAt: { gte: now } } }),
  ]);
  const byId = await customers(rows.flatMap((r) => (r.companyId ? [r.companyId] : [])));
  return {
    total,
    waiting,
    rows: rows.map((r) => ({
      id: r.id,
      reference: bookingRef(r.seq),
      status: r.status,
      serviceName: r.serviceName,
      personName: r.personName,
      startsAt: r.startsAt,
      durationMin: r.durationMin,
      name: r.name,
      phone: r.phone,
      email: r.email,
      firstVisit: r.firstVisit,
      note: r.note,
      updates: r.updates,
      customer: r.companyId ? (byId.get(r.companyId) ?? null) : null,
      createdAt: r.createdAt,
    })),
  };
}

/** For the Overview: open orders and requests still to confirm. */
export async function ordersSummary(siteKey: string, now = new Date()): Promise<{ openOrders: number; waitingBookings: number }> {
  const [openOrders, waitingBookings] = await Promise.all([
    db.siteOrder.count({ where: { siteKey, status: { in: ["new", "confirmed", "ready"] } } }),
    db.siteBooking.count({ where: { siteKey, status: "requested", startsAt: { gte: now } } }),
  ]);
  return { openOrders, waitingBookings };
}

type Moved = { ok: true; told: string | null } | { ok: false; error: string };

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

async function businessName(): Promise<string> {
  const row = await db.organisationSettings.findUnique({ where: { id: "global" }, select: { tradeName: true, legalName: true } }).catch(() => null);
  return row?.tradeName?.trim() || row?.legalName?.trim() || "us";
}

/** What the customer was told, in words for the person who moved it; null when nothing was sent. */
async function tell(input: Parameters<typeof import("@/lib/whatsapp-uses/server").sendUse>[0]): Promise<string | null> {
  try {
    const { sendUse } = await import("@/lib/whatsapp-uses/server");
    const out = await sendUse(input);
    if (out.ok) return "The customer was told on WhatsApp.";
    return out.skipped ? null : `The customer wasn't told on WhatsApp: ${out.error}`;
  } catch (err) {
    console.error("[site orders] the customer couldn't be told", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Moves a website order on. `where` is the pickup address, for the ready message. */
export async function moveSiteOrder(input: { siteKey: string; id: string; to: unknown; userId: string; where: string }): Promise<Moved> {
  if (!isOrderStatus(input.to)) return { ok: false, error: "That isn't a step an order can take." };
  const to: OrderStatus = input.to;
  const order = await db.siteOrder.findFirst({ where: { id: input.id, siteKey: input.siteKey } });
  if (!order) return { ok: false, error: "That order isn't on this website any more. Reload the page." };
  if (!orderMoves(order.status, order.kind).includes(to)) return { ok: false, error: `An order that's ${(ORDER_STATUS_WORDS[order.status as OrderStatus] ?? order.status).toLowerCase()} can't be marked ${ORDER_STATUS_WORDS[to].toLowerCase()}. Reload the page.` };
  const moved = await db.siteOrder.updateMany({ where: { id: order.id, status: order.status }, data: { status: to, statusAt: new Date(), statusById: input.userId } });
  if (moved.count !== 1) return { ok: false, error: "Somebody else has just changed this order. Reload the page." };
  const reference = orderRef(order.seq);

  let told: string | null = null;
  if (to === "cancelled" && order.depositId && order.payStatus === "awaiting") {
    try {
      const { cancelDeposit } = await import("@/lib/deposits/server");
      const off = await cancelDeposit({ depositId: order.depositId, reason: `Website order ${reference} cancelled`, userId: input.userId });
      if (!off.ok) told = `Its payment link couldn't be closed: ${off.error}`;
      else await db.siteOrder.update({ where: { id: order.id }, data: { payStatus: "none" } });
    } catch (err) {
      told = `Its payment link couldn't be closed: ${err instanceof Error ? err.message : String(err)}`;
    }
  } else if (to === "cancelled" && order.payStatus === "paid") {
    told = "It was paid online: the money stays on the customer's account as a deposit, to refund from there.";
  }
  if (to === "ready" && order.kind === "pickup" && order.updates && order.contactId) {
    told = await tell({ key: "order.ready", companyId: order.companyId, contactId: order.contactId, values: [firstName(order.name), reference, input.where || "–", await businessName()], label: `Website order ${reference} ready`, sentByUserId: input.userId, claim: `site-order-ready:${order.id}` });
  }
  await recordAudit({ userId: input.userId, action: "UPDATE", entityType: "SiteOrder", entityId: order.id, entityLabel: `Website order ${reference} (${rupees(order.total)}): ${ORDER_STATUS_WORDS[to].toLowerCase()}`, subject: { companyId: order.companyId } });
  return { ok: true, told };
}

/** Confirms, declines or cancels a website's appointment request. */
export async function moveSiteBooking(input: { siteKey: string; id: string; to: unknown; userId: string }): Promise<Moved> {
  if (!isBookingStatus(input.to)) return { ok: false, error: "That isn't a step a request can take." };
  const to: BookingStatus = input.to;
  const b = await db.siteBooking.findFirst({ where: { id: input.id, siteKey: input.siteKey } });
  if (!b) return { ok: false, error: "That request isn't on this website any more. Reload the page." };
  if (!bookingMoves(b.status).includes(to)) return { ok: false, error: `A request that's ${(BOOKING_STATUS_WORDS[b.status as BookingStatus] ?? b.status).toLowerCase()} can't be ${to === "confirmed" ? "confirmed" : to === "declined" ? "declined" : "cancelled"}. Reload the page.` };
  if (to === "confirmed" && b.personId) {
    const clash = await db.siteBooking.count({ where: { siteKey: b.siteKey, personId: b.personId, startsAt: b.startsAt, status: "confirmed", id: { not: b.id } } });
    if (clash) return { ok: false, error: `${b.personName ?? "They"} already has an appointment confirmed at that time.` };
  }
  const moved = await db.siteBooking.updateMany({ where: { id: b.id, status: b.status }, data: { status: to, statusAt: new Date(), statusById: input.userId } });
  if (moved.count !== 1) return { ok: false, error: "Somebody else has just changed this request. Reload the page." };
  const reference = bookingRef(b.seq);
  let told: string | null = null;
  if (b.updates && b.contactId) {
    const clock = clockFor("Asia/Kolkata");
    const what = `${b.serviceName}${b.personName ? ` with ${b.personName}` : ""}`;
    const values = [firstName(b.name), what, clock.dateTime(b.startsAt), await businessName(), "–"];
    told = await tell({
      key: to === "confirmed" ? "booking.confirmed" : "booking.cancelled",
      companyId: b.companyId,
      contactId: b.contactId,
      values,
      label: `Appointment ${reference} ${to}`,
      sentByUserId: input.userId,
      claim: `site-booking:${to}:${b.id}`,
    });
  }
  await recordAudit({ userId: input.userId, action: "UPDATE", entityType: "SiteBooking", entityId: b.id, entityLabel: `Appointment request ${reference} (${b.serviceName}, ${b.name}): ${BOOKING_STATUS_WORDS[to].toLowerCase()}`, subject: { companyId: b.companyId } });
  return { ok: true, told };
}
