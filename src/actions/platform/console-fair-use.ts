"use server";

import type { ConsoleResult } from "@/actions/platform/console";
import { MANAGERS, consoleAudit, consoleRefusal } from "@/lib/platform/console-guard";
import { controlDb } from "@/lib/platform/control-db";
import { FAIR_USE_KEY, PER_MINUTE_MAX, forgetFairUse, parseFairUse } from "@/lib/platform/fair-use";
import { ConsoleRefused } from "@/lib/platform/refused";
import { getSetting, setSetting } from "@/lib/platform/settings";
import { StaffRefused, requireStaff } from "@/lib/platform/staff-session";

/**
 * Servers › Workspace load (owner, 1 Dec 2026: "ek company ka load doosri par na pade"): how many requests a minute
 * each workspace may make (src/lib/platform/fair-use.ts) — the platform's limit, or one workspace's own. Owners and
 * admins; every change is in the audit log. Every web process reads it again at once.
 */

export type RequestLimitInput = {
  /** A workspace's id for its own limit; empty for the platform's. */
  workspace?: unknown;
  /** Requests a minute, 0 for no limit; null takes it back — to the platform's, or for the platform to the server's default. */
  perMinute?: unknown;
};

export type RequestLimits = { perMinute: number; own: number | null };

export async function consoleSetRequestLimit(input: RequestLimitInput): Promise<ConsoleResult<RequestLimits>> {
  let staff;
  try {
    staff = await requireStaff(MANAGERS);
  } catch (err) {
    if (err instanceof StaffRefused) return { ok: false, error: err.message };
    throw err;
  }
  try {
    const raw = input?.perMinute;
    const perMinute = raw === null || raw === undefined || raw === "" ? null : Number(raw);
    if (perMinute !== null && (!Number.isInteger(perMinute) || perMinute < 0 || perMinute > PER_MINUTE_MAX)) {
      throw new ConsoleRefused(`A limit is a whole number of requests a minute, up to ${PER_MINUTE_MAX.toLocaleString("en-IN")} — or 0 for no limit.`);
    }
    const workspaceId = typeof input?.workspace === "string" ? input.workspace.trim().slice(0, 64) : "";
    let tenant: { id: string; slug: string } | null = null;
    if (workspaceId) {
      tenant = await controlDb().tenant.findUnique({ where: { id: workspaceId }, select: { id: true, slug: true } });
      if (!tenant) throw new ConsoleRefused("That workspace isn't on this server.");
    }

    const savedRaw = await getSetting(FAIR_USE_KEY);
    const saved = parseFairUse(savedRaw);
    // The platform's own number only when one was chosen; without one, the server's default (TENANCY_REQUESTS_PER_MINUTE) applies.
    let platform: number | null = null;
    try {
      const v = savedRaw ? (JSON.parse(savedRaw) as { perMinute?: unknown }) : null;
      platform = typeof v?.perMinute === "number" ? saved.perMinute : null;
    } catch {
      platform = null;
    }
    const overrides = { ...saved.overrides };
    if (tenant) {
      if (perMinute === null) delete overrides[tenant.id];
      else overrides[tenant.id] = perMinute;
    } else {
      platform = perMinute;
    }
    await setSetting(FAIR_USE_KEY, JSON.stringify(platform === null ? { overrides } : { perMinute: platform, overrides }), staff.id);
    forgetFairUse();

    await consoleAudit(staff, tenant ? "limits.requests.workspace" : "limits.requests.platform", { perMinute, ...(tenant ? { slug: tenant.slug } : {}) }, tenant?.id ?? null);
    const now = parseFairUse(JSON.stringify(platform === null ? { overrides } : { perMinute: platform, overrides }));
    return { ok: true, data: { perMinute: now.perMinute, own: tenant ? (overrides[tenant.id] ?? null) : null } };
  } catch (err) {
    const refusal = consoleRefusal(err);
    if (refusal !== null) return { ok: false, error: refusal };
    throw err;
  }
}
