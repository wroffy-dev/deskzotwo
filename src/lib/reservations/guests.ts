import { db } from "@/lib/db";
import { RESERVATION_HOOKS, type WalkInConsentInput } from "@/lib/reservations/hooks";

/**
 * A reservation's guest as a customer (owner, 5 Dec 2026 — walk-ins are a Company with GstTreatment.CONSUMER and one
 * contact, found or made by phone: Phase 0 A's `findOrCreateWalkIn`). A reservation keeps the name, phone and consent the
 * guest gave, so one made before A's code was here is linked afterwards (`linkWaitingGuests`, on the heartbeat). Nothing
 * here fails a booking.
 */

type Consent = { whatsapp: boolean; marketing: boolean; how: "VERBAL" | "FORM" };

export function consentOf(raw: unknown): Consent | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const c = raw as Record<string, unknown>;
  return { whatsapp: c.whatsapp === true, marketing: c.marketing === true, how: c.how === "VERBAL" ? "VERBAL" : "FORM" };
}

/** Links one reservation's guest to their walk-in customer, found or made by phone. The link, or null when it can't be made yet. */
export async function linkGuest(reservationId: string, byUserId: string | null): Promise<{ companyId: string; contactId: string } | null> {
  const r = await db.reservation.findUnique({
    where: { id: reservationId },
    select: { reservationSeq: true, guestName: true, guestPhone: true, guestEmail: true, guestConsent: true, companyId: true, contactId: true, page: { select: { title: true } } },
  });
  if (!r) return null;
  if (r.companyId && r.contactId) return { companyId: r.companyId, contactId: r.contactId };
  const find = RESERVATION_HOOKS.findOrCreateWalkIn;
  if (!find || !r.guestPhone) return null;
  const given = consentOf(r.guestConsent);
  const consent: WalkInConsentInput | undefined = given
    ? { whatsapp: given.whatsapp, marketing: given.marketing, how: given.how, evidence: `Reservation R-${r.reservationSeq}${r.page ? ` on “${r.page.title}”` : ""}` }
    : undefined;
  const found = await find({ phone: r.guestPhone, name: r.guestName, email: r.guestEmail, via: "BOOKING", consent, byUserId });
  if (!found.ok) {
    console.warn(`[reservations] R-${r.reservationSeq}: its guest couldn't be linked — ${found.error}`);
    return null;
  }
  await db.reservation.update({ where: { id: reservationId }, data: { companyId: found.walkIn.companyId, contactId: found.walkIn.contactId } });
  return { companyId: found.walkIn.companyId, contactId: found.walkIn.contactId };
}

/**
 * Links the guests still waiting — reservations from the last 90 days with a phone and no customer — a batch at a time.
 * Nothing to do until A's find-or-create is here. How many were linked.
 */
export async function linkWaitingGuests(limit = 100, now = new Date()): Promise<number> {
  if (!RESERVATION_HOOKS.findOrCreateWalkIn) return 0;
  const waiting = await db.reservation.findMany({
    where: { companyId: null, guestPhone: { not: null }, createdAt: { gte: new Date(now.getTime() - 90 * 86_400_000) } },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true, createdById: true },
  });
  let linked = 0;
  for (const w of waiting) {
    const done = await linkGuest(w.id, w.createdById).catch(() => null);
    if (done) linked += 1;
  }
  return linked;
}
