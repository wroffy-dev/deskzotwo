import { cache } from "react";
import { db } from "@/lib/db";
import { briefly, forgetIntegrationState } from "@/lib/integrations/brief";
import { notMigratedYet } from "@/lib/not-migrated";
import { controlDb } from "@/lib/platform/control-db";
import { currentTenant } from "@/lib/tenancy/resolve";

/**
 * How each integration has been going in this workspace (owner, 4 Dec 2026 — "if any issue with one plugin it should have
 * no effect on the workspace"). Work an integration does goes through `runIntegration` (src/lib/integrations/run.ts),
 * which notes each failure here and each success after one.
 *
 * After FAILURES_BEFORE_PAUSE failures in a row the integration pauses for this workspace — fifteen minutes, then twice as
 * long each time it fails again straight after, up to six hours — so a service that's down isn't asked every minute and
 * nothing waits on it. When the pause ends it is tried once more; one success clears it all. The gate
 * (src/lib/integrations/switches.ts) treats a paused integration as off, saying why and until when.
 *
 * Each failure and each recovery is also told to the control plane (`TenantIntegrationHealth`), for the console's
 * Integrations page and its alert. When a pause begins, whoever manages settings here is told (INTEGRATION_PAUSED).
 * Nothing here ever throws: noting a failure must not become one.
 */
export const FAILURES_BEFORE_PAUSE = 5;
const FIRST_PAUSE_MS = 15 * 60_000;
const LONGEST_PAUSE_MS = 6 * 60 * 60_000;

/** How long the next pause lasts, after `pauses` pauses in a row. */
export function pauseLength(pauses: number): number {
  return Math.min(FIRST_PAUSE_MS * 2 ** Math.max(0, pauses), LONGEST_PAUSE_MS);
}

export type IntegrationHealthRow = {
  key: string;
  failures: number;
  lastError: string | null;
  lastErrorAt: Date | null;
  lastOkAt: Date | null;
  pausedUntil: Date | null;
  pauses: number;
};

/** Every integration that has failed here, by key — read once a request. None where the table isn't there yet. */
export const integrationHealthRows = cache(
  briefly(3_000, async (): Promise<ReadonlyMap<string, IntegrationHealthRow>> => {
    try {
      const rows = await db.integrationHealth.findMany({ select: { key: true, failures: true, lastError: true, lastErrorAt: true, lastOkAt: true, pausedUntil: true, pauses: true } });
      return new Map(rows.map((r) => [r.key, r]));
    } catch (err) {
      if (notMigratedYet(err)) return new Map();
      throw err;
    }
  }),
);

/** Whether the row says paused at `now`. */
export function pausedAt(row: Pick<IntegrationHealthRow, "pausedUntil"> | undefined, now = new Date()): boolean {
  return !!row?.pausedUntil && row.pausedUntil > now;
}

/** An error in a line, for the settings page and the console — never a stack. */
export function errorLine(err: unknown): string {
  const text = err instanceof Error ? err.message : typeof err === "string" ? err : "It failed without saying why.";
  return text.replace(/\s+/g, " ").trim().slice(0, 500) || "It failed without saying why.";
}

/** A success: clears failures and any pause — written only when there was something to clear. */
export async function noteIntegrationOk(key: string): Promise<void> {
  try {
    const row = await db.integrationHealth.findUnique({ where: { key }, select: { failures: true, pausedUntil: true } });
    if (!row || (row.failures === 0 && !row.pausedUntil)) return;
    await db.integrationHealth.update({ where: { key }, data: { failures: 0, pauses: 0, pausedUntil: null, lastOkAt: new Date() } });
    forgetIntegrationState();
    await tellControlPlane(key, { failures: 0, pauses: 0, pausedUntil: null, recoveredAt: new Date() });
  } catch (err) {
    if (!notMigratedYet(err)) console.error(`integration ${key}: couldn't note it working again`, err);
  }
}

/** A failure: counted, and a pause begun once there have been too many in a row. Returns the pause's end, if one began. */
export async function noteIntegrationFailure(key: string, err: unknown): Promise<Date | null> {
  const message = errorLine(err);
  console.error(`integration ${key} failed`, err);
  try {
    const now = new Date();
    const row = await db.integrationHealth.upsert({
      where: { key },
      create: { key, failures: 1, lastError: message, lastErrorAt: now },
      update: { failures: { increment: 1 }, lastError: message, lastErrorAt: now },
      select: { failures: true, pausedUntil: true, pauses: true },
    });
    let pausedUntil: Date | null = pausedAt(row, now) ? row.pausedUntil : null;
    let pauses = row.pauses;
    let began = false;
    if (row.failures >= FAILURES_BEFORE_PAUSE && !pausedUntil) {
      pausedUntil = new Date(now.getTime() + pauseLength(row.pauses));
      pauses = row.pauses + 1;
      await db.integrationHealth.update({ where: { key }, data: { pausedUntil, pauses } });
      forgetIntegrationState();
      began = true;
    }
    await tellControlPlane(key, { failures: row.failures, lastError: message, lastErrorAt: now, pausedUntil, pauses });
    // Told once: the first pause, not each longer one straight after — until it has worked again in between.
    if (began && pauses === 1) await tellAdmins(key, pauseLength(0), message);
    return pausedUntil;
  } catch (noting) {
    if (!notMigratedYet(noting)) console.error(`integration ${key}: couldn't note the failure`, noting);
    return null;
  }
}

/** An admin's "Try it now": the pause and the count cleared, so the next use tries at once. */
export async function clearIntegrationPause(key: string): Promise<void> {
  await db.integrationHealth.updateMany({ where: { key }, data: { failures: 0, pauses: 0, pausedUntil: null } });
  forgetIntegrationState();
  await tellControlPlane(key, { failures: 0, pauses: 0, pausedUntil: null, recoveredAt: new Date() });
}

/**
 * Whoever manages settings here, told in Deskzo and by email (INTEGRATION_PAUSED) that one paused itself. Loaded only
 * when that happens, so the notifications' code costs an integration that works nothing. Never throws.
 */
async function tellAdmins(key: string, forMs: number, error: string): Promise<void> {
  try {
    const [{ integrationOf }, { notifyUser }, { can }] = await Promise.all([import("@/lib/integrations/catalogue"), import("@/lib/notify"), import("@/lib/authz/resolve")]);
    const name = integrationOf(key)?.name ?? key;
    const minutes = Math.round(forMs / 60_000);
    const people = await db.user.findMany({ where: { active: true, kind: "MEMBER" }, select: { id: true }, take: 2000 });
    for (const p of people) {
      if (!(await can(p.id, "settings.manage"))) continue;
      await notifyUser({
        userId: p.id,
        type: "INTEGRATION_PAUSED",
        title: `${name} is paused`,
        message: `It failed ${FAILURES_BEFORE_PAUSE} times in a row — last: “${error}” — so it rests for ${minutes} minutes, then tries again. Nothing else in Deskzo is affected. Try it now, or switch it off, in Settings › Integrations.`,
        link: "/settings/integrations",
      });
    }
  } catch (err) {
    if (!notMigratedYet(err)) console.error(`integration ${key}: couldn't tell the admins it paused`, err);
  }
}

type HealthNews = { failures: number; pauses: number; pausedUntil: Date | null; lastError?: string; lastErrorAt?: Date; recoveredAt?: Date };

/** The console's copy (prisma/control `TenantIntegrationHealth`); skipped for a workspace with no control plane. */
async function tellControlPlane(key: string, news: HealthNews): Promise<void> {
  try {
    const tenant = await currentTenant();
    if (tenant.source !== "control") return;
    await controlDb().tenantIntegrationHealth.upsert({
      where: { tenantId_integrationKey: { tenantId: tenant.id, integrationKey: key } },
      create: { tenantId: tenant.id, integrationKey: key, ...news },
      update: news,
    });
  } catch (err) {
    if (!notMigratedYet(err)) console.error(`integration ${key}: couldn't tell the console`, err);
  }
}
