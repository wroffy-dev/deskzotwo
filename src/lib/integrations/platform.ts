import { controlDb } from "@/lib/platform/control-db";

/**
 * Integrations staff switched off for every workspace (owner, 4 Dec 2026 — console › Integrations; the control plane's
 * `PlatformIntegration`): a kill switch for an outside service that's down or misbehaving. Read at most every thirty
 * seconds by each server, so asking on a request costs nothing; a switch reaches every server within that.
 *
 * If the control plane can't be read, the last answer stands — and with none, nothing is withdrawn: the kill switch never
 * becomes an outage of its own.
 */
const FRESH_MS = 30_000;

let held: { at: number; withdrawn: ReadonlyMap<string, string | null> } | null = null;
let reading: Promise<ReadonlyMap<string, string | null>> | null = null;

/** Withdrawn integrations' keys, each with staff's reason (null: none given). */
export async function platformWithdrawn(): Promise<ReadonlyMap<string, string | null>> {
  if (held && Date.now() - held.at < FRESH_MS) return held.withdrawn;
  reading ??= (async () => {
    try {
      const rows = await controlDb().platformIntegration.findMany({ where: { available: false }, select: { key: true, reason: true } });
      held = { at: Date.now(), withdrawn: new Map(rows.map((r) => [r.key, r.reason])) };
    } catch {
      // Not migrated yet, a workspace from the environment with no control plane, or the control plane unreachable.
      held = { at: Date.now(), withdrawn: held?.withdrawn ?? new Map() };
    } finally {
      reading = null;
    }
    return held.withdrawn;
  })();
  return reading;
}

/** After staff switch one on this server: the next question reads the control plane again. */
export function forgetPlatformWithdrawn(): void {
  held = null;
}
