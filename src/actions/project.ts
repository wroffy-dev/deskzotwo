"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import type {
  ProjectHealth,
  ProjectRiskKind,
  ProjectRiskSeverity,
  ProjectRiskStatus,
  ProjectStakeholderRole,
  ProjectStatus,
} from "@prisma/client";
import { db } from "@/lib/db";
import { moduleAccessFor, requireModuleAccess, requireModuleUser } from "@/lib/modules-access";
import { toPlain } from "@/lib/serialize";
import { recordAudit } from "@/lib/audit";
import { notifyUser } from "@/lib/notify";
import { hasEffectivePermission, viewerHas } from "@/actions/permission";
import { visibleProjectsWhere } from "@/lib/projects/visibility";
import { projectAccess } from "@/lib/authz/access";
import { companyAccess, mayAccess } from "@/lib/authz/access";
import { milestonesFromTemplate, projectStatusLabels } from "@/lib/projects/status";
import { partyDetails } from "@/lib/proposals/party";
import { workspaceClock } from "@/lib/time/workspace";
import { createTradeDocument } from "@/actions/trade-document";
import type { ActionResult } from "@/actions/company";
import { clip, clipOrNull, TEXT_MAX } from "@/lib/text/bounded";
import { baseCurrency } from "@/lib/currency";
import { workspacePack } from "@/lib/country-pack";
import { maskContactRows } from "@/lib/contacts/masking";
import { emailCustomerAboutStage } from "@/lib/projects/portal-mail";

/**
 * Delivered work for a customer — a website build, a mail migration, an implementation.
 *
 * Every read asks the project rule (src/lib/authz/access.ts, "projects") — its members, or everyone's
 * with "See every project", until a role sets a level of its own; the reasoning for members only is in
 * lib/projects/visibility.ts. Every write asks it for editing. The rule matters most in the places
 * nobody thinks about: a count on a dashboard and a name in a search result leak just as surely as a
 * detail page.
 */

/** Whether this person may change projects at all — which ones is the project rule's (projectAccess). */
async function access(userId: string) {
  return { manage: await hasEffectivePermission(userId, "projects.manage") };
}

/**
 * Whether this person may work with a company's name and people here: one their account access
 * reaches, or the customer of a project they're on. A project's people work with its customer
 * whoever the account is assigned to — that is the module's own rule (src/lib/projects/visibility.ts)
 * — but a company id from anywhere else was answered with that company's contacts.
 */
async function mayWorkWith(userId: string, companyId: string): Promise<boolean> {
  if (await mayAccess(userId, "companies", "view", companyId)) return true;
  return (await db.project.count({ where: { AND: [{ companyId }, await projectAccess(userId, "view")] } })) > 0;
}

/** A project this person may change, or null — the single gate every write goes through. */
async function readable(projectId: string, userId: string) {
  return db.project.findFirst({
    where: { AND: [{ id: projectId }, await projectAccess(userId, "edit")] },
    select: { id: true, code: true, name: true, managerId: true, companyId: true },
  });
}

/**
 * The next project reference, e.g. PRJ-2026-0041.
 *
 * Counted rather than sequenced, and retried on collision by the caller: two projects created in
 * the same second would otherwise both take the same number, and a unique index turning that into
 * an error is better than two projects quietly sharing a reference.
 */
async function nextCode(): Promise<string> {
  const year = new Date().getUTCFullYear();
  const prefix = `PRJ-${year}-`;
  const last = await db.project.findFirst({
    where: { code: { startsWith: prefix } },
    orderBy: { code: "desc" },
    select: { code: true },
  });
  const n = last ? Number(last.code.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(n).padStart(4, "0")}`;
}

export type ProjectFilters = {
  companyId?: string;
  status?: ProjectStatus;
  health?: ProjectHealth;
  managerId?: string;
  typeId?: string;
  q?: string;
  /**
   * Ignore `projects.viewAll` and return only the projects this person is actually on.
   *
   * For the dashboard. A home screen is personal, and a delivery head's would otherwise fill with
   * every customer's implementation — including the fact that credentials are stored against them.
   * Wanting every project is what the Projects screen is for.
   */
  mineOnly?: boolean;
};

export async function listProjects(filters?: ProjectFilters) {
  const user = await requireModuleUser("projects");
  if (!(await viewerHas("projects.view"))) return [];

  const where: Prisma.ProjectWhereInput = {
    AND: [
      await projectAccess(user.id, "view"),
      // "Mine": the projects this person is on, whatever else they may open.
      ...(filters?.mineOnly ? [visibleProjectsWhere(user.id, false)] : []),
      ...(filters?.companyId ? [{ companyId: filters.companyId }] : []),
      ...(filters?.status ? [{ status: filters.status }] : []),
      ...(filters?.health ? [{ health: filters.health }] : []),
      ...(filters?.managerId ? [{ managerId: filters.managerId }] : []),
      ...(filters?.typeId ? [{ typeId: filters.typeId }] : []),
      ...(filters?.q
        ? [
            {
              OR: [
                { name: { contains: filters.q, mode: "insensitive" as const } },
                { code: { contains: filters.q, mode: "insensitive" as const } },
                { company: { name: { contains: filters.q, mode: "insensitive" as const } } },
              ],
            },
          ]
        : []),
    ],
  };

  const rows = await db.project.findMany({
    where,
    orderBy: [{ status: "asc" }, { targetEndDate: "asc" }],
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      health: true,
      startDate: true,
      targetEndDate: true,
      actualEndDate: true,
      value: true,
      company: { select: { id: true, name: true } },
      type: { select: { id: true, name: true } },
      manager: { select: { id: true, name: true } },
      milestones: { select: { completedAt: true } },
      _count: { select: { risks: true, stakeholders: true } },
    },
  });
  return toPlain(rows);
}

export async function getProject(id: string) {
  const user = await requireModuleAccess("projects");
  if (!(await viewerHas("projects.view"))) return null;

  const project = await db.project.findFirst({
    where: { AND: [{ id }, await projectAccess(user.id, "view")] },
    include: {
      company: { select: { id: true, companySeq: true, name: true } },
      type: { select: { id: true, name: true } },
      manager: { select: { id: true, name: true, email: true, phone: true } },
      createdBy: { select: { id: true, name: true } },
      companyProduct: { select: { id: true, orderSeq: true } },
      stakeholders: {
        orderBy: { createdAt: "asc" },
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, photoUpdatedAt: true } },
          contact: { select: { id: true, name: true, email: true, phone: true, designation: true } },
        },
      },
      milestones: { orderBy: [{ sortOrder: "asc" }, { dueDate: "asc" }], include: { completedBy: { select: { name: true } } } },
      billingMilestones: {
        orderBy: { sortOrder: "asc" },
        include: { document: { select: { id: true, docNumber: true, docType: true, status: true, total: true } } },
      },
      risks: {
        orderBy: [{ status: "asc" }, { severity: "desc" }, { raisedOn: "desc" }],
        include: { owner: { select: { id: true, name: true } }, raisedBy: { select: { name: true } } },
      },
      updates: { orderBy: { at: "desc" }, take: 20, include: { author: { select: { name: true } } } },
      // Note the absent `credentials` — those are loaded only by their own action, which has its
      // own permission. Including them here would put the count, and eventually the values, on a
      // page whose access rule is merely "is a stakeholder".
      documents: {
        orderBy: { createdAt: "desc" },
        // fileDataUrl is deliberately not selected: a page listing ten agreements would otherwise
        // ship forty megabytes of base64 to render ten file names.
        select: {
          id: true, type: true, name: true, note: true, mimeType: true, sizeBytes: true, createdAt: true,
          uploadedBy: { select: { name: true } },
        },
      },
      tasks: { where: { done: false }, orderBy: { dueDate: "asc" }, include: { assignedTo: { select: { name: true } } } },
    },
  });
  if (!project) return null;
  // The customer's people among its stakeholders as the contacts policy shows them in a list — a project's page is not
  // the contact's (owner, 5 Nov 2026 — Phase 3 masking fixes, audit H.4.3; src/lib/contacts/masking.ts): their email and
  // phone went out in full. Our own staff on it are colleagues, as everywhere.
  const people = await maskContactRows(user.id, "list", project.stakeholders.flatMap((s) => (s.contact ? [s.contact] : [])));
  const seen = new Map(people.map((c) => [c.id, c]));
  return toPlain({ ...project, stakeholders: project.stakeholders.map((s) => ({ ...s, contact: s.contact ? (seen.get(s.contact.id) ?? null) : null })) });
}

export async function saveProject(input: {
  id?: string;
  companyId: string;
  typeId?: string;
  name: string;
  description?: string;
  status?: ProjectStatus;
  health?: ProjectHealth;
  startDate?: string;
  targetEndDate?: string;
  actualEndDate?: string;
  managerId?: string;
  companyProductId?: string;
  value?: string;
  /** Only on create, and only when a type is chosen. */
  applyTemplate?: boolean;
}): Promise<ActionResult<{ id: string }>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't create or edit projects." };

  const name = input.name.trim();
  if (!name) return { ok: false, error: "Give the project a name." };

  const date = (v?: string) => (v ? new Date(`${v}T00:00:00.000Z`) : null);
  const startDate = date(input.startDate);

  // The customer and the order it delivers. A new project, or one moved to another customer, is for a
  // company this person can open; an order linked to it is that company's, and one they can open.
  // Neither was checked: a project could be pointed at any account and show its order back.
  const stored = input.id
    ? await db.project.findUnique({ where: { id: input.id }, select: { companyId: true, companyProductId: true } })
    : null;
  if ((!stored || stored.companyId !== input.companyId) && !(await mayAccess(user.id, "companies", "view", input.companyId))) {
    return { ok: false, error: "That company no longer exists." };
  }
  if (input.companyProductId && input.companyProductId !== stored?.companyProductId) {
    const order = await db.companyProduct.findUnique({ where: { id: input.companyProductId }, select: { companyId: true } });
    if (!order || order.companyId !== input.companyId || !(await mayAccess(user.id, "orders", "view", input.companyProductId))) {
      return { ok: false, error: "That order isn't this company's." };
    }
  }

  const scalars = {
    companyId: input.companyId,
    typeId: input.typeId || null,
    name,
    description: input.description?.trim() || null,
    status: input.status ?? "PROPOSED",
    health: input.health ?? "ON_TRACK",
    startDate,
    targetEndDate: date(input.targetEndDate),
    actualEndDate: date(input.actualEndDate),
    managerId: input.managerId || null,
    companyProductId: input.companyProductId || null,
    value: input.value ? new Prisma.Decimal(input.value) : null,
  };

  if (input.id) {
    const existing = await readable(input.id, user.id);
    if (!existing) return { ok: false, error: "That project doesn't exist, or you're not on it." };

    const before = await db.project.findUniqueOrThrow({ where: { id: input.id }, select: { status: true } });
    await db.project.update({ where: { id: input.id }, data: scalars });

    if (before.status !== scalars.status) await announceStatus(input.id, scalars.status, user.id);
    await recordAudit({
      userId: user.id,
      action: "UPDATE",
      entityType: "Project",
      entityId: input.id,
      entityLabel: `${existing.code} — ${name}`,
    });
    revalidatePath(`/projects/${input.id}`);
    return { ok: true, data: { id: input.id } };
  }

  // Retried because `nextCode` counts rather than sequences: two people creating a project in the
  // same moment would otherwise collide on the unique index.
  let created: { id: string; code: string } | null = null;
  for (let attempt = 0; attempt < 5 && !created; attempt++) {
    try {
      created = await db.project.create({
        data: {
          ...scalars,
          code: await nextCode(),
          createdById: user.id,
          stakeholders: {
            // The manager and the creator are written in, so a project can never exist that nobody
            // can open — which under a stakeholders-only rule is otherwise one careless form away.
            create: [
              ...(input.managerId ? [{ userId: input.managerId, role: "PROJECT_MANAGER" as const, addedById: user.id }] : []),
              ...(input.managerId === user.id ? [] : [{ userId: user.id, role: "TEAM_MEMBER" as const, addedById: user.id }]),
            ],
          },
        },
        select: { id: true, code: true },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
  if (!created) return { ok: false, error: "Couldn't allocate a project number. Try again." };

  if (input.applyTemplate && input.typeId) {
    const template = await db.projectTemplateMilestone.findMany({
      where: { typeId: input.typeId },
      select: { name: true, note: true, dayOffset: true, sortOrder: true },
    });
    const milestones = milestonesFromTemplate(template, startDate);
    if (milestones.length > 0) {
      await db.projectMilestone.createMany({ data: milestones.map((m) => ({ ...m, projectId: created!.id })) });
    }
  }

  await recordAudit({
    userId: user.id,
    action: "CREATE",
    entityType: "Project",
    entityId: created.id,
    entityLabel: `${created.code} — ${name}`,
  });
  revalidatePath("/projects");
  return { ok: true, data: { id: created.id } };
}

/** Everyone on the project except whoever caused it, told that the status moved. */
async function announceStatus(projectId: string, status: ProjectStatus, actorId: string) {
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: { code: true, name: true, stakeholders: { where: { userId: { not: null } }, select: { userId: true } } },
  });
  if (!project) return;
  const ids = [...new Set(project.stakeholders.map((s) => s.userId!).filter((id) => id !== actorId))];
  await Promise.all(
    ids.map((userId) =>
      notifyUser({
        userId,
        type: "PROJECT_STATUS_CHANGED",
        title: `${project.code} is now ${projectStatusLabels[status].toLowerCase()}`,
        message: project.name,
        link: `/projects/${projectId}`,
      }),
    ),
  );
}

// ─── Stakeholders ───────────────────────────────────────────────────────────────────────────────

export async function addStakeholder(input: {
  projectId: string;
  userId?: string;
  contactId?: string;
  role: ProjectStakeholderRole;
  note?: string;
}): Promise<ActionResult<null>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't change who's on a project." };

  const project = await readable(input.projectId, user.id);
  if (!project) return { ok: false, error: "That project doesn't exist, or you're not on it." };
  if (!input.userId && !input.contactId) return { ok: false, error: "Choose a colleague or a customer contact." };
  if (input.userId && input.contactId) return { ok: false, error: "A stakeholder is one person, not two." };
  // A customer stakeholder is one of this project's customer's people — any contact id was taken, and
  // the project page then showed that person's email and phone.
  if (input.contactId) {
    const contact = await db.contact.findUnique({ where: { id: input.contactId }, select: { companyId: true } });
    if (!contact || contact.companyId !== project.companyId) return { ok: false, error: "That contact isn't one of this customer's." };
  }

  try {
    await db.projectStakeholder.create({
      data: {
        projectId: input.projectId,
        userId: input.userId || null,
        contactId: input.contactId || null,
        role: input.role,
        // Typed text is capped before it is stored (owner, 15 Nov 2026 — input bounds).
        note: clipOrNull(input.note, TEXT_MAX.paragraph),
        addedById: user.id,
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, error: "They're already on this project." };
    }
    throw err;
  }

  // Adding somebody is also granting them sight of the project, so they are told — both because
  // it is useful and because a silent grant is one nobody reviews.
  if (input.userId && input.userId !== user.id) {
    await notifyUser({
      userId: input.userId,
      type: "PROJECT_STAKEHOLDER_ADDED",
      title: `You're on ${project.code}`,
      message: `${project.name} — added by ${user.name}`,
      link: `/projects/${input.projectId}`,
    });
  }

  await recordAudit({
    userId: user.id,
    action: "UPDATE",
    entityType: "Project",
    entityId: input.projectId,
    entityLabel: `${project.code} — stakeholder added`,
  });
  revalidatePath(`/projects/${input.projectId}`);
  return { ok: true, data: null };
}

export async function removeStakeholder(id: string): Promise<ActionResult<null>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't change who's on a project." };

  const row = await db.projectStakeholder.findUnique({
    where: { id },
    select: { id: true, projectId: true, userId: true, project: { select: { code: true, managerId: true, createdById: true } } },
  });
  if (!row) return { ok: false, error: "They're not on this project." };
  const project = await readable(row.projectId, user.id);
  if (!project) return { ok: false, error: "That project doesn't exist, or you're not on it." };

  // Removing the manager's own row would leave the project readable only through the manager
  // fallback — legal, but confusing. Refusing is clearer than silently half-removing them.
  if (row.userId && row.userId === row.project.managerId) {
    return { ok: false, error: "They're the project manager. Change the manager first." };
  }

  await db.projectStakeholder.delete({ where: { id } });
  await recordAudit({
    userId: user.id,
    action: "UPDATE",
    entityType: "Project",
    entityId: row.projectId,
    entityLabel: `${project.code} — stakeholder removed`,
  });
  revalidatePath(`/projects/${row.projectId}`);
  return { ok: true, data: null };
}

// ─── Milestones, risks, updates, billing ────────────────────────────────────────────────────────

export async function saveMilestone(input: {
  id?: string;
  projectId: string;
  name: string;
  note?: string;
  dueDate?: string;
  sortOrder?: number;
}): Promise<ActionResult<null>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't edit this project's plan." };
  const project = await readable(input.projectId, user.id);
  if (!project) return { ok: false, error: "That project doesn't exist, or you're not on it." };
  const name = clip(input.name, TEXT_MAX.name);
  if (!name) return { ok: false, error: "Give the milestone a name." };

  const data = {
    name,
    note: clipOrNull(input.note, TEXT_MAX.paragraph),
    dueDate: input.dueDate ? new Date(`${input.dueDate}T00:00:00.000Z`) : null,
    sortOrder: input.sortOrder ?? 0,
  };
  if (input.id) {
    // Access was checked against `input.projectId`, so the write is held to that project too: a
    // milestone id from a project the caller can't edit updates nothing.
    const { count } = await db.projectMilestone.updateMany({ where: { id: input.id, projectId: input.projectId }, data });
    if (count === 0) return { ok: false, error: "That milestone isn't on this project." };
  } else await db.projectMilestone.create({ data: { ...data, projectId: input.projectId } });

  revalidatePath(`/projects/${input.projectId}`);
  return { ok: true, data: null };
}

export async function setMilestoneDone(id: string, done: boolean): Promise<ActionResult<null>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't edit this project's plan." };

  const row = await db.projectMilestone.findUnique({ where: { id }, select: { projectId: true, completedAt: true } });
  if (!row) return { ok: false, error: "That milestone no longer exists." };
  const project = await readable(row.projectId, user.id);
  if (!project) return { ok: false, error: "That project doesn't exist, or you're not on it." };

  await db.projectMilestone.update({
    where: { id },
    data: done ? { completedAt: new Date(), completedById: user.id } : { completedAt: null, completedById: null },
  });
  // Newly done: a customer following it on the portal is told (owner, 16 Nov 2026 — src/lib/projects/portal-mail.ts).
  if (done && !row.completedAt) await emailCustomerAboutStage(id, "DONE");
  revalidatePath(`/projects/${row.projectId}`);
  return { ok: true, data: null };
}

export async function deleteMilestone(id: string): Promise<ActionResult<null>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't edit this project's plan." };
  const row = await db.projectMilestone.findUnique({ where: { id }, select: { projectId: true } });
  if (!row) return { ok: false, error: "That milestone no longer exists." };
  if (!(await readable(row.projectId, user.id))) {
    return { ok: false, error: "That project doesn't exist, or you're not on it." };
  }
  // Revenue invoiced on a stage "earned when" this is done waits for it; without it, it never would.
  const waiting = await db.revenueSchedule.count({
    where: { status: { in: ["PENDING_APPROVAL", "ACTIVE"] }, billingMilestone: { deliveryMilestoneId: id } },
  });
  if (waiting > 0) {
    return { ok: false, error: "Revenue on a billing stage is waiting for this milestone, so it can't be removed." };
  }
  await db.projectMilestone.delete({ where: { id } });
  revalidatePath(`/projects/${row.projectId}`);
  return { ok: true, data: null };
}

export async function saveRisk(input: {
  id?: string;
  projectId: string;
  kind: ProjectRiskKind;
  title: string;
  detail?: string;
  severity: ProjectRiskSeverity;
  status: ProjectRiskStatus;
  mitigation?: string;
  ownerId?: string;
}): Promise<ActionResult<null>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't edit this project." };
  const project = await readable(input.projectId, user.id);
  if (!project) return { ok: false, error: "That project doesn't exist, or you're not on it." };
  const title = clip(input.title, TEXT_MAX.name);
  if (!title) return { ok: false, error: "Say what the risk is." };

  const closing = input.status === "RESOLVED" || input.status === "CLOSED";
  const data = {
    kind: input.kind,
    title,
    detail: clipOrNull(input.detail, TEXT_MAX.notes),
    severity: input.severity,
    status: input.status,
    mitigation: clipOrNull(input.mitigation, TEXT_MAX.notes),
    ownerId: input.ownerId || null,
    resolvedOn: closing ? new Date() : null,
  };

  if (input.id) {
    // Held to the project access was checked against, as a milestone's save is.
    const { count } = await db.projectRisk.updateMany({ where: { id: input.id, projectId: input.projectId }, data });
    if (count === 0) return { ok: false, error: "That risk isn't on this project." };
  } else await db.projectRisk.create({ data: { ...data, projectId: input.projectId, raisedById: user.id } });

  revalidatePath(`/projects/${input.projectId}`);
  return { ok: true, data: null };
}

/**
 * A written update.
 *
 * Also moves the project's health, because the two happening separately is how a project sits on
 * green for a month with three updates underneath it saying otherwise. The health is copied onto
 * the update as well, so the history keeps what was true at the time.
 */
export async function postUpdate(input: {
  projectId: string;
  body: string;
  health: ProjectHealth;
}): Promise<ActionResult<null>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't post updates on this project." };
  const project = await readable(input.projectId, user.id);
  if (!project) return { ok: false, error: "That project doesn't exist, or you're not on it." };
  const body = clip(input.body, TEXT_MAX.notes);
  if (!body) return { ok: false, error: "An empty update tells nobody anything." };

  await db.$transaction(async (tx) => {
    await tx.projectUpdate.create({
      data: { projectId: input.projectId, body, health: input.health, authorId: user.id },
    });
    await tx.project.update({ where: { id: input.projectId }, data: { health: input.health } });
  });

  revalidatePath(`/projects/${input.projectId}`);
  return { ok: true, data: null };
}

/**
 * Adds or edits a billing stage.
 *
 * On an update, `status`, `documentId`, `deliveryMilestoneId` and `sortOrder` left out keep what the
 * stage has: a form that doesn't show a field must not reset it — in particular it must not unlink
 * the invoice "Raise invoice" linked. `documentId` is still accepted, for the callers that set it by
 * hand, but only as one of this project's customer's documents; and INVOICED or PAID can no longer be
 * set on a stage with no document behind it — a stage is invoiced by raising its invoice.
 *
 * `deliveryMilestoneId` is "Earned when": the delivery milestone the stage is earned on, which Revenue
 * & Close waits for before recognising what it invoiced. It must be on the same project, and it can't
 * move once revenue has been scheduled against it.
 */
export async function saveBillingMilestone(input: {
  id?: string;
  projectId: string;
  label: string;
  percent?: string;
  amount: string;
  dueOn?: string;
  status?: "PENDING" | "DUE" | "INVOICED" | "PAID" | "WAIVED";
  documentId?: string;
  /** "Earned when": a delivery milestone on this project. Blank unlinks; left out keeps it. */
  deliveryMilestoneId?: string;
  sortOrder?: number;
}): Promise<ActionResult<null>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't edit this project's billing." };
  const project = await readable(input.projectId, user.id);
  if (!project) return { ok: false, error: "That project doesn't exist, or you're not on it." };
  if (!input.label.trim()) return { ok: false, error: "Name the stage — 'Advance', 'On UAT sign-off'." };

  // An edit names the stage by id; it has to be a stage of the project the caller was checked against.
  const existing = input.id
    ? await db.projectBillingMilestone.findUnique({
        where: { id: input.id },
        select: { projectId: true, status: true, documentId: true, deliveryMilestoneId: true, sortOrder: true, amount: true },
      })
    : null;
  if (input.id && (!existing || existing.projectId !== input.projectId)) return { ok: false, error: "That stage no longer exists." };

  const documentId = input.documentId === undefined ? (existing?.documentId ?? null) : input.documentId || null;
  if (documentId && documentId !== existing?.documentId) {
    const document = await db.tradeDocument.findUnique({ where: { id: documentId }, select: { companyId: true } });
    if (!document || document.companyId !== project.companyId) {
      return { ok: false, error: "That document isn't one of this project's customer's." };
    }
    // Security audit round three, 14 Nov 2026 (R3-17, low): any of the customer's invoices could be named as a stage's,
    // and the same one on several stages — every stage then "invoiced" by one bill. A stage takes only an invoice
    // raised from it (its line carries the stage), and an invoice belongs to one stage.
    const raisedFromIt = input.id
      ? await db.tradeDocumentLine.count({ where: { documentId, billingMilestoneId: input.id } })
      : 0;
    if (raisedFromIt === 0) return { ok: false, error: "A stage is linked only to the invoice raised from it — use \"Raise invoice\" on the stage." };
    const elsewhere = await db.projectBillingMilestone.count({ where: { documentId, ...(input.id ? { id: { not: input.id } } : {}) } });
    if (elsewhere > 0) return { ok: false, error: "That invoice already bills another stage." };
  }

  // R3-17 (low): the stages, together, are capped at what the project is worth — its contract value, or its order's.
  const amount = Number(input.amount || "0");
  if (!Number.isFinite(amount) || amount < 0) return { ok: false, error: "A stage's amount is zero or more." };
  const worth = await db.project.findUnique({
    where: { id: input.projectId },
    select: { value: true, companyProduct: { select: { quantity: true, unitPrice: true } } },
  });
  const cap =
    worth?.value != null
      ? Number(worth.value)
      : worth?.companyProduct?.unitPrice != null
        ? Number(worth.companyProduct.unitPrice) * Number(worth.companyProduct.quantity)
        : null;
  // A stage saved again at the amount it had (a delivery link changed) isn't re-judged.
  const amountChanged = !existing || Math.round(Number(existing.amount) * 100) !== Math.round(amount * 100) || existing.status === "WAIVED";
  if (cap != null && amountChanged && (input.status ?? existing?.status) !== "WAIVED") {
    const others = await db.projectBillingMilestone.aggregate({
      where: { projectId: input.projectId, status: { not: "WAIVED" }, ...(input.id ? { id: { not: input.id } } : {}) },
      _sum: { amount: true },
    });
    const total = Math.round((Number(others._sum.amount ?? 0) + amount) * 100) / 100;
    if (total > Math.round(cap * 100) / 100) {
      return { ok: false, error: `The stages would come to ${total}, more than the project's value of ${Math.round(cap * 100) / 100}.` };
    }
  }
  const status = input.status ?? existing?.status ?? "PENDING";
  const statusChanged = !existing || existing.status !== status;
  if (statusChanged && (status === "INVOICED" || status === "PAID") && !documentId) {
    return { ok: false, error: "A stage is marked invoiced by raising its invoice. Use \"Raise invoice\" on it, or mark it due." };
  }

  const deliveryMilestoneId =
    input.deliveryMilestoneId === undefined ? (existing?.deliveryMilestoneId ?? null) : input.deliveryMilestoneId || null;
  if (deliveryMilestoneId !== (existing?.deliveryMilestoneId ?? null)) {
    if (deliveryMilestoneId) {
      // The database doesn't hold the two to one project; this does.
      const delivery = await db.projectMilestone.findUnique({ where: { id: deliveryMilestoneId }, select: { projectId: true } });
      if (!delivery || delivery.projectId !== input.projectId) return { ok: false, error: "That milestone isn't on this project." };
    }
    if (input.id) {
      const scheduled = await db.revenueSchedule.count({ where: { billingMilestoneId: input.id, status: { not: "CANCELLED" } } });
      if (scheduled > 0) {
        return {
          ok: false,
          error: "Revenue on this stage is already scheduled against the milestone it's earned on, so that can't change now.",
        };
      }
    }
  }

  const data = {
    label: clip(input.label, TEXT_MAX.name),
    percent: input.percent ? new Prisma.Decimal(input.percent) : null,
    amount: new Prisma.Decimal(input.amount || "0"),
    dueOn: input.dueOn ? new Date(`${input.dueOn}T00:00:00.000Z`) : null,
    status,
    documentId,
    deliveryMilestoneId,
    sortOrder: input.sortOrder ?? existing?.sortOrder ?? 0,
  };

  if (input.id) await db.projectBillingMilestone.update({ where: { id: input.id }, data });
  else await db.projectBillingMilestone.create({ data: { ...data, projectId: input.projectId } });

  revalidatePath(`/projects/${input.projectId}`);
  return { ok: true, data: null };
}

/** What a stage can't be removed over: revenue scheduled on it (Revenue & Close keeps the link). */
const STAGE_HAS_REVENUE =
  "Revenue has been scheduled on this stage, so it stays on the project. Mark it waived if it won't be billed.";

export async function deleteBillingMilestone(id: string): Promise<ActionResult<null>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't edit this project's billing." };
  const row = await db.projectBillingMilestone.findUnique({ where: { id }, select: { projectId: true } });
  if (!row) return { ok: false, error: "That stage no longer exists." };
  if (!(await readable(row.projectId, user.id))) {
    return { ok: false, error: "That project doesn't exist, or you're not on it." };
  }
  // A MILESTONE revenue schedule restricts the delete (it could never be recognised without its
  // stage): say so, rather than letting the foreign key answer with P2003.
  if ((await db.revenueSchedule.count({ where: { billingMilestoneId: id } })) > 0) return { ok: false, error: STAGE_HAS_REVENUE };
  try {
    await db.projectBillingMilestone.delete({ where: { id } });
  } catch (err) {
    // Scheduled in the moment between the count and the delete.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") return { ok: false, error: STAGE_HAS_REVENUE };
    throw err;
  }
  revalidatePath(`/projects/${row.projectId}`);
  return { ok: true, data: null };
}

/**
 * "Raise invoice" on a billing stage: a draft tax invoice for the project's customer, with one line —
 * the stage's label and amount — linked back to the stage, which becomes INVOICED.
 *
 * The line carries `billingMilestoneId`, so Revenue & Close defers what it bills until the stage's
 * delivery milestone is done. The tax rate and SAC are the project order's item's, where the project
 * came from an order; otherwise the usual 18%. The address and place of supply come from the order's
 * site, else the customer's primary location, by the same rules as the renewal and add-on proposals
 * (`partyDetails`). It stops at a draft: issuing stays a separate, deliberate step.
 *
 * It needs what raising any invoice needs — Sales Documents in the plan, switched on and visible, and
 * `docs.createInvoice` — as well as the right to edit this project's billing. The stage is claimed after
 * the draft is written (the link needs the draft's id), in one conditional update: of two clicks at
 * once, one links its draft and the other deletes its own and says which invoice won.
 */
export async function raiseBillingMilestoneInvoice(id: string): Promise<ActionResult<{ id: string }>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't edit this project's billing." };
  if ((await moduleAccessFor(user.id, "sales_documents")) !== "available") {
    return { ok: false, error: "Sales documents aren't available in this workspace, so there's nowhere to raise the invoice." };
  }
  if (!(await hasEffectivePermission(user.id, "docs.createInvoice"))) {
    return { ok: false, error: "You don't have permission to create a tax invoice." };
  }

  const stage = await db.projectBillingMilestone.findUnique({
    where: { id },
    select: { id: true, projectId: true, label: true, amount: true, status: true, documentId: true, document: { select: { docNumber: true } } },
  });
  if (!stage) return { ok: false, error: "That stage no longer exists." };
  if (!(await readable(stage.projectId, user.id))) {
    return { ok: false, error: "That project doesn't exist, or you're not on it." };
  }
  if (stage.documentId) return { ok: false, error: `This stage is already invoiced on ${stage.document?.docNumber ?? "another document"}.` };
  if (stage.status === "WAIVED") return { ok: false, error: "This stage was waived, so there's nothing to invoice." };
  if (stage.status === "INVOICED" || stage.status === "PAID") {
    return { ok: false, error: `This stage is already marked ${stage.status === "PAID" ? "paid" : "invoiced"}. Mark it due to raise its invoice here.` };
  }
  if (!(Number(stage.amount) > 0)) return { ok: false, error: "Give the stage an amount before invoicing it." };

  const project = await db.project.findUnique({
    where: { id: stage.projectId },
    select: {
      code: true,
      name: true,
      companyId: true,
      company: { select: { name: true } },
      companyProduct: { select: { locationId: true, item: { select: { hsnCode: true, taxRatePercent: true } } } },
    },
  });
  if (!project) return { ok: false, error: "That project doesn't exist, or you're not on it." };

  const siteSelect = { id: true, address: true, city: true, state: true, pincode: true, country: true, gstNumber: true, gstTreatment: true } as const;
  const site = project.companyProduct
    ? await db.companyLocation.findUnique({ where: { id: project.companyProduct.locationId }, select: siteSelect })
    : await db.companyLocation.findFirst({
        where: { companyId: project.companyId },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        select: siteSelect,
      });
  const party = partyDetails(site, project.company.name);
  if (!party.ok) return party;

  const orderItem = project.companyProduct?.item ?? null;
  const created = await createTradeDocument({
    docType: "INVOICE",
    companyId: project.companyId,
    locationId: party.data.locationId,
    docNumber: "",
    placeOfSupplyCode: party.data.placeOfSupplyCode,
    gstTreatment: party.data.gstTreatment,
    buyerGstin: party.data.gstin,
    reverseCharge: false,
    currency: baseCurrency(),
    exchangeRate: 1,
    // Today on the workspace's calendar.
    issueDate: (await workspaceClock()).today(),
    dueDate: "",
    validUntil: "",
    // The project's reference, so the invoice can be found from the project and the other way round.
    reference: project.code,
    salespersonId: "",
    notes: "",
    terms: "",
    dispatchFromAddress: "",
    billing: party.data.address,
    shippingSameAsBilling: true,
    shipping: party.data.address,
    shippingGstin: "",
    shippingCharge: 0,
    shippingTaxRatePercent: 0,
    withholdingMode: "NONE",
    withholdingSection: "",
    withholdingRatePercent: 0,
    adjustmentLabel: "",
    adjustment: 0,
    sourceDocumentId: "",
    leadId: "",
    againstDocumentId: "",
    lines: [
      {
        itemId: "",
        companyProductId: "",
        name: stage.label,
        description: `${project.code} · ${project.name}`,
        hsnCode: orderItem?.hsnCode ?? "",
        unit: "",
        quantity: 1,
        unitPrice: Number(stage.amount),
        discountMode: "PERCENT",
        discountValue: 0,
        // The workspace's own default where the order has none: 18% GST in India, 5% VAT in the UAE (owner, 14 Nov 2026).
        taxRatePercent: orderItem?.taxRatePercent != null ? Number(orderItem.taxRatePercent) : workspacePack().tax.defaultRate,
      },
    ],
  });
  if (!created.ok) return created;
  const invoiceId = created.data.id;

  const linked = await db.$transaction(async (tx) => {
    const claimed = await tx.projectBillingMilestone.updateMany({
      where: { id, documentId: null, status: { in: ["PENDING", "DUE"] } },
      data: { documentId: invoiceId, status: "INVOICED" },
    });
    if (claimed.count !== 1) return false;
    await tx.tradeDocumentLine.updateMany({ where: { documentId: invoiceId }, data: { billingMilestoneId: id } });
    return true;
  });
  if (!linked) {
    // Somebody raised it a moment earlier, or the stage changed: this draft is surplus.
    await db.tradeDocument.delete({ where: { id: invoiceId } }).catch(() => {});
    const winner = await db.projectBillingMilestone.findUnique({ where: { id }, select: { document: { select: { docNumber: true } } } });
    return {
      ok: false,
      error: winner?.document
        ? `This stage was invoiced a moment ago, on ${winner.document.docNumber}.`
        : "This stage changed while its invoice was being raised. Refresh and try again.",
    };
  }

  const invoice = await db.tradeDocument.findUnique({ where: { id: invoiceId }, select: { docNumber: true } });
  await recordAudit({
    userId: user.id,
    action: "UPDATE",
    entityType: "ProjectBillingMilestone",
    entityId: id,
    entityLabel: `${project.code} · ${stage.label} invoiced on draft ${invoice?.docNumber ?? invoiceId}`,
  });
  revalidatePath(`/projects/${stage.projectId}`);
  return { ok: true, data: { id: invoiceId } };
}

// ─── Options ────────────────────────────────────────────────────────────────────────────────────

export async function projectFormOptions(companyId?: string) {
  const user = await requireModuleAccess("projects");
  // A company's people only for a company this person works with; the picker only the companies they
  // reach, plus that one — so a project whose customer is outside their accounts still shows it.
  const listed = companyId && (await mayWorkWith(user.id, companyId)) ? companyId : null;
  const [types, users, contacts, reached, current] = await Promise.all([
    db.projectType.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    listed
      ? db.contact.findMany({
          where: { companyId: listed },
          orderBy: { name: "asc" },
          select: { id: true, name: true, designation: true },
        })
      : Promise.resolve([]),
    // Not filtered by relationship type: work gets delivered to resellers and partners as readily
    // as to end customers, and a picker that silently omits them reads as a missing company.
    db.company.findMany({ where: await companyAccess(user.id, "view"), orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 }),
    listed ? db.company.findUnique({ where: { id: listed }, select: { id: true, name: true } }) : Promise.resolve(null),
  ]);
  const companies = current && !reached.some((c) => c.id === current.id) ? [current, ...reached] : reached;
  return toPlain({ types, users, contacts, companies });
}

// ─── The board (owner, 29 Nov 2026) ─────────────────────────────────────────────

export type ProjectCard = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  health: ProjectHealth;
  company: string;
  type: string | null;
  manager: { id: string; name: string } | null;
  targetEndDate: string | null;
  actualEndDate: string | null;
  tasks: { done: number; total: number };
  people: { id: string; name: string; photoUpdatedAt: string | null }[];
  updates: number;
  documents: number;
  /** For the list (owner, 29 Nov 2026 — "the same info as the board"): the contract value. */
  value: number | null;
};

export type ProjectBoardFilters = { q?: string; status?: ProjectStatus; health?: ProjectHealth; managerId?: string; typeId?: string; mineOnly?: boolean };

/**
 * Every project this person may open, as the board's cards (owner, 29 Nov 2026 — Projects › Board): the customer, a line
 * of what it is, tasks done of all, the people on it, its updates and documents, and when it's promised — by the same
 * project rule as the list (`listProjects`), so the board never holds a card the list would hide.
 */
/** The board's and the timeline's projects: the project rule, then the filters. */
async function boardWhere(viewerId: string, filters?: ProjectBoardFilters): Promise<Prisma.ProjectWhereInput> {
  return {
    AND: [
      await projectAccess(viewerId, "view"),
      ...(filters?.mineOnly ? [visibleProjectsWhere(viewerId, false)] : []),
      ...(filters?.status ? [{ status: filters.status }] : []),
      ...(filters?.health ? [{ health: filters.health }] : []),
      ...(filters?.managerId ? [{ managerId: filters.managerId }] : []),
      ...(filters?.typeId ? [{ typeId: filters.typeId }] : []),
      ...(filters?.q
        ? [
            {
              OR: [
                { name: { contains: filters.q, mode: "insensitive" as const } },
                { code: { contains: filters.q, mode: "insensitive" as const } },
                { company: { name: { contains: filters.q, mode: "insensitive" as const } } },
              ],
            },
          ]
        : []),
    ],
  };
}

export async function listProjectCards(filters?: ProjectBoardFilters): Promise<{ cards: ProjectCard[]; canManage: boolean }> {
  const user = await requireModuleUser("projects");
  if (!(await viewerHas("projects.view"))) return { cards: [], canManage: false };
  const where = await boardWhere(user.id, filters);
  const [rows, canManage] = await Promise.all([
    db.project.findMany({
      where,
      orderBy: [{ targetEndDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      take: 1000,
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        status: true,
        health: true,
        targetEndDate: true,
        actualEndDate: true,
        value: true,
        company: { select: { name: true } },
        type: { select: { name: true } },
        manager: { select: { id: true, name: true } },
        stakeholders: { where: { userId: { not: null } }, orderBy: { role: "asc" }, take: 6, select: { user: { select: { id: true, name: true, photoUpdatedAt: true } } } },
        _count: { select: { updates: true, documents: true, tasks: true } },
      },
    }),
    hasEffectivePermission(user.id, "projects.manage"),
  ]);
  const done = rows.length
    ? await db.task.groupBy({ by: ["projectId"], where: { projectId: { in: rows.map((r) => r.id) }, done: true }, _count: { _all: true } })
    : [];
  const doneOf = new Map(done.map((d) => [d.projectId, d._count._all]));
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  return {
    canManage,
    cards: rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      status: r.status,
      health: r.health,
      company: r.company.name,
      type: r.type?.name ?? null,
      manager: r.manager,
      targetEndDate: day(r.targetEndDate),
      actualEndDate: day(r.actualEndDate),
      tasks: { done: doneOf.get(r.id) ?? 0, total: r._count.tasks },
      people: r.stakeholders.flatMap((s) => (s.user ? [{ id: s.user.id, name: s.user.name, photoUpdatedAt: s.user.photoUpdatedAt ? s.user.photoUpdatedAt.toISOString() : null }] : [])),
      updates: r._count.updates,
      documents: r._count.documents,
      value: r.value === null ? null : Number(r.value),
    })),
  };
}

/**
 * A project moved to another stage from the board (owner, 29 Nov 2026): who may edit projects, on one they may change —
 * as the project's own form — its people told, and the change in the audit log. Completed sets the day it ended where
 * none was set; moved back off Completed the same day (the board's Undo), that day goes again.
 */
export async function moveProject(id: string, status: ProjectStatus): Promise<ActionResult<{ from: ProjectStatus }>> {
  const user = await requireModuleAccess("projects");
  const { manage } = await access(user.id);
  if (!manage) return { ok: false, error: "You can't change projects." };
  if (!(status in projectStatusLabels)) return { ok: false, error: "That isn't a stage." };
  const existing = typeof id === "string" ? await readable(id, user.id) : null;
  if (!existing) return { ok: false, error: "That project doesn't exist, or you're not on it." };
  const before = await db.project.findUniqueOrThrow({ where: { id }, select: { status: true, actualEndDate: true } });
  if (before.status === status) return { ok: true, data: { from: status } };
  const today = new Date(`${(await workspaceClock()).today()}T00:00:00.000Z`);
  const ended =
    status === "COMPLETED" && !before.actualEndDate
      ? { actualEndDate: today }
      : before.status === "COMPLETED" && before.actualEndDate?.getTime() === today.getTime()
        ? { actualEndDate: null }
        : {};
  await db.project.update({ where: { id }, data: { status, ...ended } });
  await announceStatus(id, status, user.id);
  await recordAudit({
    userId: user.id,
    action: "UPDATE",
    entityType: "Project",
    entityId: id,
    entityLabel: `${existing.code} — ${existing.name}: moved from ${projectStatusLabels[before.status]} to ${projectStatusLabels[status]}`,
  });
  revalidatePath("/projects");
  revalidatePath(`/projects/${id}`);
  return { ok: true, data: { from: before.status } };
}

export type TimelineProject = {
  id: string;
  code: string;
  name: string;
  status: ProjectStatus;
  health: ProjectHealth;
  company: string;
  manager: { id: string; name: string } | null;
  start: string | null;
  target: string | null;
  ended: string | null;
  milestones: { id: string; name: string; due: string; done: boolean }[];
};

/**
 * Projects › Timeline (owner, 29 Nov 2026 — phase 2 of the board): each project's start, promised and actual end, and
 * its milestones with a day — by the same project rule and filters as the board.
 */
export async function listProjectTimeline(filters?: ProjectBoardFilters): Promise<TimelineProject[]> {
  const user = await requireModuleUser("projects");
  if (!(await viewerHas("projects.view"))) return [];
  const rows = await db.project.findMany({
    where: await boardWhere(user.id, filters),
    orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 1000,
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      health: true,
      startDate: true,
      targetEndDate: true,
      actualEndDate: true,
      company: { select: { name: true } },
      manager: { select: { id: true, name: true } },
      milestones: { where: { dueDate: { not: null } }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, dueDate: true, completedAt: true } },
    },
  });
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    status: r.status,
    health: r.health,
    company: r.company.name,
    manager: r.manager,
    start: day(r.startDate),
    target: day(r.targetEndDate),
    ended: day(r.actualEndDate),
    milestones: r.milestones.map((m) => ({ id: m.id, name: m.name, due: day(m.dueDate)!, done: !!m.completedAt })),
  }));
}
