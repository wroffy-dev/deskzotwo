import { shared } from "@/lib/cluster/hub";
import { getSetting } from "@/lib/platform/settings";

/**
 * Which workspaces may use the MCP server (owner, 4 Dec 2026: "build mcp for deskzo workspace which console admin can
 * decide which workspace can use or not — default on/off, per workspace on/off toggle"). The server itself is
 * src/lib/mcp: AI assistants (Claude, ChatGPT, Cursor…) reach a workspace's companies, leads, tasks and tickets at
 * `https://<workspace>/api/mcp`, with an API key as the public API's.
 *
 * The console decides, in one setting (`mcp.access`): the platform's default, and any workspace's own on or off,
 * which wins over it. Nothing said is off: an AI assistant reaching customers' records is something staff switch on.
 *
 * Read once every 30 s per process, and again at once when the console changes it (`forgetMcpAccess`).
 */

export const MCP_ACCESS_KEY = "mcp.access" as const;

export type McpAccess = {
  /** Whether a workspace with nothing of its own may use it. */
  default: boolean;
  /** Workspaces with their own on or off, by tenant id. */
  overrides: Record<string, boolean>;
};

const TTL_MS = 30_000;

/** The saved setting, read leniently: anything unreadable is off, never an error in a request's way. */
export function parseMcpAccess(raw: string | null): McpAccess {
  let value: unknown = null;
  try {
    value = raw ? JSON.parse(raw) : null;
  } catch {
    value = null;
  }
  const v = (value && typeof value === "object" ? value : {}) as { default?: unknown; overrides?: unknown };
  const overrides: Record<string, boolean> = {};
  if (v.overrides && typeof v.overrides === "object" && !Array.isArray(v.overrides)) {
    for (const [id, on] of Object.entries(v.overrides as Record<string, unknown>)) {
      if (typeof on === "boolean" && /^[A-Za-z0-9_-]{1,64}$/.test(id)) overrides[id] = on;
    }
  }
  return { default: v.default === true, overrides };
}

/** Whether this workspace may use it: its own word, else the default. */
export function mcpAllowedBy(access: McpAccess, tenantId: string): boolean {
  return access.overrides[tenantId] ?? access.default;
}

type Cache = { value: McpAccess | null; at: number; loading: Promise<McpAccess> | null };

function cache(): Cache {
  const g = globalThis as { [key: symbol]: Cache | undefined };
  return (g[Symbol.for("deskzo.mcp-access")] ??= { value: null, at: 0, loading: null });
}

/** Forgets the saved setting, in every process — after the console changes it. */
export const forgetMcpAccess = shared("mcp-access", () => {
  const c = cache();
  c.value = null;
  c.at = 0;
  c.loading = null;
});

export async function mcpAccess(): Promise<McpAccess> {
  const c = cache();
  if (c.value && Date.now() - c.at < TTL_MS) return c.value;
  c.loading ??= getSetting(MCP_ACCESS_KEY)
    .then(parseMcpAccess)
    .then((value) => {
      c.value = value;
      c.at = Date.now();
      return value;
    })
    .finally(() => {
      c.loading = null;
    });
  return c.loading;
}

/** Whether this workspace may use the MCP server now. */
export async function mcpAllowed(tenantId: string): Promise<boolean> {
  return mcpAllowedBy(await mcpAccess(), tenantId);
}
