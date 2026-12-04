import { authenticateClient, revokeToken } from "@/lib/mcp/oauth";
import { notHere, oauthError, oauthOrigin, preflight, readForm } from "@/lib/mcp/oauth-http";

/** RFC 7009: an app ends a token — a refresh token ends its whole connection. */

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!(await oauthOrigin())) return notHere();
  try {
    const form = await readForm(req);
    const client = await authenticateClient(form, req.headers.get("authorization"));
    await revokeToken(client, form.get("token") ?? "");
    return new Response(null, { status: 200, headers: { "cache-control": "no-store", "access-control-allow-origin": "*" } });
  } catch (err) {
    return oauthError(err);
  }
}

export const OPTIONS = preflight;
