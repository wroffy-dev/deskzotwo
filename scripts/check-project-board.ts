/**
 * check:project-board — Projects › Board (owner, 29 Nov 2026 — listProjectCards and moveProject in src/actions/project.ts).
 *
 *   1. The cards: only the projects this person may open (a member's, not another's); tasks done of all; the people on
 *      it; its updates and documents; the filters (manager, type, health, mine, words).
 *   3. The timeline (phase 2): each project's start, promise and end, its dated milestones, by the same rule; drawn —
 *      a bar, the days past a promise in red, diamonds, today's line, and the undated listed apart.
 *   2. Moving: needs "Manage projects" and a project they may change; moved, everybody else on it told, in the audit
 *      log; Completed keeps today as its end, and the board's Undo the same day takes it off again.
 *
 * Its own role, people, customer and projects (ZZPB …), removed in a finally.
 *
 *   npm run check:project-board
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

type Actor = { id: string; role: string; name: string; email: string };
let actor: Actor | null = null;

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "@/lib/session" || request.endsWith("lib/session")) {
    return { requireUser: async () => actor, currentUser: async () => actor, viewAsContext: async () => null, refuseWhileViewingAs: async () => null };
  }
  if (request === "@/lib/modules-access" || request.endsWith("lib/modules-access")) {
    const real = originalLoad.call(this, request, parent, isMain) as Record<string, unknown>;
    return { ...real, requireModuleUser: async () => actor, requireModuleAccess: async () => actor, moduleAvailableForTenant: async () => true };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);
const TAG = "ZZPB";
const ROLE = "ZZPROBE_PB";

async function cleanup() {
  const companies = (await db.company.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } })).map((c) => c.id);
  const projects = (await db.project.findMany({ where: { companyId: { in: companies } }, select: { id: true } })).map((p) => p.id);
  await db.task.deleteMany({ where: { projectId: { in: projects } } });
  await db.project.deleteMany({ where: { id: { in: projects } } });
  await db.projectType.deleteMany({ where: { name: { startsWith: TAG } } });
  await db.company.deleteMany({ where: { id: { in: companies } } });
  const users = (await db.user.findMany({ where: { role: ROLE }, select: { id: true } })).map((u) => u.id);
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.rolePermission.deleteMany({ where: { role: ROLE } });
  await db.role.deleteMany({ where: { key: ROLE } });
}

async function main() {
  await cleanup();
  const admin = await db.user.findFirstOrThrow({ where: { isSuperAdmin: true, active: true }, select: { id: true, role: true, name: true, email: true } });
  try {
    await db.role.create({ data: { key: ROLE, name: TAG } });
    for (const permission of ["projects.view", "projects.manage", "section.projects"]) await db.rolePermission.create({ data: { role: ROLE, permission, allowed: true } });
    const person = (k: string) => db.user.create({ data: { name: `${TAG} ${k}`, email: `${k}-${Date.now()}@zzpb.invalid`, role: ROLE, passwordHash: "x".repeat(60) }, select: { id: true, role: true, name: true, email: true } });
    const pm = await person("pm");
    const mate = await person("mate");
    const outsider = await person("outsider");
    const company = await db.company.create({ data: { name: `${TAG} Customer`, normalizedName: `${TAG.toLowerCase()} customer`, relationshipType: "CLIENT", createdById: admin.id }, select: { id: true } });
    const type = await db.projectType.create({ data: { name: `${TAG} Website` }, select: { id: true } });
    const make = (n: number, extra: Record<string, unknown> = {}, people = [pm.id, mate.id]) =>
      db.project.create({
        data: {
          code: `PRJ-ZZPB-${Date.now()}-${n}`,
          name: `${TAG} Project ${n}`,
          description: `What ${n} is`,
          companyId: company.id,
          createdById: admin.id,
          managerId: people[0],
          stakeholders: { create: people.map((userId, i) => ({ userId, role: i === 0 ? ("PROJECT_MANAGER" as const) : ("TEAM_MEMBER" as const) })) },
          ...extra,
        } as never,
        select: { id: true, code: true },
      });
    const p1 = await make(1, {
      status: "IN_PROGRESS",
      typeId: type.id,
      health: "AT_RISK",
      startDate: new Date("2026-10-01T00:00:00Z"),
      targetEndDate: new Date("2026-11-18T00:00:00Z"),
      milestones: { create: [{ name: "Plan approved", sortOrder: 0, dueDate: new Date("2026-10-15T00:00:00Z"), completedAt: new Date("2026-10-14T00:00:00Z") }, { name: "Go live", sortOrder: 1, dueDate: new Date("2026-11-18T00:00:00Z") }, { name: "Undated", sortOrder: 2 }] },
    });
    const p3 = await make(3, { status: "PLANNING" });
    const p2 = await make(2, { status: "PLANNING" }, [outsider.id]);
    for (const done of [true, true, false, false, false]) await db.task.create({ data: { title: `${TAG} task`, projectId: p1.id, done, createdByUserId: pm.id } as never });

    const { listProjectCards, moveProject } = await import("../src/actions/project");

    section("1. The cards");
    actor = pm;
    const board = await listProjectCards();
    const c1 = board.cards.find((c) => c.id === p1.id);
    ok("a project they're on is on their board", !!c1 && board.canManage);
    ok("  one they aren't on isn't", !board.cards.some((c) => c.id === p2.id));
    ok("  tasks done of all: 2 of 5", c1?.tasks.done === 2 && c1.tasks.total === 5, c1?.tasks);
    ok("  the people on it, the customer, the line, the date and health", !!c1 && c1.people.map((p) => p.id).sort().join() === [pm.id, mate.id].sort().join() && c1.company === `${TAG} Customer` && c1.description === "What 1 is" && c1.targetEndDate === "2026-11-18" && c1.health === "AT_RISK" && c1.type === `${TAG} Website`, c1);
    ok("filters: by type, by health, by words, mine", (await listProjectCards({ typeId: type.id })).cards.every((c) => c.type === `${TAG} Website`) && (await listProjectCards({ health: "OFF_TRACK" })).cards.every((c) => c.id !== p1.id) && (await listProjectCards({ q: `${TAG} Project 1` })).cards.some((c) => c.id === p1.id) && (await listProjectCards({ mineOnly: true })).cards.some((c) => c.id === p1.id));
    actor = outsider;
    ok("  the other person's board: theirs, not this one", (await listProjectCards()).cards.some((c) => c.id === p2.id) && !(await listProjectCards()).cards.some((c) => c.id === p1.id));

    section("3. The timeline");
    const { listProjectTimeline } = await import("../src/actions/project");
    actor = pm;
    const line = await listProjectTimeline();
    const t1 = line.find((p) => p.id === p1.id);
    ok("start, promise and the dated milestones — done or not", !!t1 && t1.start === "2026-10-01" && t1.target === "2026-11-18" && t1.milestones.length === 2 && t1.milestones[0]!.done && !t1.milestones[1]!.done, t1);
    ok("  by the same rule: not another's project", !line.some((p) => p.id === p2.id));
    ok("  the filters too", (await listProjectTimeline({ health: "OFF_TRACK" })).every((p) => p.id !== p1.id));
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { ProjectTimeline } = await import("../src/components/projects/project-timeline");
    const html = renderToStaticMarkup(createElement(ProjectTimeline, { projects: line.filter((p) => p.id === p1.id || p.id === p3.id), today: "2026-11-29" }));
    ok("drawn: its bar, eleven days past its promise in red, its diamonds, today", html.includes(`/projects/${p1.id}`) && html.includes("11 days past 18 Nov") && (html.match(/rotate-45/g) ?? []).length >= 2 && html.includes("Today"), html.slice(0, 300));
    ok("  an undated one listed apart, to be given dates", html.includes("No dates yet") && html.includes(`${TAG} Project 3`));

    section("4. The list");
    actor = pm;
    const { ProjectList } = await import("../src/components/projects/project-board");
    const cards = (await listProjectCards({ status: "IN_PROGRESS" })).cards;
    ok("the list reads the cards, by stage too", cards.length >= 1 && cards.every((c) => c.status === "IN_PROGRESS") && cards.some((c) => c.id === p1.id));
    const listHtml = renderToStaticMarkup(createElement(ProjectList, { cards: cards.filter((c) => c.id === p1.id), today: "2026-11-29" }));
    ok("  a row says what its card does: faces, tasks, the late date, health", listHtml.includes(`${TAG} pm`) && listHtml.includes(`${TAG} mate`) && listHtml.includes("2/5 tasks") && listHtml.includes("40%") && listHtml.includes("bg-danger-bg") && listHtml.includes("At risk"), listHtml.slice(0, 300));

    section("2. Moving");
    actor = outsider;
    ok("somebody not on it can't move it", !(await moveProject(p1.id, "UAT")).ok);
    actor = pm;
    ok("  nor to a stage that isn't one", !(await moveProject(p1.id, "NOPE" as never)).ok);
    const moved = await moveProject(p1.id, "UAT");
    ok("moved: in progress to customer testing (UAT)", moved.ok && moved.data.from === "IN_PROGRESS" && (await db.project.findUniqueOrThrow({ where: { id: p1.id } })).status === "UAT", moved);
    ok("  the rest of the team told, not the one who moved it", (await db.notification.count({ where: { userId: mate.id, type: "PROJECT_STATUS_CHANGED" } })) === 1 && (await db.notification.count({ where: { userId: pm.id, type: "PROJECT_STATUS_CHANGED" } })) === 0);
    ok("  in the audit log, from and to", (await db.auditLog.count({ where: { entityType: "Project", entityId: p1.id, entityLabel: { contains: "moved from In progress to Customer testing" } } })) === 1);
    ok("  the same stage again: nothing happens", (await moveProject(p1.id, "UAT")).ok && (await db.notification.count({ where: { userId: mate.id, type: "PROJECT_STATUS_CHANGED" } })) === 1);
    const done = await moveProject(p1.id, "COMPLETED");
    const ended = await db.project.findUniqueOrThrow({ where: { id: p1.id }, select: { status: true, actualEndDate: true } });
    ok("Completed keeps today as the day it ended", done.ok && ended.status === "COMPLETED" && !!ended.actualEndDate, ended);
    const undone = await moveProject(p1.id, "UAT");
    const back = await db.project.findUniqueOrThrow({ where: { id: p1.id }, select: { status: true, actualEndDate: true } });
    ok("  Undo the same day takes it off again", undone.ok && back.status === "UAT" && back.actualEndDate === null, back);
    await db.rolePermission.deleteMany({ where: { role: ROLE, permission: "projects.manage" } });
    const { forgetResolved } = (await import("../src/lib/authz/resolve")) as unknown as { forgetResolved?: (id: string) => void };
    forgetResolved?.(pm.id);
    const refused = await moveProject(p1.id, "GO_LIVE");
    ok("without Manage projects: refused", !refused.ok || (await db.project.findUniqueOrThrow({ where: { id: p1.id } })).status === "UAT", refused);
  } finally {
    await cleanup();
  }
  await db.$disconnect();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

void main();
