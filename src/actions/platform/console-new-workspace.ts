"use server";

import type { StaffRole } from "@deskzo/control-client";
import type { ConsoleResult } from "@/actions/platform/console";
import { MANAGERS, consoleAudit, consoleRefusal, revalidateConsole } from "@/lib/platform/console-guard";
import { createWorkspaceFromConsole, type NewWorkspaceInput, type NewWorkspaceResult } from "@/lib/platform/new-workspace";
import { StaffRefused, requireStaff } from "@/lib/platform/staff-session";

/**
 * Workspaces › New workspace (src/lib/platform/new-workspace.ts): owners and admins set a workspace up for
 * a customer — its address, one plan and its owner — and are shown the owner's temporary password once.
 * The audit entry names the workspace, its plan and owner, never the password.
 */
export async function consoleCreateWorkspace(input: NewWorkspaceInput): Promise<ConsoleResult<NewWorkspaceResult>> {
  let staff;
  try {
    staff = await requireStaff(MANAGERS as readonly StaffRole[]);
  } catch (err) {
    if (err instanceof StaffRefused) return { ok: false, error: err.message };
    throw err;
  }
  try {
    const created = await createWorkspaceFromConsole(input ?? ({} as NewWorkspaceInput));
    await consoleAudit(staff, "tenant.create", { slug: created.slug, plan: input?.planKey ?? null, owner: created.ownerEmail, dbServer: input?.dbServer || "by country", from: "console" }, created.tenantId);
    revalidateConsole();
    return { ok: true, data: created };
  } catch (err) {
    const refusal = consoleRefusal(err);
    if (refusal !== null) return { ok: false, error: refusal };
    throw err;
  }
}
