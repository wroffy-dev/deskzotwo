import type { PlanKind, Prisma } from "@deskzo/control-client";
import { integrationEntitled, moduleEntitled, parseEntitlements } from "@/lib/entitlements";
import { INTEGRATIONS, INTEGRATION_CATEGORIES, integrationOf, integrationsFor, type Integration } from "@/lib/integrations/catalogue";
import { clearIntegrationPause } from "@/lib/integrations/health";
import { forgetPlatformWithdrawn } from "@/lib/integrations/platform";
import { getModuleDefinition } from "@/lib/modules";
import { notMigratedYet } from "@/lib/not-migrated";
import { staffNameMap } from "@/lib/platform/console-guard";
import { controlDb } from "@/lib/platform/control-db";
import { refreshEntitlements } from "@/lib/platform/entitlements";
import { ConsoleRefused } from "@/lib/platform/refused";
import { tenantById } from "@/lib/tenancy/registry";
import { runAsTenant } from "@/lib/tenancy/resolve";

/**
 * Console › Integrations (owner, 4 Dec 2026 — "console admin should have control over integration which to keep and
 * which to turn off"): the staff side of the gate every integration passes (src/lib/integrations/switches.ts).
 *
 *   Off for everyone   `PlatformIntegration` — a kill switch for an outside service that's down or misbehaving. Every
 *                      server reads it within thirty seconds (src/lib/integrations/platform.ts).
 *   Plans              `Plan.allIntegrations` and `PlanIntegration`: an edition keeps every integration, or only those
 *                      chosen; an add-on or bundle adds only those it lists (src/lib/platform/entitlements.ts).
 *   One workspace      `TenantIntegrationOverride`: given, or taken away, whatever its plans say.
 *   Health             `TenantIntegrationHealth`: what each workspace told the control plane of its failures and
 *                      pauses (src/lib/integrations/health.ts) — and "Try it now" to end a pause.
 *
 * Everything that changes something is in the platform's audit log. Nothing here reads a workspace's own database
 * except "Try it now", which clears the pause where it is kept.
 */

const BASE_KINDS: readonly PlanKind[] = ["EDITION", "INTERNAL"];
const REASON_MIN = 5;
const REASON_MAX = 300;
/** The rows the console lists at once; the rest are counted. */
const LIST_CAP = 300;

/** Integrations staff can switch: the built ones. One still to come has nothing to switch. */
const liveIntegration = (key: string): Integration => {
  const integration = integrationOf(key);
  if (!integration) throw new ConsoleRefused("That isn't an integration Deskzo has.");
  if (integration.status !== "live") throw new ConsoleRefused(`${integration.name} isn't built yet, so there's nothing to switch.`);
  return integration;
};

function reasonOf(reason: unknown, what: string): string {
  const why = String(reason ?? "").replace(/\s+/g, " ").trim();
  if (why.length < REASON_MIN) throw new ConsoleRefused(`Say why ${what} — it's kept with the change.`);
  return why.slice(0, REASON_MAX);
}

async function audit(staffId: string, action: string, detail: Record<string, unknown>, tenantId?: string | null, tx: Prisma.TransactionClient = controlDb()) {
  await tx.platformAuditLog.create({ data: { actorKind: "STAFF", actor: staffId, action, tenantId: tenantId ?? null, detail: detail as Prisma.InputJsonValue }, select: { id: true } });
}

/** The tables arrived with this change; until the control plane is migrated the page says so rather than failing. */
async function orNothing<T>(read: () => Promise<T>, nothing: T): Promise<{ value: T; migrated: boolean }> {
  try {
    return { value: await read(), migrated: true };
  } catch (err) {
    if (notMigratedYet(err)) return { value: nothing, migrated: false };
    throw err;
  }
}

// ─── What a plan keeps ──────────────────────────────────────────────────────────────────────────────────────────────

type PlanRow = { id: string; key: string; name: string; kind: PlanKind; active: boolean; allIntegrations: boolean; integrations: { integrationKey: string }[] };

/** "all": an edition keeping every integration, those still to come included; otherwise exactly these. */
export type PlanKeeps = "all" | string[];

export function planKeeps(plan: Pick<PlanRow, "kind" | "allIntegrations" | "integrations">): PlanKeeps {
  if (BASE_KINDS.includes(plan.kind)) return plan.allIntegrations ? "all" : plan.integrations.map((i) => i.integrationKey).sort();
  // An add-on or bundle never brings everything: only what it lists, and nothing until it lists some.
  return plan.allIntegrations ? [] : plan.integrations.map((i) => i.integrationKey).sort();
}

const keepsIt = (keeps: PlanKeeps, key: string) => keeps === "all" || keeps.includes(key);

// ─── The board ──────────────────────────────────────────────────────────────────────────────────────────────────────

export type IntegrationPlanView = { key: string; name: string; kind: PlanKind; active: boolean; base: boolean; keeps: PlanKeeps };

export type IntegrationRowView = {
  key: string;
  name: string;
  summary: string;
  categoryLabel: string;
  status: "live" | "soon";
  countries: string[] | null;
  moduleLabel: string | null;
  offEffect: string;
  available: boolean;
  reason: string | null;
  changedBy: string | null;
  changedAt: Date | null;
  /** The plans that keep it, by key. */
  plans: string[];
  granted: number;
  taken: number;
  failing: number;
  paused: number;
};

export type IntegrationTroubleView = {
  tenantId: string;
  slug: string;
  workspace: string;
  integrationKey: string;
  integrationName: string;
  failures: number;
  pauses: number;
  lastError: string | null;
  lastErrorAt: Date | null;
  pausedUntil: Date | null;
};

export type IntegrationOverrideView = {
  tenantId: string;
  slug: string;
  workspace: string;
  integrationKey: string;
  integrationName: string;
  granted: boolean;
  reason: string;
  byName: string;
  createdAt: Date;
};

export type IntegrationsBoard = {
  migrated: boolean;
  rows: IntegrationRowView[];
  plans: IntegrationPlanView[];
  troubles: IntegrationTroubleView[];
  overrides: IntegrationOverrideView[];
  counts: { live: number; soon: number; withdrawn: number; paused: number; failing: number; overrides: number };
};

const PLAN_ORDER: Record<PlanKind, number> = { EDITION: 0, BUNDLE: 1, ADDON: 2, INTERNAL: 3 };

/** Everything Console › Integrations shows. */
export async function integrationsBoard(now = new Date()): Promise<IntegrationsBoard> {
  const control = controlDb();
  const open = { status: { not: "DEPROVISIONED" as const } };
  const [platform, plans, overrides, troubles, troubleCount, overrideCount] = await Promise.all([
    orNothing(() => control.platformIntegration.findMany({ select: { key: true, available: true, reason: true, byStaffId: true, updatedAt: true } }), []),
    orNothing(
      () => control.plan.findMany({ select: { id: true, key: true, name: true, kind: true, active: true, sortOrder: true, allIntegrations: true, integrations: { select: { integrationKey: true } } } }),
      [],
    ),
    orNothing(
      () =>
        control.tenantIntegrationOverride.findMany({
          where: { tenant: open },
          orderBy: { createdAt: "desc" },
          take: LIST_CAP,
          select: { tenantId: true, integrationKey: true, granted: true, reason: true, byStaffId: true, createdAt: true, tenant: { select: { slug: true, name: true } } },
        }),
      [],
    ),
    orNothing(
      () =>
        control.tenantIntegrationHealth.findMany({
          where: { tenant: open, OR: [{ failures: { gt: 0 } }, { pausedUntil: { gt: now } }] },
          orderBy: [{ pausedUntil: { sort: "desc", nulls: "last" } }, { lastErrorAt: { sort: "desc", nulls: "last" } }],
          take: LIST_CAP,
          select: { tenantId: true, integrationKey: true, failures: true, pauses: true, lastError: true, lastErrorAt: true, pausedUntil: true, tenant: { select: { slug: true, name: true } } },
        }),
      [],
    ),
    orNothing(() => control.tenantIntegrationHealth.groupBy({ by: ["integrationKey"], where: { tenant: open, OR: [{ failures: { gt: 0 } }, { pausedUntil: { gt: now } }] }, _count: { _all: true } }), []),
    orNothing(() => control.tenantIntegrationOverride.groupBy({ by: ["integrationKey", "granted"], where: { tenant: open }, _count: { _all: true } }), []),
  ]);
  const migrated = platform.migrated && plans.migrated && overrides.migrated && troubles.migrated;

  const switchOf = new Map(platform.value.map((p) => [p.key, p]));
  const names = await staffNameMap([...platform.value.map((p) => p.byStaffId), ...overrides.value.map((o) => o.byStaffId)].filter((id): id is string => !!id));
  const planViews: IntegrationPlanView[] = [...plans.value]
    .sort((a, b) => PLAN_ORDER[a.kind] - PLAN_ORDER[b.kind] || Number(b.active) - Number(a.active) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((p) => ({ key: p.key, name: p.name, kind: p.kind, active: p.active, base: BASE_KINDS.includes(p.kind), keeps: planKeeps(p) }));

  // Health counts, per integration: every row with failures, and those paused now.
  const pausedNow = new Map<string, number>();
  for (const t of troubles.value) if (t.pausedUntil && t.pausedUntil > now) pausedNow.set(t.integrationKey, (pausedNow.get(t.integrationKey) ?? 0) + 1);
  const failingOf = new Map(troubleCount.value.map((g) => [g.integrationKey, g._count._all]));
  const overrideCountOf = (key: string, granted: boolean) => overrideCount.value.find((g) => g.integrationKey === key && g.granted === granted)?._count._all ?? 0;
  const categoryLabel = new Map(INTEGRATION_CATEGORIES.map((c) => [c.key, c.label]));

  const rows: IntegrationRowView[] = INTEGRATIONS.map((i) => {
    const sw = switchOf.get(i.key);
    const available = sw ? sw.available : true;
    return {
      key: i.key,
      name: i.name,
      summary: i.summary,
      categoryLabel: categoryLabel.get(i.category) ?? i.category,
      status: i.status,
      countries: i.countries ?? null,
      moduleLabel: i.module ? (getModuleDefinition(i.module)?.label ?? i.module) : null,
      offEffect: i.offEffect,
      available,
      reason: available ? null : (sw?.reason ?? null),
      changedBy: sw?.byStaffId ? (names.get(sw.byStaffId) ?? "Staff") : null,
      changedAt: sw?.updatedAt ?? null,
      plans: planViews.filter((p) => keepsIt(p.keeps, i.key)).map((p) => p.key),
      granted: overrideCountOf(i.key, true),
      taken: overrideCountOf(i.key, false),
      failing: failingOf.get(i.key) ?? 0,
      paused: pausedNow.get(i.key) ?? 0,
    };
  });

  const nameOf = (key: string) => integrationOf(key)?.name ?? key;
  return {
    migrated,
    rows,
    plans: planViews,
    troubles: troubles.value.map((t) => ({
      tenantId: t.tenantId,
      slug: t.tenant.slug,
      workspace: t.tenant.name,
      integrationKey: t.integrationKey,
      integrationName: nameOf(t.integrationKey),
      failures: t.failures,
      pauses: t.pauses,
      lastError: t.lastError,
      lastErrorAt: t.lastErrorAt,
      pausedUntil: t.pausedUntil && t.pausedUntil > now ? t.pausedUntil : null,
    })),
    overrides: overrides.value.map((o) => ({
      tenantId: o.tenantId,
      slug: o.tenant.slug,
      workspace: o.tenant.name,
      integrationKey: o.integrationKey,
      integrationName: nameOf(o.integrationKey),
      granted: o.granted,
      reason: o.reason,
      byName: names.get(o.byStaffId) ?? "Staff",
      createdAt: o.createdAt,
    })),
    counts: {
      live: rows.filter((r) => r.status === "live").length,
      soon: rows.filter((r) => r.status === "soon").length,
      withdrawn: rows.filter((r) => !r.available).length,
      paused: [...pausedNow.values()].reduce((a, b) => a + b, 0),
      failing: troubleCount.value.reduce((a, g) => a + g._count._all, 0),
      overrides: overrideCount.value.reduce((a, g) => a + g._count._all, 0),
    },
  };
}

// ─── One workspace (Workspace 360 › Plan) ───────────────────────────────────────────────────────────────────────────

export type WorkspaceIntegrationState = "withdrawn" | "added" | "taken" | "plan" | "not-in-plan";

export type WorkspaceIntegrationsView = {
  migrated: boolean;
  rows: {
    key: string;
    name: string;
    categoryLabel: string;
    state: WorkspaceIntegrationState;
    /** Its module isn't in this workspace's plans, so it can't be used whatever this says. */
    moduleOff: boolean;
    moduleLabel: string | null;
    failures: number;
    lastError: string | null;
    lastErrorAt: Date | null;
    pausedUntil: Date | null;
  }[];
  overrides: { integrationKey: string; name: string; granted: boolean; reason: string; byName: string; createdAt: Date }[];
};

export async function workspaceIntegrations(tenantId: string, now = new Date()): Promise<WorkspaceIntegrationsView | null> {
  const control = controlDb();
  const tenant = await control.tenant.findUnique({ where: { id: String(tenantId ?? "") }, select: { id: true, country: true, entitlements: true } });
  if (!tenant) return null;
  const [platform, overrides, health] = await Promise.all([
    orNothing(() => control.platformIntegration.findMany({ where: { available: false }, select: { key: true } }), []),
    orNothing(() => control.tenantIntegrationOverride.findMany({ where: { tenantId: tenant.id }, orderBy: { createdAt: "desc" }, select: { integrationKey: true, granted: true, reason: true, byStaffId: true, createdAt: true } }), []),
    orNothing(() => control.tenantIntegrationHealth.findMany({ where: { tenantId: tenant.id }, select: { integrationKey: true, failures: true, lastError: true, lastErrorAt: true, pausedUntil: true } }), []),
  ]);
  const entitlements = parseEntitlements(tenant.entitlements);
  const withdrawn = new Set(platform.value.map((p) => p.key));
  const overrideOf = new Map(overrides.value.map((o) => [o.integrationKey, o.granted]));
  const healthOf = new Map(health.value.map((h) => [h.integrationKey, h]));
  const names = await staffNameMap(overrides.value.map((o) => o.byStaffId));
  const categoryLabel = new Map(INTEGRATION_CATEGORIES.map((c) => [c.key, c.label]));

  const rows = integrationsFor(tenant.country)
    .filter((i) => i.status === "live")
    .map((i) => {
      const granted = overrideOf.get(i.key);
      const state: WorkspaceIntegrationState = withdrawn.has(i.key)
        ? "withdrawn"
        : granted === true
          ? "added"
          : granted === false
            ? "taken"
            : integrationEntitled(entitlements, i.key)
              ? "plan"
              : "not-in-plan";
      const h = healthOf.get(i.key);
      return {
        key: i.key,
        name: i.name,
        categoryLabel: categoryLabel.get(i.category) ?? i.category,
        state,
        moduleOff: !!i.module && !moduleEntitled(entitlements, tenant.country, i.module),
        moduleLabel: i.module ? (getModuleDefinition(i.module)?.label ?? i.module) : null,
        failures: h?.failures ?? 0,
        lastError: h?.lastError ?? null,
        lastErrorAt: h?.lastErrorAt ?? null,
        pausedUntil: h?.pausedUntil && h.pausedUntil > now ? h.pausedUntil : null,
      };
    });

  return {
    migrated: platform.migrated && overrides.migrated && health.migrated,
    rows,
    overrides: overrides.value.map((o) => ({
      integrationKey: o.integrationKey,
      name: integrationOf(o.integrationKey)?.name ?? o.integrationKey,
      granted: o.granted,
      reason: o.reason,
      byName: names.get(o.byStaffId) ?? "Staff",
      createdAt: o.createdAt,
    })),
  };
}

// ─── Changes ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Off for every workspace, with staff's reason — or on again. Every server has it within thirty seconds. */
export async function setPlatformIntegration(key: string, available: boolean, reason: string, staffId: string): Promise<void> {
  const integration = liveIntegration(key);
  const why = available ? null : reasonOf(reason, `${integration.name} is switched off`);
  await controlDb().$transaction(async (tx) => {
    await tx.platformIntegration.upsert({
      where: { key: integration.key },
      create: { key: integration.key, available, reason: why, byStaffId: staffId },
      update: { available, reason: why, byStaffId: staffId },
    });
    await audit(staffId, available ? "integration.platform-on" : "integration.platform-off", { integration: integration.key, reason: why }, null, tx);
  });
  forgetPlatformWithdrawn();
}

/**
 * Which plans keep one integration. An edition keeping every integration that loses this one keeps every other by
 * name; one that has them all by name again goes back to keeping every one, those to come included. An add-on or
 * bundle adds this one, or stops adding it. Every workspace on a changed plan is worked out again.
 */
export async function setIntegrationPlans(key: string, planKeys: string[], staffId: string): Promise<{ plans: number; workspaces: number }> {
  const integration = liveIntegration(key);
  const wanted = new Set(planKeys.map((k) => String(k ?? "").trim()).filter(Boolean));
  const control = controlDb();
  const plans: PlanRow[] = await control.plan.findMany({ select: { id: true, key: true, name: true, kind: true, active: true, allIntegrations: true, integrations: { select: { integrationKey: true } } } });
  const unknown = [...wanted].filter((k) => !plans.some((p) => p.key === k));
  if (unknown.length) throw new ConsoleRefused("A plan chosen no longer exists — reload the page.");
  const every = INTEGRATIONS.map((i) => i.key);

  const changes: { plan: PlanRow; all: boolean; keys: string[]; adds: boolean }[] = [];
  for (const plan of plans) {
    const keeps = planKeeps(plan);
    const has = keepsIt(keeps, integration.key);
    const adds = wanted.has(plan.key);
    if (has === adds) continue;
    const base = BASE_KINDS.includes(plan.kind);
    const listed = keeps === "all" ? every : keeps;
    const next = adds ? [...new Set([...listed, integration.key])] : listed.filter((k) => k !== integration.key);
    const all = base && every.every((k) => next.includes(k));
    changes.push({ plan, all, keys: all ? [] : next.filter((k) => every.includes(k)).sort(), adds });
  }
  if (changes.length === 0) return { plans: 0, workspaces: 0 };

  await control.$transaction(async (tx) => {
    for (const c of changes) {
      await tx.plan.update({ where: { id: c.plan.id }, data: { allIntegrations: c.all } });
      await tx.planIntegration.deleteMany({ where: { planId: c.plan.id } });
      if (c.keys.length) await tx.planIntegration.createMany({ data: c.keys.map((integrationKey) => ({ planId: c.plan.id, integrationKey })) });
    }
    await audit(
      staffId,
      "integration.plans",
      { integration: integration.key, added: changes.filter((c) => c.adds).map((c) => c.plan.key), removed: changes.filter((c) => !c.adds).map((c) => c.plan.key) },
      null,
      tx,
    );
  });

  // Each workspace on a changed plan once, however many of its plans changed.
  const tenants = await control.subscription.findMany({ where: { items: { some: { planId: { in: changes.map((c) => c.plan.id) } } } }, select: { tenantId: true }, distinct: ["tenantId"] });
  for (const t of tenants) await refreshEntitlements(t.tenantId);
  return { plans: changes.length, workspaces: tenants.length };
}

/** One integration given to one workspace, or taken from it, whatever its plans say — or back to them (null). */
export async function setIntegrationOverride(tenantId: string, key: string, granted: boolean | null, reason: string, staffId: string): Promise<void> {
  const integration = liveIntegration(key);
  const control = controlDb();
  const tenant = await control.tenant.findUnique({ where: { id: String(tenantId ?? "") }, select: { id: true, country: true } });
  if (!tenant) throw new ConsoleRefused("That workspace no longer exists.");
  if (granted && integration.countries && !integration.countries.includes(tenant.country)) {
    throw new ConsoleRefused(`${integration.name} is only for workspaces in ${integration.countries.join(", ")}.`);
  }
  const why = granted === null ? "" : reasonOf(reason, granted ? `${integration.name} is given` : `${integration.name} is taken away`);
  await control.$transaction(async (tx) => {
    if (granted === null) await tx.tenantIntegrationOverride.deleteMany({ where: { tenantId: tenant.id, integrationKey: integration.key } });
    else {
      await tx.tenantIntegrationOverride.upsert({
        where: { tenantId_integrationKey: { tenantId: tenant.id, integrationKey: integration.key } },
        create: { tenantId: tenant.id, integrationKey: integration.key, granted, reason: why, byStaffId: staffId },
        update: { granted, reason: why, byStaffId: staffId, createdAt: new Date() },
      });
    }
    await audit(staffId, "tenant.integration-override", { integration: integration.key, granted, reason: why || null }, tenant.id, tx);
  });
  await refreshEntitlements(tenant.id);
}

/** "Try it now" for one workspace: its pause and count cleared where they're kept, so the next use tries at once. */
export async function retryWorkspaceIntegration(tenantId: string, key: string, staffId: string): Promise<void> {
  const integration = integrationOf(key);
  if (!integration) throw new ConsoleRefused("That isn't an integration Deskzo has.");
  const tenant = await tenantById(String(tenantId ?? ""));
  if (!tenant) throw new ConsoleRefused("That workspace no longer exists.");
  try {
    await runAsTenant(tenant, () => clearIntegrationPause(integration.key));
  } catch (err) {
    console.error(`console: couldn't clear ${integration.key}'s pause in ${tenant.slug}`, err);
    throw new ConsoleRefused(`Couldn't reach the workspace to clear ${integration.name}'s pause. Try again in a minute.`);
  }
  // The workspace tells the control plane itself; this makes sure the console reads it cleared even if that failed.
  await controlDb()
    .tenantIntegrationHealth.updateMany({ where: { tenantId: tenant.id, integrationKey: integration.key }, data: { failures: 0, pauses: 0, pausedUntil: null, recoveredAt: new Date() } })
    .catch(() => undefined);
  await audit(staffId, "tenant.integration-retry", { integration: integration.key }, tenant.id);
}
