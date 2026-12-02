import { NextResponse, type NextRequest } from "next/server";
import { tlsAskAllowed } from "@/lib/platform/tls-ask-auth";
import { appServersForAgent, onlyWorkspaceId, workspaceHosts } from "@/lib/platform/workspace-hosts";

/**
 * Each open workspace and the addresses that reach it, for the server's agent to build the HTTPS proxy's routes to
 * each workspace's own container (src/lib/platform/workspace-hosts.ts):
 *
 *   GET /api/platform/workspace-hosts   → { workspaces: [{ id, slug, hosts, remote }], appServers, mainOnly }
 *
 * Asked from inside the server only, on the same terms as the proxy's certificate question (src/lib/platform/
 * tls-ask-auth.ts): a Host that is no public name and no public forwarded address, or TLS_ASK_SECRET. Anybody else
 * gets a 404, as does a workspace's own container. src/proxy.ts lets this one path through on any host.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (onlyWorkspaceId() || !tlsAskAllowed({ headers: request.headers, host: request.nextUrl.host, key: request.nextUrl.searchParams.get("key") })) {
    return new NextResponse(null, { status: 404, headers: { "cache-control": "no-store" } });
  }
  return NextResponse.json({ workspaces: await workspaceHosts(), ...(await appServersForAgent()) }, { headers: { "cache-control": "no-store" } });
}
