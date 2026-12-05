import { db } from "@/lib/db";
import { workspaceClock, workspaceZone } from "@/lib/time/workspace";
import { clockFor } from "@/lib/time/zone";
import { bookingCompanyName } from "@/lib/booking/server";
import { appointmentStep } from "@/lib/whatsapp-uses/appointments";
import { appointmentHours, firstName, isUseKey } from "@/lib/whatsapp-uses/catalogue";
import { sendUse, whatsappUseSetting } from "@/lib/whatsapp-uses/server";
import { isSmsUseKey } from "@/lib/msg91/uses";
import { sendSmsUse, smsUseSetting } from "@/lib/msg91/server";
import { KIND_WORDS } from "@/lib/reservations/rules";
import { consentOf } from "@/lib/reservations/guests";

/**
 * What a guest is sent about their reservation — confirmed, a reminder before it, cancelled — by WhatsApp and SMS, through
 * the message plumbing every reminder uses (src/lib/whatsapp-uses, src/lib/msg91): each off until an admin switches it
 * on and chooses an approved template.
 *
 * The use keys are Phase 0 D's customer messages (`booking.*`, shared with service bookings and rooms): until D's branch
 * adds them to USE_KEYS and SMS_USE_KEYS, nothing is sent and nothing fails. A WhatsApp goes only to a guest who agreed
 * to updates on WhatsApp when they booked; an SMS about something they booked needs no more.
 *
 * Every message fills {{1}}… in this order, as D's catalogue lists them: their first name, what (“Table for 4”), when,
 * the business's name, and the change-or-cancel link — or “–” where there's none to give (a reminder doesn't hold the
 * link's secret; a cancellation's fifth value is what is refunded of a deposit, “–” until deposits are here).
 */

export const RESERVATION_USE_KEYS = { confirmed: "booking.confirmed", reminder: "booking.reminder", cancelled: "booking.cancelled" } as const;
export type ReservationMessage = keyof typeof RESERVATION_USE_KEYS;

const HOUR = 3_600_000;

type Row = NonNullable<Awaited<ReturnType<typeof rowOf>>>;

function rowOf(id: string) {
  return db.reservation.findUnique({
    where: { id },
    select: { id: true, reservationSeq: true, status: true, mode: true, startsAt: true, endsAt: true, nights: true, partySize: true, guestName: true, guestPhone: true, guestConsent: true, zone: true, companyId: true, resource: { select: { kind: true } } },
  });
}

function whatOf(r: Pick<Row, "partySize" | "mode" | "nights" | "resource">): string {
  const kind = r.resource ? KIND_WORDS[r.resource.kind].one : r.mode === "NIGHTS" ? "Room" : "Table";
  return r.mode === "NIGHTS" ? `${kind} for ${r.partySize}, ${r.nights ?? 1} night${r.nights === 1 ? "" : "s"}` : `${kind} for ${r.partySize}`;
}

/** Sends one message about a reservation by each way that's on. How many went. */
async function send(kind: ReservationMessage, r: Row, values: string[], claim: string): Promise<number> {
  const key = RESERVATION_USE_KEYS[kind];
  const phone = r.guestPhone;
  if (!phone) return 0;
  const label = `R-${r.reservationSeq}, ${values[2]}`;
  let sent = 0;
  if (isUseKey(key) && consentOf(r.guestConsent)?.whatsapp) {
    const out = await sendUse({ key, companyId: r.companyId, contactId: null, phone, values, label, claim: `${claim}:wa` }).catch(() => null);
    if (out?.ok) sent += 1;
  }
  if (isSmsUseKey(key)) {
    const out = await sendSmsUse({ key, companyId: r.companyId, contactId: null, phone, values, label, claim: `${claim}:sms` }).catch(() => null);
    if (out?.ok) sent += 1;
  }
  return sent;
}

/** The confirmation or the cancellation, as it happens. `manage`: the change-or-cancel link's secret, when it's in hand. */
export async function sendReservationMessage(kind: Exclude<ReservationMessage, "reminder">, id: string, extra: { manage?: string } = {}): Promise<number> {
  const key = RESERVATION_USE_KEYS[kind];
  if (!isUseKey(key) && !isSmsUseKey(key)) return 0;
  const r = await rowOf(id);
  if (!r) return 0;
  const clock = r.zone ? clockFor(r.zone) : await workspaceClock();
  const { reservationManageUrl } = await import("@/lib/reservations/server");
  const link = extra.manage ? await reservationManageUrl(extra.manage) : "–";
  const values = [firstName(r.guestName), whatOf(r), r.mode === "NIGHTS" ? clock.date(r.startsAt) : clock.dateTime(r.startsAt), (await bookingCompanyName()) || "us", link];
  return send(kind, r, values, `resv:${kind}:${r.id}:${r.startsAt.toISOString()}`);
}

/**
 * Reminders before a reservation (on the heartbeat), at the hours an admin chose for the reminder in Settings › WhatsApp
 * messages and Settings › SMS messages — the nearest one a booking is within, once each, again for a booking moved to
 * another time; never for one made after its reminder's time had come.
 */
export async function runReservationReminders(now = new Date()): Promise<{ sent: number; reason?: string }> {
  const key = RESERVATION_USE_KEYS.reminder;
  const [whatsapp, sms] = await Promise.all([isUseKey(key) ? whatsappUseSetting(key) : null, isSmsUseKey(key) ? smsUseSetting(key) : null]);
  const hours = [...(whatsapp?.enabled ? appointmentHours(whatsapp.options) : []), ...(sms?.enabled ? appointmentHours(sms.options) : [])];
  if (!hours.length) return { sent: 0, reason: isUseKey(key) || isSmsUseKey(key) ? "off" : "no-key" };
  const furthest = Math.max(...hours);
  const due = await db.reservation.findMany({
    where: { status: "BOOKED", guestPhone: { not: null }, startsAt: { gt: now, lte: new Date(now.getTime() + furthest * HOUR) } },
    orderBy: { startsAt: "asc" },
    take: 300,
    select: { id: true, createdAt: true },
  });
  const zone = await workspaceZone();
  const ourName = (await bookingCompanyName()) || "us";
  let sent = 0;
  for (const d of due) {
    const r = await rowOf(d.id);
    if (!r) continue;
    const step = appointmentStep(r.startsAt.getTime() - now.getTime(), [...new Set(hours)]);
    if (step === null || d.createdAt.getTime() > r.startsAt.getTime() - step * HOUR) continue;
    const clock = clockFor(r.zone || zone);
    const values = [firstName(r.guestName), whatOf(r), r.mode === "NIGHTS" ? clock.date(r.startsAt) : clock.dateTime(r.startsAt), ourName, "–"];
    sent += await send("reminder", r, values, `resv:reminder:${r.id}:${step}:${r.startsAt.toISOString()}`);
  }
  return { sent };
}
