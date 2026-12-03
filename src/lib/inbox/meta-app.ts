import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { getSecret, getSetting } from "@/lib/platform/settings";
import { siteOrigin } from "@/lib/platform/site-content";
import { tenantById } from "@/lib/tenancy/registry";
import { currentTenant } from "@/lib/tenancy/resolve";
import type { Tenant } from "@/lib/tenancy/state";

/**
 * A WhatsApp Business app number in the Customer inbox (owner, 27 Nov 2026 — Meta's "coexistence"): the business
 * keeps chatting from the app on its phone, and the same number is on the Cloud API through Deskzo's own Meta app.
 *
 *   · Deskzo's Meta app — its id, its Embedded Signup configuration and its secret — is set once, in the console
 *     (Settings › WhatsApp); Meta allows this only to an approved Tech Provider, so until then nothing here works.
 *   · A workspace connects a number with "Connect your WhatsApp Business app": Meta's pop-up, a QR code scanned in
 *     the app, and a code back. `connectBusinessApp` swaps the code for the business's own token, checks the number
 *     with it, subscribes Deskzo's app to its WhatsApp Business account, and keeps it (InboxWhatsAppLink) — no
 *     /register, which would take the number off the phone.
 *   · Meta calls one address for every workspace (src/app/api/inbox/public/meta), so each number is routed to its
 *     workspace by the control plane's WhatsAppNumberRoute, claimed here. A number belongs to one workspace.
 *
 * Messages the business sends from the phone come back as "echoes" (src/lib/inbox/whatsapp.ts parseWebhook), kept as
 * the team's replies, marked as sent from the WhatsApp app.
 */

export const GRAPH = "https://graph.facebook.com/v21.0";
/** The Graph API version Meta's JavaScript SDK is started with, beside GRAPH's. */
export const GRAPH_VERSION = "v21.0";

export type MetaApp = { appId: string; configId: string; appSecret: string; verifyToken: string };

/** Deskzo's Meta app as the console set it, or null while any part is missing (or there is no control plane). */
export async function metaApp(): Promise<MetaApp | null> {
  if (testApp !== undefined) return testApp;
  if (!controlConfigured()) return null;
  const [appId, configId, verifyToken, appSecret] = await Promise.all([
    getSetting("whatsapp.appId"),
    getSetting("whatsapp.configId"),
    getSetting("whatsapp.verifyToken"),
    getSecret("whatsapp.appSecret").catch(() => null),
  ]);
  if (!appId || !configId || !appSecret || !verifyToken) return null;
  return { appId, configId, appSecret, verifyToken };
}

/** What a workspace's settings page needs to open Meta's pop-up — never the secret. */
export async function metaAppForPage(): Promise<{ appId: string; configId: string; version: string } | null> {
  const app = await metaApp().catch(() => null);
  return app ? { appId: app.appId, configId: app.configId, version: GRAPH_VERSION } : null;
}

/** The one address Meta calls for every workspace's connected numbers. */
export const metaWebhookUrl = () => `${siteOrigin()}/api/inbox/public/meta`;

/** A fresh verify token for the console to give Meta. */
export const newVerifyToken = () => randomBytes(24).toString("base64url");

// ─── Meta's Graph API ────────────────────────────────────────────────────────────────────────────

export type GraphCall = { method: "GET" | "POST"; path: string; token?: string; query?: Record<string, string> };
type Graph = (call: GraphCall) => Promise<{ status: number; body: Record<string, unknown> }>;
let testGraph: Graph | null = null;
let testApp: MetaApp | null | undefined = undefined;

/** For the checks: every Graph call goes here instead of to Meta. Null puts Meta back. */
export function setTestMetaGraph(graph: Graph | null) {
  testGraph = graph;
}
/** For the checks: Deskzo's Meta app as given, instead of the console's. Undefined puts the console's back. */
export function setTestMetaApp(app: MetaApp | null | undefined) {
  testApp = app;
}

async function graph(call: GraphCall): Promise<{ status: number; body: Record<string, unknown> }> {
  if (testGraph) return testGraph(call);
  const url = new URL(`${GRAPH}/${call.path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(call.query ?? {})) url.searchParams.set(k, v);
  const response = await fetch(url, {
    method: call.method,
    headers: call.token ? { Authorization: `Bearer ${call.token}` } : {},
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, body };
}

const metaError = (body: Record<string, unknown>, fallback: string) => {
  const e = body.error as { message?: unknown } | undefined;
  return typeof e?.message === "string" && e.message ? e.message.slice(0, 300).replace(/[.\s]+$/, "") : fallback;
};

// ─── Which workspace a number belongs to ─────────────────────────────────────────────────────────

/** The workspace a connected number belongs to, by Meta's phone number ID. */
export async function tenantForPhoneNumber(phoneNumberId: string): Promise<Tenant | null> {
  if (testRoutes) {
    const id = testRoutes.get(phoneNumberId);
    return id ? tenantById(id) : null;
  }
  if (!controlConfigured()) return null;
  const route = await controlDb().whatsAppNumberRoute.findUnique({ where: { phoneNumberId }, select: { tenantId: true } });
  return route ? tenantById(route.tenantId) : null;
}

let testRoutes: Map<string, string> | null = null;
/** For the checks: routes kept here (phone number ID → workspace id) instead of the control plane. Null puts it back. */
export function setTestNumberRoutes(routes: Map<string, string> | null) {
  testRoutes = routes;
}

/** When a number was last heard from — for the console, not for correctness. */
export async function touchNumberRoute(phoneNumberId: string): Promise<void> {
  if (testRoutes || !controlConfigured()) return;
  await controlDb()
    .whatsAppNumberRoute.updateMany({ where: { phoneNumberId }, data: { lastSeenAt: new Date() } })
    .catch(() => {});
}

/**
 * Claims a number for the workspace in hand: inserted if absent, then read back, so of two workspaces claiming it at
 * once exactly one is its owner. Refused when another workspace has it.
 */
export async function claimNumber(phoneNumberId: string, wabaId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const tenant = await currentTenant();
  if (testRoutes) {
    const owner = testRoutes.get(phoneNumberId);
    if (owner && owner !== tenant.id) return { ok: false, error: CLAIMED };
    testRoutes.set(phoneNumberId, tenant.id);
    return { ok: true };
  }
  if (!controlConfigured() || tenant.source !== "control") return { ok: false, error: "This workspace can't connect a WhatsApp Business app number yet — ask Deskzo support." };
  const control = controlDb();
  await control.whatsAppNumberRoute.createMany({ data: [{ phoneNumberId, wabaId, tenantId: tenant.id }], skipDuplicates: true });
  const owner = await control.whatsAppNumberRoute.findUnique({ where: { phoneNumberId }, select: { tenantId: true } });
  if (owner?.tenantId !== tenant.id) return { ok: false, error: CLAIMED };
  await control.whatsAppNumberRoute.update({ where: { phoneNumberId }, data: { wabaId } });
  return { ok: true };
}

const CLAIMED = "This WhatsApp number is connected to another Deskzo workspace. Disconnect it there first, or ask Deskzo support.";

/** Lets a number go when its channel is removed here. */
export async function releaseNumber(phoneNumberId: string): Promise<void> {
  const tenant = await currentTenant();
  if (testRoutes) {
    if (testRoutes.get(phoneNumberId) === tenant.id) testRoutes.delete(phoneNumberId);
    return;
  }
  if (!controlConfigured()) return;
  await controlDb().whatsAppNumberRoute.deleteMany({ where: { phoneNumberId, tenantId: tenant.id } });
}

// ─── Connecting a number ─────────────────────────────────────────────────────────────────────────

/** The token a connected number sends with — its own, from the sign-up — or null for a number set up by hand. */
export async function linkedToken(phoneNumberId: string): Promise<string | null> {
  const link = await db.inboxWhatsAppLink.findFirst({ where: { channel: { phoneNumberId } }, select: { tokenCipher: true } }).catch(() => null);
  if (!link) return null;
  const { decryptSecret } = await import("@/lib/crypto");
  return decryptSecret(link.tokenCipher).catch(() => null);
}

export type ConnectInput = { code: string; phoneNumberId: string; wabaId: string; name: string; ownerUserId: string | null; userId: string };
export type Connected = { channelId: string; displayPhone: string | null; verifiedName: string | null; again: boolean };

/**
 * The pop-up's answer turned into a number in the inbox: the code swapped for the business's token, the number read
 * with it (so a forged id can't be claimed), Deskzo's app subscribed to the account, the number claimed for this
 * workspace, and the channel made — or, for a number already here, its link renewed. The caller has checked who.
 */
export async function connectBusinessApp(input: ConnectInput, defaultSettings: object): Promise<{ ok: true; data: Connected } | { ok: false; error: string }> {
  const app = await metaApp();
  if (!app) return { ok: false, error: "Deskzo's WhatsApp connection isn't set up yet — ask Deskzo support." };
  const code = input.code.trim();
  const phoneNumberId = input.phoneNumberId.trim();
  const wabaId = input.wabaId.trim();
  if (!code || code.length > 2000) return { ok: false, error: "Meta didn't finish the sign-up. Try again." };
  if (!/^\d{6,30}$/.test(phoneNumberId) || !/^\d{6,30}$/.test(wabaId)) return { ok: false, error: "Meta didn't say which number was connected. Try again." };

  const existing = await db.inboxChannel.findFirst({ where: { phoneNumberId }, select: { id: true, kind: true, appLink: { select: { id: true } } } }).catch(() => {
    throw new Error("This workspace isn't ready for WhatsApp Business app numbers yet — try again in a few minutes.");
  });
  if (existing && existing.kind !== "WHATSAPP") return { ok: false, error: "That number is already in the inbox." };
  if (existing && !existing.appLink) return { ok: false, error: "That number is already in the inbox, set up by hand. Remove it there first, then connect it from the app." };

  // The code is good for one swap, within minutes.
  const swap = await graph({ method: "GET", path: "oauth/access_token", query: { client_id: app.appId, client_secret: app.appSecret, code } });
  const token = typeof swap.body.access_token === "string" ? swap.body.access_token : "";
  if (swap.status !== 200 || !token) return { ok: false, error: `Meta didn't accept the sign-up: ${metaError(swap.body, `it answered ${swap.status}`)}. Try again.` };
  return keepLinkedNumber({ token, phoneNumberId, wabaId, name: input.name, ownerUserId: input.ownerUserId, userId: input.userId, existing }, defaultSettings);
}

/**
 * A number in the inbox with a token in hand — the sign-up's, or (src/actions/platform/console-whatsapp.ts) one an owner
 * pasted for Meta's test number, so App Review's recording can show messages arriving: the number read with the token
 * (so a forged id can't be claimed), Deskzo's app subscribed to its account, the number claimed for this workspace,
 * and the channel made or its link renewed. Inside the workspace (runAsTenant).
 */
export async function linkNumberWithToken(
  input: { token: string; phoneNumberId: string; wabaId: string; name: string; userId: string | null },
  defaultSettings: object,
): Promise<{ ok: true; data: Connected } | { ok: false; error: string }> {
  const phoneNumberId = input.phoneNumberId.trim();
  const wabaId = input.wabaId.trim();
  const token = input.token.trim();
  if (!/^\d{6,30}$/.test(phoneNumberId) || !/^\d{6,30}$/.test(wabaId)) return { ok: false, error: "The phone number ID and the WhatsApp account ID are digits only, from Meta's Try it out page." };
  if (token.length < 20 || token.length > 2000 || /\s/.test(token)) return { ok: false, error: "That doesn't look like a Meta access token." };
  const existing = await db.inboxChannel.findFirst({ where: { phoneNumberId }, select: { id: true, kind: true, appLink: { select: { id: true } } } });
  if (existing && existing.kind !== "WHATSAPP") return { ok: false, error: "That number is already in the inbox." };
  if (existing && !existing.appLink) return { ok: false, error: "That number is already in this workspace's inbox, set up by hand. Remove it there first." };
  return keepLinkedNumber({ token, phoneNumberId, wabaId, name: input.name, ownerUserId: null, userId: input.userId, existing }, defaultSettings);
}

async function keepLinkedNumber(
  input: { token: string; phoneNumberId: string; wabaId: string; name: string; ownerUserId: string | null; userId: string | null; existing: { id: string } | null },
  defaultSettings: object,
): Promise<{ ok: true; data: Connected } | { ok: false; error: string }> {
  const { token, phoneNumberId, wabaId, existing } = input;
  // The number, read with the business's own token: it must be theirs.
  const number = await graph({ method: "GET", path: phoneNumberId, token, query: { fields: "display_phone_number,verified_name" } });
  if (number.status !== 200) return { ok: false, error: `Meta wouldn't show the number: ${metaError(number.body, `it answered ${number.status}`)}.` };
  const displayPhone = typeof number.body.display_phone_number === "string" ? number.body.display_phone_number.slice(0, 30) : null;
  const verifiedName = typeof number.body.verified_name === "string" ? number.body.verified_name.slice(0, 120) : null;

  // Meta's calls about the account come to Deskzo's app.
  const subscribed = await graph({ method: "POST", path: `${wabaId}/subscribed_apps`, token });
  if (subscribed.status !== 200) return { ok: false, error: `Meta wouldn't send the number's messages to Deskzo: ${metaError(subscribed.body, `it answered ${subscribed.status}`)}.` };

  const claimed = await claimNumber(phoneNumberId, wabaId);
  if (!claimed.ok) return claimed;

  const tokenCipher = await encryptSecret(token);
  const name = input.name.replace(/\s+/g, " ").trim().slice(0, 80) || verifiedName || "WhatsApp";
  try {
    const channelId = await db.$transaction(async (tx) => {
      const channel = existing
        ? await tx.inboxChannel.update({ where: { id: existing.id }, data: { active: true, ...(displayPhone ? { displayPhone } : {}) }, select: { id: true } })
        : await tx.inboxChannel.create({
            data: { kind: "WHATSAPP", name, phoneNumberId, displayPhone, ownerUserId: input.ownerUserId, settings: defaultSettings, createdById: input.userId ?? undefined },
            select: { id: true },
          });
      await tx.inboxWhatsAppLink.upsert({
        where: { channelId: channel.id },
        create: { channelId: channel.id, wabaId, tokenCipher, connectedById: input.userId },
        update: { wabaId, tokenCipher, connectedById: input.userId, connectedAt: new Date() },
      });
      return channel.id;
    });
    return { ok: true, data: { channelId, displayPhone, verifiedName, again: !!existing } };
  } catch (err) {
    // Not kept here: the route claimed a moment ago goes too, unless the number was already here.
    if (!existing) await releaseNumber(phoneNumberId).catch(() => {});
    throw err;
  }
}
