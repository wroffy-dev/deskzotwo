"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/session";
import { hookEventOf } from "@/lib/api/hooks/events";
import { hostOf } from "@/lib/api/hooks/server";
import { integrationSwitchedOn } from "@/lib/integrations/switches";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › Developers & API › Webhook subscriptions (owner, 4 Dec 2026 — Zapier; src/lib/api/hooks): every REST hook
 * made with a key — Zapier's instant triggers and any other app's — with where it posts, when it last did and whether
 * that worked, and a way to revoke it. Revoking deletes it: nothing more is posted, and Zapier subscribes again when the
 * Zap is next turned on.
 *
 * Who sees which, as with the keys themselves (src/actions/api-keys.ts): a key's maker, theirs; whoever manages security
 * or the workspace's settings, everybody's.
 */

export type ApiHookRow = {
  id: string;
  event: string;
  eventLabel: string;
  /** The receiving address's host, and the address with most of its path hidden — a hook address is itself a secret. */
  host: string;
  address: string;
  source: string;
  status: "active" | "disabled";
  disabledReason: string | null;
  createdAt: string;
  key: { name: string; keyId: string };
  owner: { id: string; name: string };
  mine: boolean;
  last: { at: string; ok: boolean; status: number | null; error: string | null } | null;
  /** The last seven days' posts. */
  week: { sent: number; failed: number; waiting: number };
};

async function keeper() {
  const user = await requireUser();
  const [makes, security, settings] = await Promise.all([can(user.id, "api.manage"), can(user.id, "security.manage"), can(user.id, "settings.manage")]);
  return makes || security || settings ? { user, everyone: security || settings } : null;
}

/** "https://hooks.zapier.com/hooks/standard/123456/abcdef/" as "https://hooks.zapier.com/hooks/…/…def/". */
function shortAddress(url: string): string {
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length <= 1) return `${u.protocol}//${u.host}/…`;
    const last = parts.at(-1)!;
    return `${u.protocol}//${u.host}/${parts[0]}/…/…${last.slice(-3)}${u.pathname.endsWith("/") ? "/" : ""}`;
  } catch {
    return "—";
  }
}

export async function listApiHooks(): Promise<{ hooks: ApiHookRow[]; everyone: boolean; switchedOn: boolean } | null> {
  const keeping = await keeper();
  if (!keeping) return null;
  const { user, everyone } = keeping;
  let rows;
  try {
    rows = await db.apiHook.findMany({
      where: everyone ? {} : { apiKey: { userId: user.id } },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 300,
      select: {
        id: true,
        event: true,
        targetUrl: true,
        source: true,
        status: true,
        disabledReason: true,
        createdAt: true,
        lastDeliveryAt: true,
        lastDeliveryOk: true,
        lastDeliveryStatus: true,
        lastError: true,
        apiKey: { select: { name: true, keyId: true, user: { select: { id: true, name: true } } } },
      },
    });
  } catch {
    // A workspace not migrated to the hooks yet: nothing to list.
    return { hooks: [], everyone, switchedOn: await integrationSwitchedOn("zapier") };
  }
  const since = new Date(Date.now() - 7 * 86_400_000);
  const counts = rows.length
    ? await db.apiHookDelivery.groupBy({ by: ["hookId", "status"], where: { hookId: { in: rows.map((r) => r.id) }, createdAt: { gte: since } }, _count: { _all: true } })
    : [];
  const count = (hookId: string, status: string) => counts.find((c) => c.hookId === hookId && c.status === status)?._count._all ?? 0;
  return {
    everyone,
    switchedOn: await integrationSwitchedOn("zapier"),
    hooks: rows.map((r) => ({
      id: r.id,
      event: r.event,
      eventLabel: hookEventOf(r.event)?.label ?? r.event,
      host: hostOf(r.targetUrl),
      address: shortAddress(r.targetUrl),
      source: r.source,
      status: r.status === "ACTIVE" ? "active" : "disabled",
      disabledReason: r.disabledReason,
      createdAt: r.createdAt.toISOString(),
      key: { name: r.apiKey.name, keyId: r.apiKey.keyId },
      owner: r.apiKey.user,
      mine: r.apiKey.user.id === user.id,
      last: r.lastDeliveryAt ? { at: r.lastDeliveryAt.toISOString(), ok: r.lastDeliveryOk === true, status: r.lastDeliveryStatus, error: r.lastDeliveryOk ? null : r.lastError } : null,
      week: { sent: count(r.id, "SENT"), failed: count(r.id, "FAILED"), waiting: count(r.id, "PENDING") },
    })),
  };
}

/** Revokes a subscription: deleted, its log with it. The maker's own, or any, for whoever looks after security or settings. */
export async function revokeApiHook(id: string): Promise<ActionResult<null>> {
  const keeping = await keeper();
  if (!keeping) return { ok: false, error: "You can't manage webhook subscriptions." };
  const { user, everyone } = keeping;
  const hook = await db.apiHook.findUnique({ where: { id: String(id ?? "") }, select: { id: true, event: true, targetUrl: true, apiKey: { select: { name: true, userId: true } } } });
  if (!hook || (hook.apiKey.userId !== user.id && !everyone)) return { ok: false, error: "That subscription isn't there any more." };
  await db.apiHook.delete({ where: { id: hook.id } });
  await recordAudit({
    userId: user.id,
    action: "DELETE",
    entityType: "ApiHook",
    entityId: hook.id,
    entityLabel: `Webhook subscription to ${hook.event}, posting to ${hostOf(hook.targetUrl)} with API key “${hook.apiKey.name}”, revoked`,
  });
  revalidatePath("/settings/developers");
  return { ok: true, data: null };
}
