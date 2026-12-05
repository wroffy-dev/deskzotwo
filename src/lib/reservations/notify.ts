import { db } from "@/lib/db";
import { notifyUser } from "@/lib/notify";
import { workspaceClock } from "@/lib/time/workspace";
import type { ReservationMode } from "@/lib/reservations/rules";

/**
 * Telling the desk: everybody who takes reservations (`reservations.manage`, resolved per person as every check is) is
 * notified of a booking made online, a guest's change or cancellation, and a freed time with people on the waitlist.
 */

export async function tellDesk(title: string, message: string, link: string): Promise<void> {
  try {
    const { can } = await import("@/lib/authz/resolve");
    const people = await db.user.findMany({ where: { active: true }, select: { id: true }, take: 1000 });
    for (const p of people) {
      if (await can(p.id, "reservations.manage")) await notifyUser({ userId: p.id, type: "FORM_RESPONSE", title, message, link });
    }
  } catch (err) {
    console.error("[reservations] the desk couldn't be told", err instanceof Error ? err.message : err);
  }
}

/** A booked time was given up: when people wait for that day, the desk is told so it can offer them the table. */
export async function tellWaitlist(at: Date, mode: ReservationMode): Promise<void> {
  const clock = await workspaceClock();
  const day = clock.dateKey(at);
  const from = clock.startOfDay(day);
  const to = clock.endOfDay(day);
  if (!from || !to) return;
  const waiting = await db.reservation.count({ where: { status: "WAITLIST", mode, startsAt: { gte: from, lt: to } } });
  if (!waiting) return;
  await tellDesk(
    `${mode === "NIGHTS" ? "A room" : "A table"} came free — ${waiting} waiting`,
    `${clock.dateTime(at)} was cancelled. ${waiting} ${waiting === 1 ? "party is" : "parties are"} on the waitlist for ${clock.date(at)}.`,
    `/reservations?day=${day}`,
  );
}
