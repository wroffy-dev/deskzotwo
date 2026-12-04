import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { digestSecret } from "@/lib/crypto";
import { keyExpiry } from "@/lib/api/key-lifetime";
import { API_SCOPE_KEYS, isApiScope, type ApiScope } from "@/lib/api/scopes";

/**
 * OAuth for the MCP server (owner, 4 Dec 2026: "add OAuth so the claude.ai connector works"). claude.ai's connectors,
 * and any assistant that follows the MCP authorization specification, connect to a workspace this way instead of with
 * a pasted API key:
 *
 *   1. /api/mcp answers 401 with where its description is (RFC 9728): /.well-known/oauth-protected-resource names this
 *      workspace as its own authorization server, whose description (RFC 8414) is /.well-known/oauth-authorization-server.
 *   2. The app registers itself (RFC 7591, /api/oauth/register): its name and the addresses it may be sent back to.
 *   3. It sends the person to /api/oauth/authorize (PKCE, S256 only), which keeps the request and opens
 *      /oauth/consent/<id> — after signing in, as any page. They see the app, where it sends them back to and what it
 *      asks, choose what it may touch, and Allow or Cancel. Only somebody who may use the API ("api.manage") can allow.
 *   4. Allowed, it gets a code, good once and for five minutes, and changes it at /api/oauth/token for an access token
 *      (an hour) and a refresh token (60 days, good once: each use gives a new pair, and one used twice revokes the
 *      connection — somebody copied it).
 *
 * Each connection is an API key (`ApiKey.oauthClientId`) acting as the person who allowed it, with the scopes they
 * chose: the MCP server checks an access token exactly as a key (src/lib/api/handler.ts `checkApiKey`) — the person
 * still allowed in, still able to use the API, the rate — and Settings › Developers & API lists and revokes it with
 * the keys. Like a key, it ends a year after it was made at the latest.
 *
 * Tokens are only for the MCP server: the public API (/api/v1) takes keys alone.
 */

export const ACCESS_TTL_S = 3600;
export const REFRESH_TTL_MS = 60 * 86_400_000;
export const REQUEST_TTL_MS = 15 * 60_000;
export const CODE_TTL_MS = 5 * 60_000;

const ACCESS_ID = /^dzo_[0-9a-f]{20}$/;
const REFRESH_ID = /^dzr_[0-9a-f]{20}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;

export class OAuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

// ─── Small pieces ────────────────────────────────────────────────────────────────────────────────

const random = (bytes: number) => randomBytes(bytes).toString("base64url");

/** Equal strings, in constant time. */
export function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** PKCE: the verifier sent now hashes to the challenge sent at the start. RFC 7636: 43–128 unreserved characters. */
export function pkceMatches(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  return sameText(createHash("sha256").update(verifier).digest("base64url"), challenge);
}

/** Space-separated scopes, kept only where they are the API's; in the API's order. */
export function scopesFrom(text: unknown): ApiScope[] {
  const asked = new Set(String(text ?? "").split(/\s+/).filter(isApiScope));
  return API_SCOPE_KEYS.filter((s) => asked.has(s));
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const NEVER_SCHEMES = new Set(["javascript:", "data:", "file:", "vbscript:", "blob:", "about:", "ftp:", "ws:", "wss:"]);

/** Why an address an app asks to be sent back to won't do — null when it will (RFC 8252: https, loopback http, or an app's own scheme). */
export function redirectProblem(uri: string): string | null {
  if (uri.length > 500) return "is too long";
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return "isn't an address";
  }
  if (url.hash) return "has a fragment";
  if (url.username || url.password) return "carries a user name or password";
  if (NEVER_SCHEMES.has(url.protocol)) return `can't be ${url.protocol}`;
  if (url.protocol === "http:" && !LOOPBACK.has(url.hostname)) return "must be https, or http to this computer (localhost)";
  if (url.protocol === "https:" && !url.hostname) return "has no host";
  return null;
}

/** The address sent now is one the app registered: the same, or — for http to this computer — the same but its port (RFC 8252 §7.3). */
export function redirectRegistered(registered: readonly string[], uri: string): boolean {
  if (registered.includes(uri)) return true;
  let asked: URL;
  try {
    asked = new URL(uri);
  } catch {
    return false;
  }
  if (asked.protocol !== "http:" || !LOOPBACK.has(asked.hostname)) return false;
  return registered.some((r) => {
    try {
      const u = new URL(r);
      return u.protocol === "http:" && u.hostname === asked.hostname && u.pathname === asked.pathname && u.search === asked.search;
    } catch {
      return false;
    }
  });
}

/** Where a person is sent back, with what to tell the app. */
export function backTo(redirectUri: string, params: Record<string, string | null | undefined>): string {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined) url.searchParams.set(k, v);
  return url.toString();
}

// ─── Registration (RFC 7591) ─────────────────────────────────────────────────────────────────────

/** Registrations one address may make in an hour, and the most apps that never connected kept for a week. */
export const REGISTRATIONS_PER_HOUR = 20;
const UNUSED_KEPT_MS = 7 * 86_400_000;

export type Registration = { client_id: string; client_secret?: string; client_id_issued_at: number; client_secret_expires_at: number; client_name: string; redirect_uris: string[]; token_endpoint_auth_method: string; grant_types: string[]; response_types: string[]; scope: string };

export async function registerClient(body: Record<string, unknown>, ip: string | null, now = new Date()): Promise<Registration> {
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (!uris.length || uris.length > 10) throw new OAuthError("invalid_redirect_uri", "Give one to ten redirect_uris.");
  for (const u of uris) {
    const problem = redirectProblem(u);
    if (problem) throw new OAuthError("invalid_redirect_uri", `The redirect address ${u} ${problem}.`);
  }
  const method = typeof body.token_endpoint_auth_method === "string" ? body.token_endpoint_auth_method : "client_secret_post";
  if (!["none", "client_secret_post", "client_secret_basic"].includes(method)) throw new OAuthError("invalid_client_metadata", "token_endpoint_auth_method is none, client_secret_post or client_secret_basic.");
  const grants = Array.isArray(body.grant_types) ? body.grant_types : ["authorization_code", "refresh_token"];
  if (grants.some((g) => g !== "authorization_code" && g !== "refresh_token")) throw new OAuthError("invalid_client_metadata", "Only the authorization_code and refresh_token grants are offered.");
  const responses = Array.isArray(body.response_types) ? body.response_types : ["code"];
  if (responses.some((r) => r !== "code")) throw new OAuthError("invalid_client_metadata", "Only the code response type is offered.");
  const name = (typeof body.client_name === "string" ? body.client_name : "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, 80) || "An AI assistant";
  const uri = typeof body.client_uri === "string" && /^https:\/\//.test(body.client_uri) ? body.client_uri.slice(0, 300) : null;

  if (ip) {
    const recent = await db.oAuthClient.count({ where: { registeredIp: ip, createdAt: { gt: new Date(now.getTime() - 3_600_000) } } });
    if (recent >= REGISTRATIONS_PER_HOUR) throw new OAuthError("too_many_registrations", "Too many apps registered from this address — try again in an hour.", 429);
  }
  // Apps that registered and never connected anyone don't pile up.
  await db.oAuthClient.deleteMany({ where: { lastUsedAt: null, createdAt: { lt: new Date(now.getTime() - UNUSED_KEPT_MS) }, keys: { none: {} } } });

  const clientId = `dzc_${randomBytes(12).toString("hex")}`;
  const secret = method === "none" ? null : `dzcs_${random(32)}`;
  await db.oAuthClient.create({ data: { clientId, secretDigest: secret ? await digestSecret(secret) : null, name, uri, redirectUris: uris, registeredIp: ip }, select: { id: true } });
  return {
    client_id: clientId,
    ...(secret ? { client_secret: secret } : {}),
    client_id_issued_at: Math.floor(now.getTime() / 1000),
    client_secret_expires_at: 0,
    client_name: name,
    redirect_uris: uris,
    token_endpoint_auth_method: method,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    scope: API_SCOPE_KEYS.join(" "),
  };
}

// ─── Authorization ───────────────────────────────────────────────────────────────────────────────

export type AuthorizeOutcome = { kind: "consent"; requestId: string } | { kind: "back"; url: string } | { kind: "refused"; message: string };

/**
 * /api/oauth/authorize's query, checked. An unknown app or an address it didn't register is told to the person, never
 * sent anywhere (RFC 6749 §4.1.2.1); anything else wrong goes back to the app as an error.
 */
export async function startAuthorization(q: URLSearchParams, issuer: string, mcpResource: string, now = new Date()): Promise<AuthorizeOutcome> {
  const client = await db.oAuthClient.findUnique({ where: { clientId: q.get("client_id") ?? "" }, select: { id: true, redirectUris: true } });
  if (!client) return { kind: "refused", message: "The app asking to connect isn't registered with this workspace. Start again from the app." };
  const asked = q.get("redirect_uri");
  const redirectUri = asked ?? (client.redirectUris.length === 1 ? client.redirectUris[0]! : null);
  if (!redirectUri || !redirectRegistered(client.redirectUris, redirectUri)) return { kind: "refused", message: "The app asked to send you back to an address it didn't register. Start again from the app." };
  const state = q.get("state");
  const fail = (error: string, description: string): AuthorizeOutcome => ({ kind: "back", url: backTo(redirectUri, { error, error_description: description, state, iss: issuer }) });

  if (q.get("response_type") !== "code") return fail("unsupported_response_type", "Only response_type=code.");
  const challenge = q.get("code_challenge") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || q.get("code_challenge_method") !== "S256") return fail("invalid_request", "PKCE with S256 is required.");
  const resource = q.get("resource");
  if (resource && resource.replace(/\/$/, "") !== mcpResource && resource.replace(/\/$/, "") !== issuer) return fail("invalid_target", "That resource isn't this workspace's MCP server.");
  if (state && state.length > 1000) return fail("invalid_request", "state is too long.");

  await db.oAuthRequest.deleteMany({ where: { expiresAt: { lt: now } } });
  const made = await db.oAuthRequest.create({
    data: { clientId: client.id, redirectUri, state, codeChallenge: challenge, scopes: scopesFrom(q.get("scope")), resource, issuer, expiresAt: new Date(now.getTime() + REQUEST_TTL_MS) },
    select: { id: true },
  });
  return { kind: "consent", requestId: made.id };
}

/** A request still waiting for the person, with what the consent page shows. */
export async function pendingRequest(id: string, now = new Date()) {
  const row = await db.oAuthRequest.findUnique({
    where: { id },
    select: { id: true, redirectUri: true, scopes: true, issuer: true, expiresAt: true, decidedAt: true, client: { select: { name: true, uri: true } } },
  });
  if (!row || row.decidedAt || row.expiresAt <= now) return null;
  return row;
}

/**
 * The person's answer: Cancel, or Allow with the scopes they chose. Returns where to send them — the app's address
 * with a code, or with access_denied. Whether they may allow at all is the caller's (src/actions/mcp-oauth.ts).
 */
export async function decide(id: string, userId: string, answer: { allow: boolean; scopes: string[] }, now = new Date()): Promise<string> {
  const row = await db.oAuthRequest.findUnique({ where: { id }, select: { redirectUri: true, state: true, issuer: true, expiresAt: true, decidedAt: true } });
  if (!row || row.decidedAt || row.expiresAt <= now) throw new OAuthError("expired", "This request has expired or was already answered. Start again from the app.");
  if (!answer.allow) {
    const done = await db.oAuthRequest.updateMany({ where: { id, decidedAt: null }, data: { decidedAt: now, userId } });
    if (!done.count) throw new OAuthError("expired", "This request was already answered.");
    return backTo(row.redirectUri, { error: "access_denied", error_description: "The person declined.", state: row.state, iss: row.issuer });
  }
  const scopes = API_SCOPE_KEYS.filter((s) => answer.scopes.includes(s));
  if (!scopes.length) throw new OAuthError("no_scopes", "Choose at least one thing the assistant may touch.");
  const code = random(32);
  const done = await db.oAuthRequest.updateMany({
    where: { id, decidedAt: null },
    data: { decidedAt: now, userId, grantedScopes: scopes, codeDigest: await digestSecret(`code:${code}`), expiresAt: new Date(now.getTime() + CODE_TTL_MS) },
  });
  if (!done.count) throw new OAuthError("expired", "This request was already answered.");
  return backTo(row.redirectUri, { code, state: row.state, iss: row.issuer });
}

// ─── Tokens ──────────────────────────────────────────────────────────────────────────────────────

export type TokenAnswer = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };

type Client = { id: string; clientId: string; secretDigest: string | null; name: string };

/** The app calling the token endpoint, by its id and — where it was given one — its secret (Basic or in the body). */
export async function authenticateClient(form: URLSearchParams, authorization: string | null): Promise<Client> {
  let id = form.get("client_id");
  let secret = form.get("client_secret");
  const basic = /^basic\s+(\S+)$/i.exec(authorization ?? "");
  if (basic) {
    const [u, p] = Buffer.from(basic[1]!, "base64").toString("utf8").split(":");
    id = decodeURIComponent(u ?? "");
    secret = decodeURIComponent(p ?? "");
  }
  const client = id ? await db.oAuthClient.findUnique({ where: { clientId: id }, select: { id: true, clientId: true, secretDigest: true, name: true } }) : null;
  if (!client) throw new OAuthError("invalid_client", "Unknown client.", 401);
  if (client.secretDigest) {
    if (!secret || !sameText(await digestSecret(secret), client.secretDigest)) throw new OAuthError("invalid_client", "The client's secret is wrong.", 401);
  }
  return client;
}

async function issuePair(apiKeyId: string, now: Date, scopes: string[], keyEnds: Date): Promise<TokenAnswer> {
  const access = { id: `dzo_${randomBytes(10).toString("hex")}`, secret: random(32) };
  const refresh = { id: `dzr_${randomBytes(10).toString("hex")}`, secret: random(32) };
  const accessEnds = new Date(Math.min(now.getTime() + ACCESS_TTL_S * 1000, keyEnds.getTime()));
  const refreshEnds = new Date(Math.min(now.getTime() + REFRESH_TTL_MS, keyEnds.getTime()));
  await db.oAuthToken.createMany({
    data: [
      { tokenId: access.id, kind: "ACCESS", secretDigest: await digestSecret(access.secret), apiKeyId, expiresAt: accessEnds },
      { tokenId: refresh.id, kind: "REFRESH", secretDigest: await digestSecret(refresh.secret), apiKeyId, expiresAt: refreshEnds },
    ],
  });
  await db.oAuthToken.deleteMany({ where: { apiKeyId, expiresAt: { lt: now } } });
  return { access_token: `${access.id}.${access.secret}`, token_type: "Bearer", expires_in: Math.max(1, Math.round((accessEnds.getTime() - now.getTime()) / 1000)), refresh_token: `${refresh.id}.${refresh.secret}`, scope: scopes.join(" ") };
}

/** grant_type=authorization_code: the code, once, by the app it was given to, with the same address and the PKCE verifier. */
export async function exchangeCode(client: Client, form: URLSearchParams, now = new Date()): Promise<TokenAnswer> {
  const code = form.get("code") ?? "";
  if (!SECRET.test(code)) throw new OAuthError("invalid_grant", "The code isn't valid.");
  const row = await db.oAuthRequest.findUnique({ where: { codeDigest: await digestSecret(`code:${code}`) } });
  if (!row || row.clientId !== client.id) throw new OAuthError("invalid_grant", "The code isn't valid.");
  if (row.usedAt) {
    // Tried twice: whatever the first use made is revoked (RFC 6749 §4.1.2).
    if (row.apiKeyId) await db.apiKey.updateMany({ where: { id: row.apiKeyId, revokedAt: null }, data: { revokedAt: now } });
    throw new OAuthError("invalid_grant", "The code was used already.");
  }
  if (row.expiresAt <= now || !row.userId) throw new OAuthError("invalid_grant", "The code has expired.");
  const redirect = form.get("redirect_uri");
  if (redirect !== null && redirect !== row.redirectUri) throw new OAuthError("invalid_grant", "redirect_uri isn't the one the code was given for.");
  if (!pkceMatches(form.get("code_verifier") ?? "", row.codeChallenge)) throw new OAuthError("invalid_grant", "The PKCE code_verifier doesn't match.");
  const claimed = await db.oAuthRequest.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
  if (!claimed.count) throw new OAuthError("invalid_grant", "The code was used already.");

  const key = await db.apiKey.create({
    data: {
      name: client.name.slice(0, 80),
      keyId: `dzk_${randomBytes(10).toString("hex")}`,
      // Nobody holds this secret: the connection is used through its tokens.
      secretDigest: await digestSecret(`unused:${random(32)}`),
      scopes: row.grantedScopes,
      userId: row.userId,
      oauthClientId: client.id,
    },
    select: { id: true, createdAt: true, expiresAt: true },
  });
  await db.oAuthRequest.update({ where: { id: row.id }, data: { apiKeyId: key.id } });
  await db.oAuthClient.update({ where: { id: client.id }, data: { lastUsedAt: now } });
  return issuePair(key.id, now, row.grantedScopes, keyExpiry(key));
}

/** grant_type=refresh_token: a new pair for the old refresh token, which then ends. Used twice, the connection ends. */
export async function refresh(client: Client, form: URLSearchParams, now = new Date()): Promise<TokenAnswer> {
  const [id, secret, extra] = (form.get("refresh_token") ?? "").split(".");
  if (extra !== undefined || !id || !secret || !REFRESH_ID.test(id) || !SECRET.test(secret)) throw new OAuthError("invalid_grant", "The refresh token isn't valid.");
  const row = await db.oAuthToken.findUnique({ where: { tokenId: id }, select: { id: true, kind: true, secretDigest: true, expiresAt: true, usedAt: true, apiKey: { select: { id: true, scopes: true, revokedAt: true, createdAt: true, expiresAt: true, oauthClientId: true } } } });
  if (!row || row.kind !== "REFRESH" || !sameText(await digestSecret(secret), row.secretDigest) || row.apiKey.oauthClientId !== client.id) throw new OAuthError("invalid_grant", "The refresh token isn't valid.");
  if (row.usedAt) {
    await db.apiKey.updateMany({ where: { id: row.apiKey.id, revokedAt: null }, data: { revokedAt: now } });
    throw new OAuthError("invalid_grant", "The refresh token was used already — the connection has been ended. Connect again.");
  }
  const ends = keyExpiry(row.apiKey);
  if (row.expiresAt <= now || row.apiKey.revokedAt || ends <= now) throw new OAuthError("invalid_grant", "The connection has ended. Connect again.");
  const claimed = await db.oAuthToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
  if (!claimed.count) throw new OAuthError("invalid_grant", "The refresh token was used already.");
  await db.oAuthClient.update({ where: { id: client.id }, data: { lastUsedAt: now } });
  return issuePair(row.apiKey.id, now, row.apiKey.scopes, ends);
}

/** RFC 7009: a refresh token ends its connection; an access token only itself. Unknown tokens are no error. */
export async function revokeToken(client: Client, token: string, now = new Date()): Promise<void> {
  const [id, secret] = token.split(".");
  if (!id || !secret || !(ACCESS_ID.test(id) || REFRESH_ID.test(id))) return;
  const row = await db.oAuthToken.findUnique({ where: { tokenId: id }, select: { id: true, kind: true, secretDigest: true, apiKey: { select: { id: true, oauthClientId: true } } } });
  if (!row || row.apiKey.oauthClientId !== client.id || !sameText(await digestSecret(secret), row.secretDigest)) return;
  if (row.kind === "REFRESH") await db.apiKey.updateMany({ where: { id: row.apiKey.id, revokedAt: null }, data: { revokedAt: now } });
  else await db.oAuthToken.delete({ where: { id: row.id } });
}

/** `Bearer dzo_….<secret>` read back, or null. */
export function parseAccessToken(header: string | null): { id: string; secret: string } | null {
  const match = /^bearer\s+(\S+)$/i.exec(String(header ?? "").trim());
  if (!match) return null;
  const [id, secret, extra] = match[1]!.split(".");
  if (extra !== undefined || !id || !secret || !ACCESS_ID.test(id) || !SECRET.test(secret)) return null;
  return { id, secret };
}
