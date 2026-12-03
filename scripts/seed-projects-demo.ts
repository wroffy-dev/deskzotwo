/**
 * Projects to try the board on (owner, 29 Nov 2026 — "add some seed data for testing in projects"): sixteen projects
 * across every stage, on the workspace's own customers, run by its own people — each with tasks (some done), milestones,
 * updates and a document or two, healths and promised dates that include some running late.
 *
 * Every one's code starts PRJ-DEMO-, so running it again replaces them and `clean` takes them out. Written with its own
 * client to DATABASE_URL's database — no app function — so it writes where it's pointed and nowhere else
 * (the demo seed's trap, prisma/demo).
 *
 *   npx tsx scripts/seed-projects-demo.ts          (replaces the demo projects)
 *   npx tsx scripts/seed-projects-demo.ts clean    (removes them)
 */
import "dotenv/config";
import type { ProjectHealth, ProjectStatus, ProjectDocumentType } from "@prisma/client";
import { directClient } from "../src/lib/tenancy/direct-client";

const db = directClient();
const PREFIX = "PRJ-DEMO-";
const DAY = 86_400_000;

type Plan = {
  name: string;
  description: string;
  status: ProjectStatus;
  health: ProjectHealth;
  /** Days from today: when it started, and when it's promised (negative is past). */
  start: number;
  target: number;
  tasks: number;
  done: number;
  updates: string[];
  docs: [ProjectDocumentType, string][];
  value: number;
};

const PLANS: Plan[] = [
  { name: "Staff onboarding emails", description: "Write and design the five-step welcome sequence for new joiners.", status: "PROPOSED", health: "ON_TRACK", start: 7, target: 45, tasks: 10, done: 0, updates: [], docs: [["PROPOSAL", "Onboarding emails — proposal.txt"]], value: 85000 },
  { name: "Help centre refresh", description: "New information architecture, search and article templates.", status: "PROPOSED", health: "ON_TRACK", start: 14, target: 60, tasks: 8, done: 0, updates: [], docs: [], value: 140000 },
  { name: "Microsoft 365 migration", description: "Move 120 mailboxes from Google Workspace, with calendars and shared drives.", status: "DISCOVERY", health: "ON_TRACK", start: -5, target: 40, tasks: 12, done: 2, updates: ["Kick-off done. Mailbox list and sizes received from IT."], docs: [["NDA", "Mutual NDA.txt"]], value: 360000 },
  { name: "Branch network audit", description: "Audit switches, firewalls and Wi-Fi across six branches before the refresh.", status: "DISCOVERY", health: "AT_RISK", start: -12, target: 10, tasks: 9, done: 3, updates: ["Two branches haven't shared access yet — chasing the regional manager.", "Head office and Pune surveyed."], docs: [], value: 220000 },
  { name: "Payments dashboard", description: "Unify payouts, refunds and disputes in one simple view.", status: "PLANNING", health: "ON_TRACK", start: -8, target: 30, tasks: 14, done: 0, updates: ["Scope agreed: payouts and refunds first, disputes in phase two."], docs: [["SOW", "Payments dashboard — SOW.txt"]], value: 480000 },
  { name: "Wireframe for Q1 plan", description: "Wireframes for the customer self-service portal.", status: "PLANNING", health: "ON_TRACK", start: -3, target: 21, tasks: 8, done: 1, updates: [], docs: [["DESIGN", "Portal wireframes v1.txt"]], value: 95000 },
  { name: "Billing revamp", description: "Move plans to usage-based billing with new invoices.", status: "IN_PROGRESS", health: "OFF_TRACK", start: -40, target: -6, tasks: 20, done: 9, updates: ["The tax rule change needs a second pass — invoices on hold.", "Usage meters live in staging.", "Pricing tables signed off."], docs: [["SOW", "Billing revamp — SOW.txt"], ["DESIGN", "Invoice layout.txt"]], value: 650000 },
  { name: "Atlas mobile app", description: "Rebuild onboarding and the home feed for iOS and Android.", status: "IN_PROGRESS", health: "ON_TRACK", start: -55, target: 18, tasks: 24, done: 18, updates: ["Home feed in beta with 40 testers.", "Onboarding redesign shipped to TestFlight.", "API contract frozen."], docs: [["DESIGN", "Atlas — screens.txt"]], value: 1200000 },
  { name: "Analytics hub", description: "Custom reports, saved views and CSV exports.", status: "IN_PROGRESS", health: "AT_RISK", start: -30, target: 9, tasks: 20, done: 12, updates: ["CSV exports slow on large accounts — looking at paging.", "Saved views done."], docs: [], value: 380000 },
  { name: "Firewall replacement", description: "Replace the end-of-life firewalls at head office and two DCs.", status: "UAT", health: "ON_TRACK", start: -50, target: 7, tasks: 16, done: 14, updates: ["Customer testing failover this week.", "Rules migrated and reviewed."], docs: [["SIGN_OFF", "Change approval.txt"]], value: 900000 },
  { name: "Brand refresh", description: "Final logo, colours and the brand guide.", status: "UAT", health: "ON_TRACK", start: -35, target: 3, tasks: 25, done: 22, updates: ["Logo approved by the founders.", "Guide in review with marketing."], docs: [["DESIGN", "Brand guide draft.txt"]], value: 260000 },
  { name: "Chat notifications", description: "Mentions, threads and a quiet-hours setting.", status: "GO_LIVE", health: "ON_TRACK", start: -28, target: 2, tasks: 12, done: 11, updates: ["Rolling out to 25% of users today."], docs: [], value: 120000 },
  { name: "ERP integration", description: "Sync orders and invoices with the customer's ERP each night.", status: "HANDOVER", health: "ON_TRACK", start: -70, target: -2, tasks: 18, done: 18, updates: ["Training sessions done; runbook shared.", "Nightly sync stable for two weeks."], docs: [["HANDOVER", "Runbook.txt"], ["REPORT", "Sync report.txt"]], value: 720000 },
  { name: "Website rebuild", description: "New marketing site on the headless CMS.", status: "COMPLETED", health: "ON_TRACK", start: -120, target: -30, tasks: 22, done: 22, updates: ["Launched. Traffic up 18% in the first month."], docs: [["SIGN_OFF", "Go-live sign-off.txt"]], value: 540000 },
  { name: "Data centre move", description: "Move racks from the old colo to the new one.", status: "ON_HOLD", health: "AT_RISK", start: -20, target: 25, tasks: 15, done: 4, updates: ["On hold — the customer is renegotiating the colo contract."], docs: [], value: 1500000 },
  { name: "Kiosk pilot", description: "Self-check-in kiosks at two clinics.", status: "CANCELLED", health: "OFF_TRACK", start: -60, target: -10, tasks: 10, done: 3, updates: ["Cancelled by the customer after the budget review."], docs: [], value: 300000 },
];

const TASKS = ["Kick-off call", "Collect requirements", "Draft the plan", "Review with the customer", "Set up environments", "Build the first cut", "Internal QA", "Fix review comments", "Customer demo", "Write the runbook", "Train the team", "Go-live checklist", "Hypercare check-in", "Close-out report"];
const MILESTONES = ["Brief received", "Plan approved", "First delivery", "Customer sign-off", "Go live", "Handover"];
const STAGE_ORDER: ProjectStatus[] = ["PROPOSED", "DISCOVERY", "PLANNING", "IN_PROGRESS", "UAT", "GO_LIVE", "HANDOVER", "COMPLETED"];

async function clean() {
  const n = await db.project.deleteMany({ where: { code: { startsWith: PREFIX } } });
  console.log(`Removed ${n.count} demo project(s).`);
}

async function main() {
  await clean();
  if (process.argv[2] === "clean") return;

  const people = await db.user.findMany({ where: { active: true, kind: "MEMBER" }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } });
  const customers = await db.company.findMany({ where: { relationshipType: "CLIENT" }, orderBy: { createdAt: "asc" }, take: 40, select: { id: true, name: true } });
  const types = await db.projectType.findMany({ where: { active: true }, select: { id: true } });
  if (people.length < 3 || customers.length === 0) throw new Error("Needs at least three people and one customer.");
  const owner = (await db.user.findFirst({ where: { isSuperAdmin: true }, select: { id: true } }))?.id ?? people[0]!.id;
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const day = (n: number) => new Date(today.getTime() + n * DAY);
  const pick = <T,>(list: T[], i: number) => list[i % list.length]!;

  let i = 0;
  for (const plan of PLANS) {
    i += 1;
    const manager = pick(people, i * 3);
    const team = [manager, pick(people, i * 3 + 1), pick(people, i * 3 + 2), ...(i % 2 ? [pick(people, i * 3 + 5)] : [])];
    const unique = [...new Map(team.map((p) => [p.id, p])).values()];
    const customer = pick(customers, i * 2);
    const stageIndex = STAGE_ORDER.indexOf(plan.status);
    const milestonesDone = plan.status === "COMPLETED" ? MILESTONES.length : Math.max(0, Math.min(MILESTONES.length - 1, stageIndex - 1));
    const project = await db.project.create({
      data: {
        code: `${PREFIX}${String(i).padStart(3, "0")}`,
        name: plan.name,
        description: plan.description,
        status: plan.status,
        health: plan.health,
        companyId: customer.id,
        typeId: types.length ? pick(types, i).id : null,
        startDate: day(plan.start),
        targetEndDate: day(plan.target),
        actualEndDate: plan.status === "COMPLETED" ? day(plan.target + 3) : null,
        managerId: manager.id,
        value: plan.value,
        createdById: owner,
        stakeholders: { create: unique.map((p, k) => ({ userId: p.id, role: k === 0 ? ("PROJECT_MANAGER" as const) : k === 1 ? ("TECHNICAL_LEAD" as const) : ("TEAM_MEMBER" as const), addedById: owner })) },
        milestones: {
          create: MILESTONES.map((name, k) => ({
            name,
            sortOrder: k,
            dueDate: day(plan.start + Math.round(((plan.target - plan.start) * (k + 1)) / MILESTONES.length)),
            completedAt: k < milestonesDone ? day(plan.start + Math.round(((plan.target - plan.start) * (k + 1)) / MILESTONES.length) - 1) : null,
            completedById: k < milestonesDone ? manager.id : null,
          })),
        },
      },
      select: { id: true },
    });
    for (let t = 0; t < plan.tasks; t++) {
      const done = t < plan.done;
      const assignee = pick(unique, t);
      await db.task.create({
        data: {
          title: `${pick(TASKS, t)}${t >= TASKS.length ? ` (${Math.floor(t / TASKS.length) + 1})` : ""}`,
          projectId: project.id,
          createdByUserId: manager.id,
          assignedToUserId: assignee.id,
          dueDate: day(plan.start + Math.round(((plan.target - plan.start) * (t + 1)) / plan.tasks)),
          done,
          doneAt: done ? day(Math.min(-1, plan.start + t)) : null,
          status: done ? "DONE" : t === plan.done ? "IN_PROGRESS" : "TODO",
          priority: t % 7 === 0 ? "HIGH" : "MEDIUM",
        } as never,
      });
    }
    for (const [k, body] of plan.updates.entries()) {
      await db.projectUpdate.create({ data: { projectId: project.id, body, health: plan.health, authorId: manager.id, at: new Date(Date.now() - k * 4 * DAY - 2 * 3600_000) } });
    }
    for (const [type, name] of plan.docs) {
      const text = `${name.replace(/\.txt$/, "")} — ${plan.name} for ${customer.name}. Demo document.`;
      await db.projectDocument.create({ data: { projectId: project.id, type, name, fileDataUrl: `data:text/plain;base64,${Buffer.from(text).toString("base64")}`, mimeType: "text/plain", sizeBytes: Buffer.byteLength(text), uploadedById: manager.id } });
    }
    console.log(`  ${plan.status.padEnd(12)} ${plan.name} — ${customer.name}, ${manager.name}`);
  }
  console.log(`\nSeeded ${PLANS.length} demo projects.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
