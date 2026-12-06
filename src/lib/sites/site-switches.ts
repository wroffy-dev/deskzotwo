import { db } from "@/lib/db";
import { cleanFeatureKeys, cleanOffline, type Offline } from "@/lib/sites/offline";

export { cleanOffline, offlineWords, OFFLINE_WORDS, type Offline, type OfflineMode } from "@/lib/sites/offline";

/**
 * Two of a website's settings kept beside it rather than in its pages (owner, 6 Dec 2026), each taking effect at once,
 * without publishing:
 *
 *   · `offline`: Website › Settings' coming-soon or maintenance screen, shown on the published address instead of
 *     every page (and kept out of search engines while it is) — Elementor's maintenance mode;
 *   · `featuresOff`: Website › Features, what the editor no longer offers. A section kind's key, or one of the
 *     site-wide features' (src/lib/sites/studio/features.ts). Where one is already used it stays until removed there.
 *
 * Read and written by name, with SQL of their own (migration 20261236300000_site_switches): a workspace whose database
 * hasn't had the migration yet reads them as a site that is open with everything on, and a write there says so.
 */

export type SiteSwitches = { offline: Offline | null; featuresOff: string[] };

/** The website's switches, as the workspace it is run as. Open with everything on where the columns aren't there yet. */
export async function readSiteSwitches(siteKey: string): Promise<SiteSwitches> {
  try {
    const rows = await db.$queryRaw<{ offline: unknown; featuresOff: unknown }[]>`SELECT "offline", "featuresOff" FROM "sites" WHERE "key" = ${siteKey}`;
    const row = rows[0];
    return { offline: cleanOffline(row?.offline), featuresOff: cleanFeatureKeys(row?.featuresOff) };
  } catch {
    return { offline: null, featuresOff: [] };
  }
}

const NOT_YET = "This setting arrives with the next update of your workspace. Try again in a little while.";

export async function writeOffline(siteKey: string, offline: Offline | null): Promise<string | null> {
  try {
    const json = offline ? JSON.stringify(offline) : null;
    await db.$executeRaw`UPDATE "sites" SET "offline" = ${json}::jsonb WHERE "key" = ${siteKey}`;
    return null;
  } catch {
    return NOT_YET;
  }
}

export async function writeFeaturesOff(siteKey: string, keys: string[]): Promise<string | null> {
  try {
    await db.$executeRaw`UPDATE "sites" SET "featuresOff" = ${cleanFeatureKeys(keys)}::text[] WHERE "key" = ${siteKey}`;
    return null;
  } catch {
    return NOT_YET;
  }
}
