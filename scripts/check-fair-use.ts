/**
 * One workspace's load not falling on the others (src/lib/platform/fair-use.ts): the limits as saved, the request
 * bucket, heavy work taken in turn, and what the console is shown. No database: the limits are set here.
 *
 *   npx tsx scripts/check-fair-use.ts
 */
import {
  FAIR_USE_DEFAULT,
  FairUseBusy,
  HEAVY_PER_WORKSPACE,
  HEAVY_TOTAL,
  admitRequest,
  busyMessage,
  fairUseOf,
  heavyDone,
  heavyTurn,
  limitFor,
  parseFairUse,
  resetFairUse,
  setFairUseForCheck,
  take,
} from "../src/lib/platform/fair-use";

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`  ${ok ? "✓" : "✗"} ${name}${ok || detail === undefined ? "" : ` — got ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}

async function main() {
  console.log("The limits as saved");
  check("nothing saved is the server's default", parseFairUse(null).perMinute === FAIR_USE_DEFAULT && Object.keys(parseFairUse(null).overrides).length === 0);
  check("a setting that isn't JSON is the default, never an error", parseFairUse("{oops").perMinute === FAIR_USE_DEFAULT);
  {
    const c = parseFairUse(JSON.stringify({ perMinute: 600, overrides: { ws_big: 6000, ws_free: 0, "bad id!": 5, ws_neg: -1, ws_frac: 1.5, ws_text: "10" } }));
    check("the platform's limit is read", c.perMinute === 600, c);
    check("a workspace's own limits are read, 0 included", c.overrides.ws_big === 6000 && c.overrides.ws_free === 0, c.overrides);
    check("a malformed id, a negative, a fraction or text is left out", Object.keys(c.overrides).length === 2, c.overrides);
    check("a workspace with its own limit gets it", limitFor(c, "ws_big") === 6000 && limitFor(c, "ws_free") === 0);
    check("any other gets the platform's", limitFor(c, "ws_other") === 600);
  }
  check("a platform limit past the most allowed is the default", parseFairUse(JSON.stringify({ perMinute: 10_000_000 })).perMinute === FAIR_USE_DEFAULT);

  console.log("\nThe bucket");
  {
    // 120 a minute: holds 60, fills at 2 a second.
    let b: ReturnType<typeof take>["bucket"] | undefined;
    let passed = 0;
    for (let i = 0; i < 100; i++) {
      const r = take(b, 120, 1, 0);
      b = r.bucket;
      if (r.ok) passed++;
    }
    check("a burst of half a minute's worth passes at once", passed === 60, passed);
    const refused = take(b, 120, 1, 0);
    check("past that it is refused, with when to try again", !refused.ok && refused.retryAfterS === 1, refused);
    const later = take(refused.bucket, 120, 1, 5_000);
    check("five seconds later ten more have come back", later.ok && Math.round(later.bucket.tokens) === 9, later.bucket);
    const full = take(later.bucket, 120, 1, 10 * 60_000);
    check("it never holds more than half a minute's worth", full.ok && full.bucket.tokens <= 60, full.bucket);
  }
  {
    let b: ReturnType<typeof take>["bucket"] | undefined;
    let passed = 0;
    for (let i = 0; i < 100; i++) {
      const r = take(b, 120, 4, 0);
      b = r.bucket;
      if (r.ok) passed++;
    }
    check("with four web processes each takes a quarter", passed === 15, passed);
  }
  {
    const r = take(undefined, 1, 1, 0);
    const next = take(r.bucket, 1, 1, 0);
    check("a tiny limit still lets one through, then waits its pace", r.ok && !next.ok && next.retryAfterS === 60, next);
  }

  console.log("\nRequests, workspace by workspace");
  resetFairUse();
  setFairUseForCheck({ perMinute: 120, overrides: { ws_unlimited: 0, ws_big: 1200 } });
  {
    const now = 1_000_000_000;
    let aPassed = 0;
    let aRefused = 0;
    for (let i = 0; i < 200; i++) {
      const r = await admitRequest("ws_a", now);
      if (r.ok) aPassed++;
      else aRefused++;
    }
    check("a flooding workspace is held to its limit", aPassed === 60 && aRefused === 140, { aPassed, aRefused });
    const b = await admitRequest("ws_b", now);
    check("another workspace at that moment is let through", b.ok);
    let unlimited = 0;
    for (let i = 0; i < 5_000; i++) if ((await admitRequest("ws_unlimited", now)).ok) unlimited++;
    check("a workspace with no limit (0) is never turned away", unlimited === 5_000, unlimited);
    let big = 0;
    for (let i = 0; i < 1_000; i++) if ((await admitRequest("ws_big", now)).ok) big++;
    check("a workspace with its own higher limit gets it", big === 600, big);
    const refused = await admitRequest("ws_a", now);
    check("a refusal says the limit and when to try again", !refused.ok && refused.perMinute === 120 && refused.retryAfterS >= 1, refused);

    const seen = await fairUseOf(["ws_a", "ws_b", "ws_unlimited", "ws_quiet"], now + 1_000);
    const a = seen.rows.ws_a;
    check("the console sees each one's requests and refusals", a.requests15 === 201 && a.refused15 === 141 && a.lastRefusedAt === now, a);
    check("and its limit, and whether it is its own", a.perMinute === 120 && !a.own && seen.rows.ws_unlimited.perMinute === 0 && seen.rows.ws_unlimited.own);
    check("requests in the last minute", seen.rows.ws_b.lastMinute === 1, seen.rows.ws_b);
    check("a quiet workspace has nothing against it", seen.rows.ws_quiet.requests15 === 0 && seen.rows.ws_quiet.refused15 === 0);
    check("and the platform's limits", seen.limits.perMinute === 120 && seen.limits.processes === 1 && seen.limits.heavyTotal === HEAVY_TOTAL, seen.limits);

    const after = await fairUseOf(["ws_a"], now + 16 * 60_000);
    check("after fifteen minutes it is forgotten", after.rows.ws_a.requests15 === 0, after.rows.ws_a);
  }

  console.log("\nHeavy work, in turn");
  resetFairUse();
  check("the defaults: one at a time per workspace, three in the process", HEAVY_PER_WORKSPACE === 1 && HEAVY_TOTAL === 3, { HEAVY_PER_WORKSPACE, HEAVY_TOTAL });
  {
    const order: string[] = [];
    const turn = (id: string, label: string) =>
      heavyTurn(id, 5_000).then(
        () => order.push(label),
        () => order.push(`${label}:refused`),
      );
    await heavyTurn("A");
    await heavyTurn("B");
    await heavyTurn("C");
    // The process is full: A's second and third, then D's first, wait.
    const waits = [turn("A", "A2"), turn("A", "A3"), turn("D", "D1")];
    const seen = await fairUseOf(["A", "D"]);
    check("the console sees what runs and what waits", seen.rows.A.heavyRunning === 1 && seen.rows.A.heavyWaiting === 2 && seen.rows.D.heavyWaiting === 1, seen.rows);
    heavyDone("C");
    await new Promise((r) => setTimeout(r, 0));
    check("a free place goes to D, not to A's queue: A already has its turn", order.join() === "D1", order);
    heavyDone("A");
    await new Promise((r) => setTimeout(r, 0));
    check("when A finishes, A's next is let in", order.join() === "D1,A2", order);
    heavyDone("B");
    await new Promise((r) => setTimeout(r, 0));
    check("a place free while A still runs stays free: one at a time for A", order.join() === "D1,A2", order);
    heavyDone("A");
    await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 100))]);
    check("then A's last", order.join() === "D1,A2,A3", order);
    heavyDone("A");
    heavyDone("D");
  }
  resetFairUse();
  {
    await heavyTurn("A");
    let error: unknown = null;
    try {
      await heavyTurn("A", 30);
    } catch (err) {
      error = err;
    }
    check("waiting past the limit is refused", error instanceof FairUseBusy);
    check("with a sentence for the person who asked", busyMessage(error)?.startsWith("Your workspace is already running") === true, busyMessage(error));
    check("anything else is no turn at all", busyMessage(new Error("x")) === null);
    const seen = await fairUseOf(["A"]);
    check("the console sees it waited and gave up", seen.rows.A.heavyWaited15 === 1 && seen.rows.A.heavyRefused15 === 1 && seen.rows.A.heavyWaiting === 0, seen.rows.A);
    heavyDone("A");
    await heavyTurn("A", 30);
    check("the turn given back is free again", (await fairUseOf(["A"])).rows.A.heavyRunning === 1);
    heavyDone("A");
  }
  resetFairUse();

  console.log(failed ? `\n${failed} failed` : "\nAll passed");
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
