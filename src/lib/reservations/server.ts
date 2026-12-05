import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { notMigratedYet } from "@/lib/not-migrated";
import { callerKeyIp } from "@/lib/client-ip";
import { normalisePhone } from "@/lib/phone";
import { workspaceClock } from "@/lib/time/workspace";
import type { Clock } from "@/lib/time/zone";
import { tenantOrigin } from "@/lib/tenancy/resolve";
import { bookingCompanyName, knownZone } from "@/lib/booking/server";
import { openSlots, parseHours, type Busy, type WeekHours } from "@/lib/booking/rules";
import {
  HOLDING,
  KIND_WORDS,
  RESERVATION_LIMITS,
  byDay,
  canMove,
  checkInDays,
  clashes,
  freeAt,
  freeForStay,
  partyOf,
  partySlots,
  resourceSlots,
  stateLabel,
  stayRange,
  takesTime,
  type Bookable,
  type PageRules,
  type ReservationMode,
  type ReservationState,
} from "@/lib/reservations/rules";
import { emitReservation } from "@/lib/reservations/events";
import { linkGuest } from "@/lib/reservations/guests";
import { askDeposit, dropDeposit } from "@/lib/reservations/deposits";
import { sendReservationMessage } from "@/lib/reservations/messages";
import { tellDesk, tellWaitlist } from "@/lib/reservations/notify";

/**
 * Reservations, against the database (src/lib/reservations/rules.ts has the rules). A public page offers its resources'
 * free times to a party; a booking is held on the best-fitting free resource under that resource's advisory lock, so two
 * guests can't take one table, and is counted under the page's lock first, so a burst can't all read "under the limit"
 * (both as booking pages do, src/lib/booking/server.ts). Staff take, move and seat reservations from the day view; each
 * change that takes a time again is held under the same lock.
 */

const DAY = 86_400_000;
const MINUTE = 60_000;

export const PAGE_SELECT = {
  id: true,
  slug: true,
  title: true,
  description: true,
  mode: true,
  resourceIds: true,
  hours: true,
  durationMinutes: true,
  stepMinutes: true,
  bufferMinutes: true,
  daysAhead: true,
  minNoticeMinutes: true,
  maxPartySize: true,
  checkInTime: true,
  checkOutTime: true,
  maxNights: true,
  waitlist: true,
  depositPerPerson: true,
  policy: true,
  active: true,
  createdById: true,
} as const;

export type PageRow = Prisma.ReservationPageGetPayload<{ select: typeof PAGE_SELECT }>;

/** A page in use, by its address — null for anything else, a workspace without the tables included. */
export async function reservationPageBySlug(slug: string): Promise<PageRow | null> {
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(slug)) return null;
  try {
    const page = await db.reservationPage.findUnique({ where: { slug }, select: PAGE_SELECT });
    return page?.active ? page : null;
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

const hoursOf = (raw: unknown): WeekHours | null => {
  if (raw === null || raw === undefined) return null;
  const parsed = parseHours(raw);
  return parsed.ok ? parsed.hours : null;
};

/** A page's rules for the engine. Null when its hours can't be used. */
export function pageRules(page: PageRow): PageRules | null {
  const hours = hoursOf(page.hours);
  if (!hours) return null;
  return { hours, durationMinutes: page.durationMinutes, stepMinutes: page.stepMinutes, bufferMinutes: page.bufferMinutes, minNoticeMinutes: page.minNoticeMinutes, daysAhead: page.daysAhead };
}

/** What a page offers: the resources it lists (active), or every active, online one of its mode. */
export async function bookablesOf(page: Pick<PageRow, "mode" | "resourceIds">): Promise<Bookable[]> {
  const rows = await db.resource.findMany({
    where: { active: true, mode: page.mode, ...(page.resourceIds.length ? { id: { in: page.resourceIds } } : { online: true }) },
    select: { id: true, name: true, capacity: true, minParty: true, sortOrder: true, hours: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return rows.map((r) => ({ ...r, hours: hoursOf(r.hours) }));
}

/** What each resource holds between two moments: its booked and seated reservations. */
export async function busyOf(resourceIds: readonly string[], from: Date, to: Date, except?: string): Promise<Map<string, Busy[]>> {
  const out = new Map<string, Busy[]>(resourceIds.map((id) => [id, []]));
  if (!resourceIds.length) return out;
  const rows = await db.reservation.findMany({
    where: { resourceId: { in: [...resourceIds] }, status: { in: [...HOLDING] }, startsAt: { lt: to }, endsAt: { gt: from }, ...(except ? { id: { not: except } } : {}) },
    select: { resourceId: true, startsAt: true, endsAt: true },
  });
  for (const r of rows) if (r.resourceId) out.get(r.resourceId)?.push({ start: r.startsAt, end: r.endsAt });
  return out;
}

/** Each resource of a page that fits the party, with its free times — the engine's view. `except`: a reservation moving. */
export async function slotsFor(page: PageRow, party: number, clock: Clock, now: Date, except?: string) {
  const rules = pageRules(page);
  if (!rules) return [];
  const resources = await bookablesOf(page);
  const busy = await busyOf(
    resources.map((r) => r.id),
    new Date(now.getTime() - DAY),
    new Date(now.getTime() + (page.daysAhead + 2) * DAY),
    except,
  );
  return resourceSlots(rules, resources, busy, party, clock, now);
}

/** Every time a page could start a booking, free or not — what a waitlist entry may ask for. */
export function waitTimes(page: PageRow, clock: Clock, now: Date): Date[] {
  const rules = pageRules(page);
  if (!rules) return [];
  return openSlots({ hours: rules.hours, durationMinutes: rules.durationMinutes, bufferMinutes: 0, minNoticeHours: rules.minNoticeMinutes / 60, daysAhead: rules.daysAhead, stepMinutes: rules.stepMinutes }, [], clock, now);
}

export type PublicReservationPage = {
  slug: string;
  ourName: string;
  title: string;
  description: string | null;
  policy: string | null;
  mode: ReservationMode;
  /** What it books, in words: "table", "room". */
  what: string;
  zone: string;
  party: number;
  maxPartySize: number;
  durationMinutes: number;
  waitlist: boolean;
  /** Per person, when a deposit is asked online. */
  depositPerPerson: number | null;
  /** Time slots: the free times for this party, by day. */
  days: { day: string; slots: string[] }[];
  /** Time slots: every time a booking could start, by day — for the waitlist. Empty without one. */
  waitDays: { day: string; slots: string[] }[];
  /** Nights: the check-in days a stay of `nights` can start, and its rules. */
  nights: number;
  maxNights: number;
  checkInDays: string[];
  checkInTime: string;
  checkOutTime: string;
};

/** What a kind of resource is called on a page: the kind most of its resources are. */
async function whatOf(page: PageRow): Promise<string> {
  const kinds = await db.resource.groupBy({
    by: ["kind"],
    where: { active: true, mode: page.mode, ...(page.resourceIds.length ? { id: { in: page.resourceIds } } : { online: true }) },
    _count: { _all: true },
  });
  const top = kinds.sort((a, b) => b._count._all - a._count._all)[0]?.kind;
  return (top ? KIND_WORDS[top].one : page.mode === "NIGHTS" ? "Room" : "Table").toLowerCase();
}

const depositOn = async (page: PageRow) => {
  const { depositsReady } = await import("@/lib/reservations/hooks");
  return page.depositPerPerson && depositsReady() ? Number(page.depositPerPerson) : null;
};

/** What the public page shows for a party (and, by the night, a stay of so many nights). Null when there is no such page. */
export async function publicReservationPage(slug: string, partyGiven?: unknown, nightsGiven?: unknown, now = new Date()): Promise<PublicReservationPage | null> {
  const page = await reservationPageBySlug(slug);
  if (!page) return null;
  const party = Math.min(partyOf(partyGiven) ?? Math.min(2, page.maxPartySize), page.maxPartySize);
  const nights = Math.min(partyOf(nightsGiven) ?? 1, page.maxNights);
  const [clock, ourName, what, deposit] = await Promise.all([workspaceClock(), bookingCompanyName(), whatOf(page), depositOn(page)]);
  const base = {
    slug: page.slug,
    ourName,
    title: page.title,
    description: page.description,
    policy: page.policy,
    mode: page.mode,
    what,
    zone: clock.zone,
    party,
    maxPartySize: page.maxPartySize,
    durationMinutes: page.durationMinutes,
    waitlist: page.waitlist,
    depositPerPerson: deposit,
    nights,
    maxNights: page.maxNights,
    checkInTime: page.checkInTime,
    checkOutTime: page.checkOutTime,
  };
  if (page.mode === "NIGHTS") {
    const resources = await bookablesOf(page);
    const busy = await busyOf(resources.map((r) => r.id), new Date(now.getTime() - DAY), new Date(now.getTime() + (page.daysAhead + page.maxNights + 2) * DAY));
    const days = checkInDays({ checkInTime: page.checkInTime, checkOutTime: page.checkOutTime, minNoticeMinutes: page.minNoticeMinutes, daysAhead: page.daysAhead, maxNights: page.maxNights }, resources, busy, party, nights, clock, now);
    return { ...base, days: [], waitDays: [], checkInDays: days };
  }
  const per = await slotsFor(page, party, clock, now);
  return { ...base, days: byDay(partySlots(per), clock), waitDays: page.waitlist ? byDay(waitTimes(page, clock, now), clock) : [], checkInDays: [] };
}

// ─── Booking ──────────────────────────────────────────────────────────────────────────────────────

export const hashReservationToken = (token: string) => createHash("sha256").update(`reservation-manage:${token}`).digest("hex");

/** The change-or-cancel address for a reservation, on this workspace's own address. */
export async function reservationManageUrl(token: string): Promise<string> {
  return `${await tenantOrigin()}/reserve/manage/${token}`;
}

/** How many reservations one address may make, and one page take, an hour (as booking pages count theirs). */
const RATE = { perSource: 6, perPage: 200, windowMs: 60 * MINUTE } as const;
const HELD_CEILING_FACTOR = 10;
/** One phone number, one page, a day. */
export const GUEST_RESERVATIONS_PER_DAY = 3;
const TOO_MANY = "Too many bookings just now. Try again in a little while.";
const TAKEN = "That time has just been taken. Choose another.";

const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim().slice(0, max);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A guest's phone, kept as numbers are ("+91 98765 43210"); null when it has too few digits to be one. */
export function guestPhone(v: unknown): string | null {
  const raw = clean(v, RESERVATION_LIMITS.phone);
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return normalisePhone(raw, "IN") || null;
}

/** The digits of a phone, for finding it whichever way it was typed. */
export const phoneDigits = (phone: string) => phone.replace(/\D/g, "");

export type ReserveInput = {
  /** Time slots: the ISO start chosen. */
  start?: string;
  /** Nights: the check-in day ("yyyy-mm-dd") and how many nights. */
  day?: string;
  nights?: number | string;
  party: number | string;
  name: string;
  phone: string;
  email?: string;
  notes?: string;
  zone?: string;
  /** Agreed to updates about it on WhatsApp, and to offers. */
  whatsapp?: boolean;
  marketing?: boolean;
  /** Nothing free then: put me on the waitlist. */
  waitlist?: boolean;
};

export type Reserved = {
  ref: string;
  status: ReservationState;
  when: string;
  party: number;
  /** The resource it was given — "Table T4" — or null on the waitlist. */
  resource: string | null;
  /** The secret part of the change-or-cancel link — the guest's alone, never stored as it is. */
  manage: string;
  /** Where to pay the deposit, when one is asked. */
  payUrl: string | null;
  deposit: number | null;
};

export const reservationRef = (seq: number) => `R-${seq}`;

type GuestTyped = Pick<ReserveInput, "name" | "email" | "notes"> & { phone?: string | null };
type Guest<Phone> = { ok: true; name: string; phone: Phone; email: string | null; notes: string | null };

/**
 * What the guest typed, checked. A guest booking for themselves must give a phone; staff may leave it empty (a walk-in,
 * a regular known by name), but a phone they do type must be one.
 */
function guestOf(input: GuestTyped): Guest<string> | { ok: false; error: string };
function guestOf(input: GuestTyped, phoneOptional: true): Guest<string | null> | { ok: false; error: string };
function guestOf(input: GuestTyped, phoneOptional = false): Guest<string | null> | { ok: false; error: string } {
  const name = clean(input.name, RESERVATION_LIMITS.name);
  if (!name) return { ok: false, error: "Enter your name." };
  const phoneTyped = clean(input.phone, RESERVATION_LIMITS.phone);
  const phone = phoneTyped ? guestPhone(phoneTyped) : null;
  if (!phone && !(phoneOptional && !phoneTyped)) return { ok: false, error: phoneOptional ? "Check the phone number." : "Enter your phone number — we'll reach you on it about the booking." };
  const email = clean(input.email, RESERVATION_LIMITS.email).toLowerCase();
  if (email && !EMAIL.test(email)) return { ok: false, error: "Check your email address, or leave it empty." };
  const notes = clean(input.notes, RESERVATION_LIMITS.notes);
  return { ok: true, name, phone, email: email || null, notes: notes || null };
}

/** When a reservation is, in words: "Fri, 12 Dec 2026, 8:00 pm" — or "12 Dec → 14 Dec 2026 (2 nights)". */
export function whenOf(clock: Clock, r: { startsAt: Date; endsAt: Date; mode: ReservationMode; nights: number | null }): string {
  if (r.mode === "NIGHTS") {
    const nights = r.nights ?? Math.max(1, clock.daysBetween(r.startsAt, r.endsAt));
    return `${clock.date(r.startsAt)} → ${clock.date(r.endsAt)} (${nights} night${nights === 1 ? "" : "s"})`;
  }
  return clock.dateTime(r.startsAt);
}

/**
 * Holds a time on the first of `candidates` (in best-fit order) still free under its lock, or none. Each candidate's lock
 * is taken in that same order by everybody, so two holds never wait on each other in a circle.
 */
async function holdFirstFree(
  tx: Prisma.TransactionClient,
  candidates: readonly string[],
  start: Date,
  end: Date,
  gapMs: number,
  create: (resourceId: string) => Promise<{ id: string; reservationSeq: number }>,
  except?: string,
): Promise<{ id: string; reservationSeq: number; resourceId: string } | null> {
  for (const resourceId of candidates) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`reservation:${resourceId}`}))`;
    const near = await tx.reservation.findMany({
      where: { resourceId, status: { in: [...HOLDING] }, startsAt: { lt: new Date(end.getTime() + gapMs) }, endsAt: { gt: new Date(start.getTime() - gapMs) }, ...(except ? { id: { not: except } } : {}) },
      select: { startsAt: true, endsAt: true },
    });
    if (clashes(start.getTime(), end.getTime(), near.map((n) => ({ start: n.startsAt, end: n.endsAt })), gapMs)) continue;
    return { ...(await create(resourceId)), resourceId };
  }
  return null;
}

/**
 * Books a page for a guest: the time checked again now, held on the smallest free resource that fits the party under its
 * lock, counted under the page's lock first. Nothing free and the guest asked for it: a waitlist entry instead. Then the
 * guest is linked to a customer (session A's walk-ins, once there), a deposit asked when the page wants one, the desk
 * told and the guest sent the confirmation. `source` is where the request came from — only its hash is kept.
 */
export async function reserve(slug: string, input: ReserveInput, source: string | null, now = new Date()): Promise<({ ok: true } & Reserved) | { ok: false; error: string }> {
  const page = await reservationPageBySlug(slug);
  if (!page) return { ok: false, error: "This page isn't taking reservations." };
  const guest = guestOf(input);
  if (!guest.ok) return guest;
  const party = partyOf(input.party);
  if (!party || party > page.maxPartySize) return { ok: false, error: `Choose how many people — up to ${page.maxPartySize} online. For more, call us.` };
  const zone = knownZone(input.zone);
  const clock = await workspaceClock();

  // When: a slot, or a run of nights.
  let start: Date;
  let end: Date;
  let nights: number | null = null;
  let candidates: string[] = [];
  if (page.mode === "NIGHTS") {
    nights = partyOf(input.nights);
    if (!nights || nights > page.maxNights) return { ok: false, error: `Choose 1 to ${page.maxNights} nights.` };
    const stay = stayRange(clock, String(input.day ?? ""), nights, page.checkInTime, page.checkOutTime);
    if (!stay) return { ok: false, error: "Choose a check-in day." };
    if (stay.start.getTime() < now.getTime() + page.minNoticeMinutes * MINUTE || stay.start.getTime() > now.getTime() + (page.daysAhead + 1) * DAY) return { ok: false, error: "That day can't be booked online. Choose another." };
    ({ start, end } = stay);
    const resources = await bookablesOf(page);
    const busy = await busyOf(resources.map((r) => r.id), new Date(start.getTime() - DAY), new Date(end.getTime() + DAY));
    candidates = freeForStay(resources, busy, start, end, party).map((r) => r.id);
  } else {
    start = new Date(String(input.start ?? ""));
    if (Number.isNaN(start.getTime())) return { ok: false, error: "Choose a time." };
    end = new Date(start.getTime() + page.durationMinutes * MINUTE);
    candidates = freeAt(start, await slotsFor(page, party, clock, now));
  }

  const waitlisting = !candidates.length && !!input.waitlist && page.waitlist;
  if (!candidates.length && !waitlisting) return { ok: false, error: page.mode === "NIGHTS" ? "Nothing is free for those nights just now. Choose other dates." : TAKEN };
  if (waitlisting && page.mode === "SLOT" && !waitTimes(page, clock, now).some((t) => t.getTime() === start.getTime())) return { ok: false, error: "Choose a time we're open." };

  const callerKnown = !!source;
  const sourceHash = createHash("sha256").update(`${source ? callerKeyIp(source) : "unknown"}:${page.id}`).digest("hex").slice(0, 32);
  const since = new Date(Date.now() - RATE.windowMs);
  const tooMany = async (client: Pick<typeof db, "reservation">) => {
    if (callerKnown && (await client.reservation.count({ where: { pageId: page.id, sourceHash, createdAt: { gte: since } } })) >= RATE.perSource) return true;
    const onPage = await client.reservation.count({ where: { pageId: page.id, source: "ONLINE", createdAt: { gte: since } } });
    if (onPage < RATE.perPage) return false;
    return !callerKnown || onPage >= RATE.perPage * HELD_CEILING_FACTOR;
  };
  if (await tooMany(db)) return { ok: false, error: TOO_MANY };
  const byPhone = await db.reservation.count({ where: { pageId: page.id, guestPhone: guest.phone, createdAt: { gte: new Date(Date.now() - DAY) } } });
  if (byPhone >= GUEST_RESERVATIONS_PER_DAY) return { ok: false, error: "This phone number has booked as often as it can today. Call us to book more." };

  const token = randomBytes(24).toString("base64url");
  const consent = { whatsapp: !!input.whatsapp, marketing: !!input.marketing, how: "FORM" as const };
  const data = (resourceId: string | null) => ({
    pageId: page.id,
    resourceId,
    mode: page.mode,
    status: (resourceId ? "BOOKED" : "WAITLIST") as ReservationState,
    source: "ONLINE" as const,
    startsAt: start,
    endsAt: end,
    nights,
    partySize: party,
    guestName: guest.name,
    guestPhone: guest.phone,
    guestEmail: guest.email,
    guestConsent: consent,
    notes: guest.notes,
    zone,
    tokenHash: hashReservationToken(token),
    sourceHash,
  });
  const gapMs = page.mode === "SLOT" ? page.bufferMinutes * MINUTE : 0;
  const made = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`reservation-rate:${page.id}`}))`;
    if (await tooMany(tx)) return "busy" as const;
    const row = waitlisting
      ? { ...(await tx.reservation.create({ data: data(null), select: { id: true, reservationSeq: true } })), resourceId: null }
      : await holdFirstFree(tx, candidates, start, end, gapMs, (resourceId) => tx.reservation.create({ data: data(resourceId), select: { id: true, reservationSeq: true } }));
    // A waitlist entry isn't a booking yet: it starts "made" when staff give it a table.
    if (row && !waitlisting) await emitReservation(tx, "reservation.made", row.id, null);
    return row;
  });
  if (made === "busy") return { ok: false, error: TOO_MANY };
  if (!made) return { ok: false, error: page.mode === "NIGHTS" ? "Those nights have just been taken. Choose other dates." : TAKEN };

  const resource = made.resourceId ? await db.resource.findUnique({ where: { id: made.resourceId }, select: { name: true, kind: true } }) : null;
  const when = whenOf(clock, { startsAt: start, endsAt: end, mode: page.mode, nights });
  // The guest as a customer (session A's walk-ins), a deposit when the page asks one — neither ever fails the booking.
  const linked = await linkGuest(made.id, null).catch((err) => {
    console.error("[reservations] linking the guest failed", err instanceof Error ? err.message : err);
    return null;
  });
  const deposit = made.resourceId && page.depositPerPerson ? await askDeposit(made.id, Number(page.depositPerPerson) * party, page.createdById).catch(() => null) : null;
  await tellDesk(
    waitlisting ? `${guest.name} joined the waitlist` : `${guest.name} reserved ${resource ? `${KIND_WORDS[resource.kind].one.toLowerCase()} ${resource.name}` : "online"}`,
    `${when} · ${party} ${party === 1 ? "person" : "people"}${guest.notes ? ` · “${guest.notes.slice(0, 200)}”` : ""}`,
    `/reservations?day=${clock.dateKey(start)}`,
  );
  await recordAudit({
    userId: page.createdById,
    action: "CREATE",
    entityType: "Reservation",
    entityId: made.id,
    entityLabel: `${reservationRef(made.reservationSeq)}: ${guest.name}, ${party} on ${when}${waitlisting ? " (waitlist)" : ""}`,
    subject: { companyId: linked?.companyId ?? null },
  });
  if (!waitlisting) await sendReservationMessage("confirmed", made.id, { manage: token }).catch(() => null);
  return {
    ok: true,
    ref: reservationRef(made.reservationSeq),
    status: waitlisting ? "WAITLIST" : "BOOKED",
    when,
    party,
    resource: resource ? `${KIND_WORDS[resource.kind].one} ${resource.name}` : null,
    manage: token,
    payUrl: deposit?.payUrl ?? null,
    deposit: deposit?.amount ?? null,
  };
}

// ─── Staff ────────────────────────────────────────────────────────────────────────────────────────

export const RESERVATION_SELECT = {
  id: true,
  reservationSeq: true,
  pageId: true,
  resourceId: true,
  mode: true,
  status: true,
  source: true,
  startsAt: true,
  endsAt: true,
  nights: true,
  partySize: true,
  guestName: true,
  guestPhone: true,
  guestEmail: true,
  companyId: true,
  contactId: true,
  notes: true,
  staffNotes: true,
  depositDue: true,
  depositRef: true,
  depositPaidAt: true,
  seatedAt: true,
  completedAt: true,
  noShowAt: true,
  cancelledAt: true,
  cancelledBy: true,
  cancelReason: true,
  createdAt: true,
  resource: { select: { name: true, kind: true, area: true } },
  page: { select: { title: true } },
  company: { select: { companySeq: true } },
} as const;

export type ReservationRow = Prisma.ReservationGetPayload<{ select: typeof RESERVATION_SELECT }>;

export type ReservationView = {
  id: string;
  ref: string;
  mode: ReservationMode;
  status: ReservationState;
  statusLabel: string;
  source: "ONLINE" | "STAFF" | "WALK_IN";
  startsAt: string;
  endsAt: string;
  nights: number | null;
  when: string;
  time: string;
  partySize: number;
  resourceId: string | null;
  resource: string | null;
  area: string | null;
  page: string | null;
  guestName: string;
  guestPhone: string | null;
  guestEmail: string | null;
  companySeq: number | null;
  notes: string | null;
  staffNotes: string | null;
  deposit: { due: number; paid: boolean } | null;
  cancelReason: string | null;
  /** Booked, its start more than a quarter of an hour gone, nobody seated. */
  late: boolean;
};

export function viewOf(r: ReservationRow, clock: Clock, now = new Date()): ReservationView {
  return {
    id: r.id,
    ref: reservationRef(r.reservationSeq),
    mode: r.mode,
    status: r.status,
    statusLabel: stateLabel(r.status, r.mode),
    source: r.source,
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    nights: r.nights,
    when: whenOf(clock, r),
    time: r.mode === "NIGHTS" ? clock.date(r.startsAt) : clock.time(r.startsAt),
    partySize: r.partySize,
    resourceId: r.resourceId,
    resource: r.resource ? r.resource.name : null,
    area: r.resource?.area ?? null,
    page: r.page?.title ?? null,
    guestName: r.guestName,
    guestPhone: r.guestPhone,
    guestEmail: r.guestEmail,
    companySeq: r.company?.companySeq ?? null,
    notes: r.notes,
    staffNotes: r.staffNotes,
    deposit: r.depositDue ? { due: Number(r.depositDue), paid: !!r.depositPaidAt } : null,
    cancelReason: r.cancelReason,
    late: r.status === "BOOKED" && r.mode === "SLOT" && now.getTime() > r.startsAt.getTime() + 15 * MINUTE,
  };
}

export type StaffReservationInput = {
  resourceId?: string | null;
  /** Time slots: "yyyy-mm-ddThh:mm" in the workspace's zone, and how long. */
  at?: string;
  durationMinutes?: number;
  /** Nights: the check-in day and how many. */
  day?: string;
  nights?: number;
  party: number;
  name: string;
  phone?: string;
  email?: string;
  notes?: string;
  staffNotes?: string;
  /** Seat them now: somebody at the door without a booking. */
  walkIn?: boolean;
  /** What the guest agreed to when asked at the desk or on the phone — recorded as said aloud. */
  whatsapp?: boolean;
  marketing?: boolean;
};

/** The defaults staff bookings follow where no page says otherwise. */
async function staffDefaults(mode: ReservationMode) {
  const page = await db.reservationPage.findFirst({ where: { mode, active: true }, orderBy: { createdAt: "asc" }, select: { durationMinutes: true, bufferMinutes: true, checkInTime: true, checkOutTime: true } });
  return { durationMinutes: page?.durationMinutes ?? 90, bufferMinutes: page?.bufferMinutes ?? 0, checkInTime: page?.checkInTime ?? "14:00", checkOutTime: page?.checkOutTime ?? "11:00" };
}

type Timed = { start: Date; end: Date; nights: number | null; mode: ReservationMode };

/** When a staff booking is, from what was typed. */
async function staffTime(input: StaffReservationInput, mode: ReservationMode, clock: Clock): Promise<Timed | { error: string }> {
  const d = await staffDefaults(mode);
  if (mode === "NIGHTS") {
    const nights = Number(input.nights ?? 1);
    if (!Number.isInteger(nights) || nights < 1 || nights > 365) return { error: "A stay is 1 to 365 nights." };
    const stay = stayRange(clock, String(input.day ?? ""), nights, d.checkInTime, d.checkOutTime);
    if (!stay) return { error: "Choose the check-in day." };
    return { ...stay, nights, mode };
  }
  const start = clock.parseInput(String(input.at ?? ""));
  if (!start) return { error: "Choose the day and time." };
  const minutes = Number(input.durationMinutes ?? d.durationMinutes);
  if (!Number.isInteger(minutes) || minutes < 10 || minutes > 24 * 60) return { error: "A booking lasts 10 minutes to a day." };
  return { start, end: new Date(start.getTime() + minutes * MINUTE), nights: null, mode };
}

/**
 * Staff take a reservation, or seat somebody who walked in: on the resource chosen, or the smallest free one that holds
 * the party; held under its lock. Staff may give a table to a party smaller than it's offered to online.
 */
export async function createReservation(input: StaffReservationInput, userId: string, now = new Date()): Promise<{ ok: true; id: string; ref: string } | { ok: false; error: string }> {
  const guest = guestOf({ name: input.name, phone: input.phone, email: input.email, notes: input.notes }, true);
  if (!guest.ok) return guest;
  const phone = guest.phone;
  const party = partyOf(input.party);
  if (!party) return { ok: false, error: `Choose how many people, 1 to ${RESERVATION_LIMITS.party}.` };
  const clock = await workspaceClock();
  const chosen = input.resourceId ? await db.resource.findUnique({ where: { id: input.resourceId }, select: { id: true, mode: true, capacity: true, active: true, name: true } }) : null;
  if (input.resourceId && (!chosen || !chosen.active)) return { ok: false, error: "That resource isn't in use any more." };
  if (chosen && party > chosen.capacity) return { ok: false, error: `${chosen.name} holds ${chosen.capacity} at most.` };
  const mode: ReservationMode = chosen?.mode ?? (input.day ? "NIGHTS" : "SLOT");
  let timed: Timed | { error: string };
  if (input.walkIn && mode === "SLOT" && !input.at) {
    const d = await staffDefaults("SLOT");
    timed = { start: now, end: new Date(now.getTime() + Number(input.durationMinutes ?? d.durationMinutes) * MINUTE), nights: null, mode };
  } else timed = await staffTime(input, mode, clock);
  if ("error" in timed) return { ok: false, error: timed.error };
  const { start, end } = timed;
  const gapMs = mode === "SLOT" ? (await staffDefaults("SLOT")).bufferMinutes * MINUTE : 0;

  let candidates: string[];
  if (chosen) candidates = [chosen.id];
  else {
    const all = await db.resource.findMany({ where: { active: true, mode, capacity: { gte: party } }, select: { id: true, name: true, capacity: true, minParty: true, sortOrder: true }, orderBy: [{ capacity: "asc" }, { sortOrder: "asc" }] });
    const busy = await busyOf(all.map((r) => r.id), new Date(start.getTime() - DAY), new Date(end.getTime() + DAY));
    candidates = all.filter((r) => !clashes(start.getTime(), end.getTime(), busy.get(r.id) ?? [], gapMs)).map((r) => r.id);
    if (!candidates.length) return { ok: false, error: `Nothing that holds ${party} is free then.` };
  }

  const status: ReservationState = input.walkIn ? "SEATED" : "BOOKED";
  const staffNotes = clean(input.staffNotes, RESERVATION_LIMITS.staffNotes) || null;
  const made = await db.$transaction(async (tx) => {
    const row = await holdFirstFree(tx, candidates, start, end, gapMs, (resourceId) =>
      tx.reservation.create({
        data: {
          resourceId,
          mode,
          status,
          source: input.walkIn ? "WALK_IN" : "STAFF",
          startsAt: start,
          endsAt: end,
          nights: timed.nights,
          partySize: party,
          guestName: guest.name,
          guestPhone: phone,
          guestEmail: guest.email,
          guestConsent: phone ? { whatsapp: !!input.whatsapp, marketing: !!input.marketing, how: "VERBAL" } : Prisma.JsonNull,
          notes: guest.notes,
          staffNotes,
          seatedAt: input.walkIn ? now : null,
          createdById: userId,
        },
        select: { id: true, reservationSeq: true },
      }),
    );
    if (row) await emitReservation(tx, "reservation.made", row.id, userId);
    return row;
  });
  if (!made) return { ok: false, error: chosen ? `${chosen.name} is taken then. Choose another time or table.` : `Nothing that holds ${party} is free then.` };
  if (phone) await linkGuest(made.id, userId).catch(() => null);
  await recordAudit({ userId, action: "CREATE", entityType: "Reservation", entityId: made.id, entityLabel: `${reservationRef(made.reservationSeq)}: ${guest.name}, ${party} on ${whenOf(clock, { startsAt: start, endsAt: end, mode, nights: timed.nights })}${input.walkIn ? " (walk-in)" : ""}` });
  return { ok: true, id: made.id, ref: reservationRef(made.reservationSeq) };
}

/** Staff change a reservation: its guest and notes, and — held under the lock as a booking is — its time, party or resource. */
export async function updateReservation(id: string, input: StaffReservationInput, userId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await db.reservation.findUnique({ where: { id }, select: RESERVATION_SELECT });
  if (!r) return { ok: false, error: "That reservation can't be found." };
  const guest = guestOf({ name: input.name, phone: input.phone, email: input.email, notes: input.notes }, true);
  if (!guest.ok) return guest;
  const phone = guest.phone;
  const party = partyOf(input.party);
  if (!party) return { ok: false, error: `Choose how many people, 1 to ${RESERVATION_LIMITS.party}.` };
  const clock = await workspaceClock();
  const resourceId = input.resourceId === undefined ? r.resourceId : input.resourceId || null;
  const chosen = resourceId ? await db.resource.findUnique({ where: { id: resourceId }, select: { id: true, mode: true, capacity: true, name: true, active: true } }) : null;
  if (resourceId && !chosen) return { ok: false, error: "That resource can't be found." };
  if (chosen && chosen.mode !== r.mode) return { ok: false, error: `${chosen.name} is booked ${chosen.mode === "NIGHTS" ? "by the night" : "by time slot"} — choose one booked the same way.` };
  if (chosen && party > chosen.capacity) return { ok: false, error: `${chosen.name} holds ${chosen.capacity} at most.` };
  if (!resourceId && HOLDING.includes(r.status)) return { ok: false, error: "A booked reservation needs a table or room — or put it back on the waitlist by cancelling it." };
  const timed = input.at || input.day ? await staffTime(input, r.mode, clock) : { start: r.startsAt, end: r.endsAt, nights: r.nights, mode: r.mode };
  if ("error" in timed) return { ok: false, error: timed.error };
  const gapMs = r.mode === "SLOT" ? (await staffDefaults("SLOT")).bufferMinutes * MINUTE : 0;
  const staffNotes = clean(input.staffNotes, RESERVATION_LIMITS.staffNotes) || null;
  const data = {
    resourceId,
    startsAt: timed.start,
    endsAt: timed.end,
    nights: timed.nights,
    partySize: party,
    guestName: guest.name,
    guestPhone: phone,
    guestEmail: guest.email,
    notes: guest.notes,
    staffNotes,
  };
  const moved = timed.start.getTime() !== r.startsAt.getTime() || timed.end.getTime() !== r.endsAt.getTime() || resourceId !== r.resourceId;
  const done = await db.$transaction(async (tx) => {
    if (moved && resourceId && HOLDING.includes(r.status)) {
      const held = await holdFirstFree(tx, [resourceId], timed.start, timed.end, gapMs, async () => tx.reservation.update({ where: { id }, data, select: { id: true, reservationSeq: true } }), id);
      return !!held;
    }
    await tx.reservation.update({ where: { id }, data, select: { id: true } });
    return true;
  });
  if (!done) return { ok: false, error: `${chosen?.name ?? "It"} is taken then. Choose another time or table.` };
  if (phone && phone !== r.guestPhone) await linkGuest(id, userId).catch(() => null);
  await recordAudit({ userId, action: "UPDATE", entityType: "Reservation", entityId: id, entityLabel: `${reservationRef(r.reservationSeq)}: ${guest.name}, ${party} on ${whenOf(clock, { startsAt: timed.start, endsAt: timed.end, mode: r.mode, nights: timed.nights })}${chosen ? ` at ${chosen.name}` : ""}` });
  return { ok: true };
}

const STAMP: Partial<Record<ReservationState, "seatedAt" | "completedAt" | "noShowAt" | "cancelledAt">> = { SEATED: "seatedAt", COMPLETED: "completedAt", NO_SHOW: "noShowAt", CANCELLED: "cancelledAt" };

/**
 * Staff move a reservation along: seated, completed, a no-show, cancelled — or back a step. Taking a time again (a
 * cancellation restored, somebody off the waitlist) needs the resource free, under its lock; a waitlist entry needs one
 * given. Cancelled and no-show start their Automate triggers, and a deposit is handled as its terms say.
 */
export async function setReservationState(id: string, to: ReservationState, userId: string, opts: { reason?: string; resourceId?: string | null } = {}, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await db.reservation.findUnique({ where: { id }, select: { ...RESERVATION_SELECT, tokenHash: true } });
  if (!r) return { ok: false, error: "That reservation can't be found." };
  if (r.status === to) return { ok: true };
  if (!canMove(r.status, to)) return { ok: false, error: `A reservation that is ${stateLabel(r.status, r.mode).toLowerCase()} can't be marked ${stateLabel(to, r.mode).toLowerCase()}.` };
  const resourceId = opts.resourceId ?? r.resourceId;
  if (takesTime(r.status, to) && !resourceId) return { ok: false, error: `Choose a ${r.mode === "NIGHTS" ? "room" : "table"} for them first.` };
  const reason = clean(opts.reason, RESERVATION_LIMITS.reason) || null;
  const stamp = STAMP[to];
  const data: Prisma.ReservationUncheckedUpdateInput = {
    status: to,
    resourceId,
    ...(stamp ? { [stamp]: now } : {}),
    ...(to === "CANCELLED" ? { cancelledBy: "staff", cancelReason: reason } : {}),
    // Going back a step clears what the step stamped.
    ...(to === "BOOKED" ? { seatedAt: null, noShowAt: null, cancelledAt: null, cancelledBy: null, cancelReason: null } : {}),
    ...(to === "SEATED" ? { completedAt: null, noShowAt: null } : {}),
  };
  const gapMs = r.mode === "SLOT" ? (await staffDefaults("SLOT")).bufferMinutes * MINUTE : 0;
  const done = await db.$transaction(async (tx) => {
    let ok = true;
    if (takesTime(r.status, to)) ok = !!(await holdFirstFree(tx, [resourceId!], r.startsAt, r.endsAt, gapMs, () => tx.reservation.update({ where: { id }, data, select: { id: true, reservationSeq: true } }), id));
    else await tx.reservation.update({ where: { id }, data, select: { id: true } });
    if (ok && (to === "CANCELLED" || to === "NO_SHOW")) await emitReservation(tx, to === "CANCELLED" ? "reservation.cancelled" : "reservation.no_show", id, userId);
    if (ok && r.status === "WAITLIST" && (to === "BOOKED" || to === "SEATED")) await emitReservation(tx, "reservation.made", id, userId);
    return ok;
  });
  if (!done) return { ok: false, error: "That table or room is taken then. Choose another." };
  const clock = await workspaceClock();
  if (to === "CANCELLED" || to === "NO_SHOW") await dropDeposit(id, reason ?? (to === "NO_SHOW" ? "No-show" : "Cancelled by staff"), to === "NO_SHOW", userId).catch(() => null);
  if (to === "CANCELLED" && HOLDING.includes(r.status)) {
    await sendReservationMessage("cancelled", id).catch(() => null);
    await tellWaitlist(r.startsAt, r.mode).catch(() => null);
  }
  if (r.status === "WAITLIST" && to === "BOOKED") await sendReservationMessage("confirmed", id).catch(() => null);
  await recordAudit({ userId, action: "UPDATE", entityType: "Reservation", entityId: id, entityLabel: `${reservationRef(r.reservationSeq)}: ${r.guestName} — ${stateLabel(r.status, r.mode)} → ${stateLabel(to, r.mode)}${reason ? ` (${reason})` : ""}, ${whenOf(clock, r)}` });
  return { ok: true };
}

/** One day's reservations — every one that touches it, the waitlist included — in start order. */
export async function reservationsOn(day: string, clock: Clock): Promise<ReservationRow[]> {
  const from = clock.startOfDay(day);
  const to = clock.endOfDay(day);
  if (!from || !to) return [];
  return db.reservation.findMany({ where: { startsAt: { lt: to }, endsAt: { gt: from } }, select: RESERVATION_SELECT, orderBy: [{ startsAt: "asc" }, { reservationSeq: "asc" }], take: 2000 });
}

export type ListFilters = { from?: string; to?: string; status?: string; q?: string; page?: number };
export const LIST_PAGE_SIZE = 50;

/** Reservations a page at a time: between two days, of one state, by a guest's name, phone or number. */
export async function listReservations(filters: ListFilters, clock: Clock): Promise<{ rows: ReservationRow[]; total: number }> {
  const range = clock.dayRange(filters.from ?? null, filters.to ?? null);
  const q = clean(filters.q, 80);
  const digits = q.replace(/\D/g, "");
  const ref = /^r-?(\d+)$/i.exec(q)?.[1];
  const where: Prisma.ReservationWhereInput = {
    ...(range ? { startsAt: range } : {}),
    ...(filters.status && filters.status !== "ALL" ? { status: filters.status as ReservationState } : {}),
    ...(q
      ? {
          OR: [
            { guestName: { contains: q, mode: "insensitive" } },
            // Kept as "+91 98765 43210": a whole number matches as written; a few digits, within its last group.
            ...(digits.length >= 10 && guestPhone(q) ? [{ guestPhone: guestPhone(q)! }] : digits.length >= 4 ? [{ guestPhone: { contains: digits.slice(-5) } }] : []),
            ...(ref ? [{ reservationSeq: Number(ref) }] : []),
          ],
        }
      : {}),
  };
  const page = Math.max(1, Math.floor(Number(filters.page) || 1));
  const [rows, total] = await Promise.all([
    db.reservation.findMany({ where, select: RESERVATION_SELECT, orderBy: [{ startsAt: "desc" }], skip: (page - 1) * LIST_PAGE_SIZE, take: LIST_PAGE_SIZE }),
    db.reservation.count({ where }),
  ]);
  return { rows, total };
}

/** People seated per day between two instants — the covers report's numbers. */
export async function coversBetween(from: Date, to: Date): Promise<{ startsAt: Date; partySize: number; status: ReservationState }[]> {
  return db.reservation.findMany({ where: { startsAt: { gte: from, lt: to }, status: { in: ["SEATED", "COMPLETED"] } }, select: { startsAt: true, partySize: true, status: true } });
}
