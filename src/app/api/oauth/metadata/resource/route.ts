import { API_SCOPE_KEYS } from "@/lib/api/scopes";
import { json, notHere, oauthOrigin, preflight } from "@/lib/mcp/oauth-http";

/**
 * RFC 9728: what the MCP server is and who issues its tokens — this workspace. Served at
 * /.well-known/oauth-protected-resource (and …/api/mcp) by the proxy's rewrite (src/proxy.ts).
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const origin = await oauthOrigin();
  if (!origin) return notHere();
  return json(
    {
      resource: `${origin}/api/mcp`,
      authorization_servers: [origin],
      scopes_supported: API_SCOPE_KEYS,
      bearer_methods_supported: ["header"],
      resource_name: "Deskzo",
    },
    200,
    { "cache-control": "public, max-age=300" },
  );
}

export const OPTIONS = preflight;
