import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { recordAudit } from "@/lib/audit";
import { ApiError, checkKeyForHook, type HookKeyRow } from "@/lib/api/handler";
import type { ApiActor } from "@/lib/api/actor";
import { needModule } from "@/lib/api/v1/shared";
import { hookCreateSchema } from "@/lib/api/v1/schemas";
import { integrationOffMessage, integrationSwitchedOn } from "@/lib/integrations/switches";
import { requestWakeHere } from "@/lib/automate/wake";
import { HOOK_LIMITS, hookEventOf, type HookEventKey } from "@/lib/api/hooks/events";
import { occurrenceFor, type HookOccurrence } from "@/lib/api/hooks/payload";

/**
 * REST hooks (owner, 4 Dec 2026 — "connect Deskzo to Zapier with instant triggers"): an outside app subscribes an
 * address to one kind of event with an API key, and each one is posted there as it happens (src/lib/api/hooks/
 * deliver.ts). The way Zapier's instant triggers work; any app that can take a webhook can use it.
 *
 *   · POST /api/v1/hooks subscribes; DELETE /api/v1/hooks/{id} unsubscribes; GET /api/v1/hooks lists the key's own.
 *     A key sees and removes only the hooks it made.
 *   · Subscribing needs the scope that reads the event's records (leads:read for a lead's), and the module open to the
 *     key's person. Each post is the record as that person reads it — never more.
 *   · Each hook has its own signing secret, given once when it is made and kept encrypted.
 *   · Settings › Integrations › Zapier switched off: subscribing is refused and nothing is posted.
 *
 * Zapier is the integration's switch ("zapier", src/lib/integrations/catalogue.ts): these hooks are what it is.
 */

export const HOOKS_INTEGRATION = "zapier";

const hookSelect = {
  id: true,
  event: true,
  targetUrl: true,
  secretEnc: true,
  source: true,
  status: true,
  disabledReason: true,
  lastDeliveryAt: true,
  lastDeliveryOk: true,
  lastDeliveryStatus: true,
  createdAt: true,
} as const satisfies Prisma.ApiHookSelect;

type HookRow = Prisma.ApiHookGetPayload<{ select: typeof hookSelect }>;

/** A hook as the API answers it. The secret only when it is made (or asked for again by the same key, subscribing again). */
export async function hookOut(row: HookRow, withSecret = false) {
  return {
    id: row.id,
    event: row.event,
    target_url: row.targetUrl,
    status: row.status === "ACTIVE" ? "active" : "disabled",
    disabled_reason: row.disabledReason,
    source: row.source,
    last_delivery: row.lastDeliveryAt ? { at: row.lastDeliveryAt.toISOString(), ok: row.lastDeliveryOk === true, status: row.lastDeliveryStatus } : null,
    created_at: row.createdAt.toISOString(),
    ...(withSecret ? { secret: await decryptSecret(row.secretEnc) } : {}),
  };
}

/** An address a hook may post to: https, a host, no sign-in in it. Where it resolves to is checked on every post. */
export function targetProblem(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "target_url isn't an address.";
  }
  if (url.protocol !== "https:") return "target_url must be an https address.";
  if (url.username || url.password) return "target_url can't carry a username or password.";
  if (!url.hostname.includes(".")) return "target_url needs a full host name.";
  return null;
}

/** "zapier" when Zapier's own hook address, else "other". */
export const sourceOf = (targetUrl: string): "zapier" | "other" => {
  try {
    return /(^|\.)zapier\.com$/i.test(new URL(targetUrl).hostname) ? "zapier" : "other";
  } catch {
    return "other";
  }
};

async function keyRowOf(actor: ApiActor) {
  const key = await db.apiKey.findUnique({ where: { keyId: actor.keyId }, select: { id: true } });
  if (!key) throw new ApiError(401, "unauthorized", "The API key is missing, wrong, expired or revoked.");
  return key;
}

/** POST /api/v1/hooks — inside the key's API call (src/lib/api/handler.ts). The same event and address again: that hook. */
export async function subscribeHook(actor: ApiActor, body: Record<string, unknown>): Promise<{ created: boolean; hook: Awaited<ReturnType<typeof hookOut>> }> {
  if (!(await integrationSwitchedOn(HOOKS_INTEGRATION))) throw new ApiError(403, "integration_off", await integrationOffMessage(HOOKS_INTEGRATION));
  const input = hookCreateSchema.parse(body);
  const kind = hookEventOf(input.event)!;
  if (!actor.scopes.includes(kind.scope)) {
    throw new ApiError(403, "insufficient_scope", `Hearing about ${kind.key} needs the ${kind.scope} scope. Give it that in Settings › Developers & API, or make a key that has it.`);
  }
  await needModule(kind.module, actor.userId, kind.moduleName);
  const problem = targetProblem(input.target_url);
  if (problem) throw new ApiError(400, "invalid_request", problem, { target_url: problem });

  const key = await keyRowOf(actor);
  const same = await db.apiHook.findFirst({ where: { apiKeyId: key.id, event: kind.key, targetUrl: input.target_url, status: "ACTIVE" }, select: hookSelect });
  if (same) return { created: false, hook: await hookOut(same, true) };

  const [mine, all] = await Promise.all([db.apiHook.count({ where: { apiKeyId: key.id, status: "ACTIVE" } }), db.apiHook.count({ where: { status: "ACTIVE" } })]);
  if (mine >= HOOK_LIMITS.perKey) throw new ApiError(422, "refused", `This key has ${HOOK_LIMITS.perKey} hooks already — unsubscribe one it no longer needs first.`);
  if (all >= HOOK_LIMITS.perWorkspace) throw new ApiError(422, "refused", `This workspace has ${HOOK_LIMITS.perWorkspace} hooks already — remove some in Settings › Developers & API first.`);

  const secret = `dzh_${randomBytes(24).toString("base64url")}`;
  const row = await db.apiHook.create({
    data: { apiKeyId: key.id, event: kind.key, targetUrl: input.target_url, secretEnc: await encryptSecret(secret), source: sourceOf(input.target_url) },
    select: hookSelect,
  });
  await recordAudit({ userId: actor.userId, action: "CREATE", entityType: "ApiHook", entityId: row.id, entityLabel: `Webhook subscription to ${kind.key}, posting to ${hostOf(row.targetUrl)}` });
  // The platform worker looks in on this workspace from now on (src/lib/api/hooks/deliver.ts → hooksNextDueAt): a new
  // contact or company asks for no wake of its own.
  await requestWakeHere();
  return { created: true, hook: await hookOut(row, true) };
}

/** DELETE /api/v1/hooks/{id} — only a hook this key made; any other, not found. Always allowed, switched off or not. */
export async function unsubscribeHook(actor: ApiActor, id: string): Promise<{ id: string; removed: true }> {
  const key = await keyRowOf(actor);
  const hook = await db.apiHook.findFirst({ where: { id: String(id ?? ""), apiKeyId: key.id }, select: { id: true, event: true, targetUrl: true } });
  if (!hook) throw new ApiError(404, "not_found", "No hook by that id was made with this key.");
  await db.apiHook.delete({ where: { id: hook.id } });
  await recordAudit({ userId: actor.userId, action: "DELETE", entityType: "ApiHook", entityId: hook.id, entityLabel: `Webhook subscription to ${hook.event}, posting to ${hostOf(hook.targetUrl)}, unsubscribed` });
  return { id: hook.id, removed: true };
}

/** GET /api/v1/hooks — this key's own, newest first. */
export async function listHooks(actor: ApiActor) {
  const key = await keyRowOf(actor);
  const rows = await db.apiHook.findMany({ where: { apiKeyId: key.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: HOOK_LIMITS.perKey * 2, select: hookSelect });
  return Promise.all(rows.map((r) => hookOut(r)));
}

/**
 * GET /api/v1/events?event=… — the most recent of a kind, newest first, as the hooks post them, each by its stable id:
 * a Zap's sample, or a polling trigger for an app that can't take hooks. Automate's events are kept 30 days; a contact or
 * company is listed by when it was made. Only what reaches the key's person.
 */
export async function recentOccurrences(actor: ApiActor, event: string | null, limit: number): Promise<HookOccurrence[]> {
  const kind = hookEventOf(event);
  if (!kind) throw new ApiError(400, "invalid_request", "event is one of lead.created, lead.stage_changed, lead.won, contact.created, company.created, ticket.created, invoice.paid.", { event: "Unknown event." });
  if (!actor.scopes.includes(kind.scope)) throw new ApiError(403, "insufficient_scope", `Reading ${kind.key} needs the ${kind.scope} scope.`);
  await needModule(kind.module, actor.userId, kind.moduleName);
  const want = Math.max(1, Math.min(HOOK_LIMITS.recentMax, Math.floor(limit) || 3));
  // Read a few more than wanted: some won't reach the key's person.
  const take = Math.min(200, want * 4);
  const sources: { id: string; event: HookEventKey; recordId: string; payload: unknown; occurredAt: Date }[] =
    kind.from === "automate"
      ? (
          await db.automationEvent.findMany({ where: { type: kind.key }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take, select: { id: true, recordId: true, payload: true, occurredAt: true } })
        ).map((e) => ({ id: e.id, event: kind.key, recordId: e.recordId ?? "", payload: e.payload, occurredAt: e.occurredAt }))
      : (kind.record === "contact"
          ? await db.contact.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, select: { id: true, createdAt: true } })
          : await db.company.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, select: { id: true, createdAt: true } })
        ).map((r) => ({ id: r.id, event: kind.key, recordId: r.id, payload: {}, occurredAt: r.createdAt }));
  const out: HookOccurrence[] = [];
  for (const source of sources) {
    const one = await occurrenceFor(source, actor);
    if (one) out.push(one);
    if (out.length >= want) break;
  }
  return out;
}

export const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return "an address";
  }
};

// ─── Who a hook acts as, when it posts ──────────────────────────────────────────────────────────

export const hookKeySelect = {
  id: true,
  keyId: true,
  name: true,
  scopes: true,
  createdAt: true,
  expiresAt: true,
  revokedAt: true,
  user: { select: { id: true, name: true, email: true, role: true, isSuperAdmin: true, active: true, kind: true, lockedAt: true, lockedUntil: true } },
} as const satisfies Prisma.ApiKeySelect;

/** Who a hook's posts are read as: its key's person, the key checked at the API's door (src/lib/api/handler.ts). */
export function hookActor(key: HookKeyRow, event: HookEventKey, now = new Date()) {
  return checkKeyForHook(key, hookEventOf(event)?.scope ?? "leads:read", now);
}

/** Stops a hook for good — its pending posts given up too. It stays listed, with why, until somebody removes it. */
export async function disableHook(hookId: string, reason: string, now = new Date()): Promise<void> {
  await db.apiHook.updateMany({ where: { id: hookId, status: "ACTIVE" }, data: { status: "DISABLED", disabledAt: now, disabledReason: reason.slice(0, 300) } });
  await db.apiHookDelivery.updateMany({ where: { hookId, status: "PENDING" }, data: { status: "FAILED", lastError: `Not sent: ${reason}`.slice(0, 500), finishedAt: now, lockedUntil: null } });
}
