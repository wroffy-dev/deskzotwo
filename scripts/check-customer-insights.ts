/**
 * A customer's Insights tab (owner, 30 Nov 2026 — src/lib/customers/insights.ts, insight-rules.ts).
 *
 *   1. The health score: a reason for every point, clamped 0–100, "not enough history" with nothing to go on.
 *   2. The signals, worst first.
 *   3. Remarks: checked as sent; read back pinned first; a risk remark lowers the score.
 *   4. News: the feed's stories kept once, Deskzo AI's line on them kept only for links it was given; dismissed ones
 *      leave the tab; the weekly watch runs on Mondays only, once.
 *   5. Wiring: the tab, the actions' access (see the customer to read; change it to add or act), the heartbeat, the AI
 *      feature, and the merge rules for the new tables.
 *
 * Nothing is fetched or sent to Deskzo AI (stand-ins answer). On the local database, every row named ZZPROBE_INSIGHTS,
 * removed in a finally.
 *
 *   npm run check:customer-insights
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
const TAG = "ZZPROBE_INSIGHTS";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};

async function cleanup() {
  await db.company.deleteMany({ where: { name: { startsWith: TAG } } });
}

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const rules = require("../src/lib/customers/insight-rules") as typeof import("../src/lib/customers/insight-rules");
  const ins = require("../src/lib/customers/insights") as typeof import("../src/lib/customers/insights");
  /* eslint-enable @typescript-eslint/no-require-imports */

  console.log("\n1. The health score");
  const base = { last12: 0, prev12: 0, overdue: 0, oldestOverdueDays: 0, onTimeShare: null, renewalsRenewed: 0, renewalsLostRecently: 0, daysSinceContact: 10, riskRemarks: 0, openTickets: 0, csat: null, contactsLeft: 0, hasHistory: true };
  ok("nothing to go on: no score", rules.healthOf({ ...base, hasHistory: false }).score === null);
  const bad = rules.healthOf({ ...base, overdue: 120_000, oldestOverdueDays: 45, last12: 68, prev12: 100, riskRemarks: 1, renewalsRenewed: 2, daysSinceContact: 6 });
  ok("every point has its reason, and they add up from 70", bad.score === 70 - 15 - 10 - 5 + 10 + 5 && bad.reasons.length === 5 && bad.reasons.some((r) => r.text === "₹1.2 L overdue for 45 days" && r.points === -15), bad);
  ok("  biggest reasons first", Math.abs(bad.reasons[0]!.points) >= Math.abs(bad.reasons[bad.reasons.length - 1]!.points));
  ok("  labelled by its score", bad.label === "Needs attention" && rules.healthOf({ ...base, renewalsRenewed: 1, onTimeShare: 0.95 }).label === "Healthy");
  const worst = rules.healthOf({ ...base, overdue: 1, oldestOverdueDays: 90, prev12: 100, last12: 10, renewalsLostRecently: 2, onTimeShare: 0.1, daysSinceContact: 200, riskRemarks: 4, openTickets: 5, csat: 2, contactsLeft: 2 });
  ok("never below 0, at risk", worst.score! >= 0 && worst.label === "At risk", worst.score);
  ok("risk remarks count at most 10", worst.reasons.find((r) => r.text.includes("risk remark"))?.points === -10);

  console.log("\n2. Signals");
  const signals = rules.signalsOf({ renewalsSoonUnquoted: 1, overdue: 150_000, daysSinceContact: 75, last12: 60, prev12: 100, contactsLeft: 1, contacts: 1, daysSinceRemark: null });
  ok("worst first: an unquoted renewal, then money overdue", signals[0]?.tone === "danger" && /renewal in 30 days, no quote/i.test(signals[0].text) && /overdue/.test(signals[1]!.text), signals);
  ok("  and the quiet ones: spend down, no contact, a contact left, one contact, no remark", signals.length === 7);
  ok("a healthy account raises none", rules.signalsOf({ renewalsSoonUnquoted: 0, overdue: 0, daysSinceContact: 3, last12: 100, prev12: 100, contactsLeft: 0, contacts: 4, daysSinceRemark: 10 }).length === 0);

  console.log("\n3. Remarks");
  ok("a remark needs words and a known kind", !rules.checkRemark({ kind: "RISK", body: " " }).ok && !rules.checkRemark({ kind: "GOSSIP", body: "hello there" }).ok && rules.checkRemark({ kind: "risk", body: "CFO changing in Jan" }).ok);
  ok("  and is kept to 1,000 characters", !rules.checkRemark({ body: "x".repeat(1001) }).ok);

  console.log("\n4. News, read");
  const read = rules.readNewsAnswer(
    'Here: [{"url":"https://a.example/1","summary":"New Pune office","suggestion":"Offer licences","action":"lead"},{"url":"https://evil.example/x","summary":"x","suggestion":"y","action":"LEAD"},{"url":"https://a.example/2","summary":"s","suggestion":"t","action":"WHATEVER"}]',
    ["https://a.example/1", "https://a.example/2"],
  );
  ok("only the links it was given; an unknown action is NONE", read.length === 2 && read[0]!.action === "LEAD" && read[1]!.action === "NONE" && !read.some((r) => r.url.includes("evil")), read);
  ok("not JSON: nothing", rules.readNewsAnswer("Sorry, I can't.", ["https://a.example/1"]).length === 0);
  ok("a headline must name the company: its distinctive word, whole", rules.namesCompany("Northstar Hospitals opens a new wing", "Northstar Hospitals LLP") && !rules.namesCompany("Tampa General takes over DeSoto Memorial", "Northstar Hospitals LLP") && !rules.namesCompany("Northstarlight launches", "Northstar Hospitals LLP"));
  ok("  a name of common words needs them all", rules.namesCompany("Global Solutions India wins a tender", "Global Solutions India Pvt Ltd") && !rules.namesCompany("Global markets rally", "Global Solutions India Pvt Ltd"));

  await cleanup();
  try {
    const someone = await db.user.findFirstOrThrow({ where: { active: true }, select: { id: true } });
    const company = await db.company.create({ data: { name: `${TAG} Acme`, normalizedName: `${TAG.toLowerCase()} acme`, createdById: someone.id }, select: { id: true } });

    console.log("\n5. Remarks and the score, stored");
    await db.customerStats.create({ data: { companyId: company.id, lifetimeValue: 500000, last12Value: 100000, prev12Value: 100000, orders: 3 } });
    const before = await ins.companyInsights(company.id, someone.id);
    await db.companyRemark.create({ data: { companyId: company.id, kind: "RISK", body: "CFO changing in Jan", authorId: someone.id } });
    await db.companyRemark.create({ data: { companyId: company.id, kind: "NEXT_STEP", body: "True-up quote by March", authorId: someone.id, pinned: true } });
    const after = await ins.companyInsights(company.id, someone.id);
    ok("a risk remark lowers the score by 5", before.health.score !== null && after.health.score === before.health.score - 5, { before: before.health.score, after: after.health.score });
    ok("remarks read back pinned first, with their author", after.remarks[0]?.pinned === true && after.remarks.length === 2 && after.remarks[0]!.mine);
    ok("the figures come from the customer's history", after.figures.lifetime === 500000 && after.figures.last12 === 100000);

    console.log("\n6. News, kept");
    const feed = [
      { title: `${TAG} Acme opens Pune office`, url: "https://news.example/acme-pune", source: "ET", date: new Date().toISOString() },
      { title: `${TAG} Acme names new CIO`, url: "https://news.example/acme-cio", source: "Mint", date: new Date().toISOString() },
      { title: `${TAG} Acme old news`, url: "https://news.example/acme-old", source: "Mint", date: new Date(Date.now() - 400 * 86_400_000).toISOString() },
    ];
    let readCalls = 0;
    ins.setTestNews(
      async () => feed,
      async ({ items }) => {
        readCalls += 1;
        return [{ url: items[0]!.url, summary: "Opening in Pune with 120 staff", suggestion: "Offer M365 for the new site", action: "LEAD" }];
      },
    );
    const first = await ins.checkNews(company.id, someone.id);
    const kept = await db.companyNewsItem.findMany({ where: { companyId: company.id }, orderBy: { title: "asc" } });
    ok("recent stories kept, the year-old one left out", first.ok && first.added === 2 && kept.length === 2, { first, kept: kept.map((k) => k.title) });
    ok("  Deskzo AI's line kept on the story it read", kept.some((k) => k.action === "LEAD" && k.suggestion === "Offer M365 for the new site") && kept.some((k) => k.action === "NONE" && k.summary === null));
    const second = await ins.checkNews(company.id, someone.id);
    ok("looked for again: nothing kept twice, nothing read twice", second.ok && second.added === 0 && readCalls === 1 && (await db.companyNewsItem.count({ where: { companyId: company.id } })) === 2);
    ins.setTestNews(async () => feed.slice(0, 1).map((f) => ({ ...f, url: "https://news.example/acme-new" })), async () => {
      throw new Error("Deskzo AI is off");
    });
    const offline = await ins.checkNews(company.id, someone.id);
    ok("without Deskzo AI the headline is still kept, and the reason said", offline.ok && offline.added === 1 && offline.note === "Deskzo AI is off");
    await db.companyNewsItem.updateMany({ where: { companyId: company.id, url: "https://news.example/acme-cio" }, data: { dismissedAt: new Date() } });
    const shown = await ins.newsOf(company.id);
    ok("a dismissed story leaves the tab", shown?.items.length === 2 && !shown.items.some((n) => n.url.endsWith("acme-cio")));

    console.log("\n7. The weekly watch");
    await db.companyNewsWatch.create({ data: { companyId: company.id, byUserId: someone.id } });
    const tuesday = new Date("2026-12-01T06:00:00Z");
    ok("not on a Tuesday", (await ins.runNewsWatch(tuesday)).reason === "not Monday");
    const monday = new Date("2026-12-07T06:00:00Z");
    await db.dailyJobRun.deleteMany({ where: { job: "insights.news-watch", day: new Date("2026-12-07T00:00:00Z") } });
    const ran = await ins.runNewsWatch(monday);
    const again = await ins.runNewsWatch(monday);
    ok("on a Monday, once: the watched customer looked for", ran.checked >= 1 && again.reason === "already ran", { ran, again });
    ok("  and its last look kept", !!(await db.companyNewsWatch.findUnique({ where: { companyId: company.id } }))?.checkedAt);
    await db.dailyJobRun.deleteMany({ where: { job: "insights.news-watch", day: new Date("2026-12-07T00:00:00Z") } });
  } finally {
    ins.setTestNews(null, null);
    await cleanup();
    ok("everything named for this check is gone", (await db.company.count({ where: { name: { startsWith: TAG } } })) === 0);
  }

  console.log("\n8. Wiring");
  const src = (p: string) => readFileSync(p, "utf8");
  const actions = src("src/actions/insights.ts");
  ok("reading needs only to see the customer", /canSeeCompany\(user\.id, company\)/.test(actions));
  ok("remarks, the watch and acting on news need to change it, and not while viewing as somebody", /mayAccessAccount\(s\.user\.id, "edit", s\.company\)/.test(actions) && /refuseWhileViewingAs/.test(actions));
  ok("a remark is changed or taken away only by whoever wrote it", (actions.match(/authorId !== e\.user\.id/g) ?? []).length === 2);
  ok("the tab is on the customer page", /key: "insights", label: "Insights"/.test(src("src/components/companies/company-detail.tsx")));
  ok("the heartbeat runs the weekly watch", /await runNewsWatch\(\)/.test(src("src/lib/marketing/heartbeat.ts")));
  ok("the AI feature is registered, as Ved's", /key: "insights\.news"/.test(src("src/lib/ai/catalogue.ts")) && /"insights\.news": "ved"/.test(src("src/lib/ai/teammate-switches.ts")));
  const merge = src("src/lib/companies/merge.ts");
  ok("merging customers knows the new tables", /"CompanyNewsWatch\.companyId"/.test(merge) && /"CompanyNewsItem\.companyId"/.test(merge));
}

main()
  .then(() => {
    console.log(failures ? `\n${failures} check(s) failed.` : "\nAll customer insights checks passed.");
    process.exit(failures ? 1 : 0);
  })
  .catch(async (err) => {
    console.error(err);
    await cleanup().catch(() => undefined);
    process.exit(1);
  });
