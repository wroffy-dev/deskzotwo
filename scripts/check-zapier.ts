/**
 * check:zapier — Zapier (owner, 4 Dec 2026): the REST hooks behind its instant triggers (src/lib/api/hooks, POST and
 * DELETE /api/v1/hooks, GET /api/v1/events), through the real route handlers with real keys, posting to a fake receiver
 * on this machine — no Zapier account, nothing sent anywhere else.
 *
 * The pure part: the events offered, each with a real scope and module; the addresses a hook takes; the signature, as a
 * receiver checks it; the catalogue's live card and the documentation's operations.
 *
 * The rest builds two scratch workspace databases beside the real one, from the migrations:
 *
 *   · Subscribing: a key without the event's scope is refused; http, or a username in the address, refused; the same
 *     event and address again is the same hook; the secret is given once and kept encrypted; a key sees and
 *     unsubscribes only its own; a person without "Use the API" can't.
 *   · What is posted: a new company, contact, lead, a lead's move and its win, a new ticket — each signed, as the
 *     key's person reads the record. A key without contacts:read never gets a lead's contact's email. A record the
 *     person can't see is never posted. A change rolled back records nothing; nothing is recorded while no hook listens.
 *     GET /api/v1/events lists the same, newest first, by the same ids.
 *   · Retries: a failing receiver is tried again after a minute, five, thirty; a recovery is delivered; six failures
 *     over six hours give the post up and stop the hook; 410 stops it at once; a revoked key stops its hooks.
 *   · The switch: off, subscribing is refused and nothing is posted — what happens meanwhile is never sent; back on, a
 *     post already waiting goes.
 *   · Workspace isolation: each workspace's events go to its own hooks only — never the other's.
 *   · Settings › Developers & API lists them, last post and all, and revokes them; Settings › Integrations' card says so.
 *
 *   npm run check:zapier
 */
import "dotenv/config";
import Module from "node:module";
import http from "node:http";
import { execSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createElement } from "react";
import { directClient } from "../src/lib/tenancy/direct-client";
import { renderHtml } from "./lib/render-html";

process.env.TRUST_PROXY = "1";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)?.slice(0, 600)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

const TAG = "ZZZAP";
const MAIL = "@zzzap.invalid";

// ── Who the code thinks is calling ──────────────────────────────────────────────────────────────

/** The person signed in to a browser, for the settings screens. An API call's person comes first, as src/lib/auth.ts has it. */
let browserUser: { id: string; name: string; email: string; role: string } | null = null;

const load = Module.createRequire(__filename);
const internals = Module as unknown as {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
  _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
};
const auth = {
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
const navigation = {
  notFound: () => {
    throw new Error("NOT_FOUND_CALLED");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT_CALLED ${to}`);
  },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => "/settings/developers",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzzap.localhost:3000" }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {}, getAll: () => [], has: () => false }),
};
const email = { sendEmailNotification: async () => {} };
const byName = new Map<string, unknown>([
  ["next/cache", nextCache],
  ["next/navigation", navigation],
  ["next/headers", nextHeaders],
  ["@/lib/auth", auth],
  ["@/lib/email", email],
]);
const byFile = new Map<string, unknown>([
  [load.resolve("next/cache"), nextCache],
  [load.resolve("next/navigation"), navigation],
  [load.resolve("next/headers"), nextHeaders],
  [load.resolve("../src/lib/auth"), auth],
  [load.resolve("../src/lib/email"), email],
]);
const realLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (byName.has(request)) return byName.get(request);
  let resolved: string | null = null;
  try {
    resolved = internals._resolveFilename(request, parent, isMain);
  } catch {
    resolved = null;
  }
  if (resolved !== null && byFile.has(resolved)) return byFile.get(resolved);
  return realLoad.call(this, request, parent, isMain);
};

const textOf = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");

/* eslint-disable @typescript-eslint/no-require-imports */
const events = require("../src/lib/api/hooks/events") as typeof import("../src/lib/api/hooks/events");
const hookServer = require("../src/lib/api/hooks/server") as typeof import("../src/lib/api/hooks/server");
const { signature } = require("../src/lib/automate/outbound") as typeof import("../src/lib/automate/outbound");
const { API_SCOPE_KEYS } = require("../src/lib/api/scopes") as typeof import("../src/lib/api/scopes");
const { MODULE_REGISTRY } = require("../src/lib/modules") as typeof import("../src/lib/modules");
const { integrationOf, INTEGRATION_CATEGORIES } = require("../src/lib/integrations/catalogue") as typeof import("../src/lib/integrations/catalogue");
const openapi = require("../src/lib/api/openapi") as typeof import("../src/lib/api/openapi");
/* eslint-enable @typescript-eslint/no-require-imports */

// ── The pure part ───────────────────────────────────────────────────────────────────────────────

function pure() {
  section("The events offered");
  ok("seven, each once", events.HOOK_EVENTS.length === 7 && new Set(events.HOOK_EVENT_KEYS).size === 7);
  ok(
    "each needs a real scope, the read one, and lives in a real module",
    events.HOOK_EVENTS.every((e) => API_SCOPE_KEYS.includes(e.scope) && e.scope.endsWith(":read") && MODULE_REGISTRY.some((m) => m.key === e.module)),
    events.HOOK_EVENTS.map((e) => `${e.key}:${e.scope}:${e.module}`),
  );
  ok("the ones asked for are there", ["lead.created", "lead.stage_changed", "lead.won", "contact.created", "company.created", "ticket.created", "invoice.paid"].every((k) => events.hookEventOf(k)));
  ok("…and nothing else is one", events.hookEventOf("lead.deleted") === null && events.hookEventOf(undefined) === null);

  section("Where a hook may post");
  ok("https with a host", hookServer.targetProblem("https://hooks.example.com/abc") === null);
  ok("not http", /https/.test(hookServer.targetProblem("http://hooks.example.com/abc") ?? ""));
  ok("not with a username or password in it", /username/.test(hookServer.targetProblem("https://me:pw@hooks.example.com/abc") ?? ""));
  ok("not a bare name, nor nonsense", !!hookServer.targetProblem("https://localhost/abc") && !!hookServer.targetProblem("not a url"));
  ok("Zapier's own addresses are marked Zapier", hookServer.sourceOf("https://hooks.zapier.com/hooks/standard/1/a/") === "zapier" && hookServer.sourceOf("https://example.com/zapier.com") === "other");

  section("The signature");
  const body = JSON.stringify({ id: "x", event: "lead.created" });
  const theirs = createHmac("sha256", "dzh_secret").update(`1733300000.${body}`).digest("hex");
  ok("hex HMAC-SHA256 of '<timestamp>.<body>' — what a receiver works out", signature("dzh_secret", "1733300000", body) === theirs);

  section("In the catalogues");
  const z = integrationOf("zapier");
  ok("Zapier is live in Settings › Integrations, set up in Developers & API", z?.status === "live" && z.settingsHref === "/settings/developers" && z.module === null && !z.countries);
  ok("…in a category that exists", INTEGRATION_CATEGORIES.some((c) => c.key === z?.category));
  const ids = openapi.API_OPERATIONS.map((o) => o.id);
  ok("the documentation has subscribe, list, unsubscribe and recent events", ["subscribeHook", "listHooks", "unsubscribeHook", "listEvents"].every((id) => ids.includes(id)));
  const doc = openapi.openApiDocument(null) as { paths: Record<string, Record<string, unknown>>; info: { description: string } };
  ok("…in the OpenAPI document, with how posts are signed", !!doc.paths["/hooks"]?.post && !!doc.paths["/hooks/{id}"]?.delete && !!doc.paths["/events"]?.get && doc.info.description.includes("X-Deskzo-Signature"));

  section("The Zapier app (zapier/) agrees with the API");
  // Plain JavaScript of its own; these two files need none of its packages.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const zapTriggers = require("../zapier/triggers") as { key: string; operation: { type?: string; sample: { event?: string } } }[];
  const zapChoices = require("../zapier/lib/choices") as Record<string, Record<string, string>>;
  const { LEAD_SOURCE_VALUES } = require("../src/lib/leads/source") as typeof import("../src/lib/leads/source");
  const { leadStatusValues } = require("../src/lib/validation/lead") as typeof import("../src/lib/validation/lead");
  const { contactDesignationValues } = require("../src/lib/validation/company") as typeof import("../src/lib/validation/company");
  const { TASK_PRIORITIES } = require("../src/lib/tasks/rules") as typeof import("../src/lib/tasks/rules");
  const { ticketPriorityValues, ticketTypeValues } = require("../src/lib/validation/ticket") as typeof import("../src/lib/validation/ticket");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const zapEvents = zapTriggers.filter((t) => t.operation.type === "hook").map((t) => t.operation.sample.event);
  ok("an instant trigger for every event, and no other", zapEvents.length === events.HOOK_EVENT_KEYS.length && events.HOOK_EVENT_KEYS.every((k) => zapEvents.includes(k)), zapEvents);
  const within = (mine: Record<string, string> | undefined, theirs: readonly string[]) => !!mine && Object.keys(mine).length > 0 && Object.keys(mine).every((v) => theirs.includes(v));
  const same = (mine: Record<string, string> | undefined, theirs: readonly string[]) => within(mine, theirs) && Object.keys(mine!).length === theirs.length;
  ok("its lead sources are all ones the API takes", within(zapChoices.LEAD_SOURCES, LEAD_SOURCE_VALUES), Object.keys(zapChoices.LEAD_SOURCES ?? {}));
  ok("its statuses, designations, priorities and ticket types are exactly the API's", same(zapChoices.LEAD_STATUSES, leadStatusValues) && same(zapChoices.CONTACT_DESIGNATIONS, contactDesignationValues) && same(zapChoices.PRIORITIES, TASK_PRIORITIES) && same(zapChoices.PRIORITIES, ticketPriorityValues) && same(zapChoices.TICKET_TYPES, ticketTypeValues));
}

// ── A fake receiver ─────────────────────────────────────────────────────────────────────────────

type Seen = { path: string; headers: http.IncomingHttpHeaders; body: string };

async function fakeReceiver() {
  const seen: Seen[] = [];
  /** Per path, the statuses to answer, in turn; the last is kept. 200 when none. */
  const answers = new Map<string, number[]>();
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ path: req.url ?? "", headers: req.headers, body });
      const queue = answers.get(req.url ?? "");
      const status = queue?.length ? (queue.length > 1 ? queue.shift()! : queue[0]!) : 200;
      res.writeHead(status, { "content-type": "application/json" });
      res.end(status < 300 ? '{"status":"success"}' : '{"status":"nope"}');
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as AddressInfo).port;
  return {
    seen,
    port,
    base: `http://127.0.0.1:${port}`,
    answer: (path: string, ...statuses: number[]) => answers.set(path, statuses),
    at: (path: string) => seen.filter((s) => s.path === path),
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

const RECEIVER = "https://hooks.zzzap.test";

// ── The scratch databases ───────────────────────────────────────────────────────────────────────

async function main() {
  pure();
  const realUrl = process.env.DATABASE_URL;
  if (!realUrl) throw new Error("DATABASE_URL is not set.");
  const host = new URL(realUrl).hostname;
  const realName = new URL(realUrl).pathname.slice(1);

  section("Two scratch workspaces");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so scratch databases may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  const nameA = `${realName}_zapier`;
  const nameB = `${realName}_zapier_b`;
  const urlA = withDatabase(realUrl, nameA);
  const urlB = withDatabase(realUrl, nameB);
  const real = directClient(realUrl, { max: 1 });
  const realBefore = await real.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from "api_hooks"`).then((r) => String(r[0]?.n), () => "not migrated");
  const admin = directClient(withDatabase(realUrl, "postgres"), { max: 1 });
  let closeAll: (() => Promise<void>) | null = null;
  const receiver = await fakeReceiver();
  try {
    for (const name of [nameA, nameB]) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${nameA}"`);
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: urlA }, timeout: 10 * 60 * 1000 });
    // The second, a copy of the first as migrated — a workspace of its own, in its own database.
    await admin.$executeRawUnsafe(`CREATE DATABASE "${nameB}" TEMPLATE "${nameA}"`);
    ok("built from the migrations", true);
    process.env.DATABASE_URL = urlA;
    process.env.CONTROL_DATABASE_URL = "";
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
    const deliver = require("../src/lib/api/hooks/deliver") as typeof import("../src/lib/api/hooks/deliver");
    const { cidrContains, parseCidr } = require("../src/lib/access/ip") as typeof import("../src/lib/access/ip");
    const { isBlockedAddress } = require("../src/lib/net/safe-fetch") as typeof import("../src/lib/net/safe-fetch");
    /* eslint-enable @typescript-eslint/no-require-imports */
    closeAll = () => db.$disconnect();
    const loopback = parseCidr("127.0.0.1/32")!;
    deliver.setHookTestOutbound({
      protocols: ["http:"],
      ports: [receiver.port],
      timeoutMs: 2_000,
      resolve: async () => ["127.0.0.1"],
      blocked: (ip) => !cidrContains(loopback, ip) && isBlockedAddress(ip),
      rewrite: (u) => u.replace(RECEIVER, receiver.base),
    });
    await run(urlA, urlB, receiver);
  } finally {
    await closeAll?.().catch(() => {});
    await receiver.close();
    for (const name of [nameA, nameB]) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    const gone = await admin.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from pg_database where datname in ('${nameA}', '${nameB}')`);
    ok("the scratch databases are dropped", Number(gone[0]?.n ?? 1) === 0);
    await admin.$disconnect();
  }

  section("The real workspace was not touched");
  const realAfter = await real.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from "api_hooks"`).then((r) => String(r[0]?.n), () => "not migrated");
  await real.$disconnect();
  ok("its webhook subscriptions are as they were", realAfter === realBefore, { realBefore, realAfter });
  console.log(failures === 0 ? `\nAll ${passes} Zapier checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];
type Receiver = Awaited<ReturnType<typeof fakeReceiver>>;
type Answer = { status: number; body: { data?: unknown; error?: { code: string; message: string; fields?: Record<string, string> } } };

/** /api/v1 paths to their route modules — as Next would route them. */
const ROUTES: [RegExp, string, string[]][] = [
  [/^\/me$/, "me", []],
  [/^\/companies$/, "companies", []],
  [/^\/contacts$/, "contacts", []],
  [/^\/leads$/, "leads", []],
  [/^\/leads\/([^/]+)$/, "leads/[ref]", ["ref"]],
  [/^\/leads\/([^/]+)\/stage$/, "leads/[ref]/stage", ["ref"]],
  [/^\/tickets$/, "tickets", []],
  [/^\/hooks$/, "hooks", []],
  [/^\/hooks\/([^/]+)$/, "hooks/[id]", ["id"]],
  [/^\/events$/, "events", []],
];

async function call(method: string, pathAndQuery: string, token: string | null, body?: unknown): Promise<Answer> {
  const [pathOnly] = pathAndQuery.split("?");
  const route = ROUTES.find(([re]) => re.test(pathOnly!));
  if (!route) throw new Error(`no route for ${pathOnly}`);
  const [re, dir, names] = route;
  const match = re.exec(pathOnly!)!;
  const params = Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(match[i + 1]!)]));
  /* eslint-disable-next-line @typescript-eslint/no-require-imports */
  const mod = require(`../src/app/api/v1/${dir}/route`) as Record<string, (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>>;
  const handler = mod[method];
  if (!handler) throw new Error(`${dir} has no ${method}`);
  const headers: Record<string, string> = { host: "zzzap.localhost:3000", "user-agent": "check:zapier", "x-forwarded-for": "198.51.100.21" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await handler(new Request(`http://zzzap.localhost:3000/api/v1${pathAndQuery}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve(params) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : {} };
}

const tenantOf = (slug: string, dbUrl: string) =>
  ({
    id: randomUUID(),
    slug,
    name: slug,
    status: "ACTIVE" as const,
    dbUrl,
    primaryHost: `${slug}.localhost`,
    hosts: [`${slug}.localhost`],
    source: "env" as const,
    isDefault: false,
    keyBundleCipher: null,
    country: "IN",
    timezone: "Asia/Kolkata",
    entitlements: { v: 1 as const, all: true, modules: [], seats: null, copilotTokens: null, customDomains: null, plans: [] },
    holdReason: null,
  }) as unknown as Tenant;

type Posted = { id: string; event: string; occurred_at: string; data: Record<string, unknown> & { id: string; ref?: string }; from?: { status: string; stage: { key: string } | null }; to?: { status: string; stage: { key: string } | null } };
const parse = (s: Seen): Posted => JSON.parse(s.body) as Posted;

async function run(urlA: string, urlB: string, receiver: Receiver) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const { decryptSecret } = require("../src/lib/crypto") as typeof import("../src/lib/crypto");
  const keys = require("../src/lib/api/keys") as typeof import("../src/lib/api/keys");
  const deliver = require("../src/lib/api/hooks/deliver") as typeof import("../src/lib/api/hooks/deliver");
  const integrations = require("../src/actions/integrations") as typeof import("../src/actions/integrations");
  const hookActions = require("../src/actions/api-hooks") as typeof import("../src/actions/api-hooks");
  const { emitEvents } = require("../src/lib/automate/events") as typeof import("../src/lib/automate/events");
  const { ApiHooksCard } = require("../src/components/settings/api-hooks-card") as typeof import("../src/components/settings/api-hooks-card");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const A = tenantOf("zzzapa", urlA);
  const B = tenantOf("zzzapb", urlB);
  const pass = (now = new Date()) => deliver.workApiHooks({ now, budgetMs: 20_000 });
  const person = (key: string, extra: { isSuperAdmin?: boolean; role?: string } = {}) =>
    db.user.create({
      data: { name: `${TAG} ${key}`, email: `${key.toLowerCase()}${MAIL}`, passwordHash: "x".repeat(60), role: extra.role ?? "SALES", isSuperAdmin: extra.isSuperAdmin ?? false },
      select: { id: true, name: true, email: true, role: true },
    });
  const sub = (token: string, event: string, path: string) => call("POST", "/hooks", token, { event, target_url: `${RECEIVER}${path}` });
  const verify = (s: Seen, secret: string) => {
    const ts = String(s.headers["x-deskzo-timestamp"] ?? "");
    return !!ts && s.headers["x-deskzo-signature"] === createHmac("sha256", secret).update(`${ts}.${s.body}`).digest("hex");
  };

  // ── Workspace A ─────────────────────────────────────────────────────────────────────────────
  const a = await runAsTenant(A, async () => {
    section("Fixture");
    const owner = await person("Owner", { isSuperAdmin: true, role: "ADMIN" });
    const rep = await person("Rep");
    const all = await keys.createApiKey(owner.id, { name: `${TAG} Zapier`, scopes: [...API_SCOPE_KEYS] });
    const leadsOnly = await keys.createApiKey(owner.id, { name: `${TAG} leads only`, scopes: ["leads:read", "leads:write", "companies:write"] });
    const repKey = await keys.createApiKey(rep.id, { name: `${TAG} rep`, scopes: ["leads:read", "companies:read"] });
    ok("an owner with two keys, a rep with one", !!all.token && !!leadsOnly.token && !!repKey.token);

    section("Subscribing");
    ok("a key that can't read contacts can't hear about them", (await sub(leadsOnly.token, "contact.created", "/a/nope")).body.error?.code === "insufficient_scope");
    ok("an event that isn't one: 400", (await sub(all.token, "lead.deleted", "/a/nope")).status === 400);
    const plain = await call("POST", "/hooks", all.token, { event: "lead.created", target_url: "http://hooks.zzzap.test/a/plain" });
    ok("http: refused, naming target_url", plain.status === 400 && !!plain.body.error?.fields?.target_url, plain.body);
    ok("a username in the address: refused", (await call("POST", "/hooks", all.token, { event: "lead.created", target_url: "https://u:p@hooks.zzzap.test/a/x" })).status === 400);
    ok("no key: 401", (await call("POST", "/hooks", null, { event: "lead.created", target_url: `${RECEIVER}/a/x` })).status === 401);
    ok("a rep who may not use the API: refused", (await sub(repKey.token, "lead.created", "/a/rep")).status === 403);

    const subs: Record<string, { id: string; secret: string }> = {};
    for (const event of ["company.created", "contact.created", "lead.created", "lead.stage_changed", "lead.won", "ticket.created", "invoice.paid"]) {
      const made = await sub(all.token, event, `/a/${event}`);
      const h = made.body.data as { id: string; secret: string; event: string; status: string };
      ok(`subscribed to ${event} — 201, active, its secret given`, made.status === 201 && h.event === event && h.status === "active" && /^dzh_[A-Za-z0-9_-]{32}$/.test(h.secret), made.body);
      subs[event] = h;
    }
    const again = await sub(all.token, "lead.created", "/a/lead.created");
    ok("the same event and address again: the same hook, 200", again.status === 200 && (again.body.data as { id: string }).id === subs["lead.created"]!.id);
    const stored = await db.apiHook.findUniqueOrThrow({ where: { id: subs["lead.created"]!.id } });
    ok("the secret is kept encrypted", stored.secretEnc !== subs["lead.created"]!.secret && (await decryptSecret(stored.secretEnc)) === subs["lead.created"]!.secret);
    const audit = await db.auditLog.findFirst({ where: { entityType: "ApiHook", entityId: stored.id } });
    ok("subscribing is audited, naming the key", !!audit && audit.userId === owner.id && audit.entityLabel.includes(`API key “${TAG} Zapier”`), audit?.entityLabel);
    const listed = await call("GET", "/hooks", all.token);
    ok("GET /hooks: the key's own seven, without their secrets", Array.isArray(listed.body.data) && (listed.body.data as object[]).length === 7 && !JSON.stringify(listed.body).includes("dzh_"));
    ok("…another key of the same person's sees none of them", ((await call("GET", "/hooks", leadsOnly.token)).body.data as object[]).length === 0);
    ok("…nor can it unsubscribe one", (await call("DELETE", `/hooks/${subs["lead.created"]!.id}`, leadsOnly.token)).status === 404);

    section("What is posted");
    const before = receiver.seen.length;
    const companyMade = await call("POST", "/companies", all.token, { name: `${TAG} Zenith Pharma Pvt Ltd`, relationship_type: "CLIENT", contacts: [{ name: "Anita Rao", designation: "CIO", email: "anita@zenith.example", phone: "+91 90000 11111", is_primary: true }] });
    const C = companyMade.body.data as { id: string; ref: string; contacts: { id: string; ref: string }[] };
    ok("a company with its contact, made through the API", companyMade.status === 201 && C.contacts.length === 1, companyMade.body);
    const leadMade = await call("POST", "/leads", all.token, { company: C.ref, contact: C.contacts[0]!.ref, title: `${TAG} Microsoft 365 for 25`, value: 150000, source: "WEBSITE" });
    const L = leadMade.body.data as { id: string; ref: string };
    ok("a lead on it", leadMade.status === 201, leadMade.body);
    const outbox = await db.apiHookEvent.findMany({ where: { fannedAt: null }, select: { event: true } });
    ok("each recorded by the database, in the change's own transaction", ["company.created", "contact.created", "lead.created"].every((e) => outbox.some((o) => o.event === e)), outbox);
    ok("nothing posted before the pass", receiver.seen.length === before);
    const first = await pass();
    ok("a pass posts them", first.sent >= 3 && first.failed === 0, first);
    const companyPost = receiver.at("/a/company.created").at(-1);
    const contactPost = receiver.at("/a/contact.created").at(-1);
    const leadPost = receiver.at("/a/lead.created").at(-1);
    ok("the new company: the record as GET /companies gives it", !!companyPost && parse(companyPost).event === "company.created" && parse(companyPost).data.ref === C.ref && parse(companyPost).id === C.id, companyPost?.body);
    ok("the new contact, with its email — the key may read contacts", !!contactPost && parse(contactPost).data.ref === C.contacts[0]!.ref && JSON.stringify(parse(contactPost).data).includes("anita@zenith.example"), contactPost?.body);
    const lp = leadPost ? parse(leadPost) : null;
    ok("the new lead: its ref, title, company, with when it happened", lp?.event === "lead.created" && lp.data.ref === L.ref && lp.data.title === `${TAG} Microsoft 365 for 25` && !Number.isNaN(Date.parse(lp.occurred_at)), leadPost?.body);
    ok(
      "each signed with its own hook's secret, and named",
      !!leadPost && verify(leadPost, subs["lead.created"]!.secret) && !verify(leadPost, subs["company.created"]!.secret) && leadPost.headers["x-deskzo-event"] === "lead.created" && !!leadPost.headers["x-deskzo-delivery"] && leadPost.headers["content-type"] === "application/json",
      leadPost?.headers,
    );
    ok("posted once each", receiver.at("/a/lead.created").length === 1 && receiver.at("/a/company.created").length === 1);
    ok("a second pass posts nothing more", (await pass()).sent === 0 && receiver.at("/a/lead.created").length === 1);
    const polled = await call("GET", "/events?event=lead.created&limit=3", all.token);
    ok("GET /events: the same lead, by the same id, in the same shape", polled.status === 200 && (polled.body.data as Posted[])[0]?.id === lp?.id && (polled.body.data as Posted[])[0]?.data.ref === L.ref, polled.body);
    ok("…and a key without the event's scope can't list it", (await call("GET", "/events?event=contact.created", leadsOnly.token)).body.error?.code === "insufficient_scope");

    const moved = await call("POST", `/leads/${L.ref}/stage`, all.token, { status: "PROPOSAL_SENT" });
    ok("the lead moves stage", moved.status === 200, moved.body);
    await pass();
    const movePost = receiver.at("/a/lead.stage_changed").at(-1);
    const mp = movePost ? parse(movePost) : null;
    ok("its move posted, with where from and where to", mp?.event === "lead.stage_changed" && mp.data.ref === L.ref && mp.to?.status === "PROPOSAL_SENT" && !!mp.from && mp.from.status !== "PROPOSAL_SENT", movePost?.body);
    ok("…not a win", receiver.at("/a/lead.won").length === 0);
    const won = await call("POST", `/leads/${L.ref}/stage`, all.token, { status: "WON" });
    ok("the lead is won", won.status === 200, won.body);
    await pass();
    const wonPost = receiver.at("/a/lead.won").at(-1);
    ok("its win posted, once — and its move too", !!wonPost && parse(wonPost).data.ref === L.ref && parse(wonPost).to?.status === "WON" && receiver.at("/a/lead.won").length === 1 && receiver.at("/a/lead.stage_changed").length === 2, wonPost?.body);

    const ticket = await call("POST", "/tickets", all.token, { company: C.ref, contact: C.contacts[0]!.ref, title: `${TAG} Can't sign in to Outlook`, description: "Since this morning.", priority: "HIGH" });
    ok("a ticket opened", ticket.status === 201, ticket.body);
    await pass();
    const ticketPost = receiver.at("/a/ticket.created").at(-1);
    ok("the new ticket posted, as GET /tickets gives it", !!ticketPost && parse(ticketPost).data.ref === (ticket.body.data as { ref: string }).ref && verify(ticketPost, subs["ticket.created"]!.secret), ticketPost?.body);

    // An invoice paid in full is recorded by Automate (src/lib/automate/emit-records.ts) — here its event, for an invoice
    // the key's person can't read (there is none): recorded, never posted.
    await db.$transaction((tx) => emitEvents(tx, "invoice.paid", async () => ({ type: "invoice.paid", recordType: "document", recordId: "cm0zzzapnoinvoice000000", payload: { document: { id: "cm0zzzapnoinvoice000000" } } })));
    ok("invoice.paid is recorded for the hook", (await db.apiHookEvent.count({ where: { event: "invoice.paid" } })) === 1);
    await pass();
    ok("…and one whose record doesn't reach the key's person is never posted", receiver.at("/a/invoice.paid").length === 0 && (await db.apiHookDelivery.count({ where: { event: "invoice.paid" } })) === 0);

    section("Only what the key's person may see");
    // The same company and lead, heard through a key without contacts:read (SEC-51: no contact details for it).
    const narrowKey = await keys.createApiKey(owner.id, { name: `${TAG} narrow`, scopes: ["leads:read", "companies:read"] });
    const narrow = await sub(narrowKey.token, "lead.created", "/a/narrow");
    ok("a key with leads:read alone subscribes to new leads", narrow.status === 201, narrow.body);
    const lead2 = await call("POST", "/leads", all.token, { company: C.ref, contact: C.contacts[0]!.ref, title: `${TAG} Firewall renewal`, value: 90000 });
    await pass();
    const fullView = receiver.at("/a/lead.created").at(-1);
    const narrowView = receiver.at("/a/narrow").at(-1);
    ok(
      "the same lead: with the contact's email for the full key, without it for the narrow one",
      !!fullView && !!narrowView && parse(narrowView).data.ref === (lead2.body.data as { ref: string }).ref && fullView.body.includes("anita@zenith.example") && !narrowView.body.includes("anita@zenith.example"),
      { full: fullView?.body.slice(0, 300), narrow: narrowView?.body.slice(0, 300) },
    );
    // A rep's key: posted only what the rep's own read of the API finds.
    await db.userPermission.create({ data: { userId: rep.id, permission: "api.manage", allowed: true, reason: `${TAG} the rep may use the API` } });
    const repHook = await sub(repKey.token, "lead.created", "/a/rep");
    ok("given 'Use the API', the rep subscribes", repHook.status === 201, repHook.body);
    const lead3 = await call("POST", "/leads", all.token, { company: C.ref, title: `${TAG} Owner's own deal`, value: 50000, owner: owner.email });
    const L3 = lead3.body.data as { ref: string };
    await pass();
    const repSees = (await call("GET", `/leads/${L3.ref}`, repKey.token)).status === 200;
    const repGot = receiver.at("/a/rep").some((s) => parse(s).data.ref === L3.ref);
    ok(`the rep's hook got the owner's lead exactly when the rep's GET finds it (${repSees ? "it does" : "it doesn't"})`, repGot === repSees, { repSees, repGot });

    section("Nothing recorded that shouldn't be");
    await db.apiHook.updateMany({ where: { event: "contact.created" }, data: { status: "DISABLED" } });
    const quietBefore = await db.apiHookEvent.count();
    await db.contact.create({ data: { companyId: C.id, name: `${TAG} Nobody listening` } });
    ok("a new contact while no hook listens: nothing recorded", (await db.apiHookEvent.count()) === quietBefore);
    await db.apiHook.updateMany({ where: { event: "contact.created" }, data: { status: "ACTIVE" } });
    await db
      .$transaction(async (tx) => {
        await tx.contact.create({ data: { companyId: C.id, name: `${TAG} Rolled back` } });
        throw new Error("roll back");
      })
      .catch(() => {});
    ok("a contact made in a transaction that rolled back: nothing recorded", (await db.apiHookEvent.count()) === quietBefore);

    section("A receiver that fails, then recovers");
    const flaky = await sub(all.token, "lead.created", "/a/flaky");
    receiver.answer("/a/flaky", 500, 503, 200);
    await call("POST", "/leads", all.token, { company: C.ref, title: `${TAG} Retry me`, value: 1000 });
    const t0 = new Date();
    await pass(t0);
    const fid = (flaky.body.data as { id: string }).id;
    let d = await db.apiHookDelivery.findFirstOrThrow({ where: { hookId: fid } });
    ok("the first try fails: waiting, to be tried again in a minute", d.status === "PENDING" && d.attempts === 1 && d.lastStatus === 500 && Math.abs(d.nextAttemptAt.getTime() - t0.getTime() - 60_000) < 2_000, d);
    ok("…the hook says it is failing", (await db.apiHook.findUniqueOrThrow({ where: { id: fid } })).failingSince !== null);
    await pass(new Date(t0.getTime() + 30_000));
    ok("not tried again before then", receiver.at("/a/flaky").length === 1);
    await pass(new Date(t0.getTime() + 61_000));
    d = await db.apiHookDelivery.findFirstOrThrow({ where: { hookId: fid } });
    ok("then again: fails, next in five minutes", d.attempts === 2 && d.lastStatus === 503 && Math.abs(d.nextAttemptAt.getTime() - (t0.getTime() + 61_000) - 5 * 60_000) < 2_000, d);
    await pass(new Date(t0.getTime() + 61_000 + 5 * 60_000 + 1_000));
    d = await db.apiHookDelivery.findFirstOrThrow({ where: { hookId: fid } });
    const flakyHook = await db.apiHook.findUniqueOrThrow({ where: { id: fid } });
    ok("the third try is delivered — the same body each time, and the hook healthy again", d.status === "SENT" && d.attempts === 3 && new Set(receiver.at("/a/flaky").map((s) => s.body)).size === 1 && flakyHook.failingSince === null && flakyHook.lastDeliveryOk === true, { d, flakyHook });
    ok("…each try with the same Idempotency-Key", new Set(receiver.at("/a/flaky").map((s) => s.headers["idempotency-key"])).size === 1);

    section("A receiver that never answers well");
    const dead = await sub(all.token, "lead.created", "/a/dead");
    const did = (dead.body.data as { id: string }).id;
    receiver.answer("/a/dead", 500);
    await call("POST", "/leads", all.token, { company: C.ref, title: `${TAG} Nobody home`, value: 1000 });
    let t = new Date();
    for (let i = 0; i < 6; i += 1) {
      await pass(t);
      const now = await db.apiHookDelivery.findFirstOrThrow({ where: { hookId: did } });
      t = new Date(now.nextAttemptAt.getTime() + 1_000);
    }
    const given = await db.apiHookDelivery.findFirstOrThrow({ where: { hookId: did } });
    const deadHook = await db.apiHook.findUniqueOrThrow({ where: { id: did } });
    ok("six tries over about eleven hours, then given up", given.status === "FAILED" && given.attempts === 6 && receiver.at("/a/dead").length === 6 && /Given up after 6 tries/.test(given.lastError ?? ""), given);
    ok("…and the hook, failing all that time, is stopped, saying why", deadHook.status === "DISABLED" && /failed for \d+ hours/.test(deadHook.disabledReason ?? ""), deadHook);
    await call("POST", "/leads", all.token, { company: C.ref, title: `${TAG} After it stopped`, value: 1000 });
    await pass(new Date(t.getTime() + 60_000));
    ok("a stopped hook is posted nothing more", receiver.at("/a/dead").length === 6);

    section("410 Gone, and a revoked key");
    const gone = await sub(all.token, "lead.created", "/a/gone");
    const gid = (gone.body.data as { id: string }).id;
    receiver.answer("/a/gone", 410);
    await call("POST", "/leads", all.token, { company: C.ref, title: `${TAG} Zap is off`, value: 1000 });
    await pass();
    const goneHook = await db.apiHook.findUniqueOrThrow({ where: { id: gid } });
    ok("a 410 stops the hook at once — Zapier's answer for a Zap that's off", goneHook.status === "DISABLED" && /410/.test(goneHook.disabledReason ?? "") && receiver.at("/a/gone").length === 1, goneHook);
    const soonRevoked = await keys.createApiKey(owner.id, { name: `${TAG} soon revoked`, scopes: ["leads:read"] });
    const rh = await sub(soonRevoked.token, "lead.created", "/a/revoked");
    await db.apiKey.update({ where: { id: soonRevoked.id }, data: { revokedAt: new Date() } });
    await call("POST", "/leads", all.token, { company: C.ref, title: `${TAG} Key gone`, value: 1000 });
    await pass();
    const revokedHook = await db.apiHook.findUniqueOrThrow({ where: { id: (rh.body.data as { id: string }).id } });
    ok("a revoked key's hooks stop, and post nothing", revokedHook.status === "DISABLED" && /revoked/.test(revokedHook.disabledReason ?? "") && receiver.at("/a/revoked").length === 0, revokedHook);

    section("Unsubscribing");
    const bye = await call("DELETE", `/hooks/${fid}`, all.token);
    ok("the key's own: removed, and audited", bye.status === 200 && (bye.body.data as { removed: boolean }).removed && !(await db.apiHook.findUnique({ where: { id: fid } })) && !!(await db.auditLog.findFirst({ where: { entityType: "ApiHook", entityId: fid, action: "DELETE" } })));
    const flakyBefore = receiver.at("/a/flaky").length;
    await call("POST", "/leads", all.token, { company: C.ref, title: `${TAG} After unsubscribing`, value: 1000 });
    await pass();
    ok("…nothing more posted to it", receiver.at("/a/flaky").length === flakyBefore);
    ok("…and again: 404", (await call("DELETE", `/hooks/${fid}`, all.token)).status === 404);

    section("Switched off");
    browserUser = owner;
    ok("the owner switches Zapier off", (await integrations.setIntegrationEnabled("zapier", false)).ok);
    const offSub = await sub(all.token, "lead.created", "/a/off");
    ok("subscribing is refused, saying so", offSub.status === 403 && offSub.body.error?.code === "integration_off" && /switched off/.test(offSub.body.error.message), offSub.body);
    // A post already waiting when it is switched off, and a lead made while it is.
    await integrations.setIntegrationEnabled("zapier", true);
    receiver.answer("/a/lead.created", 500, 200);
    await call("POST", "/leads", all.token, { company: C.ref, title: `${TAG} Before off`, value: 1000 });
    const tw = new Date();
    await pass(tw);
    const waiting = await db.apiHookDelivery.findFirstOrThrow({ where: { hookId: subs["lead.created"]!.id, status: "PENDING" } });
    await integrations.setIntegrationEnabled("zapier", false);
    const seenOff = receiver.seen.length;
    await call("POST", "/leads", all.token, { company: C.ref, title: `${TAG} While off`, value: 1000 });
    const offPass = await pass(new Date(tw.getTime() + 2 * 60_000));
    ok("off: nothing posted — not the waiting post, not the new lead", offPass.skipped === "off" && receiver.seen.length === seenOff && offPass.passedOver >= 1, offPass);
    ok("…and the new lead is passed over, not kept for later", (await db.apiHookEvent.count({ where: { fannedAt: null } })) === 0);
    ok("the owner switches it back on", (await integrations.setIntegrationEnabled("zapier", true)).ok);
    await pass(new Date(tw.getTime() + 3 * 60_000));
    const afterOn = receiver.at("/a/lead.created").slice(-1).map(parse)[0];
    ok("back on: the post that was waiting goes", (await db.apiHookDelivery.findUniqueOrThrow({ where: { id: waiting.id } })).status === "SENT" && afterOn?.data.title === `${TAG} Before off`, afterOn?.data.title);
    ok("…the lead made while off never does", !receiver.at("/a/lead.created").some((s) => parse(s).data.title === `${TAG} While off`));

    section("The delivery log");
    const hid = subs["lead.created"]!.id;
    const old = new Date(Date.now() - 8 * 86_400_000);
    await db.apiHookDelivery.create({ data: { hookId: hid, eventId: "zz-old", event: "lead.created", recordId: "x", body: "{}", status: "SENT", createdAt: old } });
    await db.apiHookDelivery.createMany({ data: Array.from({ length: 55 }, (_, i) => ({ hookId: hid, eventId: `zz-many-${i}`, event: "lead.created", recordId: "x", body: "{}", status: "SENT" as const, createdAt: new Date(Date.now() - 3_600_000 - i * 1000) })) });
    await call("POST", "/leads", all.token, { company: C.ref, title: `${TAG} Log keeper`, value: 1000 });
    await pass();
    ok("a week at most, and fifty a hook", !(await db.apiHookDelivery.findFirst({ where: { eventId: "zz-old" } })) && (await db.apiHookDelivery.count({ where: { hookId: hid, status: { not: "PENDING" } } })) === 50);

    section("Settings › Developers & API, and the card");
    browserUser = owner;
    const view = await hookActions.listApiHooks();
    const row = view?.hooks.find((h) => h.id === hid);
    ok("every subscription listed for the owner, with its key and last post", !!view && view.everyone && view.hooks.length >= 9 && row?.key.name === `${TAG} Zapier` && row.last?.ok === true && row.host === "hooks.zzzap.test" && !JSON.stringify(view).includes("dzh_"), row);
    ok("…stopped ones say why", view?.hooks.some((h) => h.id === gid && h.status === "disabled" && /410/.test(h.disabledReason ?? "")));
    ok("…the address shown cut short — a hook's address is itself a secret", row?.address === "https://hooks.zzzap.test/a/…/…ted" && !JSON.stringify(view).includes("/a/lead.created"), row?.address);
    if (view) {
      const html = textOf(await renderHtml(createElement(ApiHooksCard, { hooks: view.hooks, everyone: view.everyone, switchedOn: view.switchedOn })));
      ok("drawn: each event, where it posts, its key, its last post, Revoke", ["Webhook subscriptions in this workspace", "New lead", "Lead won", "Stopped", "Delivered", `${TAG} Zapier`, "Revoke"].every((w) => html.includes(w)), html.slice(0, 500));
    }
    browserUser = rep;
    const repView = await hookActions.listApiHooks();
    ok("the rep sees only their own", !!repView && !repView.everyone && repView.hooks.length === 1 && repView.hooks[0]!.key.name === `${TAG} rep`, repView?.hooks.length);
    ok("…and can't revoke the owner's", !(await hookActions.revokeApiHook(hid)).ok && !!(await db.apiHook.findUnique({ where: { id: hid } })));
    browserUser = owner;
    const revoked = await hookActions.revokeApiHook(gid);
    ok("the owner revokes one: gone, and audited", revoked.ok && !(await db.apiHook.findUnique({ where: { id: gid } })) && !!(await db.auditLog.findFirst({ where: { entityType: "ApiHook", entityId: gid, entityLabel: { contains: "revoked" } } })));
    const card = (await integrations.getIntegrationCards()).find((c) => c.key === "zapier");
    ok("Settings › Integrations: Zapier connected, counting subscriptions and the stopped ones", card?.state === "connected" && /subscriptions? receiving events/.test(card.note ?? "") && /stopped/.test(card.note ?? ""), card);
    browserUser = null;
    return { owner, allToken: all.token, secret: subs["lead.created"]!.secret };
  });

  // ── Workspace B ─────────────────────────────────────────────────────────────────────────────
  section("Workspace isolation");
  const b = await runAsTenant(B, async () => {
    // A copy of A's database as migrated, before anything above — its own people, keys and hooks.
    const owner = await person("Owner B", { isSuperAdmin: true, role: "ADMIN" });
    const key = await keys.createApiKey(owner.id, { name: `${TAG} Zapier B`, scopes: [...API_SCOPE_KEYS] });
    ok("A's key means nothing here", (await call("GET", "/hooks", a.allToken)).status === 401);
    const made = await sub(key.token, "lead.created", "/b/lead.created");
    ok("B subscribes to its own new leads", made.status === 201, made.body);
    return { owner, token: key.token, secret: (made.body.data as { secret: string }).secret };
  });
  const aBefore = receiver.at("/a/lead.created").length;
  await runAsTenant(A, async () => {
    const company = await call("POST", "/companies", a.allToken, { name: `${TAG} Only in A Ltd`, relationship_type: "CLIENT" });
    await call("POST", "/leads", a.allToken, { company: (company.body.data as { ref: string }).ref, title: `${TAG} A's secret deal`, value: 1 });
  });
  await runAsTenant(B, async () => {
    const company = await call("POST", "/companies", b.token, { name: `${TAG} Only in B Ltd`, relationship_type: "CLIENT" });
    await call("POST", "/leads", b.token, { company: (company.body.data as { ref: string }).ref, title: `${TAG} B's own deal`, value: 2 });
  });
  // Each workspace's pass, as the worker makes it — B's first, so a leak would show.
  await runAsTenant(B, () => pass());
  await runAsTenant(A, () => pass());
  const toB = receiver.at("/b/lead.created").map(parse);
  const toA = receiver.at("/a/lead.created").slice(aBefore).map(parse);
  ok("B's hook got B's lead, signed with B's secret", toB.length === 1 && toB[0]!.data.title === `${TAG} B's own deal` && verify(receiver.at("/b/lead.created")[0]!, b.secret), toB);
  ok("…and nothing of A's", !receiver.at("/b/lead.created").some((s) => s.body.includes("A's secret deal") || s.body.includes("Only in A")));
  ok("A's hook got A's lead, and nothing of B's", toA.length === 1 && toA[0]!.data.title === `${TAG} A's secret deal` && !receiver.at("/a/lead.created").some((s) => s.body.includes("B's own deal")), toA.map((p) => p.data.title));
  ok("nothing anywhere was posted outside the fake receiver", receiver.seen.every((s) => s.path.startsWith("/a/") || s.path.startsWith("/b/")));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
