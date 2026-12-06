import type { PlanKind, Prisma } from "@deskzo/control-client";
import { controlDb } from "@/lib/platform/control-db";
import { dependentsOf, soldIn, withDependencies, type Entitlements } from "@/lib/entitlements";
import { MODULE_REGISTRY, getModuleDefinition } from "@/lib/modules";
import { INTEGRATIONS } from "@/lib/integrations/catalogue";
import { forgetRegistry } from "@/lib/tenancy/registry";
import { trialSeats } from "@/lib/platform/settings";
import { PLAN_LIMITS, type AutomationLimits } from "@/lib/automate/limits";
import { trialAiCredits } from "@/lib/ai/settings";
import { notMigratedYet } from "@/lib/not-migrated";

/**
 * Working out what a workspace may use, and writing it on its control-plane row — whenever its plans,
 * its overrides or a plan it is on change. Nothing asks the plans at request time; the workspace
 * reads the answer from here (src/lib/entitlements.ts, src/lib/modules-access.ts).
 *
 *   · Modules: every module of every plan on a live subscription (trialing, active, past due), and
 *     what those need (`requires` in src/lib/modules.ts); then staff overrides — added, or taken away
 *     with whatever needs them; then only those sold in its country.
 *   · Seats, Deskzo AI credits a month (`copilotTokens`, an older name) and custom domains: an edition or internal plan without a limit means
 *     no limit; otherwise each plan's allowance times its quantity, added up (an add-on without one
 *     adds nothing). A staff override replaces the sum.
 *   · Seats charged per person (a per-person price) are what was bought: the quantity, times the
 *     plan's seats or one — never "no limit" because the plan names none. A trial or a plan given by
 *     hand has no price, so the plan's own number holds as before.
 *   · More people bought part-way through a period (src/lib/billing/extra-seats.ts) come on top, until it ends.
 *   · A workspace on its free trial and paying for nothing has no more people than a trial allows
 *     (`trialSeats`, console › Settings — 25 to start with), whatever its plan says. A staff override,
 *     or paying for an edition, lifts it. Its AI credits are a trial's too (`trialAiCredits`, console ›
 *     Settings › AI — 200 for the workspace), in place of what its plan would give a paying one.
 *   · Deskzo Automate's limits (`automationFrom`): workflows and steps added up, the longest history
 *     and the widest connectors; a free trial gives a trial's, whatever it trials.
 *
 * The working out itself is `entitlementsFrom`, which reads nothing: the console's previews
 * (entitlement-preview.ts) run it on a change that has not been made, so what they show is what the
 * save will write.
 */

/** Deskzo Connect's guests (owner, 20 Nov 2026): each unit of the add-on, and what Deskzo One comes with. */
export const CONNECT_ADDON_KEY = "addon-connect";
export const CONNECT_GUESTS_PER_UNIT = 10;
export const CONNECT_GUESTS_IN_ONE = 3;

/**
 * Active guests Deskzo Connect allows: 10 for each unit of `addon-connect`, plus 3 for an edition of every module (Deskzo
 * One) — a free trial of it too — and no limit at all on an internal plan. Nothing else gives any: 0.
 */
export function connectGuestsFrom(items: { quantity: number; plan: { key: string; kind: PlanKind; allModules: boolean } }[]): number | null {
  if (items.some((i) => i.plan.kind === "INTERNAL")) return null;
  let guests = 0;
  for (const i of items) {
    if (i.plan.key === CONNECT_ADDON_KEY) guests += CONNECT_GUESTS_PER_UNIT * Math.max(1, i.quantity);
    else if (i.plan.kind === "EDITION" && i.plan.allModules) guests += CONNECT_GUESTS_IN_ONE;
  }
  return guests;
}

/** The subscriptions whose plans count. */
export const LIVE_STATUSES = ["TRIALING", "ACTIVE", "PAST_DUE"] as const;
/** Plans whose missing limit means "none"; an add-on without one adds nothing. */
const BASE_KINDS: readonly PlanKind[] = ["EDITION", "INTERNAL"];

/** A plan as entitlements are worked out from it — whoever loads plans for `entitlementsFrom` selects this. */
export const ENTITLEMENT_PLAN_SELECT = {
  key: true,
  kind: true,
  allModules: true,
  seats: true,
  copilotTokens: true,
  customDomains: true,
  websites: true,
  automationWorkflows: true,
  automationSteps: true,
  automationHistoryDays: true,
  automationConnectors: true,
  storageMb: true,
  modules: { select: { moduleKey: true } },
  allIntegrations: true,
  integrations: { select: { integrationKey: true } },
} as const satisfies Prisma.PlanSelect;

/** A plan's Deskzo Automate limits (prisma/control/schema.prisma `Plan`); left out, they are null. */
type PlanAutomation = { automationWorkflows?: number | null; automationSteps?: number | null; automationHistoryDays?: number | null; automationConnectors?: number | null; storageMb?: number | null };

/** The free trial a signup starts on: a subscription made by hand, trialing (src/lib/platform/plans.ts `startOnPlan`). */
export const isFreeTrial = (sub: { gateway: string; status: string }) => sub.gateway === "MANUAL" && sub.status === "TRIALING";

/** One plan on a live subscription, with its quantity — and whether it is charged per person, or a free trial's. */
export type EntItem = {
  quantity: number;
  /** On the free trial (`isFreeTrial`). */
  trial?: boolean;
  /** Charged per person: the quantity is the people bought (the item's price, src/lib/billing/prices.ts). */
  perSeat?: boolean;
  plan: { key: string; kind: PlanKind; allModules: boolean; seats: number | null; copilotTokens: number | null; customDomains: number | null; websites?: number | null; modules: { moduleKey: string }[] } & PlanAutomation & PlanIntegrations;
};

/** A plan's integrations (prisma/control/schema.prisma `Plan.allIntegrations`, `PlanIntegration`); left out: every one. */
type PlanIntegrations = { allIntegrations?: boolean; integrations?: { integrationKey: string }[] };

/**
 * The integrations a workspace's plans keep (owner, 4 Dec 2026 — "console admin should have control over integration which
 * to keep and which to turn off"). Every one when its edition (or internal plan) keeps every one — an add-on or bundle
 * never brings everything by default, only the integrations it lists; with no plan at all, every one, as their modules
 * still decide. Then staff overrides: given, or taken away whatever the plans say.
 */
export function integrationsFrom(items: { plan: { kind: PlanKind } & PlanIntegrations }[], overrides: { integrationKey: string; granted: boolean }[]): { all: boolean; keys: string[] } {
  const known = new Set(INTEGRATIONS.map((i) => i.key));
  const everything = items.length === 0 || items.some((i) => BASE_KINDS.includes(i.plan.kind) && i.plan.allIntegrations !== false);
  const keys = new Set<string>(everything ? known : items.flatMap((i) => (i.plan.allIntegrations === false ? (i.plan.integrations ?? []).map((x) => x.integrationKey) : [])));
  for (const o of overrides) if (o.granted && known.has(o.integrationKey)) keys.add(o.integrationKey);
  const taken = overrides.filter((o) => !o.granted).map((o) => o.integrationKey);
  for (const key of taken) keys.delete(key);
  // "All" survives only while nothing is taken away; otherwise the list says exactly what is left.
  if (everything && taken.length === 0) return { all: true, keys: [] };
  return { all: false, keys: [...keys].filter((k) => known.has(k)).sort() };
}

type PlanForSum = { kind: PlanKind; seats: number | null; copilotTokens: number | null; customDomains: number | null; websites?: number | null };

/**
 * The people a set of plans allows, as a workspace on them would be allowed — for checking a purchase
 * before it is made (src/lib/billing/checkout.ts). Null: no limit.
 */
export function seatsFrom(items: { quantity: number; perSeat?: boolean; plan: { kind: PlanKind; seats: number | null } }[]): number | null {
  return sumLimit(
    items.map((i) => ({ ...i, plan: { ...i.plan, copilotTokens: null, customDomains: null } })),
    "seats",
  );
}

function sumLimit(items: { quantity: number; perSeat?: boolean; plan: PlanForSum }[], field: "seats" | "copilotTokens" | "customDomains" | "websites"): number | null {
  // A plan loaded without its websites (one built by hand, from before they were counted) has the one every
  // edition includes; an add-on without them adds nothing.
  if (field === "websites") items = items.map((i) => (i.plan.websites !== undefined ? i : { ...i, plan: { ...i.plan, websites: i.plan.kind === "EDITION" ? 1 : 0 } }));
  // People charged per person are counted, whatever the plan says (one each, when it says nothing).
  const counted = (i: { perSeat?: boolean }) => field === "seats" && !!i.perSeat;
  if (items.some((i) => BASE_KINDS.includes(i.plan.kind) && i.plan[field] === null && !counted(i))) return null;
  return items.reduce((total, i) => total + (i.plan[field] ?? (counted(i) ? 1 : 0)) * i.quantity, 0);
}

/** Staff overrides of a workspace's Automate limits; absent or null, the plans decide. */
type AutomationOverrides = {
  automationWorkflowOverride?: number | null;
  automationStepOverride?: number | null;
  automationHistoryOverride?: number | null;
  automationConnectorOverride?: number | null;
};

/**
 * Deskzo Automate's limits (src/lib/automate/limits.ts) from the plans. Workflows are added up, one
 * unit for a plan sold per person; steps a month too, the allowance for each person bought on a plan
 * sold per person — pooled across the workspace. History is the longest any plan gives, connectors the
 * widest. An edition or internal plan without a limit means none; an add-on without one adds nothing.
 * Free-trial plans count as one trial (`PLAN_LIMITS.trial`), whatever they trial, and what is paid for
 * comes on top. A staff override replaces each.
 */
export function automationFrom(tenant: AutomationOverrides, items: EntItem[], onTrial: (i: EntItem) => boolean): AutomationLimits {
  const parts: { open: boolean; units: number; quantity: number; limits: AutomationLimits }[] = items
    .filter((i) => !onTrial(i))
    .map((i) => ({
      open: BASE_KINDS.includes(i.plan.kind),
      units: i.perSeat ? 1 : i.quantity,
      quantity: i.quantity,
      limits: {
        workflows: i.plan.automationWorkflows ?? null,
        steps: i.plan.automationSteps ?? null,
        historyDays: i.plan.automationHistoryDays ?? null,
        connectors: i.plan.automationConnectors ?? null,
      },
    }));
  if (items.some(onTrial)) parts.push({ open: true, units: 1, quantity: 1, limits: PLAN_LIMITS.trial });
  const none = (field: keyof AutomationLimits) => parts.some((p) => p.open && p.limits[field] === null);
  const added = (field: "workflows" | "steps") =>
    none(field) ? null : parts.reduce((total, p) => total + (p.limits[field] ?? 0) * (field === "workflows" ? p.units : p.quantity), 0);
  const highest = (field: "historyDays" | "connectors", otherwise: number) => {
    if (none(field)) return null;
    const given = parts.map((p) => p.limits[field]).filter((n): n is number => n !== null);
    return given.length ? Math.max(...given) : otherwise;
  };
  return {
    workflows: tenant.automationWorkflowOverride ?? added("workflows"),
    steps: tenant.automationStepOverride ?? added("steps"),
    // Nothing that says: a trial's history, and webhooks only.
    historyDays: tenant.automationHistoryOverride ?? highest("historyDays", PLAN_LIMITS.trial.historyDays),
    connectors: tenant.automationConnectorOverride ?? highest("connectors", 0),
  };
}

/**
 * The modules a workspace's plans bring (security review, 23 Oct 2026). An edition (or an internal plan) brings its
 * modules and whatever they need. An add-on or a bundle brings a module only when what that module needs is there
 * already — from an edition, or listed by an add-on on purpose — never through the add-on alone: `withDependencies`
 * on everything at once let Revenue & Close bought without Books, or kept after Books was cancelled, bring the whole of
 * accounting with it (the rule src/lib/billing/plan-choice.ts states for checkout, kept here for whatever is live).
 */
function modulesFromPlans(items: EntItem[], everything: readonly string[] = []): Set<string> {
  const keysOf = (list: EntItem[]) => list.flatMap((i) => i.plan.modules.map((m) => m.moduleKey)).filter((key) => getModuleDefinition(key));
  const base = withDependencies([...keysOf(items.filter((i) => BASE_KINDS.includes(i.plan.kind))), ...everything]);
  const listed = new Set(keysOf(items.filter((i) => !BASE_KINDS.includes(i.plan.kind))));
  const out = new Set(base);
  for (const key of listed) {
    const needs = [...withDependencies([key])].filter((need) => need !== key);
    if (needs.every((need) => base.has(need) || listed.has(need))) out.add(key);
  }
  // A listed module kept only because another listed one needs it is kept only if that one was.
  for (let changed = true; changed; ) {
    changed = false;
    for (const key of out) {
      if (base.has(key)) continue;
      if ((getModuleDefinition(key)?.requires ?? []).some((need) => !out.has(need))) {
        out.delete(key);
        changed = true;
      }
    }
  }
  return out;
}

/**
 * What a workspace may use, from its country and limit overrides, the plans on its live
 * subscriptions, and its module overrides — the rules above, and nothing read.
 */
/**
 * Storage for the workspace's files, in MB (owner, 20 Nov 2026 — "per workspace hai ye per seat nhi"): each plan's
 * allowance once for a plan sold per person, otherwise times its quantity — so three of a storage add-on is three
 * packs — added up. An edition or internal plan without one means no limit; an add-on without one adds nothing.
 * A free trial counts as its plan does. A staff override replaces the sum.
 */
export function storageFrom(tenant: { storageOverrideMb?: number | null }, items: { quantity: number; perSeat?: boolean; plan: { kind: PlanKind; storageMb?: number | null } }[]): number | null {
  if (tenant.storageOverrideMb !== undefined && tenant.storageOverrideMb !== null) return tenant.storageOverrideMb;
  if (items.some((i) => BASE_KINDS.includes(i.plan.kind) && (i.plan.storageMb ?? null) === null)) return null;
  return items.reduce((total, i) => total + (i.plan.storageMb ?? 0) * (i.perSeat ? 1 : Math.max(1, i.quantity)), 0);
}

export function entitlementsFrom(
  tenant: AutomationOverrides & {
    storageOverrideMb?: number | null;
    country: string;
    seatOverride: number | null;
    copilotTokenOverride: number | null;
    customDomainOverride: number | null;
    /** Staff's number of websites for this workspace; absent or null, the plans decide. */
    websiteOverride?: number | null;
    /** The most people a free trial allows (`trialSeats`); absent or null: a trial is not capped. */
    trialSeats?: number | null;
    /** A free trial's Deskzo AI credits a month (`trialAiCredits`); absent or null: the plans decide. */
    trialCredits?: number | null;
    /** More people bought part-way through a period, running now. */
    extraSeats?: number;
  },
  items: EntItem[],
  overrides: { moduleKey: string; granted: boolean }[],
  integrationOverrides: { integrationKey: string; granted: boolean }[] = [],
): Entitlements {
  const everything = items.some((i) => i.plan.allModules);
  // A plan of everything brings every module but those sold separately (owner, 5 Dec 2026 — the paid industry modules
  // aren't part of Deskzo One), which only an internal one has. A plan that lists one, an add-on say, still brings it.
  const internal = items.some((i) => i.plan.allModules && i.plan.kind === "INTERNAL");
  const modules = modulesFromPlans(items, everything ? MODULE_REGISTRY.filter((m) => internal || !m.soldSeparately).map((m) => m.key) : []);
  for (const o of overrides) if (o.granted && getModuleDefinition(o.moduleKey)) for (const key of withDependencies([o.moduleKey])) modules.add(key);
  const taken = overrides.filter((o) => !o.granted).map((o) => o.moduleKey);
  for (const key of taken) {
    modules.delete(key);
    for (const dependent of dependentsOf(key)) modules.delete(dependent);
  }
  const sold = [...modules].filter((key) => soldIn(getModuleDefinition(key)!, tenant.country));
  // On its free trial, paying for no edition: no more people than a trial allows — unless staff said otherwise.
  // An internal plan is never a trial, whatever subscription it sits on (provisioning starts it without one).
  const onTrial = (i: EntItem) => !!i.trial && i.plan.kind !== "INTERNAL";
  const trialOnly = items.some(onTrial) && !items.some((i) => !onTrial(i) && BASE_KINDS.includes(i.plan.kind));
  const trialCap = trialOnly && tenant.seatOverride === null && typeof tenant.trialSeats === "number" ? tenant.trialSeats : null;
  const planned = sumLimit(items, "seats");
  const counted = planned === null ? null : planned + (tenant.extraSeats ?? 0);

  return {
    v: 1,
    // "All" survives only while nothing is taken away; otherwise the list says exactly what is left.
    all: everything && taken.length === 0,
    modules: sold.sort(),
    seats: tenant.seatOverride ?? (trialCap === null ? counted : counted === null ? trialCap : Math.min(counted, trialCap)),
    copilotTokens: tenant.copilotTokenOverride ?? (trialOnly && typeof tenant.trialCredits === "number" ? tenant.trialCredits : sumLimit(items, "copilotTokens")),
    customDomains: tenant.customDomainOverride ?? sumLimit(items, "customDomains"),
    websites: tenant.websiteOverride ?? sumLimit(items, "websites"),
    automation: automationFrom(tenant, items, onTrial),
    connectGuests: connectGuestsFrom(items),
    storageMb: storageFrom(tenant, items),
    integrations: integrationsFrom(items, integrationOverrides),
    plans: [...new Set(items.map((i) => i.plan.key))].sort(),
    ...(trialCap !== null ? { trial: true } : {}),
    inCredits: true,
  };
}

/** More people bought and running now (src/lib/billing/extra-seats.ts); none where the table isn't there yet. */
export async function extraSeatsRunning(tenantId: string, now = new Date()): Promise<number> {
  try {
    const sum = await controlDb().extraSeatPurchase.aggregate({ where: { tenantId, status: "PAID", endsAt: { gt: now } }, _sum: { quantity: true } });
    return sum._sum.quantity ?? 0;
  } catch (err) {
    if (notMigratedYet(err)) return 0;
    throw err;
  }
}

export async function computeEntitlements(tenantId: string): Promise<Entitlements> {
  const control = controlDb();
  const [tenant, items, overrides, integrationOverrides, trialCap, trialCredits, extraSeats] = await Promise.all([
    control.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: {
        country: true,
        seatOverride: true,
        copilotTokenOverride: true,
        customDomainOverride: true,
        websiteOverride: true,
        automationWorkflowOverride: true,
        automationStepOverride: true,
        automationHistoryOverride: true,
        automationConnectorOverride: true,
        storageOverrideMb: true,
      },
    }),
    control.subscriptionItem.findMany({
      // Not one authorised to start at the next renewal (a change of plan) — it counts from then.
      where: { subscription: { tenantId, status: { in: [...LIVE_STATUSES] }, OR: [{ startsAt: null }, { startsAt: { lte: new Date() } }] } },
      select: { quantity: true, price: { select: { perSeat: true } }, subscription: { select: { gateway: true, status: true } }, plan: { select: ENTITLEMENT_PLAN_SELECT } },
    }),
    control.tenantModuleOverride.findMany({ where: { tenantId }, select: { moduleKey: true, granted: true } }),
    integrationOverridesOf(tenantId),
    trialSeats(),
    trialAiCredits(),
    extraSeatsRunning(tenantId),
  ]);
  return entitlementsFrom(
    { ...tenant, trialSeats: trialCap, trialCredits, extraSeats },
    items.map(({ price, subscription, ...item }) => ({ ...item, perSeat: !!price?.perSeat, trial: isFreeTrial(subscription) })),
    overrides,
    integrationOverrides,
  );
}

/** Staff's integration overrides for one workspace; none where the table isn't there yet. */
async function integrationOverridesOf(tenantId: string): Promise<{ integrationKey: string; granted: boolean }[]> {
  try {
    return await controlDb().tenantIntegrationOverride.findMany({ where: { tenantId }, select: { integrationKey: true, granted: true } });
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
}

/** Works it out and writes it, where every request for the workspace reads it within the minute. */
export async function refreshEntitlements(tenantId: string): Promise<Entitlements> {
  const entitlements = await computeEntitlements(tenantId);
  await controlDb().tenant.update({ where: { id: tenantId }, data: { entitlements } });
  forgetRegistry();
  return entitlements;
}

/** After the people a trial allows change (console › Settings): every workspace on its free trial. */
export async function refreshTrialWorkspaces(): Promise<number> {
  const tenants = await controlDb().subscription.findMany({ where: { gateway: "MANUAL", status: "TRIALING" }, select: { tenantId: true }, distinct: ["tenantId"] });
  for (const t of tenants) await refreshEntitlements(t.tenantId);
  return tenants.length;
}

/** Every workspace not closed, worked out again — after a deploy changes how entitlements are worked out. */
export async function refreshAllWorkspaces(): Promise<number> {
  const tenants = await controlDb().tenant.findMany({ where: { status: { not: "DEPROVISIONED" } }, select: { id: true } });
  for (const t of tenants) await refreshEntitlements(t.id);
  return tenants.length;
}

/** After a plan itself changes: every workspace on it. */
export async function refreshEntitlementsForPlan(planId: string): Promise<number> {
  const tenants = await controlDb().subscription.findMany({ where: { items: { some: { planId } } }, select: { tenantId: true }, distinct: ["tenantId"] });
  for (const t of tenants) await refreshEntitlements(t.tenantId);
  return tenants.length;
}
