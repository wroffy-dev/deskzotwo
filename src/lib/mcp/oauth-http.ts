import { currentTenantOrNull, tenantOrigin } from "@/lib/tenancy/resolve";
import { mcpAllowed } from "@/lib/platform/mcp-access";
import { readTextWithin } from "@/lib/http/body";
import { OAuthError } from "@/lib/mcp/oauth";

/**
 * What the /api/oauth routes share (src/lib/mcp/oauth.ts has the flow). They answer browsers' preflights and any
 * origin: a connector's own pages may read the metadata and call the token endpoint from a browser, and nothing here
 * rides on a cookie — the code, the PKCE verifier and the tokens are the whole of it.
 */

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
  "access-control-max-age": "86400",
};

export function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", pragma: "no-cache", ...CORS, ...extra },
  });
}

export const preflight = () => new Response(null, { status: 204, headers: CORS });

export function oauthError(err: unknown): Response {
  if (err instanceof OAuthError) return json({ error: err.code, error_description: err.message }, err.status, err.status === 401 ? { "www-authenticate": 'Basic realm="deskzo"' } : {});
  console.error("[oauth]", err);
  return json({ error: "server_error", error_description: "Something went wrong. Try again." }, 500);
}

/** The workspace's origin, where MCP is switched on for it; otherwise null and the routes answer 404. */
export async function oauthOrigin(): Promise<string | null> {
  const tenant = await currentTenantOrNull();
  if (!tenant || !(await mcpAllowed(tenant.id))) return null;
  return tenantOrigin(tenant);
}

export const notHere = () => json({ error: "not_found", error_description: "Deskzo's MCP server isn't switched on for this workspace." }, 404);

const BODY_LIMIT = 64 * 1024;

/** A form-encoded body (what OAuth uses), or JSON for apps that send that; as a URLSearchParams either way. */
export async function readForm(req: Request): Promise<URLSearchParams> {
  const text = await readTextWithin(req, BODY_LIMIT);
  if (text === null) throw new OAuthError("invalid_request", "The request body is too large.", 413);
  const type = req.headers.get("content-type") ?? "";
  if (/application\/json/i.test(type)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text || "{}");
    } catch {
      throw new OAuthError("invalid_request", "The body is not valid JSON.");
    }
    const form = new URLSearchParams();
    if (parsed && typeof parsed === "object") for (const [k, v] of Object.entries(parsed)) if (typeof v === "string") form.set(k, v);
    return form;
  }
  return new URLSearchParams(text);
}

export async function readJsonObject(req: Request): Promise<Record<string, unknown>> {
  const text = await readTextWithin(req, BODY_LIMIT);
  if (text === null) throw new OAuthError("invalid_request", "The request body is too large.", 413);
  try {
    const parsed: unknown = JSON.parse(text || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // Falls through to the refusal.
  }
  throw new OAuthError("invalid_client_metadata", "Send the registration as a JSON object.");
}
