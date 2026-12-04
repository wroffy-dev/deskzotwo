/**
 * check:mcp-oauth — OAuth for the MCP server (src/lib/mcp/oauth.ts, /api/oauth/*) through the real routes and the
 * consent page's action, against this workspace's database, as claude.ai's connector goes through it: the 401 that
 * says where to look, both descriptions, registration, authorize → consent → code, the token exchange with PKCE, an
 * MCP call with the access token, refresh with rotation, a reused code or refresh token ending the connection,
 * revocation, and the refusals.
 *
 * Everything is named ZZOAUTH and removed at the end; the switch is put back as it was.
 *
 *   npm run check:mcp-oauth
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

process.env.DESKZO_TENANCY_FALLBACK = "legacy";
process.env.TRUST_PROXY = "1";

const TAG = "ZZOAUTH";
const MAIL = "@zzoauth.invalid";
const requestHeaders = new Headers({ host: "deskzo.localhost:3000", "user-agent": "check:mcp-oauth", "x-forwarded-for": "198.51.100.7" });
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
  await db.oAuthClient.deleteMany({ where: { name: { startsWith: TAG } } });
  await db.apiKey.deleteMany({ where: { userId: { in: ids } } });
  await db.auditLog.deleteMany({ where: { userId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}


type Answer = { status: number; json: Record<string, unknown> | null; headers: Headers; text: string };

async function call(route: string, method: string, url: string, opts: { body?: string; type?: string; auth?: string } = {}): Promise<Answer> {
  /* eslint-disable-next-line @typescript-eslint/no-require-imports */
  const mod = require(`../src/app/api/${route}/route`) as Record<string, (req: Request) => Promise<Response>>;
  const headers: Record<string, string> = {};
  if (opts.type) headers["content-type"] = opts.type;
  if (opts.auth) headers.authorization = opts.auth;
  for (const [k, v] of requestHeaders) headers[k] ??= v;
  const res = await mod[method]!(new Request(`http://deskzo.localhost:3000${url}`, { method, headers, body: opts.body }));
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, headers: res.headers, text };
}

const form = (fields: Record<string, string>) => ({ body: new URLSearchParams(fields).toString(), type: "application/x-www-form-urlencoded" });
const b64url = (buf: Buffer) => buf.toString("base64url");

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const access = require("../src/lib/platform/mcp-access") as typeof import("../src/lib/platform/mcp-access");
  const settings = require("../src/lib/platform/settings") as typeof import("../src/lib/platform/settings");
  const oauth = require("../src/lib/mcp/oauth") as typeof import("../src/lib/mcp/oauth");
  const consent = require("../src/actions/mcp-oauth") as typeof import("../src/actions/mcp-oauth");
  const { currentTenantOrNull, tenantOrigin } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const { createHash, randomBytes } = require("node:crypto") as typeof import("node:crypto");

  const saved = await settings.getSetting(access.MCP_ACCESS_KEY);
  const setAccess = async (value: { default: boolean; overrides: Record<string, boolean> }) => {
    await settings.setSetting(access.MCP_ACCESS_KEY, JSON.stringify(value), "check");
    access.forgetMcpAccess();
  };
  const mcp = async (token: string | null, method = "tools/list") => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    return call("mcp", "POST", "/api/mcp", { body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: method === "tools/call" ? { name: "who_am_i", arguments: {} } : {} }), type: "application/json", auth: headers.authorization });
  };

  await cleanup();
  try {
    const tenant = await currentTenantOrNull();
    if (!tenant) throw new Error("no workspace for deskzo.localhost — run the dev setup first");
    const origin = await tenantOrigin(tenant);
    const boss = await db.user.create({ data: { name: `${TAG} Boss`, email: `boss${MAIL}`, role: "ADMIN", passwordHash: "x".repeat(60) } });
    const plain = await db.user.create({ data: { name: `${TAG} Rep`, email: `rep${MAIL}`, role: "SALES", passwordHash: "x".repeat(60) } }).catch(() => null);

    section("Switched off: nothing here");
    await setAccess({ default: false, overrides: {} });
    ok("descriptions: 404", (await call("oauth/metadata/resource", "GET", "/api/oauth/metadata/resource")).status === 404 && (await call("oauth/metadata/server", "GET", "/api/oauth/metadata/server")).status === 404);
    ok("registration: 404", (await call("oauth/register", "POST", "/api/oauth/register", { body: "{}", type: "application/json" })).status === 404);

    await setAccess({ default: false, overrides: { [tenant.id]: true } });
    section("Discovery, as claude.ai's connector does it");
    const first = await mcp(null);
    const challenge = first.headers.get("www-authenticate") ?? "";
    ok("/api/mcp with no token: 401, naming its description", first.status === 401 && challenge.includes(`resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`), challenge);
    const resource = await call("oauth/metadata/resource", "GET", "/api/oauth/metadata/resource");
    ok("protected resource: this workspace's /api/mcp, issued by itself", resource.json?.resource === `${origin}/api/mcp` && JSON.stringify(resource.json?.authorization_servers) === JSON.stringify([origin]), resource.text.slice(0, 160));
    ok("  any origin may read it", resource.headers.get("access-control-allow-origin") === "*");
    const server = await call("oauth/metadata/server", "GET", "/api/oauth/metadata/server");
    ok("server: endpoints, S256 only, code only, registration offered", server.json?.issuer === origin && server.json?.token_endpoint === `${origin}/api/oauth/token` && server.json?.registration_endpoint === `${origin}/api/oauth/register` && JSON.stringify(server.json?.code_challenge_methods_supported) === '["S256"]', server.text.slice(0, 160));
    ok("preflight answered", (await call("oauth/token", "OPTIONS", "/api/oauth/token")).status === 204);

    section("Registration");
    const redirect = "https://claude.ai/api/mcp/auth_callback";
    const reg = await call("oauth/register", "POST", "/api/oauth/register", { body: JSON.stringify({ client_name: `${TAG} Claude`, redirect_uris: [redirect], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }), type: "application/json" });
    const clientId = String(reg.json?.client_id ?? "");
    ok("a public client: 201, an id, no secret", reg.status === 201 && /^dzc_[0-9a-f]{24}$/.test(clientId) && reg.json?.client_secret === undefined, reg.text.slice(0, 200));
    const regSecret = await call("oauth/register", "POST", "/api/oauth/register", { body: JSON.stringify({ client_name: `${TAG} Server app`, redirect_uris: ["https://example.com/cb"] }), type: "application/json" });
    ok("a confidential client: a secret, once", regSecret.status === 201 && /^dzcs_/.test(String(regSecret.json?.client_secret ?? "")));
    const badUri = await call("oauth/register", "POST", "/api/oauth/register", { body: JSON.stringify({ client_name: `${TAG} Bad`, redirect_uris: ["http://evil.example/cb"] }), type: "application/json" });
    ok("plain http to a site: refused", badUri.status === 400 && badUri.json?.error === "invalid_redirect_uri", badUri.text);
    const local = await call("oauth/register", "POST", "/api/oauth/register", { body: JSON.stringify({ client_name: `${TAG} Local`, redirect_uris: ["http://127.0.0.1:33418/callback"], token_endpoint_auth_method: "none" }), type: "application/json" });
    ok("a loopback address (desktop apps): taken", local.status === 201, local.text.slice(0, 160));

    section("Authorize, then consent");
    const verifier = b64url(randomBytes(32));
    const codeChallenge = b64url(createHash("sha256").update(verifier).digest());
    const authorizeUrl = (extra: Record<string, string> = {}) =>
      `/api/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirect, code_challenge: codeChallenge, code_challenge_method: "S256", state: "st-1", resource: `${origin}/api/mcp`, ...extra })}`;
    const unknown = await call("oauth/authorize", "GET", authorizeUrl({ client_id: "dzc_000000000000000000000000" }));
    ok("an unknown app: told to the person, sent nowhere", unknown.status === 400 && !unknown.headers.get("location") && /isn&#39;t registered|isn't registered/.test(unknown.text));
    const elsewhere = await call("oauth/authorize", "GET", authorizeUrl({ redirect_uri: "https://evil.example/cb" }));
    ok("an address it didn't register: told, sent nowhere", elsewhere.status === 400 && !elsewhere.headers.get("location"));
    const plainPkce = await call("oauth/authorize", "GET", authorizeUrl({ code_challenge_method: "plain" }));
    const plainTo = new URL(plainPkce.headers.get("location") ?? "http://x/");
    ok("no S256: back to the app with invalid_request and its state", plainPkce.status === 302 && plainTo.origin === "https://claude.ai" && plainTo.searchParams.get("error") === "invalid_request" && plainTo.searchParams.get("state") === "st-1");
    const wrongResource = await call("oauth/authorize", "GET", authorizeUrl({ resource: "https://other.example/mcp" }));
    ok("another resource: invalid_target", new URL(wrongResource.headers.get("location") ?? "http://x/").searchParams.get("error") === "invalid_target");

    const started = await call("oauth/authorize", "GET", authorizeUrl({ scope: "companies:read leads:read" }));
    const consentAt = started.headers.get("location") ?? "";
    const requestId = /\/oauth\/consent\/([^/?#]+)$/.exec(consentAt)?.[1] ?? "";
    ok("good: to the consent page, the request in the path (sign-in keeps it)", started.status === 302 && consentAt.startsWith(`${origin}/oauth/consent/`) && !!requestId, consentAt);
    const pending = await oauth.pendingRequest(requestId);
    ok("  the request kept: the app's name, its scopes", pending?.client.name === `${TAG} Claude` && pending?.scopes.join() === "companies:read,leads:read");

    if (plain) {
      browserUser = { id: plain.id, name: plain.name, email: plain.email, role: plain.role };
      const refused = await consent.answerMcpConnection({ id: requestId, allow: true, scopes: ["companies:read"] });
      ok("somebody who can't use the API: can't allow", !refused.ok && /Make API keys/.test(refused.ok ? "" : refused.error), refused.ok ? "allowed" : refused.error);
    }
    browserUser = { id: boss.id, name: boss.name, email: boss.email, role: boss.role };
    const none = await consent.answerMcpConnection({ id: requestId, allow: true, scopes: ["nonsense"] });
    ok("nothing it may touch: refused", !none.ok);
    const allowed = await consent.answerMcpConnection({ id: requestId, allow: true, scopes: ["companies:read", "leads:read", "tickets:read"] });
    const back = new URL(allowed.ok ? allowed.data.url : "http://x/");
    const code = back.searchParams.get("code") ?? "";
    ok("Allow: back to the app with a code, its state and the issuer", allowed.ok && back.origin + back.pathname === redirect && !!code && back.searchParams.get("state") === "st-1" && back.searchParams.get("iss") === origin, allowed.ok ? "" : allowed.error);
    const again = await consent.answerMcpConnection({ id: requestId, allow: true, scopes: ["companies:read"] });
    ok("  answered once only", !again.ok);
    const audit = await db.auditLog.findFirst({ where: { userId: boss.id, entityType: "OAuthClient" } });
    ok("  audited as a connection", !!audit && audit.entityLabel.includes(`${TAG} Claude`));

    section("The token endpoint");
    const tokenWith = (fields: Record<string, string>) => call("oauth/token", "POST", "/api/oauth/token", form({ client_id: clientId, ...fields }));
    const badVerifier = await tokenWith({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: b64url(randomBytes(32)) });
    ok("a wrong PKCE verifier: invalid_grant", badVerifier.status === 400 && badVerifier.json?.error === "invalid_grant");
    const otherClient = await call("oauth/token", "POST", "/api/oauth/token", form({ client_id: String(local.json?.client_id), grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier }));
    ok("another app's code: invalid_grant", otherClient.json?.error === "invalid_grant");
    const pair = await tokenWith({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier });
    const accessToken = String(pair.json?.access_token ?? "");
    const refreshToken = String(pair.json?.refresh_token ?? "");
    ok("the code: an access token for an hour, a refresh token, the scopes allowed", pair.status === 200 && /^dzo_/.test(accessToken) && /^dzr_/.test(refreshToken) && pair.json?.expires_in === 3600 && pair.json?.scope === "companies:read leads:read tickets:read" && pair.headers.get("cache-control") === "no-store", pair.json?.error_description ?? "");
    const key = await db.apiKey.findFirst({ where: { userId: boss.id, oauthClientId: { not: null } } });
    ok("  the connection is an API key acting as the person", !!key && key.name === `${TAG} Claude` && key.scopes.join() === "companies:read,leads:read,tickets:read");
    const asJson = await call("oauth/token", "POST", "/api/oauth/token", { body: JSON.stringify({ client_id: clientId, grant_type: "nope" }), type: "application/json" });
    ok("a JSON body is read too; an unknown grant named", asJson.json?.error === "unsupported_grant_type");

    section("The MCP server, with the token");
    const listed = await mcp(accessToken);
    const names = ((listed.json?.result as { tools?: { name: string }[] })?.tools ?? []).map((t) => t.name).sort();
    ok("tools/list: the scopes allowed", listed.status === 200 && names.includes("list_companies") && names.includes("list_tickets") && !names.includes("create_company"), names.join());
    const me = await mcp(accessToken, "tools/call");
    ok("who_am_i: the person who allowed it", JSON.stringify(me.json).includes(`boss${MAIL}`));
    const apiV1 = await (async () => {
      const mod = require("../src/app/api/v1/me/route") as Record<string, (req: Request) => Promise<Response>>;
      const headers: Record<string, string> = { authorization: `Bearer ${accessToken}` };
      for (const [k, v] of requestHeaders) headers[k] ??= v;
      return (await mod.GET!(new Request("http://deskzo.localhost:3000/api/v1/me", { headers }))).status;
    })();
    ok("the public API doesn't take it", apiV1 === 401, apiV1);
    const tampered = await mcp(accessToken.slice(0, -2) + (accessToken.endsWith("AA") ? "BB" : "AA"));
    ok("a token altered: 401", tampered.status === 401);

    section("Refresh: a new pair each time, good once");
    const reused = await tokenWith({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier });
    ok("the code again: refused…", reused.json?.error === "invalid_grant");
    const afterReuse = key ? await db.apiKey.findUnique({ where: { id: key.id } }) : null;
    ok("  …and what it made is revoked (someone copied it)", !!afterReuse?.revokedAt);
    ok("  so the token stops working", (await mcp(accessToken)).status === 401);

    // A second, clean connection for the rest.
    const started2 = await call("oauth/authorize", "GET", authorizeUrl());
    const id2 = /\/oauth\/consent\/([^/?#]+)$/.exec(started2.headers.get("location") ?? "")?.[1] ?? "";
    const allowed2 = await consent.answerMcpConnection({ id: id2, allow: true, scopes: ["companies:read"] });
    const code2 = new URL(allowed2.ok ? allowed2.data.url : "http://x/").searchParams.get("code") ?? "";
    const pair2 = await tokenWith({ grant_type: "authorization_code", code: code2, redirect_uri: redirect, code_verifier: verifier });
    const r1 = String(pair2.json?.refresh_token ?? "");
    const fresh = await tokenWith({ grant_type: "refresh_token", refresh_token: r1 });
    const r2 = String(fresh.json?.refresh_token ?? "");
    ok("refresh: a new access token and a new refresh token", fresh.status === 200 && !!r2 && r2 !== r1 && String(fresh.json?.access_token) !== String(pair2.json?.access_token), fresh.json?.error_description ?? "");
    ok("  the new access token works", (await mcp(String(fresh.json?.access_token))).status === 200);
    const replay = await tokenWith({ grant_type: "refresh_token", refresh_token: r1 });
    ok("the old refresh token again: refused, and the connection ended", replay.json?.error === "invalid_grant" && (await mcp(String(fresh.json?.access_token))).status === 401);
    ok("  the newer one too", (await tokenWith({ grant_type: "refresh_token", refresh_token: r2 })).json?.error === "invalid_grant");

    section("Cancel, and revocation");
    const started3 = await call("oauth/authorize", "GET", authorizeUrl());
    const id3 = /\/oauth\/consent\/([^/?#]+)$/.exec(started3.headers.get("location") ?? "")?.[1] ?? "";
    const cancelled = await consent.answerMcpConnection({ id: id3, allow: false, scopes: [] });
    const cancelTo = new URL(cancelled.ok ? cancelled.data.url : "http://x/");
    ok("Cancel: back with access_denied", cancelled.ok && cancelTo.searchParams.get("error") === "access_denied" && cancelTo.searchParams.get("state") === "st-1");
    const started4 = await call("oauth/authorize", "GET", authorizeUrl());
    const id4 = /\/oauth\/consent\/([^/?#]+)$/.exec(started4.headers.get("location") ?? "")?.[1] ?? "";
    const allowed4 = await consent.answerMcpConnection({ id: id4, allow: true, scopes: ["leads:read"] });
    const code4 = new URL(allowed4.ok ? allowed4.data.url : "http://x/").searchParams.get("code") ?? "";
    const pair4 = await tokenWith({ grant_type: "authorization_code", code: code4, redirect_uri: redirect, code_verifier: verifier });
    const revoke = await call("oauth/revoke", "POST", "/api/oauth/revoke", form({ client_id: clientId, token: String(pair4.json?.refresh_token) }));
    ok("revoking the refresh token: 200, the connection ended", revoke.status === 200 && (await mcp(String(pair4.json?.access_token))).status === 401);
    const secretClient = String(regSecret.json?.client_id);
    const noSecret = await call("oauth/token", "POST", "/api/oauth/token", form({ client_id: secretClient, grant_type: "refresh_token", refresh_token: "x" }));
    ok("a confidential app without its secret: invalid_client, 401", noSecret.status === 401 && noSecret.json?.error === "invalid_client");
    const basic = await call("oauth/token", "POST", "/api/oauth/token", { ...form({ grant_type: "refresh_token", refresh_token: "x" }), auth: `Basic ${Buffer.from(`${secretClient}:${String(regSecret.json?.client_secret)}`).toString("base64")}` });
    ok("  with it in Basic: past the client check", basic.json?.error === "invalid_grant");

    section("Switched off again");
    await setAccess({ default: false, overrides: { [tenant.id]: false } });
    ok("the token endpoint: 404", (await tokenWith({ grant_type: "refresh_token", refresh_token: r2 })).status === 404);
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
