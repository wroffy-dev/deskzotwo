import { PrismaClient } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { TODAY, chance, int, log, personName, pick } from "./shared";

/**
 * Reservations (src/lib/reservations): a café's floor — twelve tables over two areas and a chef's counter — a page
 * guests book on, and a fortnight of bookings either side of today, with walk-ins, no-shows, cancellations and a
 * waitlist. The module waits to be installed from Settings › Marketplace (`offUntilInstalled`), so the demo company,
 * which is not a café, doesn't show any of it until somebody installs it there.
 */

const IST = 330;

/** An instant on a day counted from today, at a time on India's clock. */
function at(dayOffset: number, hh: number, mm: number): Date {
  const midnight = new Date(TODAY);
  midnight.setUTCHours(0, 0, 0, 0);
  return new Date(midnight.getTime() + dayOffset * 86_400_000 + (hh * 60 + mm - IST) * 60_000);
}

/** A mobile number as the guest form stores it: "+91 98765 43210". */
const mobile = () => `+91 9${int(1000, 9999)} ${int(10000, 99999)}`;

export async function seedReservations(db: PrismaClient, adminId: string) {
  if (await db.resource.count()) return log("Reservations", "already there");

  const tables: { id: string; capacity: number }[] = [];
  const floor: [name: string, capacity: number, area: string][] = [
    ...Array.from({ length: 8 }, (_, i) => [`T${i + 1}`, i < 4 ? 2 : 4, "Indoor"] as [string, number, string]),
    ...Array.from({ length: 4 }, (_, i) => [`P${i + 1}`, i < 2 ? 4 : 6, "Terrace"] as [string, number, string]),
  ];
  for (const [i, [name, capacity, area]] of floor.entries()) {
    tables.push(await db.resource.create({ data: { kind: "TABLE", name, mode: "SLOT", capacity, area, sortOrder: i }, select: { id: true, capacity: true } }));
  }
  tables.push(await db.resource.create({ data: { kind: "TABLE", name: "Chef's counter", mode: "SLOT", capacity: 8, minParty: 5, area: "Indoor", online: false, sortOrder: 20, notes: "For groups — staff only" }, select: { id: true, capacity: true } }));

  const sittings: [string, string][] = [
    ["12:00", "15:30"],
    ["19:00", "23:00"],
  ];
  const page = await db.reservationPage.create({
    data: {
      slug: "table",
      title: "Reserve a table",
      description: "Lunch and dinner, every day. For more than eight, call us.",
      mode: "SLOT",
      hours: { "1": sittings, "2": sittings, "3": sittings, "4": sittings, "5": sittings, "6": sittings, "7": sittings },
      durationMinutes: 90,
      stepMinutes: 30,
      maxPartySize: 8,
      policy: "We hold a table for 15 minutes.",
      createdById: adminId,
    },
    select: { id: true },
  });

  let made = 0;
  const taken = new Map<string, number[]>();
  const free = (id: string, start: number, end: number) => !(taken.get(id) ?? []).some((s) => Math.abs(s - start) < end - start);
  for (let day = -14; day <= 7; day++) {
    for (let n = 0; n < int(6, 14); n++) {
      const dinner = chance(0.65);
      const hh = dinner ? int(19, 21) : int(12, 13);
      const mm = pick([0, 30]);
      const party = pick([2, 2, 2, 3, 4, 4, 5, 6]);
      const start = at(day, hh, mm);
      const end = new Date(start.getTime() + 90 * 60_000);
      const table = tables.filter((t) => t.capacity >= party).sort((a, b) => a.capacity - b.capacity).find((t) => free(t.id, start.getTime(), end.getTime()));
      const past = end.getTime() < TODAY.getTime();
      const source = pick(["ONLINE", "ONLINE", "STAFF", "WALK_IN"] as const);
      const status = !table ? (past ? "CANCELLED" : "WAITLIST") : past ? pick(["COMPLETED", "COMPLETED", "COMPLETED", "COMPLETED", "NO_SHOW", "CANCELLED"] as const) : start.getTime() < TODAY.getTime() ? "SEATED" : "BOOKED";
      if (table && (status === "COMPLETED" || status === "SEATED" || status === "BOOKED")) taken.set(table.id, [...(taken.get(table.id) ?? []), start.getTime()]);
      const name = personName();
      await db.reservation.create({
        data: {
          pageId: source === "ONLINE" ? page.id : null,
          resourceId: status === "WAITLIST" || !table ? null : table.id,
          mode: "SLOT",
          status,
          source: status === "WAITLIST" ? "ONLINE" : source,
          startsAt: start,
          endsAt: end,
          partySize: party,
          guestName: name,
          guestPhone: source === "WALK_IN" && chance(0.5) ? null : mobile(),
          guestEmail: chance(0.3) ? `${name.toLowerCase().replace(/\s+/g, ".")}@example.com` : null,
          guestConsent: { whatsapp: chance(0.6), marketing: chance(0.3), how: source === "ONLINE" ? "FORM" : "VERBAL" },
          notes: chance(0.15) ? pick(["Birthday", "Anniversary", "High chair, please", "Window if possible", "One vegan"]) : null,
          zone: "Asia/Kolkata",
          tokenHash: source === "ONLINE" ? createHash("sha256").update(`reservation-manage:${randomBytes(24).toString("base64url")}`).digest("hex") : null,
          seatedAt: status === "COMPLETED" || status === "SEATED" ? new Date(start.getTime() + int(0, 15) * 60_000) : null,
          completedAt: status === "COMPLETED" ? new Date(end.getTime() - int(0, 20) * 60_000) : null,
          noShowAt: status === "NO_SHOW" ? new Date(start.getTime() + 20 * 60_000) : null,
          cancelledAt: status === "CANCELLED" ? new Date(start.getTime() - int(2, 48) * 3_600_000) : null,
          cancelledBy: status === "CANCELLED" ? pick(["guest", "staff"]) : null,
          createdById: source === "ONLINE" ? null : adminId,
        },
      });
      made += 1;
    }
  }
  log("Reservations", `${tables.length} tables, 1 page, ${made} reservations — shown once installed from Settings › Marketplace`);
}
