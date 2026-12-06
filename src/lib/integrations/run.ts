import { errorLine, noteIntegrationFailure, noteIntegrationOk } from "@/lib/integrations/health";
import { integrationStatus } from "@/lib/integrations/switches";

/**
 * Running an integration's work so that nothing it does can reach the rest of the workspace (owner, 4 Dec 2026 — "no load
 * effect on main code if these plugins are off … if any issue with one plugin it should have no effect on workspace"):
 *
 *   · Off — withdrawn by Deskzo, not in the plan, switched off, or paused — `work` isn't called at all, so whatever it
 *     would `import()` is never loaded and its tables never read.
 *   · On, it runs against a time limit: one that hangs is let go of, and what comes after it doesn't wait.
 *   · Whatever it throws is caught and noted (src/lib/integrations/health.ts) — enough of them in a row and it pauses —
 *     and the caller gets an answer, never the error.
 *
 * Pass the integration's code as a dynamic import inside `work`, so a workspace with it off never loads it:
 *
 *     await runIntegration("indiamart", async () => (await import("@/lib/indiamart/server")).indiamartChores());
 */
export type IntegrationRun<T> = { ran: true; value: T } | { ran: false; off: true; message: string } | { ran: false; off: false; error: string };

export class IntegrationTimedOut extends Error {
  constructor(key: string, ms: number) {
    super(`${key} didn't answer within ${Math.round(ms / 1000)} seconds.`);
    this.name = "IntegrationTimedOut";
  }
}

export async function runIntegration<T>(key: string, work: () => Promise<T>, opts: { timeoutMs?: number; ignorePause?: boolean } = {}): Promise<IntegrationRun<T>> {
  const status = await integrationStatus(key, { ignorePause: opts.ignorePause });
  if (!status.on) return { ran: false, off: true, message: status.message };
  return attemptIntegration(key, work, opts);
}

/** The same, for work whose gate was already asked: time-limited, contained, noted. */
export async function attemptIntegration<T>(key: string, work: () => Promise<T>, opts: { timeoutMs?: number } = {}): Promise<IntegrationRun<T>> {
  const ms = opts.timeoutMs ?? 60_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new IntegrationTimedOut(key, ms)), ms);
      }),
    ]);
    await noteIntegrationOk(key);
    return { ran: true, value };
  } catch (err) {
    await noteIntegrationFailure(key, err);
    return { ran: false, off: false, error: errorLine(err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** What the work gave back when it ran; null when it was off or failed (already noted). */
export function valueOf<T>(run: IntegrationRun<T>): T | null {
  return run.ran ? run.value : null;
}

/**
 * Time-limited and contained, for work whose integration keeps its own record of failures (a calling line's last error):
 * null when it throws or hangs, logged under `label`.
 */
export async function withinTime<T>(label: string, ms: number, work: () => Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} didn't finish within ${Math.round(ms / 1000)} seconds.`)), ms);
      }),
    ]);
  } catch (err) {
    console.error(`${label} failed`, err);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * For an integration's read on a page that isn't its own (a company's enrichment, a lead's): the fallback when it
 * throws, so the page never fails because an integration did.
 */
export async function orElse<T>(label: string, fallback: T, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    console.error(`${label} failed`, err);
    return fallback;
  }
}
