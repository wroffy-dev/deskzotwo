import { currentTenant } from "@/lib/tenancy/resolve";

/**
 * A few seconds' memory of a workspace's integration state — its switches, its health — for work that runs outside a
 * request (the worker's turn every couple of seconds, the heartbeat), where React's per-request `cache` remembers nothing
 * (owner, 4 Dec 2026 — "no load effect on main code"): asking the gate costs a query a few seconds, not one a call.
 * Whatever changes that state forgets it on this server at once (`forgetIntegrationState`); other servers catch up within
 * the few seconds.
 */
const memories: Map<string, { at: number; value: Promise<unknown> }>[] = [];

export function briefly<T>(ms: number, load: () => Promise<T>): () => Promise<T> {
  const held = new Map<string, { at: number; value: Promise<unknown> }>();
  memories.push(held);
  return async () => {
    const id = (await currentTenant().catch(() => null))?.id ?? "-";
    const hit = held.get(id);
    if (hit && Date.now() - hit.at < ms) return hit.value as Promise<T>;
    if (held.size > 1000) held.clear();
    const value = load();
    held.set(id, { at: Date.now(), value });
    value.catch(() => held.delete(id));
    return value;
  };
}

/** After a switch, a failure, a recovery or "Try it now": the next question reads the workspace again. */
export function forgetIntegrationState(): void {
  for (const held of memories) held.clear();
}
