import { db } from "@/lib/db";
import { cleanFeatureKeys, cleanOffline, cleanTakes, TAKES_NOTHING, type Offline, type SiteTakes } from "@/lib/sites/offline";

export { cleanOffline, cleanTakes, offlineWords, OFFLINE_WORDS, TAKES_NOTHING, type Offline, type OfflineMode, type SiteTakes } from "@/lib/sites/offline";

/**
 * Three of a website's settings kept beside it rather than in its pages (owner, 6 Dec 2026), each taking effect at once,
 * without publishing:
 *
 *   · `offline`: Website › Settings' coming-soon or maintenance screen, shown on the published address instead of
 *     every page (and kept out of search engines while it is) — Elementor's maintenance mode;
 *   · `featuresOff`: Website › Features, what the editor no longer offers. A section kind's key, or one of the
 *     site-wide features' (src/lib/sites/studio/features.ts). Where one is already used it stays until removed there;
 *   · `takes`: Website › Settings' orders and bookings — whether the published site takes orders, appointment requests
 *     and online payment (src/lib/sites/site-orders.ts).
 *
 * Read and written by name, with SQL of their own (migrations 20261236300000_site_switches, 20261236600000_site_orders):
 * a workspace whose database hasn't had the migration yet reads them as a site that is open with everything on and
 * takes no orders, and a write there says so.
 */

export type SiteSwitches = { offline: Offline | null; featuresOff: string[]; takes: SiteTakes };

/** The website's switches, as the workspace it is run as. Open with everything on where the columns aren't there yet. */
export async function readSiteSwitches(siteKey: string): Promise<SiteSwitches> {
  let found: SiteSwitches;
  try {
    const rows = await db.$queryRaw<{ offline: unknown; featuresOff: unknown }[]>`SELECT "offline", "featuresOff" FROM "sites" WHERE "key" = ${siteKey}`;
    const row = rows[0];
    found = { offline: cleanOffline(row?.offline), featuresOff: cleanFeatureKeys(row?.featuresOff), takes: TAKES_NOTHING };
  } catch {
    return { offline: null, featuresOff: [], takes: TAKES_NOTHING };
  }
  // A column of its own migration: a workspace that has the switches but not yet the orders takes none.
  try {
    const rows = await db.$queryRaw<{ takes: unknown }[]>`SELECT "takes" FROM "sites" WHERE "key" = ${siteKey}`;
    found.takes = cleanTakes(rows[0]?.takes);
  } catch {
    /* not migrated yet: takes nothing */
  }
  return found;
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

export async function writeTakes(siteKey: string, takes: SiteTakes): Promise<string | null> {
  try {
    await db.$executeRaw`UPDATE "sites" SET "takes" = ${JSON.stringify(cleanTakes(takes))}::jsonb WHERE "key" = ${siteKey}`;
    return null;
  } catch {
    return NOT_YET;
  }
}
