import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { PEOPLE_ONLY } from "@/lib/people";
import { workspaceClock } from "@/lib/time/workspace";
import { shiftsFor } from "@/lib/hr/shifts";
import { officeHours } from "@/lib/hr/office-hours";
import { personPath } from "@/lib/record-links";
import { MONTH_NAMES } from "@/lib/hr/calendar";
import { countToday, nextOccurrence, todayState, type TodayCounts, type TodayState } from "@/lib/hr/overview-rules";

/**
 * The People overview (owner, 29 Nov 2026 — "go with your defaults, build phase 1"): one page with where the company — or,
 * for a manager, their team — stands today, and what is waiting for somebody. Server only; the caller decides the scope
 * and what the viewer may see (src/actions/people-overview.ts):
 *
 *   · HR (hr.viewAll or hr.manage) sees everyone; a manager sees the people under them, and no more.
 *   · Payroll's figures only with payroll.manage; hiring's only with hiring.manage or hr.manage; recent activity and the
 *     people with no employee record are HR's alone. No salary figure of anybody's is ever shown.
 *
 * Every figure is read from the records themselves — attendance rows, approved leave, the holiday calendar, shifts —
 * never kept separately.
 */

export type OverviewScope = { everyone: true } | { everyone: false; userIds: string[] };

export type OverviewPerson = { id: string; name: string; href: string; note?: string };

export type PeopleOverview = {
  today: string;
  scopeLabel: string;
  holidayToday: string | null;
  headcount: number;
  joinedThisMonth: number;
  joinedLastMonth: number;
  counts: TodayCounts;
  /** The people behind each state but IN, for the click-through (at most PEOPLE_LISTED each). */
  who: Partial<Record<TodayState, OverviewPerson[]>>;
  attention: { key: string; label: string; count: number; href: string; people?: OverviewPerson[] }[];
  leave: { pending: number; approvedThisMonth: number; rejectedThisMonth: number; daysTakenThisMonth: number; awayNextWeek: OverviewPerson[] };
  events: { key: string; kind: "BIRTHDAY" | "ANNIVERSARY" | "HOLIDAY" | "PAYROLL" | "JOINING"; title: string; subtitle: string; on: string; inDays: number; href?: string }[];
  departments: { name: string; count: number; href: string }[];
  payroll: null | { label: string; status: "NOT_STARTED" | "DRAFT" | "LOCKED" | "PAID"; people: number; netPay: number; employerCost: number; href: string };
  hiring: null | { inPipeline: number; offersOut: number; acceptedJoining: number; joiningSoon: OverviewPerson[] };
  activity: { id: string; text: string; at: string; by: string }[] | null;
};

const PEOPLE_LISTED = 50;
const EVENT_DAYS = 14;
/** What recent activity shows: people's records, leave, exits, the holiday calendar — never salaries, payslips or tax. */
const ACTIVITY_TYPES = ["EmployeeProfile", "LeaveRequest", "Resignation", "Holiday"];

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

async function orNone<T>(work: () => Promise<T>, none: T): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (notMigratedYet(err)) return none;
    throw err;
  }
}

/**
 * Where each of these people stands today (src/lib/hr/overview-rules.ts todayState): their attendance row, approved
 * leave, the holiday calendar, their shift's week off and start — the one rule the overview and the home dashboard's
 * "Who's In Today" both read.
 */
export async function whereToday(ids: string[], now: Date = new Date()): Promise<{ states: Map<string, TodayState>; counts: TodayCounts; holidayToday: string | null }> {
  const clock = await workspaceClock();
  const today = clock.calendarDate(now);
  const parts = clock.parts(now);
  const nowMinute = parts.hour * 60 + parts.minute;
  const mine = { userId: { in: ids } };
  const [rows, leaveToday, holiday, shifts, hours] = await Promise.all([
    db.attendanceDay.findMany({ where: { ...mine, date: today }, select: { userId: true, status: true } }),
    db.leaveRequest.findMany({ where: { ...mine, status: "APPROVED", fromDate: { lte: today }, toDate: { gte: today } }, select: { userId: true } }),
    db.holiday.findFirst({ where: { date: today, optional: false }, select: { name: true } }),
    shiftsFor(ids, today, today),
    officeHours(),
  ]);
  const holidayToday = holiday?.name ?? null;
  const rowOf = new Map(rows.map((r) => [r.userId, r.status]));
  const leaveOf = new Set(leaveToday.map((l) => l.userId));
  const states = new Map<string, TodayState>();
  for (const id of ids) {
    const s = shifts(id, today);
    states.set(
      id,
      todayState({
        status: rowOf.get(id) ?? null,
        onLeave: leaveOf.has(id),
        holiday: !!holidayToday,
        weekOff: s.weekOff,
        startMinute: s.shift?.startMinute ?? hours?.startMinute ?? null,
        graceMinutes: s.shift?.graceMinutes ?? hours?.graceMinutes ?? 0,
        nowMinute,
      }),
    );
  }
  return { states, counts: countToday([...states.values()]), holidayToday };
}

export async function peopleOverview(scope: OverviewScope, can: { payroll: boolean; hiring: boolean; hr: boolean }, viewerId: string, now: Date = new Date()): Promise<PeopleOverview> {
  const clock = await workspaceClock();
  const today = clock.calendarDate(now);
  const todayKey = dayKey(today);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const nextMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1));
  const lastMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  const in7 = new Date(today.getTime() + 7 * 86_400_000);
  const in30 = new Date(today.getTime() + 30 * 86_400_000);

  // The people counted: active members not past their last day, in the viewer's scope.
  const inScope: Prisma.UserWhereInput = scope.everyone ? {} : { id: { in: scope.userIds } };
  const people = await db.user.findMany({
    where: {
      ...inScope,
      ...PEOPLE_ONLY,
      active: true,
      OR: [{ employeeProfile: null }, { employeeProfile: { exitedOn: null } }, { employeeProfile: { exitedOn: { gte: today } } }],
    },
    select: {
      id: true,
      userSeq: true,
      name: true,
      department: { select: { id: true, name: true } },
      employeeProfile: { select: { joinedOn: true, dateOfBirth: true, probationEndsOn: true, confirmedOn: true, designation: true } },
    },
    orderBy: { name: "asc" },
  });
  const ids = people.map((p) => p.id);
  const byId = new Map(people.map((p) => [p.id, p]));
  const person = (id: string, note?: string): OverviewPerson => {
    const p = byId.get(id);
    return { id, name: p?.name ?? "Someone", href: p ? personPath(p.userSeq) : "/people", ...(note ? { note } : {}) };
  };
  const mine = { userId: { in: ids } };
  // What waits for the viewer to decide is never their own.
  const toDecide = { userId: { in: ids.filter((id) => id !== viewerId) } };

  const [today_, holidays] = await Promise.all([
    whereToday(ids, now),
    db.holiday.findMany({ where: { date: { gte: today, lte: in30 }, optional: false }, orderBy: { date: "asc" }, select: { id: true, name: true, date: true } }),
  ]);
  const { states, counts, holidayToday } = today_;
  const who: PeopleOverview["who"] = {};
  for (const [id, s] of states) {
    if (s === "IN") continue;
    const list = (who[s] ??= []);
    if (list.length < PEOPLE_LISTED) list.push(person(id));
  }

  // Joiners: this month's and last month's, by their joining day.
  const joinedIn = (from: Date, to: Date) => people.filter((p) => p.employeeProfile?.joinedOn && p.employeeProfile.joinedOn >= from && p.employeeProfile.joinedOn < to).length;

  // Leave in the scope.
  const [pendingLeave, decidedThisMonth, takenThisMonth, awayNextWeek] = await Promise.all([
    db.leaveRequest.count({ where: { ...toDecide, status: "PENDING" } }),
    db.leaveRequest.groupBy({ by: ["status"], where: { ...mine, status: { in: ["APPROVED", "REJECTED"] }, decidedAt: { gte: clock.monthWindow(now).from, lt: clock.monthWindow(now).to } }, _count: { _all: true } }),
    db.attendanceDay.count({ where: { ...mine, status: "ON_LEAVE", date: { gte: monthStart, lt: nextMonth } } }),
    db.leaveRequest.findMany({ where: { ...mine, status: "APPROVED", fromDate: { gt: today, lte: in7 } }, orderBy: { fromDate: "asc" }, take: 8, select: { userId: true, fromDate: true, toDate: true } }),
  ]);
  const decided = (s: string) => decidedThisMonth.find((d) => d.status === s)?._count._all ?? 0;

  // Needs attention.
  const [resignations, regularisations, missedPunch, withHr] = await Promise.all([
    orNone(() => db.resignation.findMany({ where: { ...toDecide, status: "PENDING" }, select: { userId: true } }), [] as { userId: string }[]),
    orNone(() => db.attendanceRegularisation.count({ where: { ...toDecide, status: "PENDING" } }), 0),
    db.attendanceDay.findMany({ where: { ...mine, date: new Date(today.getTime() - 86_400_000), checkInAt: { not: null }, checkOutAt: null, status: { in: ["PRESENT", "WORK_FROM_HOME", "HALF_DAY"] } }, select: { userId: true } }),
    can.hr ? orNone(() => db.hrDeskQuestion.count({ where: { status: "WITH_HR" } }), 0) : Promise.resolve(0),
  ]);
  const probationDue = people.filter((p) => p.employeeProfile?.probationEndsOn && !p.employeeProfile.confirmedOn && p.employeeProfile.probationEndsOn <= in30);
  const noRecord = can.hr ? people.filter((p) => !p.employeeProfile) : [];
  const attention: PeopleOverview["attention"] = [
    { key: "leave", label: "Leave waiting for a decision", count: pendingLeave, href: "/people/leave?view=all&status=PENDING" },
    { key: "resignations", label: "Resignations to decide", count: resignations.length, href: "/people", people: resignations.slice(0, PEOPLE_LISTED).map((r) => person(r.userId)) },
    { key: "regularisations", label: "Attendance corrections asked for", count: regularisations, href: "/people/attendance" },
    {
      key: "probation",
      label: "Probation ending within 30 days, not confirmed",
      count: probationDue.length,
      href: "/people",
      people: probationDue.slice(0, PEOPLE_LISTED).map((p) => {
        const ends = p.employeeProfile!.probationEndsOn!;
        return person(p.id, ends < today ? `ended ${dayKey(ends)}` : `ends ${dayKey(ends)}`);
      }),
    },
    { key: "missed-punch", label: "Didn't clock out yesterday", count: missedPunch.length, href: "/people/attendance", people: missedPunch.slice(0, PEOPLE_LISTED).map((m) => person(m.userId)) },
    ...(can.hr ? [{ key: "hr-desk", label: "Questions Priya passed to HR", count: withHr, href: "/people/hr-desk" }] : []),
    ...(can.hr ? [{ key: "no-record", label: "People with no employee record", count: noRecord.length, href: "/people", people: noRecord.slice(0, PEOPLE_LISTED).map((p) => person(p.id)) }] : []),
  ].filter((a) => a.count > 0);

  // Upcoming: birthdays and work anniversaries in the scope, the company's holidays, payroll day, people joining.
  const events: PeopleOverview["events"] = [];
  for (const p of people) {
    const profile = p.employeeProfile;
    if (profile?.dateOfBirth) {
      const n = nextOccurrence(profile.dateOfBirth, today);
      if (n.inDays <= EVENT_DAYS) events.push({ key: `b:${p.id}`, kind: "BIRTHDAY", title: "Birthday", subtitle: p.name, on: dayKey(n.on), inDays: n.inDays, href: personPath(p.userSeq) });
    }
    if (profile?.joinedOn) {
      const n = nextOccurrence(profile.joinedOn, today);
      if (n.inDays <= EVENT_DAYS && n.years >= 1) events.push({ key: `a:${p.id}`, kind: "ANNIVERSARY", title: `${n.years} year${n.years === 1 ? "" : "s"} at work`, subtitle: p.name, on: dayKey(n.on), inDays: n.inDays, href: personPath(p.userSeq) });
    }
  }
  for (const h of holidays) {
    const inDays = Math.round((h.date.getTime() - today.getTime()) / 86_400_000);
    events.push({ key: `h:${h.id}`, kind: "HOLIDAY", title: "Holiday", subtitle: h.name, on: dayKey(h.date), inDays, href: "/people/holidays" });
  }

  // Payroll: this month's run, else the month before's — only for whoever runs payroll.
  let payroll: PeopleOverview["payroll"] = null;
  if (can.payroll) {
    const month = today.getUTCMonth() + 1;
    const year = today.getUTCFullYear();
    const run = await orNone(
      () =>
        db.payrollRun.findFirst({
          where: { OR: [{ month, year }, { month: lastMonth.getUTCMonth() + 1, year: lastMonth.getUTCFullYear() }] },
          orderBy: [{ year: "desc" }, { month: "desc" }],
          select: { id: true, month: true, year: true, status: true },
        }),
      null,
    );
    const totals = run ? await db.payslip.aggregate({ where: { runId: run.id }, _count: { _all: true }, _sum: { netPay: true, employerCost: true } }) : null;
    const label = run ? `${MONTH_NAMES[run.month - 1]} ${run.year}` : `${MONTH_NAMES[month - 1]} ${year}`;
    payroll = {
      label,
      status: run ? run.status : "NOT_STARTED",
      people: totals?._count._all ?? 0,
      netPay: Number(totals?._sum.netPay ?? 0),
      employerCost: Number(totals?._sum.employerCost ?? 0),
      href: "/people/payroll",
    };
    if (!run || run.status === "DRAFT") {
      const last = new Date(Date.UTC(year, month, 0));
      events.push({ key: "payroll", kind: "PAYROLL", title: "Payroll", subtitle: `${MONTH_NAMES[month - 1]} ${year} — ${run ? "a draft to finish" : "not started"}`, on: dayKey(last), inDays: Math.round((last.getTime() - today.getTime()) / 86_400_000), href: "/people/payroll" });
    }
  }

  // Hiring: everyone's pipeline, for whoever runs hiring — only on the company view.
  let hiring: PeopleOverview["hiring"] = null;
  if (can.hiring && scope.everyone) {
    const [byStatus, joining] = await Promise.all([
      db.candidate.groupBy({ by: ["status"], where: { status: { in: ["PROSPECT", "OFFERED", "ACCEPTED"] } }, _count: { _all: true } }),
      db.candidate.findMany({ where: { status: "ACCEPTED", expectedJoining: { gte: today } }, orderBy: { expectedJoining: "asc" }, take: 8, select: { id: true, name: true, designation: true, expectedJoining: true } }),
    ]);
    const n = (s: string) => byStatus.find((b) => b.status === s)?._count._all ?? 0;
    hiring = {
      inPipeline: n("PROSPECT"),
      offersOut: n("OFFERED"),
      acceptedJoining: n("ACCEPTED"),
      joiningSoon: joining.map((c) => ({ id: c.id, name: c.name, href: `/people/hiring/${c.id}`, note: [c.designation, c.expectedJoining ? `joins ${dayKey(c.expectedJoining)}` : null].filter(Boolean).join(" · ") })),
    };
    for (const c of joining) {
      if (!c.expectedJoining) continue;
      const inDays = Math.round((c.expectedJoining.getTime() - today.getTime()) / 86_400_000);
      if (inDays <= EVENT_DAYS) events.push({ key: `j:${c.id}`, kind: "JOINING", title: "Joining", subtitle: c.name, on: dayKey(c.expectedJoining), inDays, href: `/people/hiring/${c.id}` });
    }
  }
  events.sort((a, b) => a.inDays - b.inDays || a.kind.localeCompare(b.kind));

  // Headcount by team.
  const teams = new Map<string, { name: string; count: number; href: string }>();
  for (const p of people) {
    const key = p.department?.id ?? "none";
    const row = teams.get(key) ?? { name: p.department?.name ?? "No team", count: 0, href: p.department ? `/people?departmentId=${p.department.id}` : "/people" };
    row.count += 1;
    teams.set(key, row);
  }

  // Recent activity: HR's alone, and never money.
  const activity = can.hr
    ? (
        await db.auditLog.findMany({
          where: { entityType: { in: ACTIVITY_TYPES } },
          orderBy: { createdAt: "desc" },
          take: 8,
          select: { id: true, entityLabel: true, createdAt: true, user: { select: { name: true } } },
        })
      ).map((a) => ({ id: a.id, text: a.entityLabel, at: a.createdAt.toISOString(), by: a.user.name }))
    : null;

  return {
    today: todayKey,
    scopeLabel: scope.everyone ? "Everyone" : "Your team",
    holidayToday,
    headcount: people.length,
    joinedThisMonth: joinedIn(monthStart, nextMonth),
    joinedLastMonth: joinedIn(lastMonth, monthStart),
    counts,
    who,
    attention,
    leave: {
      pending: pendingLeave,
      approvedThisMonth: decided("APPROVED"),
      rejectedThisMonth: decided("REJECTED"),
      daysTakenThisMonth: takenThisMonth,
      awayNextWeek: awayNextWeek.map((l) => person(l.userId, `${dayKey(l.fromDate)}${dayKey(l.toDate) !== dayKey(l.fromDate) ? ` to ${dayKey(l.toDate)}` : ""}`)),
    },
    events: events.slice(0, 10),
    departments: [...teams.values()].sort((a, b) => b.count - a.count),
    payroll,
    hiring,
    activity,
  };
}
