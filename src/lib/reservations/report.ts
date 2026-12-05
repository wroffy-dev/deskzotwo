import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { NONE, ROW_CAP, type FactSource, type SourceContext } from "@/lib/analytics/types";
import { CAME, KIND_WORDS, stateLabel, type ReservationMode, type ReservationState, type ResourceKind } from "@/lib/reservations/rules";

/**
 * Reservations as a report source (src/lib/analytics): covers — the people seated — by day, week or month, by table or
 * room, by area, by where the booking came from. Behind the module (`moduleKey`), which for a person also means
 * `reservations.view` (src/actions/module.ts): a reservation is not anybody's own record, so whoever may see the
 * reservations screen may see all of them, and this source reads them as that screen does.
 *
 * Not anchored to a company: a walk-in is linked to one only once the guest's record is made, so the account filters
 * would silently drop most rows — the explorer hides them for this source instead.
 */

type ReservationFact = {
  id: string;
  status: ReservationState;
  source: string;
  mode: ReservationMode;
  partySize: number;
  startsAt: Date;
  createdAt: Date;
  seatedAt: Date | null;
  resource: { name: string; kind: ResourceKind; area: string | null } | null;
  page: { title: string } | null;
};

async function loadReservations(ctx: SourceContext): Promise<ReservationFact[]> {
  const column = ["startsAt", "createdAt", "seatedAt"].includes(ctx.dateColumn) ? ctx.dateColumn : "startsAt";
  try {
    return await db.reservation.findMany({
      where: { [column]: { gte: ctx.from, lt: ctx.to } },
      select: {
        id: true,
        status: true,
        source: true,
        mode: true,
        partySize: true,
        startsAt: true,
        createdAt: true,
        seatedAt: true,
        resource: { select: { name: true, kind: true, area: true } },
        page: { select: { title: true } },
      },
      take: ROW_CAP,
      orderBy: { startsAt: "asc" },
    });
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
}

const came = (r: ReservationFact) => CAME.includes(r.status);
const SOURCE_WORDS: Record<string, string> = { ONLINE: "Online", STAFF: "Taken by staff", WALK_IN: "Walk-in" };

export const reservationsSource: FactSource<ReservationFact> = {
  key: "reservations",
  label: "Reservations",
  description: "Covers — people seated — and the parties booked, by day, table or room.",
  moduleKey: "reservations",
  companyAnchored: false,
  load: loadReservations,
  scopeNote: async () => "Every reservation — whoever may see reservations sees them all.",
  dateFields: [
    { key: "startsAt", label: "Reserved for", get: (r) => r.startsAt },
    { key: "createdAt", label: "Booked on", get: (r) => r.createdAt },
    { key: "seatedAt", label: "Seated at", get: (r) => r.seatedAt },
  ],
  measures: [
    { key: "covers", label: "Covers (people seated)", unit: "number", value: (r) => (came(r) ? r.partySize : 0), description: "Seated or completed parties, counted by the people in them." },
    { key: "parties", label: "Parties seated", unit: "number", value: (r) => (came(r) ? 1 : 0) },
    { key: "booked", label: "Reservations", unit: "number", value: (r) => (r.status === "WAITLIST" ? 0 : 1) },
    { key: "people", label: "People booked", unit: "number", value: (r) => (r.status === "WAITLIST" || r.status === "CANCELLED" ? 0 : r.partySize) },
    { key: "noShows", label: "No-shows", unit: "number", value: (r) => (r.status === "NO_SHOW" ? 1 : 0) },
    { key: "cancelled", label: "Cancelled", unit: "number", value: (r) => (r.status === "CANCELLED" ? 1 : 0) },
    { key: "partySize", label: "Average party", unit: "number", value: (r) => r.partySize, average: true },
  ],
  dimensions: [
    { key: "resource", label: "Table or room", of: (r) => r.resource?.name ?? NONE },
    { key: "area", label: "Area", of: (r) => r.resource?.area || NONE },
    { key: "kind", label: "Kind", of: (r) => (r.resource ? KIND_WORDS[r.resource.kind].one : NONE) },
    { key: "status", label: "Status", of: (r) => stateLabel(r.status, r.mode) },
    { key: "source", label: "Booked through", of: (r) => SOURCE_WORDS[r.source] ?? r.source },
    { key: "page", label: "Reservation page", of: (r) => r.page?.title ?? NONE },
    { key: "partySize", label: "Party size", of: (r) => String(r.partySize) },
  ],
};
