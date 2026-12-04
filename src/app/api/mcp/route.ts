import { handleMcp } from "@/lib/mcp/server";

/**
 * Deskzo's MCP server, for AI assistants (src/lib/mcp/server.ts). Outside the proxy's matcher like every /api route:
 * the API key is the whole of the authentication. No CORS headers, on purpose — a key belongs in an assistant's own
 * settings, never in a web page.
 */

export const dynamic = "force-dynamic";

export const POST = (req: Request) => handleMcp(req);

const noStream = () =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Send JSON-RPC messages with POST; this server keeps no event stream." } }), {
    status: 405,
    headers: { allow: "POST", "content-type": "application/json; charset=utf-8" },
  });

export const GET = noStream;
export const DELETE = noStream;
