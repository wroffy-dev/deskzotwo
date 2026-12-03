import { platformDomains } from "@/lib/tenancy/domain-state";
import { activeTenants, movingTenants } from "@/lib/tenancy/registry";

/**
 * A container of its own for every workspace (owner, 1 Dec 2026: "code bhi alg chahiye … docker ho code ho" — every
 * workspace). The server's agent (the admin console's src/agent/agent.py) runs one copy of this app per open workspace,
 * from the same image, and has the HTTPS proxy send each workspace's addresses to its copy; everything else — the
 * public site, signing up, the console's internal API, webhooks, and any workspace whose copy isn't up — stays on the
 * main app, which still serves every workspace.
 *
 *   · `DESKZO_ONLY_WORKSPACE=<workspace id>` makes a copy serve that workspace and nothing else (src/proxy.ts): any
 *     other address gets a 404, so a mistake in the proxy's routes can't show one workspace another's pages.
 *   · `workspaceHosts()` is what the agent builds those routes from, asked inside the server
 *     (/api/platform/workspace-hosts): each open workspace and every address that reaches it.
 */

/** The workspace this copy of the app serves alone; null for the main app, which serves them all. */
export function onlyWorkspaceId(): string | null {
  const id = process.env.DESKZO_ONLY_WORKSPACE?.trim();
  return id ? id : null;
}

export type WorkspaceHostsRow = {
  id: string;
  slug: string;
  hosts: string[];
  /** Its code is on another server (src/lib/platform/app-servers.ts): where, and whether it is up there, on which image. */
  remote: { host: string; port: number; image: string | null; ready: boolean } | null;
};

const HOST = /^[a-z0-9.-]{1,253}$/;

/**
 * Every address that reaches a workspace (no port; a proxy matches names): its subdomain on each of the platform's
 * domains, then its own domains and any older address kept alive. For the CRM server's proxy, and for the proxy of a
 * server that runs the workspace's code (src/lib/platform/app-servers.ts, `appWork`).
 */
export function hostsOf(t: { slug: string; hosts: readonly string[] }, domains: readonly string[] = platformDomains()): string[] {
  const hosts = new Set<string>();
  for (const d of domains) hosts.add(`${t.slug}.${d}`);
  for (const h of t.hosts) hosts.add(h);
  const clean = [...hosts].map((h) => h.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "")).filter((h) => HOST.test(h) && h.includes("."));
  return [...new Set(clean)];
}

/** Every open workspace, oldest first, with each address that reaches it (no port; the proxy matches names). */
export async function workspaceHosts(): Promise<WorkspaceHostsRow[]> {
  const domains = platformDomains();
  const rows: WorkspaceHostsRow[] = [];
  const { appRoutes } = await import("@/lib/platform/app-servers");
  const { byTenant } = await appRoutes();
  const seen = new Set<string>();
  // One being moved to another server stays listed: its container is kept, showing the notice, until it is back.
  for (const t of [...(await activeTenants()), ...(await movingTenants())]) {
    if ((t.status !== "ACTIVE" && !t.moving) || seen.has(t.id)) continue;
    seen.add(t.id);
    rows.push({ id: t.id, slug: t.slug, hosts: hostsOf(t, domains), remote: byTenant.get(t.id) ?? null });
  }
  return rows;
}

/** The servers that run workspaces' code, for the agent: who may download the image and reach the relay; and what always stays here. */
export async function appServersForAgent(): Promise<{ appServers: { host: string; token: string }[]; mainOnly: readonly string[] }> {
  const { MAIN_ONLY_PATHS, appRoutes } = await import("@/lib/platform/app-servers");
  return { appServers: (await appRoutes()).servers, mainOnly: MAIN_ONLY_PATHS };
}
