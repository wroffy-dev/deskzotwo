"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { requireModuleAccess } from "@/lib/modules-access";
import { notMigratedYet } from "@/lib/not-migrated";
import { tenantOrigin } from "@/lib/tenancy/resolve";
import { workspaceClock } from "@/lib/time/workspace";
import { parseHours, type WeekHours } from "@/lib/booking/rules";
import {
  KIND_WORDS,
  RESERVATION_LIMITS,
  checkReservationPage,
  checkResource,
  coversByDay,
  isReservationState,
  type PageInput,
  type ReservationMode,
  type ReservationState,
  type ResourceInput,
  type ResourceKind,
} from "@/lib/reservations/rules";
import {
  LIST_PAGE_SIZE,
  PAGE_SELECT,
  coversBetween,
  createReservation,
  listReservations,
  reservationsOn,
  setReservationState,
  updateReservation,
  viewOf,
  type ReservationView,
  type StaffReservationInput,
} from "@/lib/reservations/server";
import { depositsReady } from "@/lib/reservations/hooks";
import type { ActionResult } from "@/actions/company";

/**
 * Reservations for the desk (owner, 5 Dec 2026 — src/lib/reservations): the day view by table or room, the list, taking
 * and changing reservations, and setting up the tables and public pages. Part of the "reservations" module; seeing is
 * `reservations.view`, taking and changing `reservations.manage`, setting up `reservations.setup`.
 */

type Right = "view" | "manage" | "setup";

async function holder(right: Right) {
  const user = await requireModuleAccess("reservations");
  return (await can(user.id, `reservations.${right}`)) ? user : null;
}

const NOT_ALLOWED: Record<Right, string> = {
  view: "You can't see reservations.",
  manage: "You can't take or change reservations.",
  setup: "You can't set up tables or reservation pages.",
};
const NOT_READY = "This workspace is still being updated. Try again in a minute.";

function refresh() {
  revalidatePath("/reservations");
  revalidatePath("/reservations/list");
  revalidatePath("/reservations/setup");
}

export type DayResource = { id: string; name: string; kind: ResourceKind; kindLabel: string; area: string | null; capacity: number; mode: ReservationMode };

export type ReservationDay = {
  day: string;
  today: string;
  label: string;
  zone: string;
  resources: DayResource[];
  reservations: ReservationView[];
  waitlist: ReservationView[];
  /** People seated that day (seated or completed), parties seated, and people still expected (booked). */
  covers: { seated: number; parties: number; expected: number; noShows: number };
  /** The span of the day the timeline draws, in minutes from midnight. */
  range: { from: number; to: number };
  canManage: boolean;
  canSetup: boolean;
};

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** One day for the desk: every table and room, what each holds that day, the waitlist, and the covers. */
export async function reservationDay(dayGiven?: string): Promise<ReservationDay | null> {
  const user = await holder("view");
  if (!user) return null;
  try {
    const clock = await workspaceClock();
    const today = clock.today();
    const day = dayGiven && DAY_KEY.test(dayGiven) && clock.startOfDay(dayGiven) ? dayGiven : today;
    const [resources, rows, pages, canManage, canSetup] = await Promise.all([
      db.resource.findMany({ where: { active: true }, orderBy: [{ mode: "asc" }, { area: "asc" }, { sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, kind: true, area: true, capacity: true, mode: true, hours: true } }),
      reservationsOn(day, clock),
      db.reservationPage.findMany({ where: { active: true, mode: "SLOT" }, select: { hours: true } }),
      can(user.id, "reservations.manage"),
      can(user.id, "reservations.setup"),
    ]);
    const views = rows.map((r) => viewOf(r, clock));
    // The timeline spans the day's opening hours (pages' and tables' own), and anything booked outside them.
    const start = clock.startOfDay(day)!;
    const weekday = String(clock.parts(start).weekday === 0 ? 7 : clock.parts(start).weekday) as keyof WeekHours;
    const spans: [string, string][] = [];
    for (const h of [...pages.map((p) => p.hours), ...resources.map((r) => r.hours)]) {
      const parsed = h ? parseHours(h) : null;
      if (parsed?.ok) spans.push(...parsed.hours[weekday]);
    }
    let from = spans.length ? Math.min(...spans.map((s) => minutesOf(s[0]))) : 9 * 60;
    let to = spans.length ? Math.max(...spans.map((s) => minutesOf(s[1]))) : 23 * 60;
    for (const r of rows) {
      if (r.mode !== "SLOT") continue;
      const a = Math.max(0, Math.round((r.startsAt.getTime() - start.getTime()) / 60_000));
      const b = Math.min(24 * 60, Math.round((r.endsAt.getTime() - start.getTime()) / 60_000));
      from = Math.min(from, a);
      to = Math.max(to, b);
    }
    from = Math.max(0, Math.floor(from / 60) * 60);
    to = Math.min(24 * 60, Math.ceil(to / 60) * 60);
    const seatedRows = rows.filter((r) => clock.dateKey(r.startsAt) === day);
    const covers = coversByDay(seatedRows, clock)[0];
    return {
      day,
      today,
      label: clock.dateTime(start).replace(/,\s*\d{1,2}:\d{2}\s*[ap]m$/i, ""),
      zone: clock.zone,
      resources: resources.map((r) => ({ id: r.id, name: r.name, kind: r.kind, kindLabel: KIND_WORDS[r.kind].one, area: r.area, capacity: r.capacity, mode: r.mode })),
      reservations: views.filter((v) => v.status !== "WAITLIST"),
      waitlist: views.filter((v) => v.status === "WAITLIST"),
      covers: {
        seated: covers?.covers ?? 0,
        parties: covers?.parties ?? 0,
        expected: seatedRows.filter((r) => r.status === "BOOKED").reduce((n, r) => n + r.partySize, 0),
        noShows: seatedRows.filter((r) => r.status === "NO_SHOW").length,
      },
      range: { from, to: Math.max(to, from + 60) },
      canManage,
      canSetup,
    };
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

export type ReservationListPage = { rows: ReservationView[]; total: number; page: number; pageSize: number; canManage: boolean };

/** Reservations a page at a time, newest first: between two days, of one state, by a guest's name, phone or number. */
export async function reservationList(filters?: { from?: string; to?: string; status?: string; q?: string; page?: number }): Promise<ReservationListPage | null> {
  const user = await holder("view");
  if (!user) return null;
  const clock = await workspaceClock();
  const f = filters ?? {};
  const { rows, total } = await listReservations({ ...f, status: f.status && (f.status === "ALL" || isReservationState(f.status)) ? f.status : "ALL" }, clock);
  return { rows: rows.map((r) => viewOf(r, clock)), total, page: Math.max(1, Math.floor(Number(f.page) || 1)), pageSize: LIST_PAGE_SIZE, canManage: await can(user.id, "reservations.manage") };
}

/** People seated per day between two days (at most a year) — the covers. */
export async function reservationCovers(fromDay: string, toDay: string): Promise<{ day: string; covers: number; parties: number }[] | null> {
  const user = await holder("view");
  if (!user) return null;
  const clock = await workspaceClock();
  const from = clock.startOfDay(String(fromDay ?? ""));
  const to = clock.endOfDay(String(toDay ?? ""));
  if (!from || !to || to.getTime() <= from.getTime() || to.getTime() - from.getTime() > 367 * 86_400_000) return [];
  return coversByDay(await coversBetween(from, to), clock);
}

/** Takes a reservation, or seats a walk-in. */
export async function takeReservation(input: StaffReservationInput): Promise<ActionResult<{ id: string; ref: string }>> {
  const user = await holder("manage");
  if (!user) return { ok: false, error: NOT_ALLOWED.manage };
  const made = await createReservation(input ?? ({} as StaffReservationInput), user.id);
  if (!made.ok) return made;
  refresh();
  return { ok: true, data: { id: made.id, ref: made.ref } };
}

/** Changes one: guest, party, notes, and — if free then — its time or table. */
export async function changeReservation(id: string, input: StaffReservationInput): Promise<ActionResult<null>> {
  const user = await holder("manage");
  if (!user) return { ok: false, error: NOT_ALLOWED.manage };
  const done = await updateReservation(String(id ?? ""), input ?? ({} as StaffReservationInput), user.id);
  if (!done.ok) return done;
  refresh();
  return { ok: true, data: null };
}

/** Seated, completed, a no-show, cancelled — or back a step; off the waitlist onto a table. */
export async function markReservation(id: string, to: string, opts?: { reason?: string; resourceId?: string | null }): Promise<ActionResult<null>> {
  const user = await holder("manage");
  if (!user) return { ok: false, error: NOT_ALLOWED.manage };
  if (!isReservationState(to)) return { ok: false, error: "Choose what to mark it." };
  const done = await setReservationState(String(id ?? ""), to as ReservationState, user.id, { reason: opts?.reason, resourceId: opts?.resourceId ?? undefined });
  if (!done.ok) return done;
  refresh();
  return { ok: true, data: null };
}

// ─── Setup ────────────────────────────────────────────────────────────────────────────────────────

export type ResourceView = {
  id: string;
  kind: ResourceKind;
  name: string;
  mode: ReservationMode;
  capacity: number;
  minParty: number;
  area: string | null;
  hours: WeekHours | null;
  active: boolean;
  online: boolean;
  sortOrder: number;
  notes: string | null;
  upcoming: number;
};

export type PageView = {
  id: string;
  slug: string;
  url: string;
  title: string;
  description: string | null;
  mode: ReservationMode;
  resourceIds: string[];
  hours: WeekHours;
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
  policy: string | null;
  active: boolean;
};

export type ReservationSetup = { resources: ResourceView[]; pages: PageView[]; depositsReady: boolean; origin: string };

/** The tables, rooms and pages, for the setup screen. */
export async function reservationSetup(): Promise<ReservationSetup | null> {
  const user = await holder("setup");
  if (!user) return null;
  try {
    const now = new Date();
    const [resources, pages, upcoming, origin] = await Promise.all([
      db.resource.findMany({ orderBy: [{ active: "desc" }, { mode: "asc" }, { area: "asc" }, { sortOrder: "asc" }, { name: "asc" }] }),
      db.reservationPage.findMany({ orderBy: { createdAt: "asc" }, select: PAGE_SELECT }),
      db.reservation.groupBy({ by: ["resourceId"], where: { status: { in: ["BOOKED", "SEATED"] }, endsAt: { gte: now } }, _count: { _all: true } }),
      tenantOrigin(),
    ]);
    const hoursOf = (raw: unknown): WeekHours | null => {
      const parsed = raw ? parseHours(raw) : null;
      return parsed?.ok ? parsed.hours : null;
    };
    return {
      resources: resources.map((r) => ({
        id: r.id,
        kind: r.kind,
        name: r.name,
        mode: r.mode,
        capacity: r.capacity,
        minParty: r.minParty,
        area: r.area,
        hours: hoursOf(r.hours),
        active: r.active,
        online: r.online,
        sortOrder: r.sortOrder,
        notes: r.notes,
        upcoming: upcoming.find((u) => u.resourceId === r.id)?._count._all ?? 0,
      })),
      pages: pages.map((p) => ({
        id: p.id,
        slug: p.slug,
        url: `${origin}/reserve/${p.slug}`,
        title: p.title,
        description: p.description,
        mode: p.mode,
        resourceIds: p.resourceIds,
        hours: hoursOf(p.hours) ?? { "1": [], "2": [], "3": [], "4": [], "5": [], "6": [], "7": [] },
        durationMinutes: p.durationMinutes,
        stepMinutes: p.stepMinutes,
        bufferMinutes: p.bufferMinutes,
        daysAhead: p.daysAhead,
        minNoticeMinutes: p.minNoticeMinutes,
        maxPartySize: p.maxPartySize,
        checkInTime: p.checkInTime,
        checkOutTime: p.checkOutTime,
        maxNights: p.maxNights,
        waitlist: p.waitlist,
        depositPerPerson: p.depositPerPerson ? Number(p.depositPerPerson) : null,
        policy: p.policy,
        active: p.active,
      })),
      depositsReady: depositsReady(),
      origin,
    };
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

const text = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max);

/** Adds a table, room, chair or court, or changes one. */
export async function saveResource(id: string | null, input: ResourceInput & { sortOrder?: number }): Promise<ActionResult<{ id: string }>> {
  const user = await holder("setup");
  if (!user) return { ok: false, error: NOT_ALLOWED.setup };
  const given = {
    kind: String(input?.kind ?? ""),
    name: text(input?.name, RESERVATION_LIMITS.resourceName + 1),
    mode: String(input?.mode ?? ""),
    capacity: Number(input?.capacity),
    minParty: Number(input?.minParty ?? 1),
    area: text(input?.area, RESERVATION_LIMITS.area + 1),
    online: input?.online !== false,
    notes: text(input?.notes, RESERVATION_LIMITS.resourceNotes + 1),
    hours: input?.hours ?? null,
  };
  const problem = checkResource(given);
  if (problem) return { ok: false, error: problem };
  const hours = given.hours ? (parseHours(given.hours) as { ok: true; hours: WeekHours }).hours : null;
  const data = {
    kind: given.kind as ResourceKind,
    name: given.name,
    mode: given.mode as ReservationMode,
    capacity: given.capacity,
    minParty: given.minParty,
    area: given.area || null,
    online: given.online,
    notes: given.notes || null,
    hours: hours ?? Prisma.JsonNull,
    ...(Number.isInteger(input?.sortOrder) ? { sortOrder: Number(input.sortOrder) } : {}),
  };
  try {
    if (id) {
      const before = await db.resource.findUnique({ where: { id }, select: { name: true, mode: true } });
      if (!before) return { ok: false, error: "That resource can't be found." };
      if (before.mode !== data.mode && (await db.reservation.count({ where: { resourceId: id, status: { in: ["BOOKED", "SEATED", "WAITLIST"] }, endsAt: { gte: new Date() } } }))) {
        return { ok: false, error: `${before.name} has reservations coming up, so it can't change how it's booked. Add a new one instead.` };
      }
      await db.resource.update({ where: { id }, data });
      await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Resource", entityId: id, entityLabel: `${KIND_WORDS[data.kind].one} ${data.name} (${data.capacity})` });
      refresh();
      return { ok: true, data: { id } };
    }
    const count = await db.resource.count();
    if (count >= RESERVATION_LIMITS.resources) return { ok: false, error: `A workspace can have ${RESERVATION_LIMITS.resources} tables, rooms and courts at most.` };
    const made = await db.resource.create({ data: { ...data, sortOrder: data.sortOrder ?? count }, select: { id: true } });
    await recordAudit({ userId: user.id, action: "CREATE", entityType: "Resource", entityId: made.id, entityLabel: `${KIND_WORDS[data.kind].one} ${data.name} (${data.capacity})` });
    refresh();
    return { ok: true, data: made };
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: NOT_READY };
    throw err;
  }
}

/** Takes a resource out of use, or back: kept with its history, never deleted. */
export async function setResourceActive(id: string, active: boolean): Promise<ActionResult<null>> {
  const user = await holder("setup");
  if (!user) return { ok: false, error: NOT_ALLOWED.setup };
  const r = await db.resource.findUnique({ where: { id: String(id ?? "") }, select: { id: true, name: true, kind: true } });
  if (!r) return { ok: false, error: "That resource can't be found." };
  if (!active) {
    const coming = await db.reservation.count({ where: { resourceId: r.id, status: { in: ["BOOKED", "SEATED"] }, endsAt: { gte: new Date() } } });
    if (coming) return { ok: false, error: `${r.name} has ${coming} reservation${coming === 1 ? "" : "s"} coming up. Move ${coming === 1 ? "it" : "them"} to another first.` };
  }
  await db.resource.update({ where: { id: r.id }, data: { active: !!active } });
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Resource", entityId: r.id, entityLabel: `${KIND_WORDS[r.kind].one} ${r.name} ${active ? "back in use" : "taken out of use"}` });
  refresh();
  return { ok: true, data: null };
}

/** Makes a reservation page or changes one. */
export async function saveReservationPage(id: string | null, input: PageInput): Promise<ActionResult<{ id: string; slug: string }>> {
  const user = await holder("setup");
  if (!user) return { ok: false, error: NOT_ALLOWED.setup };
  const given: PageInput = {
    slug: text(input?.slug, 60).toLowerCase(),
    title: text(input?.title, RESERVATION_LIMITS.title + 1),
    description: text(input?.description, RESERVATION_LIMITS.description + 1),
    mode: String(input?.mode ?? ""),
    resourceIds: Array.isArray(input?.resourceIds) ? input.resourceIds.map(String).slice(0, RESERVATION_LIMITS.resources + 1) : [],
    hours: input?.hours,
    durationMinutes: Number(input?.durationMinutes),
    stepMinutes: Number(input?.stepMinutes),
    bufferMinutes: Number(input?.bufferMinutes ?? 0),
    daysAhead: Number(input?.daysAhead),
    minNoticeMinutes: Number(input?.minNoticeMinutes ?? 0),
    maxPartySize: Number(input?.maxPartySize),
    checkInTime: text(input?.checkInTime, 5) || "14:00",
    checkOutTime: text(input?.checkOutTime, 5) || "11:00",
    maxNights: Number(input?.maxNights ?? 14),
    waitlist: input?.waitlist !== false,
    depositPerPerson: input?.depositPerPerson === null || input?.depositPerPerson === undefined || String(input.depositPerPerson) === "" ? null : Number(input.depositPerPerson),
    policy: text(input?.policy, RESERVATION_LIMITS.policy + 1),
  };
  const problem = checkReservationPage(given);
  if (problem) return { ok: false, error: problem };
  if (given.resourceIds.length) {
    const found = await db.resource.count({ where: { id: { in: given.resourceIds }, mode: given.mode as ReservationMode } });
    if (found !== given.resourceIds.length) return { ok: false, error: `Choose ${given.mode === "NIGHTS" ? "rooms booked by the night" : "resources booked by time slot"} only.` };
  }
  const hours = (parseHours(given.hours) as { ok: true; hours: WeekHours }).hours;
  const data = {
    slug: given.slug,
    title: given.title,
    description: given.description || null,
    mode: given.mode as ReservationMode,
    resourceIds: given.resourceIds,
    hours,
    durationMinutes: given.mode === "SLOT" ? given.durationMinutes : 90,
    stepMinutes: given.mode === "SLOT" ? given.stepMinutes : 30,
    bufferMinutes: given.mode === "SLOT" ? given.bufferMinutes : 0,
    daysAhead: given.daysAhead,
    minNoticeMinutes: given.minNoticeMinutes,
    maxPartySize: given.maxPartySize,
    checkInTime: given.checkInTime,
    checkOutTime: given.checkOutTime,
    maxNights: given.maxNights,
    waitlist: given.waitlist,
    depositPerPerson: given.depositPerPerson === null ? null : new Prisma.Decimal(given.depositPerPerson.toFixed(2)),
    policy: given.policy || null,
  };
  try {
    const taken = await db.reservationPage.findUnique({ where: { slug: data.slug }, select: { id: true } });
    if (taken && taken.id !== id) return { ok: false, error: "Another reservation page has that address. Choose another." };
    if (id) {
      const before = await db.reservationPage.findUnique({ where: { id }, select: { id: true } });
      if (!before) return { ok: false, error: "That page can't be found." };
      await db.reservationPage.update({ where: { id }, data });
      await recordAudit({ userId: user.id, action: "UPDATE", entityType: "ReservationPage", entityId: id, entityLabel: `Reservation page /reserve/${data.slug} — ${data.title}` });
      refresh();
      return { ok: true, data: { id, slug: data.slug } };
    }
    const made = await db.reservationPage.create({ data: { ...data, createdById: user.id }, select: { id: true } });
    await recordAudit({ userId: user.id, action: "CREATE", entityType: "ReservationPage", entityId: made.id, entityLabel: `Reservation page /reserve/${data.slug} — ${data.title}` });
    refresh();
    return { ok: true, data: { id: made.id, slug: data.slug } };
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: NOT_READY };
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { ok: false, error: "Another reservation page has that address. Choose another." };
    throw err;
  }
}

/** Opens a page to guests, or closes it. Its reservations stay as they are. */
export async function setReservationPageActive(id: string, active: boolean): Promise<ActionResult<null>> {
  const user = await holder("setup");
  if (!user) return { ok: false, error: NOT_ALLOWED.setup };
  const p = await db.reservationPage.findUnique({ where: { id: String(id ?? "") }, select: { id: true, slug: true, title: true } });
  if (!p) return { ok: false, error: "That page can't be found." };
  await db.reservationPage.update({ where: { id: p.id }, data: { active: !!active } });
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "ReservationPage", entityId: p.id, entityLabel: `Reservation page /reserve/${p.slug} ${active ? "opened" : "closed"}` });
  refresh();
  return { ok: true, data: null };
}
