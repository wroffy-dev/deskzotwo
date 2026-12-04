"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { hasEffectivePermission } from "@/actions/permission";
import { isModuleEntitled } from "@/lib/modules-access";
import { currentTenant } from "@/lib/tenancy/resolve";
import { recordAudit } from "@/lib/audit";
import { integrationOf, integrationsFor, type Integration } from "@/lib/integrations/catalogue";
import { forgetIntegrationState } from "@/lib/integrations/brief";
import { clearIntegrationPause, integrationHealthRows } from "@/lib/integrations/health";
import { integrationStatus } from "@/lib/integrations/switches";
import { connectionOf } from "@/lib/integrations/connections";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › Integrations (owner, 4 Dec 2026 — src/lib/integrations/catalogue.ts): every integration this workspace's
 * country has, each with where it stands here, and the company's switch for it.
 *
 *   · soon         — on the way; no switch.
 *   · not-in-plan  — its module isn't in the plan, as Settings › Modules says it, or Deskzo's console left it out of the
 *                    plan or took it away for this workspace (src/lib/integrations/switches.ts).
 *   · withdrawn    — Deskzo switched it off for every workspace for now; no switch here.
 *   · off          — the company switched it off.
 *   · paused       — on, but resting after failing too many times in a row; "Try it now" clears that
 *                    (src/lib/integrations/health.ts).
 *   · connected    — on, and set up (an account connected, a key in use).
 *   · ready        — on, with nothing set up yet: "Set up" takes you there.
 */
export type IntegrationState = "connected" | "ready" | "paused" | "off" | "withdrawn" | "not-in-plan" | "soon";

export type IntegrationCard = Pick<Integration, "key" | "name" | "summary" | "category" | "settingsHref" | "mark" | "tone" | "keywords" | "offEffect"> & {
  state: IntegrationState;
  /** A line under the summary: who it's connected as, how many keys or terminals. */
  note: string | null;
  /** Whether the person looking may switch it — the page is settings.manage's, so normally yes. */
  mayChange: boolean;
  /** It has been failing — how many times in a row, and the last error — though it isn't paused (yet). */
  warning: string | null;
};

export async function getIntegrationCards(): Promise<IntegrationCard[]> {
  const user = await requireUser();
  const mayChange = await hasEffectivePermission(user.id, "settings.manage");
  const { country } = await currentTenant();

  const cards = await Promise.all(
    integrationsFor(country).map(async (i): Promise<IntegrationCard> => {
      const base = { key: i.key, name: i.name, summary: i.summary, category: i.category, settingsHref: i.settingsHref, mark: i.mark, tone: i.tone, keywords: i.keywords, offEffect: i.offEffect, mayChange, warning: null };
      if (i.status === "soon") return { ...base, state: "soon", note: null };
      if (i.module && !(await isModuleEntitled(i.module))) return { ...base, state: "not-in-plan", note: null };
      const status = await integrationStatus(i.key);
      const health = (await integrationHealthRows()).get(i.key);
      const lastError = health?.lastError ? `Last error: ${health.lastError}` : null;
      if (!status.on) {
        if (status.why === "withdrawn") return { ...base, state: "withdrawn", note: status.message };
        if (status.why === "switched-off") return { ...base, state: "off", note: await switchedOffBy(i.key) };
        if (status.why === "paused") return { ...base, state: "paused", note: status.message, warning: lastError };
        return { ...base, state: "not-in-plan", note: null };
      }
      const connection = await connectionOf(i.key);
      const warning = health && health.failures > 0 ? `Failed ${health.failures === 1 ? "once" : `${health.failures} times in a row`} lately.${lastError ? ` ${lastError}` : ""}` : null;
      return { ...base, state: connection.connected ? "connected" : "ready", note: connection.note, warning };
    }),
  );
  // In use first, then ready, then off, then the plan's and the ones on the way — the catalogue's order within each.
  const rank: Record<IntegrationState, number> = { paused: 0, connected: 1, ready: 2, off: 3, withdrawn: 4, "not-in-plan": 4, soon: 5 };
  return cards.map((c, n) => ({ c, n })).sort((a, b) => rank[a.c.state] - rank[b.c.state] || a.n - b.n).map(({ c }) => c);
}

async function switchedOffBy(key: string): Promise<string | null> {
  const row = await db.integrationSwitch.findUnique({ where: { key }, select: { updatedById: true, updatedAt: true } });
  if (!row) return null;
  const by = row.updatedById ? await db.user.findUnique({ where: { id: row.updatedById }, select: { name: true } }) : null;
  const when = row.updatedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  return by ? `Switched off by ${by.name} on ${when}.` : `Switched off on ${when}.`;
}

export async function setIntegrationEnabled(key: string, enabled: boolean): Promise<ActionResult<null>> {
  const user = await requireUser();
  if (!(await hasEffectivePermission(user.id, "settings.manage"))) {
    return { ok: false, error: "You can't change which integrations are switched on." };
  }
  const integration = integrationOf(key);
  const { country } = await currentTenant();
  if (!integration || (integration.countries && !integration.countries.includes(country))) {
    return { ok: false, error: "Unknown integration." };
  }
  if (integration.status !== "live") {
    return { ok: false, error: `${integration.name} isn't ready yet — it will have a switch when it is.` };
  }
  // Switching off stays possible outside the plan, so one can be tidied away before a plan changes — as modules are.
  if (enabled && integration.module && !(await isModuleEntitled(integration.module))) {
    return { ok: false, error: `${integration.name} isn't part of this workspace's plan.` };
  }
  // Nor what Deskzo switched off for everybody, or left out of this workspace's plan (console › Integrations).
  if (enabled) {
    const status = await integrationStatus(key);
    if (!status.on && (status.why === "withdrawn" || status.why === "not-in-plan")) return { ok: false, error: status.message };
  }

  await db.integrationSwitch.upsert({
    where: { key },
    update: { enabled, updatedById: user.id },
    create: { key, enabled, updatedById: user.id },
  });
  forgetIntegrationState();
  // Switching one off stops its buttons, syncing and webhooks for everybody: who did it, and when, is the audit log's.
  await recordAudit({
    userId: user.id,
    action: "UPDATE",
    entityType: "IntegrationSwitch",
    entityId: key,
    entityLabel: `${integration.name} integration switched ${enabled ? "on" : "off"}`,
  });

  revalidatePath("/settings", "layout");
  return { ok: true, data: null };
}

/**
 * "Try it now" on a paused integration (src/lib/integrations/health.ts): the pause and its count cleared, so the next use
 * — the next beat, the next send — tries it at once. If it fails again it starts counting from nothing.
 */
export async function retryIntegration(key: string): Promise<ActionResult<null>> {
  const user = await requireUser();
  if (!(await hasEffectivePermission(user.id, "settings.manage"))) {
    return { ok: false, error: "You can't change which integrations are switched on." };
  }
  const integration = integrationOf(key);
  if (!integration || integration.status !== "live") return { ok: false, error: "Unknown integration." };
  await clearIntegrationPause(key);
  await recordAudit({
    userId: user.id,
    action: "UPDATE",
    entityType: "IntegrationHealth",
    entityId: key,
    entityLabel: `${integration.name} integration tried again after a pause`,
  });
  revalidatePath("/settings", "layout");
  return { ok: true, data: null };
}
