import { controlDb } from "@/lib/platform/control-db";
import { MCP_ACCESS_KEY, mcpAllowedBy, parseMcpAccess } from "@/lib/platform/mcp-access";
import { getSetting } from "@/lib/platform/settings";

/**
 * What the console's pages show of the MCP server's switch (src/lib/platform/mcp-access.ts): Settings › MCP server
 * (the default, and the workspaces with their own word), and a workspace's Plan tab (its own).
 */

export type McpAccessView = {
  default: boolean;
  /** Workspaces with their own on or off, by name. */
  workspaces: { id: string; slug: string; name: string; on: boolean }[];
};

export async function mcpAccessView(): Promise<McpAccessView> {
  const access = parseMcpAccess(await getSetting(MCP_ACCESS_KEY));
  const ids = Object.keys(access.overrides);
  const tenants = ids.length ? await controlDb().tenant.findMany({ where: { id: { in: ids } }, select: { id: true, slug: true, name: true }, orderBy: { name: "asc" } }) : [];
  return {
    default: access.default,
    workspaces: tenants.map((t) => ({ ...t, on: access.overrides[t.id] })),
  };
}

export type WorkspaceMcpAccess = { default: boolean; own: boolean | null; on: boolean };

export async function workspaceMcpAccess(tenantId: string): Promise<WorkspaceMcpAccess> {
  const access = parseMcpAccess(await getSetting(MCP_ACCESS_KEY));
  return { default: access.default, own: access.overrides[tenantId] ?? null, on: mcpAllowedBy(access, tenantId) };
}
