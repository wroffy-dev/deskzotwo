import { API_SCOPE_KEYS } from "@/lib/api/scopes";
import { json, notHere, oauthOrigin, preflight } from "@/lib/mcp/oauth-http";

/**
 * RFC 8414: this workspace as an authorization server, for the MCP server alone. Served at
 * /.well-known/oauth-authorization-server (and /.well-known/openid-configuration, which some apps ask first) by the
 * proxy's rewrite (src/proxy.ts).
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const origin = await oauthOrigin();
  if (!origin) return notHere();
  return json(
    {
      issuer: origin,
      authorization_endpoint: `${origin}/api/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      revocation_endpoint: `${origin}/api/oauth/revoke`,
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
      revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
      scopes_supported: API_SCOPE_KEYS,
      authorization_response_iss_parameter_supported: true,
      service_documentation: `${origin}/settings/developers`,
    },
    200,
    { "cache-control": "public, max-age=300" },
  );
}

export const OPTIONS = preflight;
