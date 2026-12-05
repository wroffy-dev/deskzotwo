import type { Clock } from "@/lib/time/zone";
import { openSlots, parseHours, type Busy, type SlotRules, type WeekHours } from "@/lib/booking/rules";

/**
 * Reservations (owner, 5 Dec 2026 — Phase 0 B, industry-editions-plan §3 item 3): tables, rooms, chairs and courts, booked
 * by a time slot or by the night. Pure — what the staff screens, the public page, the booking and `check:reservations`
 * share. The slot engine is the booking pages' (src/lib/booking/rules.ts `openSlots`), with a resource where a booking
 * page has a host:
 *
 *   · each resource's open times (`resourceSlots`): its hours (or the page's), from the notice to so many days on, less
 *     the reservations it already holds, with the page's gap kept clear after each;
 *   · the times a page offers a party (`partySlots`): any resource that fits the party free then, each time once;
 *   · which resource a booking gets (`pickResource`): of those free then, the smallest that fits — a table for two isn't
 *     given a table for eight while a table for two is free;
 *   · by the night (`stayRange`, `freeForStay`): from a check-in day's check-in time to the check-out time so many nights on.
 */

export const RESERVATION_LIMITS = {
  title: 80,
  description: 1000,
  policy: 1000,
  resourceName: 60,
  area: 60,
  resourceNotes: 500,
  name: 120,
  phone: 40,
  email: 254,
  notes: 500,
  staffNotes: 1000,
  reason: 300,
  party: 50,
  capacity: 100,
  resources: 300,
} as const;

export const RESOURCE_KINDS = ["TABLE", "ROOM", "CHAIR", "COURT", "CLASS", "DESK", "VENUE", "OTHER"] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];
export const isResourceKind = (v: unknown): v is ResourceKind => typeof v === "string" && (RESOURCE_KINDS as readonly string[]).includes(v);

/** What each kind is called, one and many — and how it's booked unless set otherwise. */
export const KIND_WORDS: Record<ResourceKind, { one: string; many: string; mode: ReservationMode }> = {
  TABLE: { one: "Table", many: "Tables", mode: "SLOT" },
  ROOM: { one: "Room", many: "Rooms", mode: "NIGHTS" },
  CHAIR: { one: "Chair", many: "Chairs", mode: "SLOT" },
  COURT: { one: "Court", many: "Courts", mode: "SLOT" },
  CLASS: { one: "Class", many: "Classes", mode: "SLOT" },
  DESK: { one: "Desk", many: "Desks", mode: "SLOT" },
  VENUE: { one: "Venue", many: "Venues", mode: "SLOT" },
  OTHER: { one: "Resource", many: "Resources", mode: "SLOT" },
};

export const RESERVATION_MODES = ["SLOT", "NIGHTS"] as const;
export type ReservationMode = (typeof RESERVATION_MODES)[number];
export const isReservationMode = (v: unknown): v is ReservationMode => v === "SLOT" || v === "NIGHTS";

export const RESERVATION_STATES = ["BOOKED", "WAITLIST", "SEATED", "COMPLETED", "NO_SHOW", "CANCELLED"] as const;
export type ReservationState = (typeof RESERVATION_STATES)[number];
export const isReservationState = (v: unknown): v is ReservationState => typeof v === "string" && (RESERVATION_STATES as readonly string[]).includes(v);

/** A state in words — "Seated" at a table, "Checked in" to a room. */
export function stateLabel(state: ReservationState, mode: ReservationMode = "SLOT"): string {
  switch (state) {
    case "BOOKED":
      return "Booked";
    case "WAITLIST":
      return "Waitlist";
    case "SEATED":
      return mode === "NIGHTS" ? "Checked in" : "Seated";
    case "COMPLETED":
      return mode === "NIGHTS" ? "Checked out" : "Completed";
    case "NO_SHOW":
      return "No-show";
    case "CANCELLED":
      return "Cancelled";
  }
}

/** The states that hold a resource: a time taken by one of these isn't free. */
export const HOLDING: readonly ReservationState[] = ["BOOKED", "SEATED"];

/**
 * Where staff may move a reservation from each state. Each step can be undone by the one before it, so a slip of the
 * finger (seated the wrong party, marked a no-show who walked in late) is put right from the same menu.
 */
const MOVES: Record<ReservationState, readonly ReservationState[]> = {
  BOOKED: ["SEATED", "NO_SHOW", "CANCELLED"],
  WAITLIST: ["BOOKED", "SEATED", "CANCELLED"],
  SEATED: ["COMPLETED", "BOOKED"],
  COMPLETED: ["SEATED"],
  NO_SHOW: ["BOOKED", "SEATED"],
  CANCELLED: ["BOOKED"],
};

export function canMove(from: ReservationState, to: ReservationState): boolean {
  return MOVES[from].includes(to);
}

export function movesFrom(from: ReservationState): readonly ReservationState[] {
  return MOVES[from];
}

/** Moving into one of these needs the resource to be free then — it takes the time again. */
export const takesTime = (from: ReservationState, to: ReservationState) => HOLDING.includes(to) && !HOLDING.includes(from);

const SLUG = /^[a-z0-9][a-z0-9-]{2,40}$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const STEPS = [10, 15, 20, 30, 60] as const;
export const SLOT_LENGTHS = [30, 45, 60, 75, 90, 105, 120, 150, 180, 240] as const;

export type ResourceInput = {
  kind: string;
  name: string;
  mode: string;
  capacity: number;
  minParty: number;
  area: string;
  online: boolean;
  notes: string;
  hours: unknown;
};

/** What is wrong with a resource as entered, or null. */
export function checkResource(input: ResourceInput): string | null {
  if (!isResourceKind(input.kind)) return "Choose what it is — a table, a room, a court…";
  if (!isReservationMode(input.mode)) return "Choose how it's booked.";
  const name = input.name.trim();
  if (!name) return "Give it a name, such as T1 or Window table.";
  if (name.length > RESERVATION_LIMITS.resourceName) return `Keep the name to ${RESERVATION_LIMITS.resourceName} characters.`;
  if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > RESERVATION_LIMITS.capacity) return `It holds 1 to ${RESERVATION_LIMITS.capacity} people.`;
  if (!Number.isInteger(input.minParty) || input.minParty < 1 || input.minParty > input.capacity) return "The smallest party it's given to online is 1 up to what it holds.";
  if (input.area.length > RESERVATION_LIMITS.area) return `Keep the area to ${RESERVATION_LIMITS.area} characters.`;
  if (input.notes.length > RESERVATION_LIMITS.resourceNotes) return `Keep the notes to ${RESERVATION_LIMITS.resourceNotes} characters.`;
  if (input.hours !== null && input.hours !== undefined) {
    const hours = parseHours(input.hours);
    if (!hours.ok) return hours.error;
  }
  return null;
}

export type PageInput = {
  slug: string;
  title: string;
  description: string;
  mode: string;
  resourceIds: string[];
  hours: unknown;
  durationMinutes: number;
  stepMinutes: number;
  bufferMinutes: number;
  daysAhead: number;
  minNoticeMinutes: number;
  maxPartySize: number;
  checkInTime: string;
  checkOutTime: string;
  maxNights: number;
  waitlist: boolean;
  depositPerPerson: number | null;
  policy: string;
};

/** What is wrong with a reservation page as entered, or null. Its resources are checked against the real ones by the caller. */
export function checkReservationPage(input: PageInput): string | null {
  if (!SLUG.test(input.slug)) return "The address is 3 to 41 lower-case letters, digits and hyphens, starting with a letter or digit.";
  // /reserve/manage/<token> is the guest's own link to a reservation.
  if (input.slug === "manage") return "That address is taken by Deskzo itself — choose another.";
  const title = input.title.trim();
  if (!title) return "Give the page a title.";
  if (title.length > RESERVATION_LIMITS.title) return `Keep the title to ${RESERVATION_LIMITS.title} characters.`;
  if (input.description.length > RESERVATION_LIMITS.description) return `Keep the description to ${RESERVATION_LIMITS.description} characters.`;
  if (input.policy.length > RESERVATION_LIMITS.policy) return `Keep the policy to ${RESERVATION_LIMITS.policy} characters.`;
  if (!isReservationMode(input.mode)) return "Choose whether it books time slots or nights.";
  if (input.resourceIds.length > RESERVATION_LIMITS.resources) return `A page can offer ${RESERVATION_LIMITS.resources} resources at most.`;
  if (new Set(input.resourceIds).size !== input.resourceIds.length) return "Each resource once.";
  const hours = parseHours(input.hours);
  if (!hours.ok) return hours.error;
  if (input.mode === "SLOT") {
    if (!(SLOT_LENGTHS as readonly number[]).includes(input.durationMinutes)) return "Choose how long a booking holds a table.";
    if (!(STEPS as readonly number[]).includes(input.stepMinutes)) return "Choose how often a booking may start.";
    if (!Number.isInteger(input.bufferMinutes) || input.bufferMinutes < 0 || input.bufferMinutes > 120) return "The gap kept after each booking is 0 to 120 minutes.";
  } else {
    if (!TIME.test(input.checkInTime) || !TIME.test(input.checkOutTime)) return "Set the check-in and check-out times.";
    if (!Number.isInteger(input.maxNights) || input.maxNights < 1 || input.maxNights > 60) return "A stay booked online is 1 to 60 nights.";
  }
  if (!Number.isInteger(input.daysAhead) || input.daysAhead < 1 || input.daysAhead > 365) return "It can be booked 1 to 365 days ahead.";
  if (!Number.isInteger(input.minNoticeMinutes) || input.minNoticeMinutes < 0 || input.minNoticeMinutes > 20160) return "The notice is 0 minutes to 14 days.";
  if (!Number.isInteger(input.maxPartySize) || input.maxPartySize < 1 || input.maxPartySize > RESERVATION_LIMITS.party) return `The largest party booked online is 1 to ${RESERVATION_LIMITS.party}.`;
  if (input.depositPerPerson !== null && (!Number.isFinite(input.depositPerPerson) || input.depositPerPerson <= 0 || input.depositPerPerson > 100_000)) return "The deposit per person is more than 0 and at most ₹1,00,000 — or none.";
  return null;
}

/** A resource as the engine needs it. `hours`: its own, or null for the page's. */
export type Bookable = { id: string; name: string; capacity: number; minParty: number; sortOrder: number; hours: WeekHours | null };

/**
 * Whether a resource takes a party. Online, never one too small for it (a table for six isn't given to one); staff may
 * seat anybody it holds.
 */
export function fits(r: Pick<Bookable, "capacity" | "minParty">, party: number, by: "guest" | "staff" = "guest"): boolean {
  if (!Number.isInteger(party) || party < 1 || party > r.capacity) return false;
  return by === "staff" || party >= r.minParty;
}

/** The order resources are offered in: the smallest that holds the party first, then as the place lists them. */
export function bestFirst<T extends Pick<Bookable, "capacity" | "sortOrder" | "name" | "id">>(resources: readonly T[]): T[] {
  return [...resources].sort((a, b) => a.capacity - b.capacity || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** Two times overlap, `gapMs` kept clear after the first — a table needs clearing before the next party. */
export function clashes(start: number, end: number, busy: readonly Busy[], gapMs: number): boolean {
  return busy.some((b) => start < b.end.getTime() + gapMs && end + gapMs > b.start.getTime());
}

export type PageRules = {
  hours: WeekHours;
  durationMinutes: number;
  stepMinutes: number;
  bufferMinutes: number;
  minNoticeMinutes: number;
  daysAhead: number;
};

/** The booking engine's rules for one resource: its own hours, or the page's. */
export function slotRulesFor(page: PageRules, resource: Pick<Bookable, "hours">): SlotRules {
  return {
    hours: resource.hours ?? page.hours,
    durationMinutes: page.durationMinutes,
    bufferMinutes: page.bufferMinutes,
    minNoticeHours: page.minNoticeMinutes / 60,
    daysAhead: page.daysAhead,
    stepMinutes: page.stepMinutes,
  };
}

/** The times each resource that fits the party can be booked (`openSlots` per resource, as booking pages do per host). */
export function resourceSlots(page: PageRules, resources: readonly Bookable[], busy: ReadonlyMap<string, Busy[]>, party: number, clock: Clock, now: Date, by: "guest" | "staff" = "guest") {
  return bestFirst(resources.filter((r) => fits(r, party, by))).map((r) => ({ id: r.id, slots: openSlots(slotRulesFor(page, r), busy.get(r.id) ?? [], clock, now) }));
}

/** The times a page offers a party: any resource free then, each time once, in order. */
export function partySlots(perResource: readonly { slots: Date[] }[]): Date[] {
  const all = new Map<number, Date>();
  for (const r of perResource) for (const s of r.slots) all.set(s.getTime(), s);
  return [...all.values()].sort((a, b) => a.getTime() - b.getTime());
}

/** Which resource a booking at `start` gets: the first free then, in `bestFirst` order. Null when none is. */
export function pickResource(start: Date, perResource: readonly { id: string; slots: Date[] }[]): string | null {
  return perResource.find((r) => r.slots.some((s) => s.getTime() === start.getTime()))?.id ?? null;
}

/** The ids of every resource free at `start` for `start..end`, in `bestFirst` order — the ones a booking may be held on. */
export function freeAt(start: Date, perResource: readonly { id: string; slots: Date[] }[]): string[] {
  return perResource.filter((r) => r.slots.some((s) => s.getTime() === start.getTime())).map((r) => r.id);
}

/** Times by day ("yyyy-mm-dd" in the workspace's zone), for a page to lay out. */
export function byDay(slots: readonly Date[], clock: Clock): { day: string; slots: string[] }[] {
  const days = new Map<string, string[]>();
  for (const s of slots) {
    const key = clock.dateKey(s);
    days.set(key, [...(days.get(key) ?? []), s.toISOString()]);
  }
  return [...days].map(([day, s]) => ({ day, slots: s }));
}

// ─── By the night ─────────────────────────────────────────────────────────────────────────────────

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** A stay: from the check-in day at check-in time to the check-out time `nights` days on. Null for a day that isn't one. */
export function stayRange(clock: Clock, checkInDay: string, nights: number, checkInTime: string, checkOutTime: string): { start: Date; end: Date } | null {
  if (!DAY_KEY.test(checkInDay) || !Number.isInteger(nights) || nights < 1) return null;
  const [y, m, d] = checkInDay.split("-").map(Number) as [number, number, number];
  if (!clock.startOfDay(checkInDay)) return null;
  // `clock.at` counts months from 0, as Date does; the day key from 1.
  const start = clock.at(y, m - 1, d, Number(checkInTime.slice(0, 2)), Number(checkInTime.slice(3, 5)));
  const end = clock.at(y, m - 1, d + nights, Number(checkOutTime.slice(0, 2)), Number(checkOutTime.slice(3, 5)));
  return end.getTime() > start.getTime() ? { start, end } : null;
}

/** The resources free for a whole stay, in `bestFirst` order. */
export function freeForStay<T extends Bookable>(resources: readonly T[], busy: ReadonlyMap<string, Busy[]>, start: Date, end: Date, party: number, by: "guest" | "staff" = "guest"): T[] {
  return bestFirst(resources.filter((r) => fits(r, party, by) && !clashes(start.getTime(), end.getTime(), busy.get(r.id) ?? [], 0)));
}

export type StayRules = { checkInTime: string; checkOutTime: string; minNoticeMinutes: number; daysAhead: number; maxNights: number };

/**
 * The check-in days a stay of `nights` can start on: from today (once the notice allows today's check-in) to `daysAhead`
 * on, with some room that fits the party free for every night of it.
 */
export function checkInDays(rules: StayRules, resources: readonly Bookable[], busy: ReadonlyMap<string, Busy[]>, party: number, nights: number, clock: Clock, now: Date): string[] {
  if (!Number.isInteger(nights) || nights < 1 || nights > rules.maxNights) return [];
  const earliest = now.getTime() + rules.minNoticeMinutes * 60_000;
  const today = clock.parts(now);
  const out: string[] = [];
  for (let offset = 0; offset <= rules.daysAhead; offset++) {
    const day = clock.dateKey(clock.midnight(today.year, today.month, today.day + offset));
    const stay = stayRange(clock, day, nights, rules.checkInTime, rules.checkOutTime);
    if (!stay || stay.start.getTime() < earliest) continue;
    if (freeForStay(resources, busy, stay.start, stay.end, party).length) out.push(day);
  }
  return out;
}

// ─── Covers ───────────────────────────────────────────────────────────────────────────────────────

/** The states whose people came: covers are the guests seated, at the table now or gone home. */
export const CAME: readonly ReservationState[] = ["SEATED", "COMPLETED"];

/** People seated per day (the workspace's days), and how many parties. */
export function coversByDay(rows: readonly { startsAt: Date; partySize: number; status: ReservationState }[], clock: Clock): { day: string; covers: number; parties: number }[] {
  const days = new Map<string, { covers: number; parties: number }>();
  for (const r of rows) {
    if (!CAME.includes(r.status)) continue;
    const key = clock.dateKey(r.startsAt);
    const d = days.get(key) ?? { covers: 0, parties: 0 };
    d.covers += r.partySize;
    d.parties += 1;
    days.set(key, d);
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, d]) => ({ day, ...d }));
}

/** A party size from a form: a whole number of people, at least one. */
export function partyOf(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(String(v ?? "").trim());
  return Number.isInteger(n) && n >= 1 && n <= RESERVATION_LIMITS.party ? n : null;
}
