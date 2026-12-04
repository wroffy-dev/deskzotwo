import type { ApiAnswer, ApiCall } from "@/lib/api/handler";
import { API_OPERATIONS, bodySchema, type ApiOperation } from "@/lib/api/openapi";
import { API_DEFAULT_PAGE_SIZE, API_MAX_PAGE_SIZE } from "@/lib/api/scopes";
import { createCompanyApi, createContactApi, getCompanyApi, getContactApi, listCompaniesApi, listContactsApi, patchCompanyApi, patchContactApi } from "@/lib/api/v1/companies";
import { createLeadApi, getLeadApi, listLeadsApi, moveLeadApi, noteLeadApi, patchLeadApi } from "@/lib/api/v1/leads";
import { getInvoiceApi, getOrderApi, listInvoicesApi, listOrdersApi } from "@/lib/api/v1/sales";
import { commentTicketApi, createTaskApi, createTicketApi, getTaskApi, getTicketApi, listTasksApi, listTicketsApi, patchTaskApi, patchTicketApi } from "@/lib/api/v1/work";

/**
 * The MCP server's tools (owner, 4 Dec 2026; src/lib/mcp/server.ts): one for every public API operation
 * (src/lib/api/openapi.ts `API_OPERATIONS`), run through the very function its /api/v1 endpoint runs. So a tool
 * needs the scope its endpoint needs, takes what the endpoint takes — the record's ref, the list's filters, the
 * body's fields, side by side as arguments — and answers what it answers; and what the public API gains, the MCP
 * server gains, with nothing to keep in step by hand.
 */

type Handler = (call: ApiCall) => Promise<ApiAnswer>;

const me: Handler = async ({ actor }) => ({
  data: { key: { id: actor.keyId, name: actor.keyName, scopes: actor.scopes }, person: { id: actor.userId, name: actor.name, email: actor.email, role: actor.role } },
});

/** Each operation's function — the one its route hands to `apiRoute`. */
export const HANDLERS: Record<string, Handler> = {
  me,
  listCompanies: listCompaniesApi,
  getCompany: getCompanyApi,
  createCompany: createCompanyApi,
  updateCompany: patchCompanyApi,
  listContacts: listContactsApi,
  getContact: getContactApi,
  createContact: createContactApi,
  updateContact: patchContactApi,
  listLeads: listLeadsApi,
  getLead: getLeadApi,
  createLead: createLeadApi,
  updateLead: patchLeadApi,
  moveLead: moveLeadApi,
  noteLead: noteLeadApi,
  listTasks: listTasksApi,
  getTask: getTaskApi,
  createTask: createTaskApi,
  updateTask: patchTaskApi,
  listTickets: listTicketsApi,
  getTicket: getTicketApi,
  createTicket: createTicketApi,
  updateTicket: patchTicketApi,
  commentTicket: commentTicketApi,
  listOrders: listOrdersApi,
  getOrder: getOrderApi,
  listInvoices: listInvoicesApi,
  getInvoice: getInvoiceApi,
};

type JsonSchema = Record<string, unknown>;

export type McpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  annotations: { title: string; readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  op: ApiOperation;
  /** Which arguments go where. */
  pathParams: string[];
  queryParams: string[];
  bodyParams: string[];
};

/** `listCompanies` → `list_companies`; `me` → `who_am_i`. */
export const toolName = (id: string) => (id === "me" ? "who_am_i" : id.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`));

const REF = "Its reference (like COM-000123, LEAD-000045, TCK-000012) or its id.";

function toolOf(op: ApiOperation): McpTool {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  const pathParams = [...op.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  for (const p of pathParams) {
    properties[p] = { type: "string", description: p === "ref" ? REF : "Its id." };
    required.push(p);
  }
  const queryParams = (op.query ?? []).map((q) => q.name);
  for (const q of op.query ?? []) {
    if (q.name === "page") properties.page = { type: "integer", minimum: 1, description: q.description };
    else if (q.name === "page_size") properties.page_size = { type: "integer", minimum: 1, maximum: API_MAX_PAGE_SIZE, default: API_DEFAULT_PAGE_SIZE, description: q.description };
    else properties[q.name] = q.values ? { type: "string", enum: [...q.values], description: q.description } : { type: "string", description: q.description };
  }
  let bodyParams: string[] = [];
  if (op.body) {
    const json = bodySchema(op.body) as { properties?: Record<string, JsonSchema>; required?: string[] };
    bodyParams = Object.keys(json.properties ?? {});
    for (const [k, v] of Object.entries(json.properties ?? {})) properties[k] = v;
    for (const r of json.required ?? []) if (!required.includes(r)) required.push(r);
  }
  const reads = op.method === "GET";
  const description = [op.summary + ".", op.description, op.list ? "Comes a page at a time: the answer's `page` says the total and whether there is more." : null, `Needs the API key's scope ${op.scope ?? "(any key)"}.`]
    .filter(Boolean)
    .join(" ");
  return {
    name: toolName(op.id),
    title: op.summary,
    description,
    inputSchema: { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false },
    annotations: { title: op.summary, readOnlyHint: reads, destructiveHint: false, idempotentHint: reads || op.method === "PATCH", openWorldHint: false },
    op,
    pathParams,
    queryParams,
    bodyParams,
  };
}

export const MCP_TOOLS: readonly McpTool[] = API_OPERATIONS.filter((op) => HANDLERS[op.id]).map(toolOf);

export const toolByName = (name: string) => MCP_TOOLS.find((t) => t.name === name) ?? null;

/** The tools a key with these scopes may use. */
export const toolsFor = (scopes: readonly string[]) => MCP_TOOLS.filter((t) => t.op.scope === null || scopes.includes(t.op.scope));

/** A tool as `tools/list` gives it. */
export const listed = (t: McpTool) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations });

/**
 * A tool's arguments as its endpoint would have them: the address (the record's ref in it, the filters after it) and
 * the body. An argument the tool doesn't take is refused by name, as the endpoints' strict schemas refuse a field.
 */
export function requestFor(tool: McpTool, args: Record<string, unknown>, origin: string): { url: URL; params: Record<string, string>; body: Record<string, unknown>; unknown: string[] } {
  const params: Record<string, string> = {};
  let path = tool.op.path;
  for (const p of tool.pathParams) {
    const value = args[p] === undefined || args[p] === null ? "" : String(args[p]);
    params[p] = value;
    path = path.replace(`{${p}}`, encodeURIComponent(value));
  }
  const url = new URL(`/api/v1${path}`, origin);
  for (const q of tool.queryParams) {
    const v = args[q];
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(q, String(v));
  }
  const body: Record<string, unknown> = {};
  for (const b of tool.bodyParams) if (args[b] !== undefined) body[b] = args[b];
  const known = new Set([...tool.pathParams, ...tool.queryParams, ...tool.bodyParams]);
  return { url, params, body, unknown: Object.keys(args).filter((k) => !known.has(k)) };
}
