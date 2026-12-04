"use server";

import type { StaffRole } from "@deskzo/control-client";
import type { ConsoleResult } from "@/actions/platform/console";
import { MANAGERS, OWNERS, consoleAudit, consoleRefusal, revalidateConsole } from "@/lib/platform/console-guard";
import { controlDb } from "@/lib/platform/control-db";
import { MCP_ACCESS_KEY, forgetMcpAccess, mcpAllowedBy, parseMcpAccess } from "@/lib/platform/mcp-access";
import { ConsoleRefused } from "@/lib/platform/refused";
import { getSetting, setSetting } from "@/lib/platform/settings";
import { StaffRefused, requireStaff, type Staff } from "@/lib/platform/staff-session";

/**
 * Which workspaces may use Deskzo's MCP server, for AI assistants (owner, 4 Dec 2026; src/lib/platform/mcp-access.ts):
 *
 *   · Settings › MCP server — the default, for every workspace without its own word. Owners.
 *   · A workspace's page › Plan › MCP server — on, off, or back to the default. Owners and admins.
 *
 * Each change is in the audit log, and every web process reads it again at once.
 */

export type McpAccessState = { default: boolean; own: boolean | null; on: boolean };

async function asStaff<T>(roles: readonly StaffRole[], work: (staff: Staff) => Promise<T>): Promise<ConsoleResult<T>> {
  let staff: Staff;
  try {
    staff = await requireStaff(roles);
  } catch (err) {
    if (err instanceof StaffRefused) return { ok: false, error: err.message };
    throw err;
  }
  try {
    return { ok: true, data: await work(staff) };
  } catch (err) {
    const refusal = consoleRefusal(err);
    if (refusal !== null) return { ok: false, error: refusal };
    throw err;
  }
}

/** The default for every workspace without its own word: on or off. */
export async function consoleSetMcpDefault(on: unknown): Promise<ConsoleResult<null>> {
  return asStaff(OWNERS, async (staff) => {
    if (on !== true && on !== false) throw new ConsoleRefused("Choose on or off.");
    const access = parseMcpAccess(await getSetting(MCP_ACCESS_KEY));
    await setSetting(MCP_ACCESS_KEY, JSON.stringify({ ...access, default: on }), staff.id);
    forgetMcpAccess();
    await consoleAudit(staff, "mcp.default", { on });
    revalidateConsole();
    return null;
  });
}

/** One workspace's own: true or false, or null to follow the default again. */
export async function consoleSetWorkspaceMcp(input: { workspace?: unknown; on?: unknown }): Promise<ConsoleResult<McpAccessState>> {
  return asStaff(MANAGERS, async (staff) => {
    const id = typeof input?.workspace === "string" ? input.workspace.trim().slice(0, 64) : "";
    const on = input?.on;
    if (on !== true && on !== false && on !== null) throw new ConsoleRefused("Choose on, off, or the default.");
    const tenant = id ? await controlDb().tenant.findUnique({ where: { id }, select: { id: true, slug: true } }) : null;
    if (!tenant) throw new ConsoleRefused("That workspace isn't on this server.");
    const access = parseMcpAccess(await getSetting(MCP_ACCESS_KEY));
    const overrides = { ...access.overrides };
    if (on === null) delete overrides[tenant.id];
    else overrides[tenant.id] = on;
    const next = { ...access, overrides };
    await setSetting(MCP_ACCESS_KEY, JSON.stringify(next), staff.id);
    forgetMcpAccess();
    await consoleAudit(staff, "mcp.workspace", { slug: tenant.slug, on }, tenant.id);
    revalidateConsole();
    return { default: next.default, own: on, on: mcpAllowedBy(next, tenant.id) };
  });
}
