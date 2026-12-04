import { authenticateClient, exchangeCode, OAuthError, refresh } from "@/lib/mcp/oauth";
import { json, notHere, oauthError, oauthOrigin, preflight, readForm } from "@/lib/mcp/oauth-http";

/** The token endpoint (RFC 6749 §3.2): a code, or a refresh token, for a new pair. */

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!(await oauthOrigin())) return notHere();
  try {
    const form = await readForm(req);
    const client = await authenticateClient(form, req.headers.get("authorization"));
    const grant = form.get("grant_type");
    if (grant === "authorization_code") return json(await exchangeCode(client, form));
    if (grant === "refresh_token") return json(await refresh(client, form));
    throw new OAuthError("unsupported_grant_type", "grant_type is authorization_code or refresh_token.");
  } catch (err) {
    return oauthError(err);
  }
}

export const OPTIONS = preflight;
