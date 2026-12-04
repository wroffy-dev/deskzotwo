"use server";

import type { StaffRole } from "@deskzo/control-client";
import type { ConsoleResult } from "@/actions/platform/console";
import { ENTER, MANAGERS, SELLERS, cleanText, consoleRefusal, revalidateConsole } from "@/lib/platform/console-guard";
import { retryWorkspaceIntegration, setIntegrationOverride, setIntegrationPlans, setPlatformIntegration } from "@/lib/platform/integrations-console";
import { ConsoleRefused } from "@/lib/platform/refused";
import { StaffRefused, requireStaff, type Staff } from "@/lib/platform/staff-session";

/**
 * Console › Integrations, and an integration's override on Workspace 360 › Plan (src/lib/platform/integrations-console.ts):
 *
 *   consoleSetPlatformIntegration     managers  off for every workspace, with a reason — or on again
 *   consoleSetIntegrationPlans        sellers   which plans keep one integration
 *   consoleSetIntegrationOverride     managers  given to one workspace, or taken away, whatever its plans say
 *   consoleRetryWorkspaceIntegration  enter     end one workspace's pause on an integration that kept failing
 *
 * Each is in the platform's audit log, under the staff member.
 */

async function asStaff<T>(roles: readonly StaffRole[], work: (staff: Staff) => Promise<T>): Promise<ConsoleResult<T>> {
  let staff: Staff;
  try {
    staff = await requireStaff(roles);
  } catch (err) {
    if (err instanceof StaffRefused) return { ok: false, error: err.message };
    throw err;
  }
  try {
    const data = await work(staff);
    revalidateConsole();
    return { ok: true, data };
  } catch (err) {
    const refusal = consoleRefusal(err);
    if (refusal !== null) return { ok: false, error: refusal };
    throw err;
  }
}

const keyOf = (input: unknown) => cleanText(input, 64).toLowerCase();

export async function consoleSetPlatformIntegration(key: string, available: boolean, reason: string) {
  return asStaff(MANAGERS, async (staff) => {
    if (typeof available !== "boolean") throw new ConsoleRefused("Switch it off for everyone, or on again.");
    await setPlatformIntegration(keyOf(key), available, cleanText(reason, 300), staff.id);
    return null;
  });
}

export async function consoleSetIntegrationPlans(key: string, planKeys: string[]) {
  return asStaff(SELLERS, async (staff) => {
    if (!Array.isArray(planKeys) || planKeys.length > 200) throw new ConsoleRefused("Choose the plans that keep it.");
    return setIntegrationPlans(
      keyOf(key),
      planKeys.map((k) => cleanText(k, 64)),
      staff.id,
    );
  });
}

export async function consoleSetIntegrationOverride(tenantId: string, key: string, granted: boolean | null, reason: string) {
  return asStaff(MANAGERS, async (staff) => {
    if (granted !== null && typeof granted !== "boolean") throw new ConsoleRefused("Give it, take it away, or go back to what the plans say.");
    await setIntegrationOverride(cleanText(tenantId, 64), keyOf(key), granted, cleanText(reason, 300), staff.id);
    return null;
  });
}

export async function consoleRetryWorkspaceIntegration(tenantId: string, key: string) {
  return asStaff(ENTER, async (staff) => {
    await retryWorkspaceIntegration(cleanText(tenantId, 64), keyOf(key), staff.id);
    return null;
  });
}
