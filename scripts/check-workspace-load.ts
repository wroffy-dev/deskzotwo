/**
 * The workspace load's arithmetic (src/lib/platform/workspace-load.ts): rates between two readings of Postgres's
 * counters, each workspace's share, and the 15-minute trend. No database: the readings are made up here.
 *
 *   npx tsx scripts/check-workspace-load.ts
 */
import { ratesBetween, sharesOf, withPoint, type DbCounters, type LoadPoint } from "../src/lib/platform/workspace-load";

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`  ${ok ? "✓" : "✗"} ${name}${ok || detail === undefined ? "" : ` — got ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}

const c = (over: Partial<DbCounters> = {}): DbCounters => ({ activeMs: 1_000, xacts: 100, rowsRead: 1_000, rowsWritten: 10, blocksRead: 10, blocksHit: 90, ...over });

console.log("Rates between two readings");
{
  const r = ratesBetween(c(), c({ activeMs: 3_500, xacts: 150, rowsRead: 6_000, rowsWritten: 35, blocksRead: 15, blocksHit: 185 }), 5_000);
  check("busy time is the share of the interval spent running statements", r?.busyPct === 50, r);
  check("transactions per second", r?.xactsPerSec === 10, r);
  check("rows read and written per second", r?.rowsReadPerSec === 1_000 && r?.rowsWrittenPerSec === 5, r);
  check("cache hits are the blocks found in memory, of those asked for", r?.cacheHitPct === 95, r);
}
{
  const r = ratesBetween(c(), c({ activeMs: 13_000 }), 5_000);
  check("several connections busy at once count past 100", r?.busyPct === 240, r);
}
{
  const r = ratesBetween(c({ activeMs: null }), c({ activeMs: null, xacts: 110 }), 1_000);
  check("before Postgres 14 there is no busy time, but the rest is counted", r?.busyPct === null && r?.xactsPerSec === 10, r);
}
check("nothing asked of the cache: no hit rate", ratesBetween(c(), c(), 5_000)?.cacheHitPct === null);
check("a counter going backwards (statistics reset) says nothing", ratesBetween(c(), c({ xacts: 5 }), 5_000) === null);
check("busy time going backwards says nothing", ratesBetween(c(), c({ activeMs: 10 }), 5_000) === null);
check("no time between readings says nothing", ratesBetween(c(), c({ xacts: 200 }), 0) === null);

console.log("\nEach workspace's share");
{
  const rate = (busyPct: number | null, xactsPerSec: number) => ({ busyPct, xactsPerSec, rowsReadPerSec: 0, rowsWrittenPerSec: 0, cacheHitPct: null });
  const s = sharesOf([rate(30, 1), rate(10, 50), null]);
  check("by busy time when it is counted", s[0] === 75 && s[1] === 25 && s[2] === null, s);
  const t = sharesOf([rate(null, 30), rate(null, 10)]);
  check("by transactions before Postgres 14", t[0] === 75 && t[1] === 25, t);
  const z = sharesOf([rate(0, 0), rate(0, 0)]);
  check("an idle server gives nobody a share", z.every((v) => v === null), z);
}

console.log("\nThe trend");
{
  const now = 20 * 60_000;
  const old: LoadPoint[] = [
    { at: now - 16 * 60_000, busyPct: 1, xactsPerSec: 1 },
    { at: now - 10 * 60_000, busyPct: 2, xactsPerSec: 2 },
    { at: now, busyPct: 9, xactsPerSec: 9 },
  ];
  const h = withPoint(old, { at: now, busyPct: 3, xactsPerSec: 3 });
  check("keeps the last 15 minutes, drops what's older", h.length === 2 && h[0].busyPct === 2, h);
  check("the newest point last, once", h[1].busyPct === 3, h);
}

console.log(failed ? `\n${failed} failed` : "\nAll passed");
process.exit(failed ? 1 : 0);
