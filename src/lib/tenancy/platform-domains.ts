import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { parseDomainSetting, platformDomainsLoadedAt, retryPlatformDomainsSoon, setPlatformDomainEntries, type PlatformDomainEntry } from "@/lib/tenancy/domain-state";

/**
 * Reading and saving the platform's domains (src/lib/tenancy/domain-state.ts) in the control plane's
 * `platform.domains` setting. Every process reads it at most every 30 s — the proxy before each request,
 * the registry before a lookup — so a change made from the console reaches every server within that.
 * A failed read keeps what the process had.
 */

const REFRESH_MS = 30_000;
export const PLATFORM_DOMAINS_KEY = "platform.domains";

let inFlight: Promise<void> | null = null;

export async function refreshPlatformDomains(options: { force?: boolean } = {}): Promise<void> {
  if (!controlConfigured()) return;
  if (!options.force && Date.now() - platformDomainsLoadedAt() < REFRESH_MS) return;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const row = await controlDb().platformSetting.findUnique({ where: { key: PLATFORM_DOMAINS_KEY }, select: { value: true } });
      setPlatformDomainEntries(parseDomainSetting(row?.value ?? null));
    } catch (err) {
      // Keep what this process had; try again at the next request.
      console.error("[platform-domains] could not be read", err);
      retryPlatformDomainsSoon(5_000, REFRESH_MS);
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Saves the list (exactly one primary) and uses it here at once. */
export async function savePlatformDomains(entries: PlatformDomainEntry[], by: string): Promise<void> {
  const value = JSON.stringify(entries);
  await controlDb().platformSetting.upsert({ where: { key: PLATFORM_DOMAINS_KEY }, create: { key: PLATFORM_DOMAINS_KEY, value, updatedBy: by }, update: { value, updatedBy: by } });
  setPlatformDomainEntries(entries);
}
