import type { Prisma } from "@prisma/client";
import { emitEvents } from "@/lib/automate/events";

/**
 * Reservations' events for Deskzo Automate (src/lib/automate/triggers.ts — each trigger tagged `module: "reservations"`,
 * so a workspace that hasn't installed it never sees them): one is made (online, by staff, or given a table off the
 * waitlist), cancelled, or marked a no-show. Recorded in the change's own transaction, behind a savepoint (emitEvents).
 */

export type ReservationEvent = "reservation.made" | "reservation.cancelled" | "reservation.no_show";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export async function emitReservation(tx: Prisma.TransactionClient, type: ReservationEvent, id: string, actorUserId: string | null): Promise<void> {
  await emitEvents(tx, type, async () => {
    const r = await tx.reservation.findUnique({
      where: { id },
      select: {
        id: true,
        reservationSeq: true,
        status: true,
        source: true,
        mode: true,
        startsAt: true,
        endsAt: true,
        nights: true,
        partySize: true,
        guestName: true,
        guestPhone: true,
        guestEmail: true,
        resourceId: true,
        cancelReason: true,
        companyId: true,
        contactId: true,
        resource: { select: { name: true, area: true } },
        page: { select: { title: true } },
      },
    });
    if (!r) return null;
    return {
      type,
      recordType: "reservation",
      recordId: r.id,
      actorUserId,
      payload: {
        reservation: {
          id: r.id,
          ref: `R-${r.reservationSeq}`,
          status: r.status,
          source: r.source,
          mode: r.mode,
          startsAt: iso(r.startsAt),
          endsAt: iso(r.endsAt),
          nights: r.nights,
          partySize: r.partySize,
          guestName: r.guestName,
          guestPhone: r.guestPhone,
          guestEmail: r.guestEmail,
          resourceId: r.resourceId,
          resource: r.resource?.name ?? null,
          area: r.resource?.area ?? null,
          page: r.page?.title ?? null,
          cancelReason: r.cancelReason,
        },
        companyId: r.companyId,
        contactId: r.contactId,
      },
    };
  });
}
