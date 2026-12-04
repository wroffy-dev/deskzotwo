/**
 * check:mcp — Deskzo's MCP server (src/lib/mcp, /api/mcp) through its real route, against this workspace's database:
 * the console's switch (default and per workspace), the key as the public API checks it, tools/list by the key's
 * scopes, tools called through the API's own functions and audited as an AI assistant's, and refusals in words.
 *
 * Everything is named ZZMCP and removed at the end; the switch is put back as it was.
 *
 *   npm run check:mcp
 */
import "dotenv/config";
import { readFileSync, readdirSync, statSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import { directClient } from "../src/lib/tenancy/direct-client";
import { renderHtml } from "./lib/render-html";

process.env.DESKZO_TENANCY_FALLBACK = "legacy";
process.env.TRUST_PROXY = "1";

const TAG = "ZZMCP";
const MAIL = "@zzmcp.invalid";
let requestHeaders = new Headers({ host: "deskzo.localhost:3000", "user-agent": "check:mcp", "x-forwarded-for": "198.51.100.7" });
/** The person signed in to a browser, for the settings screens. */
let browserUser: { id: string; name: string; email: string; role: string } | null = null;

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "next/headers") return { headers: async () => requestHeaders, cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set() {}, delete() {} }) };
  if (request === "next/navigation") {
    return {
      notFound: () => {
        throw new Error("notFound");
      },
      redirect: (to: string) => {
        throw new Error(`redirect ${to}`);
      },
      useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, prefetch() {} }),
      usePathname: () => "/",
      useSearchParams: () => new URLSearchParams(),
    };
  }
  // Sign-in as src/lib/auth.ts answers it: a checked API call's person first, else the browser's.
  if (request === "@/lib/auth") {
    return {
      auth: async () => {
        /* eslint-disable-next-line @typescript-eslint/no-require-imports */
        const { apiActor } = require("../src/lib/api/actor") as typeof import("../src/lib/api/actor");
        const api = apiActor();
        if (api) return { user: { id: api.userId, name: api.name, email: api.email, role: api.role }, expires: "" };
        return browserUser ? { user: browserUser, expires: "" } : null;
      },
      signIn: async () => {},
      signOut: async () => {},
      handlers: {},
    };
  }
  if (request === "@/lib/email") return { sendEmailNotification: async () => {} };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" ? ` — ${String(detail)}` : ""}`);
  if (!pass) failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MAIL } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const companies = await db.company.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } });
  const companyIds = companies.map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ userId: { in: ids } }, { entityId: { in: companyIds } }] } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.company.deleteMany({ where: { id: { in: companyIds } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

type Rpc = { status: number; body: { jsonrpc?: string; id?: unknown; result?: Record<string, unknown>; error?: { code: number; message: string } } | null; headers: Headers };

let nextId = 1;
async function mcp(method: string, params: unknown, opts: { token?: string | null; notify?: boolean; http?: string; raw?: string } = {}): Promise<Rpc> {
  /* eslint-disable-next-line @typescript-eslint/no-require-imports */
  const mod = require("../src/app/api/mcp/route") as Record<string, (req: Request) => Promise<Response>>;
  const httpMethod = opts.http ?? "POST";
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  for (const [k, v] of requestHeaders) headers[k] ??= v;
  const message = opts.notify ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id: nextId++, method, params };
  const req = new Request("http://deskzo.localhost:3000/api/mcp", { method: httpMethod, headers, body: httpMethod === "POST" ? (opts.raw ?? JSON.stringify(message)) : undefined });
  const res = await mod[httpMethod]!(req);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

const textOf = (r: Rpc) => ((r.body?.result?.content as { text: string }[] | undefined)?.[0]?.text ?? "");
const dataOf = (r: Rpc) => (JSON.parse(textOf(r) || "{}") as { data?: Record<string, unknown> & { ref?: string } }).data;

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const keys = require("../src/lib/api/keys") as typeof import("../src/lib/api/keys");
  const access = require("../src/lib/platform/mcp-access") as typeof import("../src/lib/platform/mcp-access");
  const settings = require("../src/lib/platform/settings") as typeof import("../src/lib/platform/settings");
  const tools = require("../src/lib/mcp/tools") as typeof import("../src/lib/mcp/tools");
  const openapi = require("../src/lib/api/openapi") as typeof import("../src/lib/api/openapi");
  const { currentTenantOrNull } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");

  const saved = await settings.getSetting(access.MCP_ACCESS_KEY);
  const setAccess = async (value: { default: boolean; overrides: Record<string, boolean> }) => {
    await settings.setSetting(access.MCP_ACCESS_KEY, JSON.stringify(value), "check");
    access.forgetMcpAccess();
  };

  await cleanup();
  try {
    section("The switch, read");
    ok("nothing saved: off", access.parseMcpAccess(null).default === false);
    ok("unreadable: off", access.parseMcpAccess("{nope").default === false && access.parseMcpAccess('{"default":"yes"}').default === false);
    const parsed = access.parseMcpAccess(JSON.stringify({ default: true, overrides: { a1: false, b2: true, "bad id!": true, c3: "on" } }));
    ok("a workspace's own word wins; anything not true or false is dropped", access.mcpAllowedBy(parsed, "a1") === false && access.mcpAllowedBy(parsed, "b2") === true && access.mcpAllowedBy(parsed, "zz") === true && Object.keys(parsed.overrides).join() === "a1,b2");
    ok("off by default, on for one", access.mcpAllowedBy({ default: false, overrides: { x: true } }, "x") && !access.mcpAllowedBy({ default: false, overrides: { x: true } }, "y"));

    section("Tools: one per API operation");
    ok("every documented operation is a tool", tools.MCP_TOOLS.length === openapi.API_OPERATIONS.length, `${tools.MCP_TOOLS.length} of ${openapi.API_OPERATIONS.length}`);
    ok("named in snake case", tools.MCP_TOOLS.every((t) => /^[a-z_]+$/.test(t.name)) && !!tools.toolByName("list_companies") && !!tools.toolByName("who_am_i") && !!tools.toolByName("move_lead"));
    const createLead = tools.toolByName("create_lead")!;
    ok("a create's arguments are its body's fields, the required ones required", (createLead.inputSchema.required as string[]).includes("company") && (createLead.inputSchema.required as string[]).includes("title"));
    const getCompany = tools.toolByName("get_company")!;
    ok("a record's ref is a required argument", (getCompany.inputSchema.required as string[]).join() === "ref");
    ok("reads say they only read", tools.toolByName("list_leads")!.annotations.readOnlyHint && !createLead.annotations.readOnlyHint);

    const tenant = await currentTenantOrNull();
    if (!tenant) throw new Error("no workspace for deskzo.localhost — run the dev setup first");
    const boss = await db.user.create({ data: { name: `${TAG} Boss`, email: `boss${MAIL}`, role: "ADMIN", passwordHash: "x".repeat(60) } });
    const full = await keys.createApiKey(boss.id, { name: `${TAG} assistant`, scopes: ["companies:read", "companies:write", "leads:read"] });
    const narrow = await keys.createApiKey(boss.id, { name: `${TAG} reader`, scopes: ["tickets:read"] });

    section("Switched off");
    await setAccess({ default: false, overrides: {} });
    const off = await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } }, { token: full.token });
    ok("off by default: refused, 403, before the key is looked at", off.status === 403 && /switched on/.test(off.body?.error?.message ?? ""), off.status);
    await setAccess({ default: true, overrides: { [tenant.id]: false } });
    const offOwn = await mcp("tools/list", {}, { token: full.token });
    ok("on by default but off for this workspace: refused", offOwn.status === 403, offOwn.status);

    section("Switched on for this workspace");
    await setAccess({ default: false, overrides: { [tenant.id]: true } });
    const noKey = await mcp("initialize", {}, {});
    ok("no key: 401, as the API answers", noKey.status === 401 && /missing, wrong/.test(noKey.body?.error?.message ?? "") && !!noKey.headers.get("www-authenticate"), noKey.status);
    const init = await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } }, { token: full.token });
    ok("initialize: the version asked, tools offered, the server named", init.status === 200 && init.body?.result?.protocolVersion === "2025-06-18" && !!(init.body?.result?.capabilities as { tools?: unknown })?.tools && (init.body?.result?.serverInfo as { name?: string })?.name === "deskzo", JSON.stringify(init.body).slice(0, 200));
    const initOld = await mcp("initialize", { protocolVersion: "1999-01-01" }, { token: full.token });
    ok("  a version it doesn't know: its own newest", initOld.body?.result?.protocolVersion === "2025-11-25");
    const note = await mcp("notifications/initialized", {}, { token: full.token, notify: true });
    ok("a notification: 202, nothing said", note.status === 202 && note.body === null);
    const ping = await mcp("ping", {}, { token: full.token });
    ok("ping", ping.status === 200 && JSON.stringify(ping.body?.result) === "{}");
    const listed = await mcp("tools/list", {}, { token: full.token });
    const names = ((listed.body?.result?.tools as { name: string }[]) ?? []).map((t) => t.name).sort();
    ok("tools/list: only what the key's scopes allow", names.join() === "create_company,get_company,get_lead,list_companies,list_leads,update_company,who_am_i", names.join());
    const narrowList = await mcp("tools/list", {}, { token: narrow.token });
    ok("  another key, other tools", ((narrowList.body?.result?.tools as { name: string }[]) ?? []).map((t) => t.name).sort().join() === "get_ticket,list_tickets,who_am_i");

    section("Tools, called");
    const me = await mcp("tools/call", { name: "who_am_i", arguments: {} }, { token: full.token });
    ok("who_am_i: the key and its person", (dataOf(me)?.person as { email?: string })?.email === `boss${MAIL}`, textOf(me).slice(0, 120));
    const made = await mcp("tools/call", { name: "create_company", arguments: { name: `${TAG} Pharma Pvt Ltd`, relationship_type: "CLIENT", address: { city: "Pune", state: "Maharashtra", country: "India" } } }, { token: full.token });
    const ref = dataOf(made)?.ref;
    ok("create_company: made, through the app's own action", !made.body?.result?.isError && /^COM-/.test(String(ref ?? "")), textOf(made).slice(0, 160));
    const got = await mcp("tools/call", { name: "get_company", arguments: { ref } }, { token: full.token });
    ok("get_company by its ref", dataOf(got)?.name === `${TAG} Pharma Pvt Ltd`);
    const changed = await mcp("tools/call", { name: "update_company", arguments: { ref, website: "https://zzmcp.example" } }, { token: full.token });
    ok("update_company", !changed.body?.result?.isError && dataOf(changed)?.website === "https://zzmcp.example", textOf(changed).slice(0, 160));
    const found = await mcp("tools/call", { name: "list_companies", arguments: { search: `${TAG} Pharma`, page_size: 5 } }, { token: full.token });
    const page = JSON.parse(textOf(found) || "{}") as { data?: { ref: string }[]; page?: { total: number } };
    ok("list_companies with a search, a page at a time", page.data?.some((c) => c.ref === ref) === true && typeof page.page?.total === "number", textOf(found).slice(0, 160));
    const audit = await db.auditLog.findFirst({ where: { entityId: (dataOf(made)?.id as string) ?? "-" }, orderBy: { createdAt: "desc" } });
    ok("what it changes is audited as an AI assistant's, with the key's name", !!audit && JSON.stringify(audit).includes("AI assistant (MCP)") && JSON.stringify(audit).includes(`${TAG} assistant`), audit ? JSON.stringify(audit).slice(0, 200) : "no entry");

    section("Refused, in words the assistant can use");
    const scopeless = await mcp("tools/call", { name: "list_tickets", arguments: {} }, { token: full.token });
    ok("a tool outside the key's scopes: a tool error naming the scope", scopeless.body?.result?.isError === true && /tickets:read/.test(textOf(scopeless)));
    const invalid = await mcp("tools/call", { name: "create_company", arguments: { name: "x" } }, { token: full.token });
    ok("arguments the endpoint refuses: a tool error naming the field", invalid.body?.result?.isError === true && /name/.test(textOf(invalid)), textOf(invalid));
    const stray = await mcp("tools/call", { name: "get_company", arguments: { ref, colour: "blue" } }, { token: full.token });
    ok("an argument the tool doesn't take: named", stray.body?.result?.isError === true && /colour/.test(textOf(stray)));
    const missing = await mcp("tools/call", { name: "get_company", arguments: { ref: "COM-999999" } }, { token: full.token });
    ok("a record that isn't there: not found", missing.body?.result?.isError === true && /not_found/.test(textOf(missing)));
    const unknownTool = await mcp("tools/call", { name: "drop_everything", arguments: {} }, { token: full.token });
    ok("a tool that doesn't exist: JSON-RPC invalid params", unknownTool.body?.error?.code === -32602);
    const unknownMethod = await mcp("resources/list", {}, { token: full.token });
    ok("a method it doesn't offer: method not found", unknownMethod.body?.error?.code === -32601);
    const bad = await mcp("initialize", {}, { token: full.token, raw: "{not json" });
    ok("a body that isn't JSON: parse error", bad.body?.error?.code === -32700 && bad.status === 400, bad.status);
    const get = await mcp("", {}, { http: "GET", token: full.token });
    ok("GET: 405 — no event stream kept", get.status === 405 && get.headers.get("allow") === "POST");
    const revoked = await keys.createApiKey(boss.id, { name: `${TAG} revoked`, scopes: ["leads:read"] });
    await db.apiKey.update({ where: { id: revoked.id }, data: { revokedAt: new Date() } });
    const gone = await mcp("tools/list", {}, { token: revoked.token });
    ok("a revoked key: 401", gone.status === 401);
  } finally {
    await settings.setSetting(access.MCP_ACCESS_KEY, saved, "check");
    access.forgetMcpAccess();
    await cleanup();
    await db.$disconnect();
  }
  console.log(failures ? `\n${failures} failed` : "\nAll passed");
  process.exit(failures ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await cleanup().catch(() => {});
  process.exit(1);
});
