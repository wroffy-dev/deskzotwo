import { clientIpFrom } from "@/lib/client-ip";
import { registerClient } from "@/lib/mcp/oauth";
import { json, notHere, oauthError, oauthOrigin, preflight, readJsonObject } from "@/lib/mcp/oauth-http";

/** RFC 7591 dynamic registration: an assistant (claude.ai's connector, say) introduces itself. */

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!(await oauthOrigin())) return notHere();
  try {
    return json(await registerClient(await readJsonObject(req), clientIpFrom(req.headers)), 201);
  } catch (err) {
    return oauthError(err);
  }
}

export const OPTIONS = preflight;
