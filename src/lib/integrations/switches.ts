import { cache } from "react";
import { db } from "@/lib/db";
import { integrationEntitled } from "@/lib/entitlements";
import { briefly } from "@/lib/integrations/brief";
import { integrationOf } from "@/lib/integrations/catalogue";
import { integrationHealthRows, pausedAt } from "@/lib/integrations/health";
import { platformWithdrawn } from "@/lib/integrations/platform";
import { currentTenant } from "@/lib/tenancy/resolve";

/**
 * The one gate every integration passes (owner, 4 Dec 2026 — "console admin should have control over integration which to
 * keep and which to turn off … no load effect on main code if these plugins are off"). Four answers, from the hardest
 * boundary to the softest, and the integration is on only when all four say so:
 *
 *   · withdrawn     — staff switched it off for every workspace (console › Integrations; src/lib/integrations/platform.ts).
 *   · not-in-plan   — this workspace's plans don't keep it, or staff took it away (src/lib/entitlements.ts, from the
 *                     console's plans and workspace overrides — read with the workspace, so no query).
 *   · switched-off  — the company switched it off (Settings › Integrations), read once a request. Absent means on, as a
 *                     module's switch is: nothing a workspace already used stopped when the marketplace arrived.
 *   · paused        — it failed too many times in a row here and is resting (src/lib/integrations/health.ts).
 *
 * Every integration's narrowest chokepoint asks `integrationSwitchedOn` — the place each use of it loads its connection —
 * so these reach every use, not merely the settings pages. Whether the integration's module is in the plan stays the
 * module's own question (src/lib/modules-access.ts), already asked wherever that module is.
 */

export type IntegrationOff = "unknown" | "soon" | "withdrawn" | "not-in-plan" | "switched-off" | "paused";
export type IntegrationStatus = { on: true } | { on: false; why: IntegrationOff; message: string; until?: Date };

const companySwitches = cache(
  briefly(3_000, async (): Promise<Map<string, boolean>> => {
    const rows = await db.integrationSwitch.findMany({ select: { key: true, enabled: true } });
    return new Map(rows.map((r) => [r.key, r.enabled]));
  }),
);

/** Only the company's own switch — for Settings › Integrations, which shows it beside the rest. */
export async function companySwitchedOn(key: string): Promise<boolean> {
  return (await companySwitches()).get(key) ?? true;
}

const off = (why: IntegrationOff, message: string, until?: Date): IntegrationStatus => ({ on: false, why, message, ...(until ? { until } : {}) });

/** "12 minutes", "2 hours" — how long a pause has left, in the words a person reads. */
function timeLeft(until: Date): string {
  const minutes = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60_000));
  if (minutes < 90) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

/**
 * Where an integration stands for this workspace, and why it's off. `ignorePause` is for an address an outside service
 * sends to (an enquiry pushed, a call's status): each of those is already on its own, so a pause would only lose what
 * was sent.
 */
export async function integrationStatus(key: string, opts: { ignorePause?: boolean } = {}): Promise<IntegrationStatus> {
  const integration = integrationOf(key);
  if (!integration) return off("unknown", `${key} isn't an integration Deskzo has.`);
  const name = integration.name;
  if (integration.status !== "live") return off("soon", `${name} isn't ready yet.`);
  const withdrawn = await platformWithdrawn();
  if (withdrawn.has(key)) {
    const reason = withdrawn.get(key);
    return off("withdrawn", `Deskzo has switched ${name} off for now${reason ? ` — ${reason.replace(/[.\s]+$/, "")}` : ""}. It comes back on its own when Deskzo switches it on again.`);
  }
  const tenant = await currentTenant().catch(() => null);
  if (tenant && !integrationEntitled(tenant.entitlements, key)) return off("not-in-plan", `${name} isn't included in this workspace's plan. Ask Deskzo about adding it.`);
  if (!(await companySwitchedOn(key))) return off("switched-off", `${name} is switched off for this company. An admin can switch it back on in Settings › Integrations.`);
  if (!opts.ignorePause) {
    const row = (await integrationHealthRows()).get(key);
    if (row && pausedAt(row) && row.pausedUntil) {
      return off("paused", `${name} failed ${row.failures} times in a row, so it's paused for ${timeLeft(row.pausedUntil)} and will try again then. An admin can try it now in Settings › Integrations.`, row.pausedUntil);
    }
  }
  return { on: true };
}

/** Whether the integration may work for this workspace now: the platform, the plans, the company and its health agree. */
export async function integrationSwitchedOn(key: string): Promise<boolean> {
  return (await integrationStatus(key)).on;
}

/** The same, for an address an outside service sends to — a pause doesn't refuse what's already been sent. */
export async function integrationReceiving(key: string): Promise<boolean> {
  return (await integrationStatus(key, { ignorePause: true })).on;
}

/** What somebody is told when they reach an integration that's off — a button on a stale page, a sync. */
export async function integrationOffMessage(key: string): Promise<string> {
  const status = await integrationStatus(key);
  return status.on ? `${integrationOf(key)?.name ?? key} is switched off for this company. An admin can switch it back on in Settings › Integrations.` : status.message;
}

/** Thrown where an integration's work begins, when it's off for this workspace. */
export class IntegrationSwitchedOff extends Error {
  constructor(
    readonly key: string,
    message?: string,
  ) {
    super(message ?? `${integrationOf(key)?.name ?? key} is switched off for this company. An admin can switch it back on in Settings › Integrations.`);
    this.name = "IntegrationSwitchedOff";
  }
}

/** For the narrowest chokepoint of an integration: refuses, with the reason, when it's off. */
export async function requireIntegrationOn(key: string): Promise<void> {
  const status = await integrationStatus(key);
  if (!status.on) throw new IntegrationSwitchedOff(key, status.message);
}
