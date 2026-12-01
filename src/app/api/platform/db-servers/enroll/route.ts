import { NextResponse, type NextRequest } from "next/server";
import { DbServerRefused, enrollDbServer } from "@/lib/platform/db-servers";
import { onlyWorkspaceId } from "@/lib/platform/workspace-hosts";

/**
 * A server's agent enrolling the Postgres it set up for workspaces' databases (src/lib/platform/db-servers.ts):
 *
 *   POST /api/platform/db-servers/enroll  { token, host, port, user, password }
 *     → { status: "READY" | "UNREACHABLE", error }   or 403 { error } for a token that isn't one
 *
 * On the public site's address (src/proxy.ts lets this one path through there), over HTTPS. The one-time token from
 * the admin console is the whole of its authority: 256 random bits, kept here only as a SHA-256, for seven days, and
 * spent once the server is READY.
 */
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

export async function POST(request: NextRequest) {
  if (onlyWorkspaceId()) return new NextResponse(null, { status: 404, headers: NO_STORE });
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 4096) return NextResponse.json({ error: "Too long." }, { status: 413, headers: NO_STORE });
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Send JSON." }, { status: 400, headers: NO_STORE });
  }
  try {
    const result = await enrollDbServer(body ?? {});
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof DbServerRefused) return NextResponse.json({ error: err.message }, { status: 403, headers: NO_STORE });
    console.error("[db-servers] enroll failed", err);
    return NextResponse.json({ error: "The CRM couldn't enroll it: see its log." }, { status: 500, headers: NO_STORE });
  }
}
