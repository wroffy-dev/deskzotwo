import { NextResponse, type NextRequest } from "next/server";
import { clientIpFrom } from "@/lib/client-ip";
import { AppWorkRefused, appWork } from "@/lib/platform/app-servers";
import { onlyWorkspaceId } from "@/lib/platform/workspace-hosts";

/**
 * A server's agent asking which workspaces' containers to run there (src/lib/platform/app-servers.ts):
 *
 *   POST /api/platform/app-servers/work  { status }   → { enabled, workspaces, env, databaseNames }
 *
 * On the public site's address (src/proxy.ts lets this one path through there), over HTTPS. Signed with the password
 * of that server's own Postgres login, which its root and this CRM alone hold; anything else is a plain 403. The
 * answer holds the platform's settings, for a server staff switched on: never cached.
 */
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };
const MAX = 256 * 1024;

export async function POST(request: NextRequest) {
  if (onlyWorkspaceId()) return new NextResponse(null, { status: 404, headers: NO_STORE });
  const body = await request.text();
  if (body.length > MAX) return NextResponse.json({ error: "Too long." }, { status: 413, headers: NO_STORE });
  try {
    // Where it asked from: its public address, where its own HTTPS proxy is looked for (src/lib/platform/app-gate.ts).
    const caller = clientIpFrom(request.headers);
    const work = await appWork({ host: request.headers.get("x-deskzo-host"), at: request.headers.get("x-deskzo-at"), sign: request.headers.get("x-deskzo-sign"), body, caller });
    return NextResponse.json(work, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof AppWorkRefused) return NextResponse.json({ error: err.message }, { status: 403, headers: NO_STORE });
    console.error("[app-servers] work failed", err);
    return NextResponse.json({ error: "The CRM couldn't answer: see its log." }, { status: 500, headers: NO_STORE });
  }
}
