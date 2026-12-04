import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { notMigratedYet } from "@/lib/not-migrated";
import { signature } from "@/lib/automate/outbound";
import { safeFetch, SafeFetchError, type SafeFetchOptions } from "@/lib/net/safe-fetch";
import { integrationSwitchedOn } from "@/lib/integrations/switches";
import { HOOK_HEADERS, HOOK_LIMITS, hookEventOf, type HookEventKey } from "@/lib/api/hooks/events";
import { occurrenceFor } from "@/lib/api/hooks/payload";
import { disableHook, hookActor, hookKeySelect, HOOKS_INTEGRATION } from "@/lib/api/hooks/server";

/**
 * Posting REST hooks (src/lib/api/hooks/server.ts) — a turn of the platform worker beside Automate's
 * (src/lib/automate/worker.ts), woken by the events themselves, and of the five-minute heartbeat as a fallback.
 *
 *   1. Fan out: each event the database recorded for a hook (`api_hook_events`) becomes a post for every live hook on
 *      it, its body built once as the hook's key's person reads the record (src/lib/api/hooks/payload.ts). One the
 *      person can't see makes no post. A post is made once per hook and event, however many workers look.
 *   2. Send: each post due, claimed so no two workers send it at once, signed with its hook's secret —
 *        X-Deskzo-Timestamp: <unix seconds>
 *        X-Deskzo-Signature: hex HMAC-SHA256 of "<timestamp>.<body>"
 *      as Automate signs (src/lib/automate/outbound.ts) — through the outbound guard (src/lib/net/safe-fetch.ts): https,
 *      public addresses only, no redirects, ten seconds.
 *   3. A 2xx is done. 410 Gone — Zapier's answer once a Zap is off — stops the hook. An address that isn't public stops
 *      it too. Anything else is tried again after a minute, five, half an hour, two hours and eight; then given up, and
 *      the hook stopped if every post has failed for six hours.
 *   4. The log: seven days, fifty posts a hook.
 *
 * Switched off (Settings › Integrations › Zapier), nothing is fanned out or sent: what happens meanwhile is passed over,
 * never sent later, and posts already waiting are sent when it is back on — unless they are a day old by then.
 */

type TestOutbound = Partial<SafeFetchOptions> & { rewrite?: (url: string) => string };
let testOutbound: TestOutbound | null = null;
/** For check suites: reach a stand-in on this machine. Never set elsewhere. */
export function setHookTestOutbound(options: TestOutbound | null) {
  testOutbound = options;
}

export type HookWork = { skipped?: "not-migrated" | "off"; fanned: number; queued: number; sent: number; failed: number; passedOver: number };

const NONE: HookWork = { fanned: 0, queued: 0, sent: 0, failed: 0, passedOver: 0 };

/** One pass for the workspace in hand. Never throws for a workspace without the tables yet. */
export async function workApiHooks(options: { now?: Date; budgetMs?: number } = {}): Promise<HookWork> {
  const now = options.now ?? new Date();
  const deadline = Date.now() + (options.budgetMs ?? 15_000);
  try {
    if (!(await integrationSwitchedOn(HOOKS_INTEGRATION))) {
      // Off: what happened is passed over, not kept for later.
      const passed = await db.apiHookEvent.updateMany({ where: { fannedAt: null }, data: { fannedAt: now } });
      await prune(now);
      return { ...NONE, skipped: "off", passedOver: passed.count };
    }
    const work = { ...NONE };
    const fan = await fanOut(now);
    work.fanned = fan.fanned;
    work.queued = fan.queued;
    const touched = new Set<string>();
    while (Date.now() < deadline) {
      const ids = await claimDue(now);
      if (!ids.length) break;
      for (const id of ids) {
        const result = await sendOne(id, now);
        if (result.hookId) touched.add(result.hookId);
        if (result.outcome === "sent") work.sent += 1;
        else if (result.outcome === "failed") work.failed += 1;
      }
    }
    await prune(now, [...touched]);
    return work;
  } catch (err) {
    if (notMigratedYet(err)) return { ...NONE, skipped: "not-migrated" };
    throw err;
  }
}

/**
 * When this workspace next has posting to do, or null. Events recorded for a new contact or company ask for no wake (the
 * database writes them), so while a hook listens for those the worker looks in every minute.
 */
export async function hooksNextDueAt(now: Date = new Date()): Promise<Date | null> {
  try {
    const [unfanned, pending, polled] = await Promise.all([
      db.apiHookEvent.findFirst({ where: { fannedAt: null }, select: { id: true } }),
      db.apiHookDelivery.findFirst({ where: { status: "PENDING" }, orderBy: { nextAttemptAt: "asc" }, select: { nextAttemptAt: true, lockedUntil: true } }),
      db.apiHook.findFirst({ where: { status: "ACTIVE", event: { in: ["contact.created", "company.created"] } }, select: { id: true } }),
    ]);
    const times = [
      unfanned ? now : null,
      pending ? new Date(Math.max(pending.nextAttemptAt.getTime(), pending.lockedUntil?.getTime() ?? 0)) : null,
      polled ? new Date(now.getTime() + 60_000) : null,
    ].filter((t): t is Date => !!t);
    return times.length ? new Date(Math.min(...times.map((t) => t.getTime()))) : null;
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

// ─── 1. Fan out ─────────────────────────────────────────────────────────────────────────────────

async function fanOut(now: Date): Promise<{ fanned: number; queued: number }> {
  const events = await db.apiHookEvent.findMany({ where: { fannedAt: null }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }], take: HOOK_LIMITS.fanBatch });
  if (!events.length) return { fanned: 0, queued: 0 };
  const hooks = await db.apiHook.findMany({
    where: { status: "ACTIVE", event: { in: [...new Set(events.map((e) => e.event))] } },
    select: { id: true, event: true, createdAt: true, apiKey: { select: hookKeySelect } },
  });
  const stopped = new Set<string>();
  let queued = 0;
  for (const event of events) {
    const kind = hookEventOf(event.event);
    for (const hook of hooks) {
      if (!kind || hook.event !== kind.key || stopped.has(hook.id)) continue;
      // Not what happened before the hook was made — a workspace put back from a backup re-inserts old rows.
      if (!(await newEnoughFor(kind.key, event.recordId, hook.createdAt))) continue;
      const who = await hookActor(hook.apiKey, kind.key, now);
      if (!who.ok) {
        if ("stop" in who) {
          stopped.add(hook.id);
          await disableHook(hook.id, who.stop, now);
        }
        continue;
      }
      let body: string | null = null;
      try {
        const occurrence = await who.run(() => occurrenceFor({ id: event.id, event: kind.key, recordId: event.recordId, payload: event.payload, occurredAt: event.occurredAt }, who.actor));
        body = occurrence ? JSON.stringify(occurrence) : null;
      } catch (err) {
        // A record that couldn't be read this once: that hook misses it rather than holding up every other.
        console.error(`[hooks] ${kind.key} ${event.id} could not be read for hook ${hook.id}`, err instanceof Error ? err.message : err);
      }
      if (!body) continue;
      const made = await db.apiHookDelivery.createMany({
        data: [{ hookId: hook.id, eventId: event.id, event: kind.key, recordId: event.recordId, body, nextAttemptAt: now }],
        skipDuplicates: true,
      });
      queued += made.count;
    }
  }
  await db.apiHookEvent.updateMany({ where: { id: { in: events.map((e) => e.id) }, fannedAt: null }, data: { fannedAt: now } });
  return { fanned: events.length, queued };
}

/** A new contact or company made since the hook was (a minute's grace for clocks); everything else, as recorded. */
async function newEnoughFor(event: HookEventKey, recordId: string, hookMade: Date): Promise<boolean> {
  if (event !== "contact.created" && event !== "company.created") return true;
  const row =
    event === "contact.created"
      ? await db.contact.findUnique({ where: { id: recordId }, select: { createdAt: true } })
      : await db.company.findUnique({ where: { id: recordId }, select: { createdAt: true } });
  return !!row && row.createdAt.getTime() >= hookMade.getTime() - 60_000;
}

// ─── 2. Send ────────────────────────────────────────────────────────────────────────────────────

/** Posts due now, each claimed by a conditional write — whichever worker gets it first sends it. */
async function claimDue(now: Date): Promise<string[]> {
  const free = { OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] };
  const due = await db.apiHookDelivery.findMany({
    where: { status: "PENDING", nextAttemptAt: { lte: now }, ...free },
    orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
    take: HOOK_LIMITS.sendBatch,
    select: { id: true },
  });
  const claimed: string[] = [];
  for (const { id } of due) {
    const got = await db.apiHookDelivery.updateMany({ where: { id, status: "PENDING", ...free }, data: { lockedUntil: new Date(now.getTime() + HOOK_LIMITS.lockMs) } });
    if (got.count === 1) claimed.push(id);
  }
  return claimed;
}

const ADDRESS_NEVER_WORKS = new Set(["bad-url", "bad-port", "blocked-address", "no-address"]);

async function sendOne(id: string, now: Date): Promise<{ hookId: string | null; outcome: "sent" | "failed" | "retry" | "skipped" }> {
  const d = await db.apiHookDelivery.findUnique({
    where: { id },
    select: { id: true, eventId: true, event: true, body: true, attempts: true, createdAt: true, hook: { select: { id: true, status: true, targetUrl: true, secretEnc: true, failingSince: true, apiKey: { select: hookKeySelect } } } },
  });
  if (!d) return { hookId: null, outcome: "skipped" };
  const hook = d.hook;
  const finish = (status: "SENT" | "FAILED", extra: { lastStatus?: number | null; lastError?: string | null; durationMs?: number | null; attempts?: number } = {}) =>
    db.apiHookDelivery.update({ where: { id: d.id }, data: { status, finishedAt: now, lockedUntil: null, ...extra } });

  if (hook.status !== "ACTIVE") {
    await finish("FAILED", { lastError: "Not sent: its hook was stopped." });
    return { hookId: hook.id, outcome: "failed" };
  }
  if (now.getTime() - d.createdAt.getTime() > HOOK_LIMITS.maxAgeMs) {
    await finish("FAILED", { lastError: "Not sent: more than a day old." });
    return { hookId: hook.id, outcome: "failed" };
  }
  const who = await hookActor(hook.apiKey, d.event as HookEventKey, now);
  if (!who.ok) {
    if ("stop" in who) {
      await disableHook(hook.id, who.stop, now);
      return { hookId: hook.id, outcome: "failed" };
    }
    // Held — a lock: tried again in a few minutes, not counted as a failure.
    await db.apiHookDelivery.update({ where: { id: d.id }, data: { lockedUntil: null, nextAttemptAt: new Date(now.getTime() + 5 * 60_000), lastError: who.hold } });
    return { hookId: hook.id, outcome: "retry" };
  }

  const secret = await decryptSecret(hook.secretEnc);
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "user-agent": "Deskzo-Hooks/1",
    "idempotency-key": `${hook.id}:${d.eventId}`,
    [HOOK_HEADERS.event]: d.event,
    [HOOK_HEADERS.delivery]: d.id,
    [HOOK_HEADERS.hook]: hook.id,
    [HOOK_HEADERS.timestamp]: timestamp,
    [HOOK_HEADERS.signature]: signature(secret, timestamp, d.body),
  };
  const { rewrite, ...testOptions } = testOutbound ?? {};
  const attempts = d.attempts + 1;
  const started = Date.now();
  let status: number | null = null;
  let error: string | null = null;
  let addressNeverWorks = false;
  try {
    const answer = await safeFetch(rewrite ? rewrite(hook.targetUrl) : hook.targetUrl, {
      method: "POST",
      body: d.body,
      headers,
      protocols: ["https:"],
      timeoutMs: HOOK_LIMITS.timeoutMs,
      maxBytes: HOOK_LIMITS.answerBytes,
      maxRedirects: 0,
      ...testOptions,
    });
    status = answer.status;
    if (status < 200 || status >= 300) error = `Answered ${status}${answer.body.trim() ? `: ${answer.body.trim().slice(0, 200)}` : ""}`;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    addressNeverWorks = err instanceof SafeFetchError && ADDRESS_NEVER_WORKS.has(err.code);
  }
  const durationMs = Date.now() - started;
  const seen = { lastDeliveryAt: now, lastDeliveryOk: error === null, lastDeliveryStatus: status, lastError: error?.slice(0, 500) ?? null };

  if (error === null) {
    await finish("SENT", { attempts, lastStatus: status, lastError: null, durationMs });
    await db.apiHook.update({ where: { id: hook.id }, data: { ...seen, failingSince: null } });
    return { hookId: hook.id, outcome: "sent" };
  }
  if (status === 410 || addressNeverWorks) {
    await finish("FAILED", { attempts, lastStatus: status, lastError: error.slice(0, 500), durationMs });
    await db.apiHook.update({ where: { id: hook.id }, data: seen });
    await disableHook(hook.id, status === 410 ? "The receiver said this subscription is gone (410) — for Zapier, its Zap was turned off or deleted." : `Its address can't be posted to: ${error}`.slice(0, 300), now);
    return { hookId: hook.id, outcome: "failed" };
  }
  const failingSince = hook.failingSince ?? now;
  await db.apiHook.update({ where: { id: hook.id }, data: { ...seen, failingSince } });
  const delay = HOOK_LIMITS.retryDelaysMs[attempts - 1];
  if (delay !== undefined) {
    await db.apiHookDelivery.update({ where: { id: d.id }, data: { attempts, lastStatus: status, lastError: error.slice(0, 500), durationMs, lockedUntil: null, nextAttemptAt: new Date(now.getTime() + delay) } });
    return { hookId: hook.id, outcome: "retry" };
  }
  await finish("FAILED", { attempts, lastStatus: status, lastError: `Given up after ${attempts} tries. ${error}`.slice(0, 500), durationMs });
  if (now.getTime() - failingSince.getTime() >= HOOK_LIMITS.disableAfterMs) {
    const hours = Math.round((now.getTime() - failingSince.getTime()) / 3_600_000);
    await disableHook(hook.id, `Every post failed for ${hours} hours — the last: ${error}`.slice(0, 300), now);
  }
  return { hookId: hook.id, outcome: "failed" };
}

// ─── 4. The log ─────────────────────────────────────────────────────────────────────────────────

async function prune(now: Date, hookIds: string[] = []) {
  const weekAgo = new Date(now.getTime() - HOOK_LIMITS.keepDays * 86_400_000);
  await db.apiHookDelivery.deleteMany({ where: { status: { not: "PENDING" }, createdAt: { lt: weekAgo } } });
  await db.apiHookEvent.deleteMany({ where: { fannedAt: { lt: new Date(now.getTime() - 86_400_000) } } });
  for (const hookId of hookIds) {
    const keepFrom = await db.apiHookDelivery.findFirst({
      where: { hookId, status: { not: "PENDING" } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: HOOK_LIMITS.keepPerHook - 1,
      select: { createdAt: true },
    });
    if (keepFrom) await db.apiHookDelivery.deleteMany({ where: { hookId, status: { not: "PENDING" }, createdAt: { lt: keepFrom.createdAt } } });
  }
}
