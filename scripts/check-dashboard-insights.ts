/**
 * check:dashboard-insights — the dashboard's newer widgets (owner, 29 Nov 2026: retention, lead conversion overall and by
 * salesperson, top customer locations, the leads overview in tabs, and a revenue forecast — src/lib/dashboard/insights.ts).
 *
 *   · The sums: shares and points; retention by month and size, a month with none ended having no rate; each person's
 *     closed and won, no rate below five; places folded by spelling, "Not recorded" last, the rest as "Other"; the
 *     forecast's line and widening range, none below zero, none without six months; months across a year's end.
 *   · Every new widget read for the local workspace's super admin: the kind each draws and its figures in shape.
 *
 *   npm run check:dashboard-insights
 */
import "dotenv/config";
import Module from "node:module";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && detail !== undefined ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);

type Actor = { id: string; name: string; email: string; role: string };
let actor: Actor | null = null;
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "next/headers") return { headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, getAll: () => [] }) };
  if (request === "@/lib/session" || request.endsWith("/lib/session")) {
    return {
      requireUser: async () => {
        if (!actor) throw new Error("no actor");
        return actor;
      },
      currentUser: async () => actor,
      getCurrentUser: async () => actor,
      viewAsContext: async () => null,
      refuseWhileViewingAs: async () => null,
    };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const i = require("../src/lib/dashboard/insights") as typeof import("../src/lib/dashboard/insights");
  /* eslint-enable @typescript-eslint/no-require-imports */

  section("1. The sums");
  ok("a share to one place; none of nothing", i.shareOf(1, 3) === 33.3 && i.shareOf(0, 0) === null);
  ok("points between shares", i.pointsDelta(95, 83, "vs x").delta === "+12 pts vs x" && i.pointsDelta(80, 83.5, "vs x").delta === "−3.5 pts vs x" && i.pointsDelta(null, 5, "vs x").delta === null);
  ok("company sizes", i.sizeGroup(10) === "Small" && i.sizeGroup(51) === "Mid-size" && i.sizeGroup(501) === "Large" && i.sizeGroup(null) === null && i.sizeGroup(0) === null);
  const ret = i.retentionSeries(
    [
      { month: "2026-01", renewed: true, size: "Small" },
      { month: "2026-01", renewed: false, size: "Small" },
      { month: "2026-01", renewed: true, size: null },
      { month: "2026-02", renewed: true, size: "Large" },
    ],
    ["2026-01", "2026-02", "2026-03"],
  );
  ok("retention: renewed of those ended, a month with none has no rate", JSON.stringify(ret.overall) === "[66.7,100,null]", ret.overall);
  ok("  by size, a size with nothing anywhere left out", ret.bySize.length === 2 && ret.bySize[0]!.name.startsWith("Small") && JSON.stringify(ret.bySize[0]!.values) === "[50,null,null]", ret.bySize);
  const day = (d: string) => new Date(`${d}T00:00:00Z`);
  const rows = i.ownerRows(
    [
      ...Array.from({ length: 6 }, (_, k) => ({ ownerId: "a", won: k < 3, value: 1000, createdAt: day("2026-01-01"), closedAt: day("2026-01-11") })),
      { ownerId: "b", won: true, value: 5000, createdAt: day("2026-01-01"), closedAt: day("2026-01-03") },
      { ownerId: null, won: false, value: 0, createdAt: day("2026-01-01"), closedAt: day("2026-01-02") },
    ],
    new Map([["a", "Asha"], ["b", "Bala"]]),
  );
  const asha = rows.find((r) => r.name === "Asha");
  ok("by salesperson: closed, won, rate, value won and days to a win", asha?.closed === 6 && asha.won === 3 && asha.rate === 50 && asha.value === 3000 && asha.days === 10, asha);
  ok("  no rate below five closed", rows.find((r) => r.name === "Bala")?.rate === null && rows.some((r) => r.name === "No owner"));
  ok("  the most won first", rows[0]!.name === "Asha");
  ok("status groups", i.statusGroup("NEW") === "Open" && i.statusGroup("PROPOSAL_SENT") === "In progress" && i.statusGroup("DISQUALIFIED") === "Lost" && i.statusGroup("WON") === "Won");
  const tree = i.placeTree(
    [
      { country: "India", state: "Tamil Nadu", city: "Chennai", value: 1 },
      { country: "india ", state: "TAMIL NADU", city: "Chennai", value: 1 },
      { country: "India", state: "Delhi", city: "New Delhi", value: 1 },
      { country: null, state: null, city: null, value: 5 },
      { country: "UAE", state: "Dubai", city: "Dubai", value: 1 },
      { country: "Kenya", state: null, city: null, value: 1 },
    ],
    2,
  );
  ok("places: one spelling, biggest first, Not recorded last, the rest as Other", tree.map((n) => `${n.label}:${n.value}`).join(",") === "India:3,UAE:1,Other (1):1,Not recorded:5", tree.map((n) => `${n.label}:${n.value}`));
  const india = tree.find((n) => n.label === "India");
  ok("  and down to states and cities", india?.children?.[0]?.label === "Tamil Nadu" && india.children[0]!.value === 2 && india.children[0]!.children?.[0]?.label === "Chennai");
  ok("  nothing below Not recorded", !tree.find((n) => n.label === "Not recorded")?.children);
  const f = i.forecastFrom([100, 110, 120, 130, 140, 150])!;
  ok("forecast: a straight line carries on", JSON.stringify(f.mid) === "[160,170,180]" && f.spread.every((s) => s === 0), f);
  const g = i.forecastFrom([100, 140, 90, 150, 95, 160])!;
  ok("  the range widens the further ahead", g.spread[0]! > 0 && g.spread[0]! < g.spread[1]! && g.spread[1]! < g.spread[2]!, g.spread);
  ok("  never below nothing", i.forecastFrom([500, 400, 300, 200, 100, 0])!.mid.every((m) => m === 0));
  ok("  none with fewer than six months, or all nothing", i.forecastFrom([1, 2, 3, 4, 5]) === null && i.forecastFrom([0, 0, 0, 0, 0, 0]) === null);
  ok("months across a year's end", JSON.stringify(i.monthsFrom("2025-11", "2026-02")) === '["2025-11","2025-12","2026-01","2026-02"]' && i.shiftMonth("2026-01", -1) === "2025-12" && i.shiftMonth("2025-12", 3) === "2026-03");

  section("2. Each new widget, for the local super admin");
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const data = require("../src/lib/dashboard/data") as typeof import("../src/lib/dashboard/data");
  const charts = require("../src/lib/dashboard/charts") as typeof import("../src/lib/dashboard/charts");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const admin = await db.user.findFirst({ where: { active: true, isSuperAdmin: true }, select: { id: true, name: true, email: true, role: true } });
  if (!admin) throw new Error("Needs the super admin in the local database.");
  actor = { id: admin.id, name: admin.name, email: admin.email, role: admin.role };
  const ctx = await data.dashboardContext(admin.id);
  const read = async (source: import("../src/lib/dashboard/charts").SourceKey, metric: string, type: import("../src/lib/dashboard/charts").ChartType, filters: Record<string, string> = {}) => {
    const spec = charts.validChart({ id: "zz", source, metric, type, size: 1, range: "inherit", filters, title: "" });
    if (!spec || spec.metric !== metric || spec.type !== type) return { ok: false as const, error: `not a valid chart: ${source}.${metric} ${type}` };
    return data.widgetData(ctx, spec, "90d");
  };
  const retention = await read("renewals", "retention", "bar");
  ok("Retention Rate: twelve months of shares with a headline", retention.ok && retention.data.kind === "series" && retention.data.keys.length === 12 && retention.data.percent === true && !!retention.data.headline, retention.ok ? { headline: retention.data.kind === "series" && retention.data.headline, series: retention.data.kind === "series" && retention.data.series.map((s) => s.name) } : retention.error);
  const conv = await read("leads", "conversion", "number");
  ok("Lead Conversion Rate: a share and what it is of", conv.ok && conv.data.kind === "number" && (/^\d+(\.\d)?%$/.test(conv.data.value) || conv.data.value === "–"), conv.ok ? conv.data : conv.error);
  const trend = await read("leads", "conversionTrend", "line");
  ok("Lead Conversion Trend: twelve months", trend.ok && trend.data.kind === "series" && trend.data.keys.length === 12, trend.ok ? trend.data.kind === "series" && trend.data.headline : trend.error);
  const people = await read("leads", "byOwner", "table");
  ok("Conversion by Salesperson: a row a person", people.ok && people.data.kind === "people" && people.data.rows.every((r) => r.won <= r.closed && (r.rate === null || r.closed >= 5)), people.ok && people.data.kind === "people" ? people.data.rows.slice(0, 3) : people.ok ? "" : people.error);
  const overview = await read("leads", "overview", "tabs");
  ok(
    "Leads Overview: status, sources and qualification tabs",
    overview.ok && overview.data.kind === "tabs" && overview.data.tabs.map((t) => t.key).join() === "status,sources,quality" && overview.data.tabs[0]!.items.map((x) => x.label).join() === "Open,In progress,Won,Lost",
    overview.ok && overview.data.kind === "tabs" ? overview.data.tabs.map((t) => `${t.label}: ${t.items.map((x) => `${x.label} ${x.value}${x.note ? ` (${x.note})` : ""}`).join(", ")}`) : overview.ok ? "" : overview.error,
  );
  const places = await read("customers", "locations", "drill");
  ok("Top Customer Locations: country, state, city", places.ok && places.data.kind === "tree" && places.data.levels.length === 3, places.ok && places.data.kind === "tree" ? places.data.items.slice(0, 4).map((n) => `${n.label} ${n.value}`) : places.ok ? "" : places.error);
  const money = await read("customers", "locations", "drill", { measure: "revenue" });
  ok("  and by what was invoiced this financial year", money.ok && money.data.kind === "tree" && money.data.money === true, money.ok && money.data.kind === "tree" ? money.data.items.slice(0, 3).map((n) => `${n.label} ${Math.round(n.value)}`) : money.ok ? "" : money.error);
  const forecast = await read("finance", "forecast", "area");
  ok(
    "Revenue Forecast: history and three months ahead, every line as long as the months",
    forecast.ok &&
      forecast.data.kind === "forecast" &&
      [forecast.data.actual, forecast.data.forecast, forecast.data.low, forecast.data.high, forecast.data.lowWide, forecast.data.highWide].every((a) => a.length === (forecast.data as { keys: string[] }).keys.length),
    forecast.ok && forecast.data.kind === "forecast" ? { months: forecast.data.keys.length, note: forecast.data.note, headline: forecast.data.headline } : forecast.ok ? "" : forecast.error,
  );
  ok("a measure that isn't the locations' is dropped from other customer widgets' builder", !charts.filterFor(charts.SOURCES.customers.filters[0]!, "funnel") && charts.filterFor(charts.SOURCES.customers.filters[0]!, "locations"));

  console.log(`\n${passes} passed, ${failures} failed.`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
