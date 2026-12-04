"use server";

import type { ConsoleResult } from "@/actions/platform/console";
import { MANAGERS, consoleAudit, consoleRefusal, revalidateConsole } from "@/lib/platform/console-guard";
import { DbServerRefused } from "@/lib/platform/db-servers";
import { ConsoleRefused } from "@/lib/platform/refused";
import { StaffRefused, requireStaff, type Staff } from "@/lib/platform/staff-session";
import { confirmStaffCode } from "@/lib/platform/step-up";
import { redeployWorkspaceApp, setWorkspaceApp } from "@/lib/platform/app-servers";
import { dropOldCopyNow, requestCancel, requestMove } from "@/lib/platform/workspace-move";

/**
 * Workspace 360 › Operations › Move to another server (src/lib/platform/workspace-move.ts): asking for a move,
 * stopping one, and removing the old copy before its time is up — and, for code on another server, making its
 * container there again (Redeploy). Owners and admins; moving and removing ask for a
 * fresh authenticator code. Every change is in the audit log.
 */

async function run<T>(work: (staff: Staff) => Promise<T>): Promise<ConsoleResult<T>> {
  let staff: Staff;
  try {
    staff = await requireStaff(MANAGERS);
  } catch (err) {
    if (err instanceof StaffRefused) return { ok: false, error: err.message };
    throw err;
  }
  try {
    return { ok: true, data: await work(staff) };
  } catch (err) {
    if (err instanceof DbServerRefused) return { ok: false, error: err.message };
    const refusal = consoleRefusal(err);
    if (refusal !== null) return { ok: false, error: refusal };
    throw err;
  }
}

/** An id from the browser. */
function idOf(value: unknown, gone: string): string {
  const id = typeof value === "string" ? value.trim() : "";
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new ConsoleRefused(gone);
  return id;
}

const GONE = "That workspace no longer exists.";
const MOVE_GONE = "That move no longer exists.";

/** `target`: a database server's id, or "own" for the CRM's own server. */
export async function consoleMoveWorkspace(tenantId: string, target: string, code?: string, withApp?: boolean): Promise<ConsoleResult<{ id: string; toName: string }>> {
  return run(async (staff) => {
    const id = idOf(tenantId, GONE);
    const to = idOf(target, "Choose the server to move it to.");
    await confirmStaffCode(staff, code);
    const move = await requestMove(id, to === "own" ? null : to, staff.id, withApp === true);
    await consoleAudit(staff, "tenant.move.requested", { moveId: move.id, from: move.fromName, to: move.toName, ...(withApp === true ? { withApp: true } : {}) }, id);
    revalidateConsole();
    return { id: move.id, toName: move.toName };
  });
}

/** Its code beside its database (`on`), or back on the CRM's own server. */
export async function consoleSetWorkspaceApp(tenantId: string, on: boolean, code?: string): Promise<ConsoleResult<{ name: string }>> {
  return run(async (staff) => {
    const id = idOf(tenantId, GONE);
    await confirmStaffCode(staff, code);
    const done = await setWorkspaceApp(id, on === true);
    await consoleAudit(staff, on === true ? "tenant.app.away" : "tenant.app.back", { server: done.name }, id);
    revalidateConsole();
    return done;
  });
}

/**
 * Its container on the server its code runs on, made again (src/lib/platform/app-servers.ts, redeployWorkspaceApp).
 * Nobody is cut off and nothing is lost, so no authenticator code: only owners and admins, and audited.
 */
export async function consoleRedeployWorkspaceApp(tenantId: string): Promise<ConsoleResult<{ name: string }>> {
  return run(async (staff) => {
    const id = idOf(tenantId, GONE);
    const done = await redeployWorkspaceApp(id);
    await consoleAudit(staff, "tenant.app.redeploy", { server: done.name }, id);
    revalidateConsole();
    return done;
  });
}

/** Stopped and put back where it was, unless it has moved already. */
export async function consoleCancelWorkspaceMove(tenantId: string, moveId: string): Promise<ConsoleResult<null>> {
  return run(async (staff) => {
    const id = idOf(tenantId, GONE);
    const move = idOf(moveId, MOVE_GONE);
    await requestCancel(id, move, staff.id);
    await consoleAudit(staff, "tenant.move.cancel", { moveId: move }, id);
    revalidateConsole();
    return null;
  });
}

/** The old copy on the server it came from, dropped at the worker's next turn. */
export async function consoleRemoveOldWorkspaceCopy(tenantId: string, moveId: string, code?: string): Promise<ConsoleResult<null>> {
  return run(async (staff) => {
    const id = idOf(tenantId, GONE);
    const move = idOf(moveId, MOVE_GONE);
    await confirmStaffCode(staff, code);
    await dropOldCopyNow(id, move);
    await consoleAudit(staff, "tenant.move.remove-old-copy", { moveId: move }, id);
    revalidateConsole();
    return null;
  });
}
