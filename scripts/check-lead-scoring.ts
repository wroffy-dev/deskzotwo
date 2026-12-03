/**
 * check:lead-scoring — lead scoring made better (owner, 28 Nov 2026: "make lead scoring better and more perfect", all
 * three phases — src/lib/leads/score.ts, score-learn.ts, score-store.ts, Settings › Lead scoring).
 *
 *   · The rules: each part held to its most and saying so; calls count only when answered, a run unanswered and "not
 *     interested" count against; the customer writing back counts most; quotes, booked meetings, overdue follow-ups;
 *     silence sooner the further along; deal size against the usual deal; no designation says nothing; signals off.
 *   · The learning: nothing before 30 closed; pulled to the middle; ±6 at most; the lesson in the words.
 *   · The store, on the local workspace's own fixture: calls, a reply by email, an overdue task and a quote read in; the
 *     last score kept when the lead is won; the switches saved and every open lead rescored.
 *
 *   npm run check:lead-scoring
 */
import "dotenv/config";
import Module from "node:module";
import { randomUUID } from "node:crypto";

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
  if (request === "@/lib/session" || request.endsWith("/lib/session")) {
    return {
      requireUser: async () => {
        if (!actor) throw new Error("no actor");
        return actor;
      },
      currentUser: async () => actor,
      viewAsContext: async () => null,
      refuseWhileViewingAs: async () => null,
    };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const DAY = 86_400_000;

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const s = require("../src/lib/leads/score") as typeof import("../src/lib/leads/score");
  const learn = require("../src/lib/leads/score-learn") as typeof import("../src/lib/leads/score-learn");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const NOW = new Date("2026-11-28T06:30:00Z");
  const ago = (n: number) => new Date(NOW.getTime() - n * DAY);
  const base: import("../src/lib/leads/score").LeadSignals = {
    status: "NEW",
    source: "OTHER",
    estimatedValue: null,
    expectedCloseDate: null,
    createdAt: ago(1),
    employeeCount: null,
    isExistingCustomer: false,
    contactDesignation: null,
    requirementCount: 0,
    nearestRenewal: null,
    touchesLast14Days: 0,
    meetingsHeld: 0,
    lastTouchAt: null,
    now: NOW,
  };
  const sc = (over: Partial<typeof base>) => s.scoreLead({ ...base, ...over });
  const pts = (over: Partial<typeof base>) => sc(over).score ?? 0;
  const plain = pts({});
  const adds = (r: ReturnType<typeof sc>) => r.factors.reduce((t, f) => t + f.points, 0) === r.score;

  section("1. The rules");
  const loud = sc({ emailClicks30: 3, keyPage14: "/pricing", siteVisits30: 5, touchesLast14Days: 6, meetingsHeld: 1, replies14: 4, meetingsBooked: 1, quoteOpened30: true });
  ok("engagement stops at 25, and says so in a line of its own", loud.factors.some((f) => /Engagement counts 25 at most/.test(f.label)) && adds(loud), loud.factors.map((f) => `${f.label} ${f.points}`).join(" · "));
  ok("  so a busy inbox can't outrank a deal in negotiation", (loud.score ?? 0) < pts({ status: "NEGOTIATION", source: "REFERRAL", estimatedValue: 1_200_000, contactDesignation: "CEO", replies14: 1, lastTouchAt: ago(1), employeeCount: 300 }));
  ok("the customer writing back counts most of the engagement", pts({ replies14: 1 }) - plain === 12 && sc({ replies14: 3 }).factors.some((f) => /Wrote back to us 3 times/.test(f.label)));
  ok("a run of three unanswered calls counts against", pts({ unansweredStreak: 3 }) === Math.max(0, plain - 5) && sc({ source: "REFERRAL", unansweredStreak: 4 }).factors.some((f) => /4 calls in a row unanswered/.test(f.label)));
  ok("\"not interested\" on a call counts against, hard", sc({ source: "REFERRAL", saidNotInterested: true }).factors.some((f) => f.points === -15 && /not interested/.test(f.label)));
  ok("a quote sent, and opened, count", pts({ quoteSent: true }) - plain === 6 && pts({ quoteSent: true, quoteOpened30: true }) - plain === 12);
  ok("a meeting booked counts", pts({ meetingsBooked: 1 }) - plain === 8);
  ok("an overdue follow-up counts against", sc({ source: "REFERRAL", overdueTasks: 2 }).factors.some((f) => f.points === -5 && /2 follow-ups are overdue/.test(f.label)));
  const nego = (days: number) => sc({ status: "NEGOTIATION", source: "REFERRAL", lastTouchAt: ago(days), createdAt: ago(60) }).factors.find((f) => /Gone quiet/.test(f.label))?.points ?? 0;
  const fresh = (days: number) => sc({ status: "NEW", source: "REFERRAL", lastTouchAt: ago(days), createdAt: ago(60) }).factors.find((f) => /Gone quiet/.test(f.label))?.points ?? 0;
  ok("silence comes sooner in negotiation (10 days) than in a new lead (21)", nego(12) === -5 && fresh(12) === 0 && fresh(22) === -5, { nego12: nego(12), new12: fresh(12), new22: fresh(22) });
  ok("  and grows: double the wait −10, four times −15", nego(25) === -10 && nego(45) === -15);
  const usual = sc({ estimatedValue: 300_000, typicalDeal: 100_000 });
  ok("deal size is judged against the usual deal", usual.factors.some((f) => f.points === 12 && /well above your usual deal/.test(f.label)) && pts({ estimatedValue: 30_000, typicalDeal: 100_000 }) - plain === 3, usual.factors);
  ok("  and by plain amounts with no history", pts({ estimatedValue: 1_200_000 }) - plain === 12);
  ok("a contact with no designation earns nothing and says nothing", pts({ contactDesignation: "OTHER" }) === plain && !sc({ contactDesignation: "OTHER" }).factors.some((f) => /not the buyer/.test(f.label)));
  ok("a signal switched off counts nothing", pts({ replies14: 2, off: ["replies"] }) === plain && pts({ saidNotInterested: true, source: "REFERRAL", off: ["calls"] }) === pts({ source: "REFERRAL" }));
  ok("never over 100, and the lines still add up", (() => {
    const r = sc({ status: "NEGOTIATION", source: "REFERRAL", estimatedValue: 5_000_000, employeeCount: 300, isExistingCustomer: true, contactDesignation: "CEO", requirementCount: 3, quoteSent: true, nearestRenewal: new Date(NOW.getTime() + 20 * DAY), replies14: 5, touchesLast14Days: 5, meetingsHeld: 1, lastTouchAt: ago(1) });
    return r.score === 100 && adds(r);
  })());

  section("2. Learning from won and lost leads");
  ok("nothing learned before 30 have closed", learn.learnFrom(Array.from({ length: 29 }, (_, i) => ({ won: i % 2 === 0, keys: ["source:REFERRAL"] }))) === null);
  ok("  nor when every one was won", learn.learnFrom(Array.from({ length: 40 }, () => ({ won: true, keys: ["source:REFERRAL"] }))) === null);
  // 100 closed, 30 won. Referrals: 20 of 25 won. Cold calls: 1 of 30. Adverts: 3 of 7 (too few to learn).
  const rows = [
    ...Array.from({ length: 25 }, (_, i) => ({ won: i < 20, keys: ["source:REFERRAL"] })),
    ...Array.from({ length: 30 }, (_, i) => ({ won: i < 1, keys: ["source:CALLING"] })),
    ...Array.from({ length: 7 }, (_, i) => ({ won: i < 3, keys: ["source:ADVERTISEMENT"] })),
    ...Array.from({ length: 38 }, (_, i) => ({ won: i < 6, keys: ["source:WEBSITE"] })),
  ];
  const model = learn.learnFrom(rows)!;
  ok("the overall rate is the share won", !!model && Math.abs(model.overall - 0.3) < 1e-9 && model.closed === 100, model && { overall: model.overall });
  ok("what wins far more often earns up to +6; far less, down to −6", model.lessons["source:REFERRAL"]!.delta === 6 && model.lessons["source:CALLING"]!.delta === -6, model.lessons);
  ok("  an attribute with fewer than 8 leads isn't learned", !model.lessons["source:ADVERTISEMENT"]);
  ok("  pulled towards the middle: 20 of 25 is 80%, counted nearer 60%", model.lessons["source:REFERRAL"]!.rate === 0.8);
  const taught = sc({ source: "REFERRAL", learned: model });
  ok("a lesson moves the points and says so", taught.factors.some((f) => f.points === 18 && /Came in by referral · won 80% of 25 here/.test(f.label)), taught.factors);
  ok("  and learning switched off leaves the points as set", pts({ source: "REFERRAL", learned: model, off: ["learning"] }) === pts({ source: "REFERRAL" }));
  ok("the usual deal is the middle of the won ones, five at least", learn.middleOf([10, 20, 30, 40, 50]) === 30 && learn.middleOf([10, 20, 30, 40]) === null && learn.middleOf([1, 2, 3, 4, 5, 6]) === 3.5);

  section("3. The store, the outcome and the switches");
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const store = require("../src/lib/leads/score-store") as typeof import("../src/lib/leads/score-store");
  const actions = require("../src/actions/lead-scoring") as typeof import("../src/actions/lead-scoring");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const admin = await db.user.findFirst({ where: { active: true, isSuperAdmin: true }, select: { id: true, name: true, email: true, role: true } });
  if (!admin) throw new Error("Needs the super admin in the local database.");
  actor = { id: admin.id, name: admin.name, email: admin.email, role: admin.role };
  const run = randomUUID().slice(0, 6);
  const settingsBefore = await db.leadScoreSettings.findUnique({ where: { id: "global" } });
  let companyId: string | null = null;
  let leadId: string | null = null;
  try {
    const company = await db.company.create({ data: { name: `Zz Score ${run} Acme`, normalizedName: `zz score ${run} acme`, createdById: admin.id, ownerUserId: admin.id }, select: { id: true } });
    companyId = company.id;
    const contact = await db.contact.create({ data: { companyId, name: "Ravi Zzscore", email: `ravi.${run}@acme-${run}.example`, phone: "98765 11111", createdByUserId: admin.id }, select: { id: true } });
    const lead = await db.lead.create({ data: { title: `Zz Score ${run}`, companyId, contactId: contact.id, ownerUserId: admin.id, createdByUserId: admin.id, status: "QUALIFIED", source: "REFERRAL", createdAt: ago(20) }, select: { id: true } });
    leadId = lead.id;
    const now = new Date();
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
    for (const [h, outcome] of [[90, "CONNECTED"], [50, "NO_ANSWER"], [30, "BUSY"], [10, "NO_ANSWER"]] as const) {
      await db.callLog.create({ data: { leadId, userId: admin.id, companyId, phoneNumber: "9876511111", outcome, startedAt: hoursAgo(h), durationSeconds: outcome === "CONNECTED" ? 120 : 0 } });
    }
    const first = await store.refreshLeadScore(leadId, db, now);
    const said = first?.factors.map((f) => `${f.label} ${f.points}`).join(" · ");
    ok("only the answered call is a conversation; three unanswered in a row count against", !!first?.factors.some((f) => /A conversation in the last two weeks/.test(f.label)) && !!first?.factors.some((f) => /3 calls in a row unanswered/.test(f.label)), said);
    await db.mailMessage.create({ data: { userId: admin.id, provider: "GOOGLE", providerId: `zz-${run}`, direction: "IN", fromEmail: `ravi.${run}@acme-${run}.example`, subject: "Re: quote", snippet: "", bodyText: "Looks good", sentAt: hoursAgo(5), companyId, contactId: contact.id } });
    await db.task.create({ data: { title: `Zz follow up ${run}`, leadId, assignedToUserId: admin.id, createdByUserId: admin.id, dueDate: new Date(now.getTime() - 2 * DAY) } }).catch((e) => console.error("task fixture", e instanceof Error ? e.message : e));
    const second = await store.refreshLeadScore(leadId, db, now);
    const said2 = second?.factors.map((f) => `${f.label} ${f.points}`).join(" · ");
    ok("their email back is read in, from the contact", !!second?.factors.some((f) => /Wrote back to us/.test(f.label)), said2);
    ok("  an overdue follow-up is read in", !!second?.factors.some((f) => /follow-up is overdue/.test(f.label)), said2);
    const before = (await db.lead.findUnique({ where: { id: leadId }, select: { score: true } }))?.score;
    await db.lead.update({ where: { id: leadId }, data: { status: "WON" } });
    await store.refreshLeadScore(leadId, db, now);
    const kept = await db.leadScoreOutcome.findUnique({ where: { leadId } });
    ok("won: the last score before it is kept for the accuracy report", kept?.score === before && kept?.outcome === "WON" && kept.grade === s.gradeFor(before ?? null), { kept, before });

    const view = await actions.getLeadScoring();
    ok("the settings page reads: every signal on, the outcome counted", !!view && view.off.length === 0 && view.outcomes.reduce((t, o) => t + o.closed, 0) >= 1, view && { off: view.off, outcomes: view.outcomes });
    const saved = await actions.saveLeadScoring({ off: ["website", "nonsense"] });
    ok("a signal switched off is saved; nonsense is dropped", saved.ok && JSON.stringify(saved.data.off) === '["website"]');
    const waiting = await db.lead.count({ where: { scoreUpdatedAt: null, status: { notIn: ["WON", "LOST", "DISQUALIFIED"] } } });
    ok("  and every open lead waits to be scored again", waiting > 0, { waiting });
    const relearned = await actions.relearnLeadScoring();
    ok("learn again now works, and says what it learned from", relearned.ok && !!relearned.data.learning, relearned.ok ? { closed: relearned.data.learning?.closed, needs: relearned.data.learning?.needs } : relearned.error);
  } finally {
    if (leadId) await db.leadScoreOutcome.deleteMany({ where: { leadId } });
    if (companyId) {
      await db.task.deleteMany({ where: { title: { startsWith: `Zz follow up ${run}` } } }).catch(() => undefined);
      await db.mailMessage.deleteMany({ where: { providerId: `zz-${run}` } });
      await db.callLog.deleteMany({ where: { companyId } });
      await db.lead.deleteMany({ where: { companyId } });
      await db.company.delete({ where: { id: companyId } }).catch((e) => console.error("cleanup company", e));
    }
    await db.leadScoreSettings.deleteMany({});
    if (settingsBefore) await db.leadScoreSettings.create({ data: settingsBefore });
    await db.auditLog.deleteMany({ where: { entityType: "LeadScoreSettings", userId: admin.id, createdAt: { gte: new Date(Date.now() - 3_600_000) } } }).catch(() => undefined);
    // The sweep rescores the open leads the switches marked, a few hundred a tick.
    await store.refreshStaleLeadScores({ limit: 5000 }).catch(() => undefined);
  }

  console.log(`\n${passes} passed, ${failures} failed.`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
