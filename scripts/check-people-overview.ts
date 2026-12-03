/**
 * check:people-overview — the People overview (owner, 29 Nov 2026 — src/lib/hr/overview.ts).
 *
 *   1. The rules, pure: where somebody stands today — their attendance row first; approved leave; a holiday or week off
 *      is off; absent only once their start and grace have passed, before that not in yet; shares of who's expected.
 *   2. On a team of its own (ZZPO …): today's counts, the people behind them, leave waiting (never the viewer's own),
 *      probation ending, a missed clock-out, joiners, headcount by team, birthdays coming — and nothing from outside the
 *      team; no payroll, hiring or activity on a team's view.
 *   3. History (phase 2): a month's bounds; who was on the books on a day; six months of headcount, joiners and leavers;
 *      attendance day by day; the month as a report — its people and their days, its leave, who joined and who left.
 *   4. The home dashboard (phase 3): "Who's In Today" for a manager — their team, by the overview's own rule; "Leave
 *      Waiting for Me" — their team's requests, oldest first, never their own nor an outsider's.
 *
 * Its own people, department and leave, removed in a finally.
 *
 *   npm run check:people-overview
 */
import "dotenv/config";
import Module from "node:module";
import { db } from "../src/lib/db";
import { legacyTenant } from "../src/lib/tenancy/registry";
import { runAsTenant } from "../src/lib/tenancy/resolve";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);
const TAG = "ZZPO";

// The dashboard's reads ask who is signed in and which modules are on: answered here, as the request would.
const internals = Module as unknown as { _load(req: string, parent: unknown, isMain: boolean): unknown };
const originalLoad = internals._load;
let actorId = "";
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath: () => {}, revalidateTag: () => {} };
  if (request.endsWith("lib/session") || request === "@/lib/session") {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    const user = async () => ({ id: actorId, name: "Probe", role: "SALES" });
    return { ...real, requireUser: user, currentUser: user, viewAsContext: async () => null, refuseWhileViewingAs: async () => null };
  }
  if (request === "@/lib/modules-access" || request.endsWith("lib/modules-access")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    const user = async () => ({ id: actorId, name: "Probe", role: "SALES" });
    return { ...real, requireModuleUser: user, requireModuleAccess: user, moduleAvailableForTenant: async () => true };
  }
  if (request === "@/actions/module" || request.endsWith("actions/module")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return { ...real, isModuleEnabled: async () => true };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

async function main() {
  section("1. The rules");
  const r = await import("../src/lib/hr/overview-rules");
  const base = { status: null, onLeave: false, holiday: false, weekOff: false, startMinute: 9 * 60 + 30, graceMinutes: 15, nowMinute: 9 * 60 + 40 } as const;
  ok("a row decides: present, home, half day, leave, absent, off", r.todayState({ ...base, status: "PRESENT" }) === "IN" && r.todayState({ ...base, status: "WORK_FROM_HOME" }) === "WFH" && r.todayState({ ...base, status: "HALF_DAY" }) === "HALF_DAY" && r.todayState({ ...base, status: "ON_LEAVE" }) === "ON_LEAVE" && r.todayState({ ...base, status: "ABSENT" }) === "ABSENT" && r.todayState({ ...base, status: "HOLIDAY" }) === "OFF");
  ok("  a row beats approved leave (they came in after all)", r.todayState({ ...base, status: "PRESENT", onLeave: true }) === "IN");
  ok("no row, approved leave: on leave", r.todayState({ ...base, onLeave: true }) === "ON_LEAVE");
  ok("no row, a holiday or a week off: off", r.todayState({ ...base, holiday: true }) === "OFF" && r.todayState({ ...base, weekOff: true }) === "OFF");
  ok("no row, inside start + grace: not in yet", r.todayState(base) === "NOT_IN_YET");
  ok("no row, past start + grace: absent", r.todayState({ ...base, nowMinute: 9 * 60 + 45 }) === "ABSENT");
  ok("no start known: ten o'clock", r.todayState({ ...base, startMinute: null, graceMinutes: 0, nowMinute: 9 * 60 + 59 }) === "NOT_IN_YET" && r.todayState({ ...base, startMinute: null, graceMinutes: 0, nowMinute: 600 }) === "ABSENT");
  const counts = r.countToday(["IN", "IN", "WFH", "OFF", "ABSENT"]);
  ok("counts: expected leaves out who's off", counts.IN === 2 && counts.expected === 4 && counts.OFF === 1);
  ok("shares: one decimal, none of nothing", r.shareOf(1, 3) === 33.3 && r.shareOf(1, 0) === null);
  const today = new Date("2026-11-29T00:00:00Z");
  const n = r.nextOccurrence(new Date("1990-12-01T00:00:00Z"), today);
  ok("a birthday on 1 Dec: 2 days away, 36 years", n.inDays === 2 && n.years === 36);
  ok("  one that's passed this year: next year's", r.nextOccurrence(new Date("1990-11-01T00:00:00Z"), today).inDays === 337);

  section("2. A team's overview");
  const home = await legacyTenant();
  if (!home) throw new Error("no workspace to act as");
  await runAsTenant(home, async () => {
    const userIds: string[] = [];
    let departmentId = "";
    let leaveTypeId = "";
    try {
      const { workspaceClock } = await import("../src/lib/time/workspace");
      const clock = await workspaceClock();
      const now = new Date();
      const day = clock.calendarDate(now);
      const yesterday = new Date(day.getTime() - 86_400_000);
      const dept = await db.department.create({ data: { name: `${TAG} Team ${Date.now()}` }, select: { id: true } });
      departmentId = dept.id;
      const make = async (key: string, extra: Record<string, unknown> = {}) => {
        const u = await db.user.create({ data: { name: `${TAG} ${key}`, email: `${TAG.toLowerCase()}-${key.toLowerCase()}-${Date.now()}@zz.invalid`, role: "SALES", passwordHash: "x".repeat(60), departmentId: dept.id, ...extra } as never, select: { id: true } });
        userIds.push(u.id);
        return u.id;
      };
      const boss = await make("Boss");
      const inOffice = await make("InOffice");
      const home2 = await make("Home");
      const away = await make("Away");
      const gone = await make("Gone");
      const outsider = await make("Outsider");
      await db.user.updateMany({ where: { id: { in: [inOffice, home2, away, gone] } }, data: { managerId: boss } });
      // Joined this month; probation ending in a week, not confirmed; a birthday in three days.
      const in3 = new Date(day.getTime() + 3 * 86_400_000);
      await db.employeeProfile.create({ data: { userId: inOffice, joinedOn: day, probationEndsOn: new Date(day.getTime() + 7 * 86_400_000), dateOfBirth: new Date(Date.UTC(1995, in3.getUTCMonth(), in3.getUTCDate())) } });
      await db.employeeProfile.create({ data: { userId: gone, joinedOn: new Date("2020-01-01T00:00:00Z"), exitedOn: new Date(day.getTime() - 86_400_000) } });
      await db.attendanceDay.create({ data: { userId: inOffice, date: day, status: "PRESENT", checkInAt: now } });
      await db.attendanceDay.create({ data: { userId: home2, date: day, status: "WORK_FROM_HOME", checkInAt: now } });
      await db.attendanceDay.create({ data: { userId: home2, date: yesterday, status: "PRESENT", checkInAt: new Date(now.getTime() - 86_400_000) } });
      const type = await db.leaveType.create({ data: { code: `${TAG}${Date.now() % 100000}`, name: `${TAG} leave`, annualQuota: 12, paid: true }, select: { id: true } });
      leaveTypeId = type.id;
      await db.leaveRequest.create({ data: { userId: away, typeId: type.id, fromDate: day, toDate: day, days: 1, reason: TAG, status: "APPROVED", decidedAt: now } });
      await db.leaveRequest.create({ data: { userId: home2, typeId: type.id, fromDate: new Date(day.getTime() + 2 * 86_400_000), toDate: new Date(day.getTime() + 2 * 86_400_000), days: 1, reason: TAG, status: "PENDING" } });
      await db.leaveRequest.create({ data: { userId: boss, typeId: type.id, fromDate: new Date(day.getTime() + 2 * 86_400_000), toDate: new Date(day.getTime() + 2 * 86_400_000), days: 1, reason: TAG, status: "PENDING" } });
      await db.leaveRequest.create({ data: { userId: outsider, typeId: type.id, fromDate: new Date(day.getTime() + 2 * 86_400_000), toDate: new Date(day.getTime() + 2 * 86_400_000), days: 1, reason: TAG, status: "PENDING" } });

      const { peopleOverview } = await import("../src/lib/hr/overview");
      const team = [boss, inOffice, home2, away, gone];
      const o = await peopleOverview({ everyone: false, userIds: team }, { payroll: true, hiring: true, hr: false }, boss, now);
      ok("headcount: the team, without the one who left", o.headcount === 4, o.headcount);
      const holiday = !!o.holidayToday;
      if (!holiday) {
        ok("today: one in, one at home, one on leave", o.counts.IN === 1 && o.counts.WFH === 1 && o.counts.ON_LEAVE === 1, o.counts);
        ok("  the boss: absent or not in yet (or off), never counted twice", o.counts.ABSENT + o.counts.NOT_IN_YET + o.counts.OFF === 1, o.counts);
        ok("  who's on leave: named", (o.who.ON_LEAVE ?? []).some((p) => p.name === `${TAG} Away`));
      } else ok("today is a holiday: everyone without a row is off", o.counts.OFF >= 2, o.counts);
      ok("leave waiting: the team's, never the viewer's own nor an outsider's", o.leave.pending === 1, o.leave);
      ok("  and in Needs attention", o.attention.find((a) => a.key === "leave")?.count === 1);
      ok("probation ending: named, with its day", o.attention.find((a) => a.key === "probation")?.people?.some((p) => p.name === `${TAG} InOffice` && !!p.note?.startsWith("ends")) === true);
      ok("didn't clock out yesterday: named", o.attention.find((a) => a.key === "missed-punch")?.people?.some((p) => p.name === `${TAG} Home`) === true);
      ok("no HR-only items on a team's view (no record, HR desk)", !o.attention.some((a) => a.key === "no-record" || a.key === "hr-desk"));
      ok("joined this month: counted", o.joinedThisMonth >= 1);
      ok("a birthday in three days: coming up", o.events.some((e) => e.kind === "BIRTHDAY" && e.subtitle === `${TAG} InOffice` && e.inDays === 3), o.events);
      ok("headcount by team: 4 in its team", o.departments.find((d) => d.name.startsWith(`${TAG} Team`))?.count === 4);
      ok("hiring and activity: not on a team's view", o.hiring === null && o.activity === null);
      ok("payroll: only where it may be seen", o.payroll !== null && (await peopleOverview({ everyone: false, userIds: team }, { payroll: false, hiring: false, hr: false }, boss, now)).payroll === null);
      const everyone = await peopleOverview({ everyone: true }, { payroll: false, hiring: true, hr: true }, boss, now);
      ok("HR's view: everyone, with hiring and activity, the outsider's leave counted", everyone.headcount > o.headcount && everyone.hiring !== null && Array.isArray(everyone.activity) && everyone.leave.pending >= 2);

      section("3. History");
      const h = await import("../src/lib/hr/overview-history");
      ok("a month's bounds: 2026-02 is 1 Feb to 1 Mar; nonsense is none", h.monthBounds("2026-02")?.from.toISOString().startsWith("2026-02-01") === true && h.monthBounds("2026-02")?.to.toISOString().startsWith("2026-03-01") === true && h.monthBounds("2026-13") === null && h.monthBounds("x") === null);
      const created = new Date("2026-01-10T08:00:00Z");
      ok("on the books: from joining to the last day, both counted", h.onBooks({ joinedOn: new Date("2026-03-01T00:00:00Z"), exitedOn: new Date("2026-05-31T00:00:00Z"), createdAt: created }, new Date("2026-05-31T00:00:00Z")) && !h.onBooks({ joinedOn: new Date("2026-03-01T00:00:00Z"), exitedOn: new Date("2026-05-31T00:00:00Z"), createdAt: created }, new Date("2026-06-01T00:00:00Z")) && !h.onBooks({ joinedOn: new Date("2026-03-01T00:00:00Z"), exitedOn: null, createdAt: created }, new Date("2026-02-28T00:00:00Z")));
      ok("  no joining day: from the account's day", h.onBooks({ joinedOn: null, exitedOn: null, createdAt: created }, new Date("2026-01-10T00:00:00Z")) && !h.onBooks({ joinedOn: null, exitedOn: null, createdAt: created }, new Date("2026-01-09T00:00:00Z")));
      const trend = await h.peopleTrend({ everyone: false, userIds: team }, day);
      const thisMonth = trend.at(-1)!;
      ok("six months, oldest first, ending with this one", trend.length === 6 && thisMonth.month === day.toISOString().slice(0, 7));
      ok("  this month: the joiner counted, today's headcount", thisMonth.joined >= 1 && thisMonth.headcount === 4, thisMonth);
      const leftThisMonth = new Date(day.getTime() - 86_400_000).getUTCMonth() === day.getUTCMonth();
      ok("  the one who left yesterday: a leaver in their month", (leftThisMonth ? thisMonth.left : trend.at(-2)!.left) === 1, trend);
      const days = await h.attendanceByDay({ everyone: false, userIds: team }, h.monthBounds(day.toISOString().slice(0, 7))!, day);
      const todayRow = days.find((d) => d.day === day.toISOString().slice(0, 10));
      ok("attendance by day: through today, today's one in and one at home", days.at(-1)?.day === day.toISOString().slice(0, 10) && todayRow?.present === 1 && todayRow.wfh === 1, todayRow);
      const report = await h.monthReport({ everyone: false, userIds: team }, day.toISOString().slice(0, 7), day);
      ok("the report: the team's people, their days", !!report && report.people.some((p) => p.name === `${TAG} InOffice` && p.present === 1) && report.people.some((p) => p.name === `${TAG} Home` && p.wfh === 1), report?.people);
      ok("  its leave, named and typed", !!report && report.leave.some((l) => l.name === `${TAG} Away` && l.status === "Approved" && l.type === `${TAG} leave`));
      ok("  who joined (and who left, in their month)", !!report && report.movements.some((m) => m.kind === "Joined" && m.name === `${TAG} InOffice`) && (!leftThisMonth || report.movements.some((m) => m.kind === "Left" && m.name === `${TAG} Gone`)));
      ok("  nobody from outside the team", !!report && !report.people.some((p) => p.name === `${TAG} Outsider`) && !report.leave.some((l) => l.name === `${TAG} Outsider`));
      ok("  no salary in it — no field for one", !!report && !JSON.stringify(report).match(/salary|netPay|ctc|bank/i));
      ok("a month that isn't one: no report", (await h.monthReport({ everyone: false, userIds: team }, "2026-13", day)) === null);

      section("4. The home dashboard");
      const d = await import("../src/lib/dashboard/data");
      const charts = await import("../src/lib/dashboard/charts");
      actorId = boss;
      const ctx = await d.dashboardContext(boss);
      const spec = (source: "attendance" | "approvals", metric: string, type: "donut" | "table") => ({ id: "zz", source, metric, type, size: 1 as const, range: "inherit" as const, filters: {}, title: "" });
      const who = await d.widgetData(ctx, spec("attendance", "today", "donut"), "30d");
      const items = who.ok && who.data.kind === "category" ? who.data.items : [];
      const n = (label: string) => items.find((i) => i.label === label)?.value ?? 0;
      if (!holiday) {
        ok("Who's In Today: the manager and their team, as the overview counts them", who.ok && n("In the office") === 1 && n("From home") === 1 && n("On leave") === 1, who);
        ok("  its headline: in today, of who's expected", who.ok && who.data.kind === "category" && who.data.headline?.value === "2", who.ok ? who.data : who);
      } else ok("Who's In Today on a holiday: says so", who.ok && who.data.kind === "category" && !!who.data.headline?.delta?.startsWith("Holiday"));
      ok("  'Today', whatever the dashboard's range", who.ok && who.subtitle === "Today");
      const leaveRows = await d.widgetData(ctx, spec("approvals", "leave", "table"), "30d");
      const cells = leaveRows.ok && leaveRows.data.kind === "rows" ? leaveRows.data.rows.map((r) => r.cells[0]) : [];
      ok("Leave Waiting for Me: the team's request, not the manager's own nor the outsider's", cells.includes(`${TAG} Home`) && !cells.includes(`${TAG} Boss`) && !cells.includes(`${TAG} Outsider`), leaveRows);
      ok("the two are in the People charts a manager's dashboard opens with", charts.PEOPLE_CHARTS.some((c) => c.source === "attendance" && c.metric === "today") && charts.PEOPLE_CHARTS.some((c) => c.source === "approvals" && c.metric === "leave") && charts.PEOPLE_CHARTS.every((c) => charts.validChart(c) !== null));
    } finally {
      await db.leaveRequest.deleteMany({ where: { userId: { in: userIds } } });
      if (leaveTypeId) await db.leaveType.deleteMany({ where: { id: leaveTypeId } });
      await db.attendanceDay.deleteMany({ where: { userId: { in: userIds } } });
      await db.employeeProfile.deleteMany({ where: { userId: { in: userIds } } });
      await db.user.updateMany({ where: { id: { in: userIds } }, data: { managerId: null } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
      if (departmentId) await db.department.deleteMany({ where: { id: departmentId } });
    }
  });
}

main()
  .then(() => {
    console.log(`\n${passes} passed, ${failures} failed`);
    process.exit(failures ? 1 : 0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
