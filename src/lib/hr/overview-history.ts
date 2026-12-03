import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { PEOPLE_ONLY } from "@/lib/people";
import { MONTH_NAMES } from "@/lib/hr/calendar";
import type { OverviewScope } from "@/lib/hr/overview";

/**
 * The People overview's history (owner, 29 Nov 2026 — phase 2 of src/lib/hr/overview.ts): headcount, joiners and leavers
 * over six months; attendance day by day through a month; and the month as a report. Server only, in the scope the
 * caller resolved (src/actions/people-overview.ts). No salary figure of anybody's, ever.
 */

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const scoped = (scope: OverviewScope): Prisma.UserWhereInput => (scope.everyone ? {} : { id: { in: scope.userIds } });

/** `yyyy-mm` as its first day and the next month's first day; null when it isn't one. */
export function monthBounds(key: string): { from: Date; to: Date; label: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12 || year < 2000 || year > 2100) return null;
  return { from: new Date(Date.UTC(year, month - 1, 1)), to: new Date(Date.UTC(year, month, 1)), label: `${MONTH_NAMES[month - 1]} ${year}` };
}

type Member = { id: string; name: string; userSeq: number; active: boolean; createdAt: Date; team: string; designation: string | null; code: string | null; joinedOn: Date | null; exitedOn: Date | null };

/** Everybody who has worked here in the scope — those since gone included, as history needs them. */
async function members(scope: OverviewScope): Promise<Member[]> {
  const rows = await db.user.findMany({
    where: { ...scoped(scope), ...PEOPLE_ONLY, OR: [{ active: true }, { employeeProfile: { exitedOn: { not: null } } }] },
    select: { id: true, name: true, userSeq: true, active: true, createdAt: true, department: { select: { name: true } }, employeeProfile: { select: { joinedOn: true, exitedOn: true, designation: true, employeeCode: true } } },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    userSeq: r.userSeq,
    active: r.active,
    createdAt: r.createdAt,
    team: r.department?.name ?? "No team",
    designation: r.employeeProfile?.designation ?? null,
    code: r.employeeProfile?.employeeCode ?? null,
    joinedOn: r.employeeProfile?.joinedOn ?? null,
    exitedOn: r.employeeProfile?.exitedOn ?? null,
  }));
}

/** Whether somebody was on the books on a day: joined by then (their account's day, without a joining date), not yet left. */
export function onBooks(m: Pick<Member, "joinedOn" | "exitedOn" | "createdAt">, day: Date): boolean {
  const joined = m.joinedOn ?? new Date(Date.UTC(m.createdAt.getUTCFullYear(), m.createdAt.getUTCMonth(), m.createdAt.getUTCDate()));
  return joined <= day && (!m.exitedOn || m.exitedOn >= day);
}

export type TrendMonth = { month: string; label: string; headcount: number; joined: number; left: number };

/** The last `months` months to this one: headcount at each month's end (today, for this one), who joined and who left in it. */
export async function peopleTrend(scope: OverviewScope, today: Date, months = 6): Promise<TrendMonth[]> {
  const people = await members(scope);
  const out: TrendMonth[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
    const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
    const lastDay = i === 0 ? today : new Date(to.getTime() - 86_400_000);
    const within = (d: Date | null) => !!d && d >= from && d < to;
    out.push({
      month: dayKey(from).slice(0, 7),
      label: MONTH_NAMES[from.getUTCMonth()]!.slice(0, 3),
      headcount: people.filter((p) => onBooks(p, lastDay)).length,
      joined: people.filter((p) => within(p.joinedOn)).length,
      left: people.filter((p) => within(p.exitedOn)).length,
    });
  }
  return out;
}

export type AttendanceDayCount = { day: string; present: number; wfh: number; halfDay: number; leave: number; absent: number; holiday: string | null };

/** Each day of a month to today: how many were in, at home, on a half day, on leave and absent, from the attendance rows. */
export async function attendanceByDay(scope: OverviewScope, month: { from: Date; to: Date }, today: Date): Promise<AttendanceDayCount[]> {
  const end = month.to <= today ? month.to : new Date(today.getTime() + 86_400_000);
  if (end <= month.from) return [];
  const ids = scope.everyone ? null : scope.userIds;
  const [rows, holidays] = await Promise.all([
    db.attendanceDay.groupBy({
      by: ["date", "status"],
      where: { date: { gte: month.from, lt: end }, ...(ids ? { userId: { in: ids } } : { user: PEOPLE_ONLY }) },
      _count: { _all: true },
    }),
    db.holiday.findMany({ where: { date: { gte: month.from, lt: end }, optional: false }, select: { date: true, name: true } }),
  ]);
  const days = new Map<string, AttendanceDayCount>();
  for (let d = month.from; d < end; d = new Date(d.getTime() + 86_400_000)) {
    days.set(dayKey(d), { day: dayKey(d), present: 0, wfh: 0, halfDay: 0, leave: 0, absent: 0, holiday: null });
  }
  for (const h of holidays) {
    const row = days.get(dayKey(h.date));
    if (row) row.holiday = h.name;
  }
  for (const r of rows) {
    const row = days.get(dayKey(r.date));
    if (!row) continue;
    const n = r._count._all;
    if (r.status === "PRESENT") row.present += n;
    else if (r.status === "WORK_FROM_HOME") row.wfh += n;
    else if (r.status === "HALF_DAY") row.halfDay += n;
    else if (r.status === "ON_LEAVE") row.leave += n;
    else if (r.status === "ABSENT") row.absent += n;
  }
  return [...days.values()];
}

export type MonthReport = {
  label: string;
  from: string;
  to: string;
  summary: { atStart: number; atEnd: number; joined: number; left: number; attritionPercent: number | null; leaveDays: number; leaveRequests: number };
  people: { name: string; code: string | null; team: string; designation: string | null; joined: string | null; left: string | null; present: number; wfh: number; halfDay: number; leave: number; absent: number; off: number; recorded: number }[];
  leave: { name: string; type: string; from: string; to: string; days: number; status: string; reason: string }[];
  movements: { name: string; team: string; designation: string | null; kind: "Joined" | "Left"; on: string; how: string | null }[];
};

/** A month as a report: the people and their days, the leave asked for, who joined and who left. */
export async function monthReport(scope: OverviewScope, monthKey: string, today: Date): Promise<MonthReport | null> {
  const month = monthBounds(monthKey);
  if (!month) return null;
  const lastDay = new Date(month.to.getTime() - 86_400_000);
  const asOf = lastDay < today ? lastDay : today;
  const people = await members(scope);
  const onBooksAt = (day: Date) => people.filter((p) => onBooks(p, day));
  const inMonth = people.filter((p) => onBooks(p, asOf) || (p.exitedOn && p.exitedOn >= month.from && p.exitedOn < month.to));
  const ids = inMonth.map((p) => p.id);

  const [rows, requests, exits] = await Promise.all([
    db.attendanceDay.groupBy({ by: ["userId", "status"], where: { userId: { in: ids }, date: { gte: month.from, lt: month.to } }, _count: { _all: true } }),
    db.leaveRequest.findMany({
      where: { userId: { in: ids }, fromDate: { lt: month.to }, toDate: { gte: month.from }, status: { in: ["APPROVED", "PENDING", "REJECTED"] } },
      orderBy: { fromDate: "asc" },
      select: { userId: true, fromDate: true, toDate: true, days: true, status: true, reason: true, type: { select: { name: true } } },
    }),
    db.employeeProfile.findMany({ where: { userId: { in: ids }, exitedOn: { gte: month.from, lt: month.to } }, select: { userId: true, exitType: true } }),
  ]);
  const count = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const c = count.get(r.userId) ?? {};
    c[r.status] = (c[r.status] ?? 0) + r._count._all;
    count.set(r.userId, c);
  }
  const nameOf = new Map(people.map((p) => [p.id, p]));
  const howLeft = new Map(exits.map((e) => [e.userId, e.exitType]));
  const atStart = onBooksAt(month.from).length;
  const atEnd = onBooksAt(asOf).length;
  const left = inMonth.filter((p) => p.exitedOn && p.exitedOn >= month.from && p.exitedOn < month.to);
  const joined = inMonth.filter((p) => p.joinedOn && p.joinedOn >= month.from && p.joinedOn < month.to);
  const average = (atStart + atEnd) / 2;
  const approved = requests.filter((r) => r.status === "APPROVED");
  return {
    label: month.label,
    from: dayKey(month.from),
    to: dayKey(lastDay),
    summary: {
      atStart,
      atEnd,
      joined: joined.length,
      left: left.length,
      attritionPercent: average > 0 ? Math.round((left.length / average) * 1000) / 10 : null,
      leaveDays: approved.reduce((t, r) => t + Number(r.days), 0),
      leaveRequests: requests.length,
    },
    people: inMonth.map((p) => {
      const c = count.get(p.id) ?? {};
      const n = (k: string) => c[k] ?? 0;
      return {
        name: p.name,
        code: p.code,
        team: p.team,
        designation: p.designation,
        joined: p.joinedOn ? dayKey(p.joinedOn) : null,
        left: p.exitedOn && p.exitedOn < month.to ? dayKey(p.exitedOn) : null,
        present: n("PRESENT"),
        wfh: n("WORK_FROM_HOME"),
        halfDay: n("HALF_DAY"),
        leave: n("ON_LEAVE"),
        absent: n("ABSENT"),
        off: n("WEEK_OFF") + n("HOLIDAY"),
        recorded: Object.values(c).reduce((t, v) => t + v, 0),
      };
    }),
    leave: requests.map((r) => ({
      name: nameOf.get(r.userId)?.name ?? "Someone",
      type: r.type.name,
      from: dayKey(r.fromDate),
      to: dayKey(r.toDate),
      days: Number(r.days),
      status: r.status === "APPROVED" ? "Approved" : r.status === "PENDING" ? "Waiting" : "Rejected",
      reason: r.reason,
    })),
    movements: [
      ...joined.map((p) => ({ name: p.name, team: p.team, designation: p.designation, kind: "Joined" as const, on: dayKey(p.joinedOn!), how: null })),
      ...left.map((p) => ({ name: p.name, team: p.team, designation: p.designation, kind: "Left" as const, on: dayKey(p.exitedOn!), how: howLeft.get(p.id) ?? null })),
    ].sort((a, b) => a.on.localeCompare(b.on)),
  };
}
