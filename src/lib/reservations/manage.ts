import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { notMigratedYet } from "@/lib/not-migrated";
import { workspaceClock } from "@/lib/time/workspace";
import { bookingCompanyName } from "@/lib/booking/server";
import { HOLDING, KIND_WORDS, RESERVATION_LIMITS, byDay, freeAt, freeForStay, partyOf, partySlots, stateLabel, stayRange, type ReservationMode, type ReservationState } from "@/lib/reservations/rules";
import { bookablesOf, busyOf, hashReservationToken, reservationPageBySlug, reservationRef, slotsFor, whenOf } from "@/lib/reservations/server";
import { emitReservation } from "@/lib/reservations/events";
import { depositLinkFor, dropDeposit, refreshDeposit } from "@/lib/reservations/deposits";
import { sendReservationMessage } from "@/lib/reservations/messages";
import { tellDesk, tellWaitlist } from "@/lib/reservations/notify";

/**
 * The guest's own link to a reservation: /reserve/manage/<token>. The token is the link's secret, kept only as a hash. With
 * it the guest may see the reservation, move it to another time (or other nights) the page has free for their party,
 * change how many are coming, or cancel it — until it starts. Each change is held under the resource's lock as a booking
 * is, and tells the desk.
 */

export type ManagedReservation = {
  ref: string;
  status: ReservationState;
  statusLabel: string;
  mode: ReservationMode;
  ourName: string;
  title: string;
  what: string;
  when: string;
  startsAt: string;
  endsAt: string;
  party: number;
  maxPartySize: number;
  nights: number | null;
  maxNights: number;
  guestName: string;
  zone: string;
  past: boolean;
  /** Can still be moved or cancelled from the link. */
  open: boolean;
  policy: string | null;
  deposit: { due: number; paid: boolean; payUrl: string | null } | null;
  /** Other times free for the same party, by day — for moving it. */
  days: { day: string; slots: string[] }[];
  checkInTime: string;
  checkOutTime: string;
};

async function rowFor(token: string) {
  const t = String(token ?? "").trim();
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(t)) return null;
  try {
    return await db.reservation.findUnique({
      where: { tokenHash: hashReservationToken(t) },
      select: {
        id: true,
        reservationSeq: true,
        status: true,
        mode: true,
        startsAt: true,
        endsAt: true,
        nights: true,
        partySize: true,
        guestName: true,
        resourceId: true,
        depositDue: true,
        depositPaidAt: true,
        page: { select: { slug: true, createdById: true } },
        resource: { select: { kind: true, name: true } },
      },
    });
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

type Row = NonNullable<Awaited<ReturnType<typeof rowFor>>>;

const openNow = (r: Row, now: Date) => (r.status === "BOOKED" || r.status === "WAITLIST") && r.startsAt.getTime() > now.getTime();

function closedReason(r: Row, now: Date): string | null {
  if (r.status === "CANCELLED") return "This reservation was cancelled.";
  if (r.status !== "BOOKED" && r.status !== "WAITLIST") return "This reservation can't be changed online any more. Call us.";
  if (r.startsAt.getTime() <= now.getTime()) return "This reservation has already started. Call us.";
  return null;
}

/** The reservation behind a link, for its page — null for a link that names none. */
export async function managedReservation(token: string, now = new Date()): Promise<ManagedReservation | null> {
  const row = await rowFor(token);
  if (!row) return null;
  if (row.depositPaidAt === null && row.depositDue) await refreshDeposit(row.id).catch(() => null);
  const r = (await rowFor(token)) ?? row;
  const page = r.page ? await reservationPageBySlug(r.page.slug) : null;
  const [clock, ourName] = await Promise.all([workspaceClock(), bookingCompanyName()]);
  const open = openNow(r, now) && !!page;
  let days: { day: string; slots: string[] }[] = [];
  if (open && page && page.mode === "SLOT" && r.status === "BOOKED") days = byDay(partySlots(await slotsFor(page, r.partySize, clock, now, r.id)), clock);
  const payUrl = r.depositDue && !r.depositPaidAt && open ? await depositLinkFor(r.id).catch(() => null) : null;
  return {
    ref: reservationRef(r.reservationSeq),
    status: r.status,
    statusLabel: stateLabel(r.status, r.mode),
    mode: r.mode,
    ourName,
    title: page?.title ?? "Your reservation",
    what: (r.resource ? KIND_WORDS[r.resource.kind].one : r.mode === "NIGHTS" ? "Room" : "Table").toLowerCase(),
    when: whenOf(clock, r),
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    party: r.partySize,
    maxPartySize: page?.maxPartySize ?? r.partySize,
    nights: r.nights,
    maxNights: page?.maxNights ?? 1,
    guestName: r.guestName,
    zone: clock.zone,
    past: r.endsAt.getTime() <= now.getTime(),
    open,
    policy: page?.policy ?? null,
    deposit: r.depositDue ? { due: Number(r.depositDue), paid: !!r.depositPaidAt, payUrl } : null,
    days,
    checkInTime: page?.checkInTime ?? "14:00",
    checkOutTime: page?.checkOutTime ?? "11:00",
  };
}

/**
 * Moves it: another time (or check-in day and nights), or another party size — held on the best free resource for the
 * new party under its lock, checked again now. A waitlist entry's time and party change without a resource.
 */
export async function moveReservation(token: string, input: { start?: string; day?: string; nights?: number | string; party?: number | string }, now = new Date()): Promise<{ ok: true; when: string } | { ok: false; error: string }> {
  const r = await rowFor(token);
  if (!r) return { ok: false, error: "This link doesn't name a reservation." };
  const closed = closedReason(r, now);
  if (closed) return { ok: false, error: closed };
  const page = r.page ? await reservationPageBySlug(r.page.slug) : null;
  if (!page) return { ok: false, error: "Reservations aren't taken online any more. Call us to change it." };
  const party = input.party === undefined ? r.partySize : partyOf(input.party);
  if (!party || party > page.maxPartySize) return { ok: false, error: `Choose how many people — up to ${page.maxPartySize} online.` };
  const clock = await workspaceClock();
  let start: Date;
  let end: Date;
  let nights: number | null = r.nights;
  let candidates: string[];
  if (r.mode === "NIGHTS") {
    nights = input.nights === undefined ? (r.nights ?? 1) : partyOf(input.nights);
    if (!nights || nights > page.maxNights) return { ok: false, error: `Choose 1 to ${page.maxNights} nights.` };
    const day = input.day ?? clock.dateKey(r.startsAt);
    const stay = stayRange(clock, day, nights, page.checkInTime, page.checkOutTime);
    if (!stay || stay.start.getTime() < now.getTime() + page.minNoticeMinutes * 60_000) return { ok: false, error: "Choose a check-in day that can still be booked." };
    ({ start, end } = stay);
    const resources = await bookablesOf(page);
    const busy = await busyOf(resources.map((x) => x.id), new Date(start.getTime() - 86_400_000), new Date(end.getTime() + 86_400_000), r.id);
    candidates = freeForStay(resources, busy, start, end, party).map((x) => x.id);
  } else {
    start = input.start ? new Date(String(input.start)) : r.startsAt;
    if (Number.isNaN(start.getTime())) return { ok: false, error: "Choose a time." };
    end = new Date(start.getTime() + page.durationMinutes * 60_000);
    candidates = freeAt(start, await slotsFor(page, party, clock, now, r.id));
  }
  if (r.status === "BOOKED" && !candidates.length) return { ok: false, error: "That isn't free just now. Choose another." };
  const gapMs = r.mode === "SLOT" ? page.bufferMinutes * 60_000 : 0;
  const from = whenOf(clock, r);

  const moved = await db.$transaction(async (tx) => {
    if (r.status === "WAITLIST") {
      await tx.reservation.update({ where: { id: r.id }, data: { startsAt: start, endsAt: end, nights, partySize: party } });
      return true;
    }
    for (const resourceId of candidates) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`reservation:${resourceId}`}))`;
      const near = await tx.reservation.count({
        where: { id: { not: r.id }, resourceId, status: { in: [...HOLDING] }, startsAt: { lt: new Date(end.getTime() + gapMs) }, endsAt: { gt: new Date(start.getTime() - gapMs) } },
      });
      if (near) continue;
      await tx.reservation.update({ where: { id: r.id }, data: { resourceId, startsAt: start, endsAt: end, nights, partySize: party } });
      return true;
    }
    return false;
  });
  if (!moved) return { ok: false, error: "That has just been taken. Choose another." };
  const when = whenOf(clock, { startsAt: start, endsAt: end, mode: r.mode, nights });
  await tellDesk(`${r.guestName} changed their reservation`, `${from} → ${when} · ${party} ${party === 1 ? "person" : "people"}`, `/reservations?day=${clock.dateKey(start)}`);
  if (r.status === "BOOKED") await tellWaitlist(r.startsAt, r.mode).catch(() => null);
  // Written in the page owner's name, as an online booking is (src/lib/reservations/server.ts); a reservation whose page
  // has gone has nobody to write it as, and the desk was told above.
  if (r.page?.createdById) await recordAudit({ userId: r.page.createdById, action: "UPDATE", entityType: "Reservation", entityId: r.id, entityLabel: `${reservationRef(r.reservationSeq)} moved by the guest: ${from} → ${when}, ${party}` });
  return { ok: true, when };
}

/** Cancels it from the link: the time is given up, the desk told, the deposit refunded as its terms say. */
export async function cancelReservationByGuest(token: string, reason: string, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await rowFor(token);
  if (!r) return { ok: false, error: "This link doesn't name a reservation." };
  const closed = closedReason(r, now);
  if (closed) return { ok: false, error: closed };
  const why = String(reason ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, RESERVATION_LIMITS.reason);
  const held = r.status === "BOOKED";
  await db.$transaction(async (tx) => {
    await tx.reservation.update({ where: { id: r.id }, data: { status: "CANCELLED", cancelledAt: now, cancelledBy: "guest", cancelReason: why || null } });
    if (held) await emitReservation(tx, "reservation.cancelled", r.id, null);
  });
  const clock = await workspaceClock();
  const owner = r.page?.createdById ?? "";
  if (held) {
    await dropDeposit(r.id, why || "Cancelled by the guest", false, owner).catch(() => null);
    await sendReservationMessage("cancelled", r.id).catch(() => null);
    await tellWaitlist(r.startsAt, r.mode).catch(() => null);
  }
  await tellDesk(`${r.guestName} cancelled their reservation`, `${whenOf(clock, r)} · ${r.partySize} ${r.partySize === 1 ? "person" : "people"}${why ? ` · “${why}”` : ""}`, `/reservations?day=${clock.dateKey(r.startsAt)}`);
  if (owner) await recordAudit({ userId: owner, action: "UPDATE", entityType: "Reservation", entityId: r.id, entityLabel: `${reservationRef(r.reservationSeq)} cancelled by the guest: ${whenOf(clock, r)}${why ? ` — ${why}` : ""}` });
  return { ok: true };
}
