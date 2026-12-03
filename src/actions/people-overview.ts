"use server";

import { requireModuleUser } from "@/lib/modules-access";
import { hasEffectivePermission } from "@/actions/permission";
import { isModuleEnabled } from "@/actions/module";
import { getDownlineUserIds } from "@/lib/org-chart";
import { workspaceClock } from "@/lib/time/workspace";
import { peopleOverview, type OverviewScope, type PeopleOverview } from "@/lib/hr/overview";
import { attendanceByDay, monthBounds, peopleTrend, type AttendanceDayCount, type TrendMonth } from "@/lib/hr/overview-history";

/**
 * The People overview (owner, 29 Nov 2026 — src/lib/hr/overview.ts). HR (hr.viewAll or hr.manage) sees everyone; a manager
 * sees the people under them; anybody else has no overview — their own HR is My HR. Payroll's card needs the Payroll
 * module and payroll.manage; hiring's, hiring.manage or hr.manage. The month's report (phase 2) needs data.exportPeople
 * as well, as every other way of taking employee records away as a file does.
 */

type Access = { userId: string; scope: OverviewScope; can: { payroll: boolean; hiring: boolean; hr: boolean; export: boolean } };

async function overviewAccess(): Promise<Access | null> {
  const user = await requireModuleUser("hr");
  const [viewAll, manage, payrollManage, hiringManage, exportPeople, payrollOn] = await Promise.all([
    hasEffectivePermission(user.id, "hr.viewAll"),
    hasEffectivePermission(user.id, "hr.manage"),
    hasEffectivePermission(user.id, "payroll.manage"),
    hasEffectivePermission(user.id, "hiring.manage"),
    hasEffectivePermission(user.id, "data.exportPeople"),
    isModuleEnabled("payroll"),
  ]);
  const hr = viewAll || manage;
  let scope: OverviewScope;
  if (hr) scope = { everyone: true };
  else {
    const team = await getDownlineUserIds(user.id);
    if (team.length === 0) return null;
    scope = { everyone: false, userIds: team };
  }
  return { userId: user.id, scope, can: { payroll: payrollOn && payrollManage, hiring: hiringManage || manage, hr, export: exportPeople } };
}

export type OverviewPage = {
  overview: PeopleOverview;
  trend: TrendMonth[];
  month: { key: string; label: string; previous: string; next: string | null };
  days: AttendanceDayCount[];
  mayDownload: boolean;
};

/** Everything the overview page shows; `monthKey` (yyyy-mm) picks the month the day-by-day chart and the report are for. */
export async function loadPeopleOverview(monthKey?: string): Promise<OverviewPage | null> {
  const access = await overviewAccess();
  if (!access) return null;
  const clock = await workspaceClock();
  const now = new Date();
  const today = clock.calendarDate(now);
  const thisMonth = today.toISOString().slice(0, 7);
  const wanted = monthKey && monthBounds(monthKey) && monthKey <= thisMonth ? monthKey : thisMonth;
  const month = monthBounds(wanted)!;
  const shift = (by: number) => new Date(Date.UTC(month.from.getUTCFullYear(), month.from.getUTCMonth() + by, 1)).toISOString().slice(0, 7);
  const [overview, trend, days] = await Promise.all([
    peopleOverview(access.scope, access.can, access.userId, now),
    peopleTrend(access.scope, today),
    attendanceByDay(access.scope, month, today),
  ]);
  return {
    overview,
    trend,
    month: { key: wanted, label: month.label, previous: shift(-1), next: wanted < thisMonth ? shift(1) : null },
    days,
    mayDownload: access.can.export,
  };
}

/** Who may take the month's report, and in which scope — for its download route. */
export async function overviewReportAccess(): Promise<{ userId: string; scope: OverviewScope } | null> {
  const access = await overviewAccess();
  return access && access.can.export ? { userId: access.userId, scope: access.scope } : null;
}

/** Whether the signed-in person has an overview to open: HR, or somebody with people under them. */
export async function hasPeopleOverview(): Promise<boolean> {
  const user = await requireModuleUser("hr");
  if ((await hasEffectivePermission(user.id, "hr.viewAll")) || (await hasEffectivePermission(user.id, "hr.manage"))) return true;
  return (await getDownlineUserIds(user.id)).length > 0;
}
