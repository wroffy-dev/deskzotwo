import { checkApiKey, failureOf, readBody, ApiError } from "@/lib/api/handler";
import { mcpAllowed } from "@/lib/platform/mcp-access";
import { currentTenantOrNull, tenantOrigin } from "@/lib/tenancy/resolve";
import { HANDLERS, listed, requestFor, toolByName, toolsFor } from "@/lib/mcp/tools";

/**
 * Deskzo's MCP server (owner, 4 Dec 2026): AI assistants — Claude, ChatGPT, Cursor, anything that speaks the Model
 * Context Protocol — work in a workspace's companies, contacts, leads, tasks, tickets, orders and invoices, at
 * `https://<workspace>/api/mcp`.
 *
 *   · Only where the console has switched it on for the workspace (src/lib/platform/mcp-access.ts): its default, or
 *     the workspace's own on or off. Off, every request is refused before a key is looked at.
 *   · With an OAuth access token (src/lib/mcp/oauth.ts — how claude.ai's connectors sign in; a 401 says where to
 *     start), or an API key from Settings › Developers & API, as `Authorization: Bearer dzk_….dzs_…`, checked exactly as
 *     the public API checks one (src/lib/api/handler.ts `checkApiKey`): live, its person allowed in from here, the
 *     rate. The tools are the API's operations (src/lib/mcp/tools.ts); each needs the scope its endpoint needs, and
 *     `tools/list` shows a key only those it has. Everything runs as the key's person, through the app's own checks,
 *     and is audited as "an AI assistant (MCP) with API key …".
 *
 * The Streamable HTTP transport, stateless: each POST is one JSON-RPC message, answered with one JSON body — no
 * session, no event stream (GET is 405, as the specification allows a server that offers none).
 */

export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
const SERVER_INFO = { name: "deskzo", title: "Deskzo", version: "1.0.0" };
const INSTRUCTIONS =
  "Deskzo is a CRM. These tools read and change one workspace's companies, contacts, leads, tasks, tickets, orders and invoices, as the person whose API key is used — they see and change only what that person may. Records are named by their reference (COM-000123, CON-…, LEAD-…, TCK-…, ORD-…) or id; tasks and invoices by id. Lists come a page at a time. Call who_am_i first to see whose key this is and what it may do.";

type JsonRpcId = string | number | null;
type Message = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...headers } });
const rpcResult = (id: JsonRpcId, result: unknown, headers?: Record<string, string>) => reply({ jsonrpc: "2.0", id, result }, 200, headers);
const rpcError = (id: JsonRpcId, code: number, message: string, status = 200, headers?: Record<string, string>) => reply({ jsonrpc: "2.0", id, error: { code, message } }, status, headers);

/** A refusal before any message is read — the key, the workspace — as JSON-RPC, keeping the HTTP status and headers. */
async function asRpcRefusal(response: Response): Promise<Response> {
  let message = "Refused.";
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    message = body.error?.message ?? message;
  } catch {
    // Not JSON: the generic word.
  }
  const headers: Record<string, string> = {};
  response.headers.forEach((v, k) => {
    if (k !== "content-type") headers[k] = v;
  });
  return rpcError(null, -32001, message, response.status, headers);
}

const toolError = (text: string) => ({ content: [{ type: "text", text }], isError: true });

export async function handleMcp(req: Request): Promise<Response> {
  try {
    // The workspace first: switched off for it, nothing else is looked at.
    const tenant = await currentTenantOrNull();
    if (!tenant || !(await mcpAllowed(tenant.id))) {
      return rpcError(null, -32001, "Deskzo's MCP server isn't switched on for this workspace. Ask Deskzo support to switch it on.", 403);
    }

    const checked = await checkApiKey(req, undefined, "mcp", { oauth: true });
    if (!checked.ok) {
      const refusal = await asRpcRefusal(checked.response);
      // No or a wrong token: where to learn how to get one (RFC 9728 §5.1) — what claude.ai's connector follows.
      if (refusal.status === 401) refusal.headers.set("www-authenticate", `Bearer resource_metadata="${await tenantOrigin(tenant)}/.well-known/oauth-protected-resource/api/mcp"`);
      return refusal;
    }
    const { actor, rateHeaders } = checked;

    let message: Message;
    try {
      message = (await readBody(req)) as Message;
    } catch (err) {
      if (err instanceof ApiError && err.code === "invalid_json") return rpcError(null, -32700, "Parse error: the body is not valid JSON.", 400, rateHeaders);
      const f = failureOf(err);
      return rpcError(null, -32600, f.message, f.status, rateHeaders);
    }
    const id: JsonRpcId = typeof message.id === "string" || typeof message.id === "number" ? message.id : null;
    if (message.jsonrpc !== "2.0" || typeof message.method !== "string") return rpcError(id, -32600, "Invalid request: send one JSON-RPC 2.0 message.", 400, rateHeaders);
    const params = (message.params && typeof message.params === "object" ? message.params : {}) as Record<string, unknown>;

    // A notification, or a client's answer to us: nothing to say back.
    if (message.id === undefined) return new Response(null, { status: 202, headers: rateHeaders });

    switch (message.method) {
      case "initialize": {
        const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
        const protocolVersion = (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : MCP_PROTOCOL_VERSIONS[0];
        return rpcResult(id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS }, rateHeaders);
      }
      case "ping":
        return rpcResult(id, {}, rateHeaders);
      case "tools/list":
        return rpcResult(id, { tools: toolsFor(actor.scopes).map(listed) }, rateHeaders);
      case "tools/call": {
        const tool = typeof params.name === "string" ? toolByName(params.name) : null;
        if (!tool) return rpcError(id, -32602, `No tool called ${JSON.stringify(params.name ?? "")}.`, 200, rateHeaders);
        const scope = tool.op.scope;
        if (scope && !actor.scopes.includes(scope)) {
          return rpcResult(id, toolError(`This API key isn't allowed ${scope}. Give it that in Settings › Developers & API, or use a key that has it.`), rateHeaders);
        }
        const args = (params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? params.arguments : {}) as Record<string, unknown>;
        const { url, params: pathParams, body, unknown } = requestFor(tool, args, new URL(req.url).origin);
        if (unknown.length) return rpcResult(id, toolError(`${tool.name} doesn't take ${unknown.join(", ")}.`), rateHeaders);
        try {
          const call = { req: new Request(url, { method: tool.op.method }), url, params: pathParams, actor, body: async () => body };
          const out = await checked.run(() => HANDLERS[tool.op.id](call));
          const payload = out.page ? { data: out.data, page: out.page } : { data: out.data };
          return rpcResult(id, { content: [{ type: "text", text: JSON.stringify(payload) }] }, rateHeaders);
        } catch (err) {
          const f = failureOf(err);
          const fields = f.fields ? ` ${Object.entries(f.fields).map(([k, v]) => `${k}: ${v}`).join("; ")}` : "";
          return rpcResult(id, toolError(`${f.message}${fields} (${f.code})`), rateHeaders);
        }
      }
      default:
        return rpcError(id, -32601, `Method not found: ${message.method}.`, 200, rateHeaders);
    }
  } catch (err) {
    const f = failureOf(err);
    return rpcError(null, -32603, f.message, 500);
  }
}
