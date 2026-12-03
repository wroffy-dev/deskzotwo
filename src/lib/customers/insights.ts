import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { aiTurn } from "@/lib/ai/gateway";
import { historyOfCompanies } from "@/lib/customers/stats";
import { assessCompany } from "@/lib/credit/load";
import { partyStatement } from "@/lib/receivables/statement";
import { upForRenewalWhere } from "@/lib/renewal-watch-rules";
import { STILL_THERE } from "@/lib/contacts/left";
import { newsResearch } from "@/lib/research/gather";
import { workspaceClock } from "@/lib/time/workspace";
import { baseCurrency } from "@/lib/currency";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import {
  healthOf,
  namesCompany,
  readNewsAnswer,
  signalsOf,
  type Health,
  type NewsAction,
  type NewsReading,
  type RemarkKind,
  type Signal,
} from "@/lib/customers/insight-rules";

/**
 * A customer's Insights tab (owner, 30 Nov 2026: "can we have insights for customer/companies", "also remarks in
 * insights which account manager can add", "also add ai which will show latest news and developments of that company…
 * based on which actions can be suggested and taken"; then: news from free Google News feeds, refreshed weekly only
 * for customers whose account manager turns it on, "Check for news" on any; remarks by anybody who may edit the customer).
 *
 *   · The figures come from what is kept already — the daily history (src/lib/customers/stats.ts), the credit view of
 *     what is owed (src/lib/credit), renewals as the watch reads them, calls, meetings, visits, emails, tickets and
 *     feedback — read here for one customer. The health score and signals are rules (insight-rules.ts), never AI.
 *   · Remarks are the workspace's own words about the account; one can be pinned as its plan.
 *   · News: the headlines Google News's public feed has for the company's name (src/lib/research/gather.ts
 *     `newsResearch`), read by Deskzo AI for a line each and an action to take — sent the name, website and headlines
 *     only, never anything the workspace holds about the customer. Without Deskzo AI the headlines still show.
 *
 * Plain, not "use server": the actions (src/actions/insights.ts) ask who may; check scripts call it. Every table the
 * migration adds is read so that a workspace without it yet shows the rest.
 */

const DAY = 86_400_000;

export type InsightRemark = { id: string; kind: RemarkKind; body: string; pinned: boolean; author: string | null; createdAt: Date; mine: boolean };
export type InsightNews = { id: string; title: string; url: string; source: string | null; publishedAt: Date | null; summary: string | null; suggestion: string | null; action: NewsAction; actedAt: Date | null };

export type CompanyInsights = {
  health: Health;
  signals: Signal[];
  currency: string;
  figures: {
    lifetime: number;
    last12: number;
    prev12: number;
    firstOrderAt: Date | null;
    overdue: number;
    oldestOverdueDays: number;
    avgDaysToPay: number | null;
    termsDays: number | null;
    onTimeShare: number | null;
    renewals90: { count: number; value: number; quoted: number };
    lastContact: { at: Date; kind: string } | null;
    openTickets: number;
    csat: number | null;
  };
  /** What they buy from us, by brand, over two years. */
  buys: { brand: string; value: number }[];
  /** What they told us they use elsewhere, soonest renewal first. */
  elsewhere: { product: string; renewsOn: Date | null }[];
  remarks: InsightRemark[];
  news: InsightNews[];
  newsWatch: { on: boolean; checkedAt: Date | null };
  ready: boolean;
};

const TERMS_DAYS: Record<string, number> = { DUE_ON_RECEIPT: 0, ADVANCE: 0, NET_15: 15, NET_30: 30, NET_45: 45, NET_60: 60 };
const OPEN_TICKET = ["OPEN", "IN_PROGRESS", "ON_HOLD"] as const;
const BILLED = ["ISSUED", "ACCEPTED", "PARTIALLY_PAID", "PAID"] as const;
const LIVE_QUOTE: Prisma.TradeDocumentWhereInput = { docType: { in: ["PROPOSAL", "PROFORMA", "INVOICE"] }, status: { notIn: ["CANCELLED", "REJECTED", "EXPIRED"] } };

const quiet = <T>(p: Promise<T>, fallback: T): Promise<T> => p.catch(() => fallback);

/** The latest time we spoke to them, and how. */
async function lastContactOf(companyId: string, now: Date): Promise<{ at: Date; kind: string } | null> {
  const [call, meeting, visit, mail] = await Promise.all([
    quiet(db.callLog.findFirst({ where: { companyId, startedAt: { lte: now } }, orderBy: { startedAt: "desc" }, select: { startedAt: true } }), null),
    quiet(db.calendarEvent.findFirst({ where: { companyId, startsAt: { lte: now }, status: { not: "CANCELLED" } }, orderBy: { startsAt: "desc" }, select: { startsAt: true } }), null),
    quiet(db.visit.findFirst({ where: { companyId, checkInAt: { not: null, lte: now } }, orderBy: { checkInAt: "desc" }, select: { checkInAt: true } }), null),
    quiet(db.mailMessage.findFirst({ where: { companyId, sentAt: { lte: now } }, orderBy: { sentAt: "desc" }, select: { sentAt: true, direction: true } }), null),
  ]);
  const seen = [
    call && { at: call.startedAt, kind: "call" },
    meeting && { at: meeting.startsAt, kind: "meeting" },
    visit?.checkInAt && { at: visit.checkInAt, kind: "visit" },
    mail && { at: mail.sentAt, kind: mail.direction === "IN" ? "email from them" : "email" },
  ].filter((x): x is { at: Date; kind: string } => !!x);
  return seen.sort((a, b) => b.at.getTime() - a.at.getTime())[0] ?? null;
}

/** What they buy from us, by brand, over two years, in the base currency. */
async function buysByBrand(companyId: string, now: Date): Promise<{ brand: string; value: number }[]> {
  const base = baseCurrency();
  const lines = await quiet(
    db.tradeDocumentLine.findMany({
      where: {
        itemId: { not: null },
        document: { companyId, direction: "SALES", docType: { in: ["INVOICE", "DEBIT_NOTE", "CREDIT_NOTE"] }, status: { in: [...BILLED] }, issueDate: { gte: new Date(now.getTime() - 730 * DAY) } },
      },
      select: { lineTotal: true, item: { select: { brand: { select: { name: true } } } }, document: { select: { docType: true, currency: true, exchangeRate: true } } },
      take: 5000,
    }),
    [],
  );
  const sums = new Map<string, number>();
  for (const l of lines) {
    const brand = l.item?.brand?.name;
    if (!brand) continue;
    const rate = l.document.currency === base ? 1 : Number(l.document.exchangeRate) || 1;
    const value = Number(l.lineTotal) * rate * (l.document.docType === "CREDIT_NOTE" ? -1 : 1);
    sums.set(brand, (sums.get(brand) ?? 0) + value);
  }
  return [...sums].filter(([, v]) => v > 0).map(([brand, value]) => ({ brand, value: Math.round(value) })).sort((a, b) => b.value - a.value).slice(0, 8);
}

export async function remarksOf(companyId: string, viewerId: string): Promise<InsightRemark[] | null> {
  try {
    const rows = await db.companyRemark.findMany({ where: { companyId, deletedAt: null }, orderBy: [{ pinned: "desc" }, { createdAt: "desc" }], take: 50 });
    const names = new Map((await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.authorId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    return rows.map((r) => ({ id: r.id, kind: r.kind as RemarkKind, body: r.body, pinned: r.pinned, author: r.authorId ? (names.get(r.authorId) ?? null) : null, createdAt: r.createdAt, mine: r.authorId === viewerId }));
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

export async function newsOf(companyId: string): Promise<{ items: InsightNews[]; watch: { on: boolean; checkedAt: Date | null } } | null> {
  try {
    const [items, watch] = await Promise.all([
      db.companyNewsItem.findMany({ where: { companyId, dismissedAt: null }, orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: 8 }),
      db.companyNewsWatch.findUnique({ where: { companyId } }),
    ]);
    return {
      items: items.map((n) => ({ id: n.id, title: n.title, url: n.url, source: n.source, publishedAt: n.publishedAt, summary: n.summary, suggestion: n.suggestion, action: n.action as NewsAction, actedAt: n.actedAt })),
      watch: { on: !!watch, checkedAt: watch?.checkedAt ?? null },
    };
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

/** Everything the tab shows, for one customer — after the action has decided this person may see it. */
export async function companyInsights(companyId: string, viewerId: string, now = new Date()): Promise<CompanyInsights> {
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId }, select: { id: true, paymentTerms: true } });
  const in90 = new Date(now.getTime() + 90 * DAY);
  const in30 = new Date(now.getTime() + 30 * DAY);
  const [historyMap, credit, renewals, lastContact, contacts, contactsLeft, openTickets, csat, buys, elsewhere, remarks, news] = await Promise.all([
    quiet(historyOfCompanies([companyId]), null),
    quiet(assessCompany(companyId, now), null),
    quiet(
      db.companyProduct.findMany({
        where: { AND: [upForRenewalWhere(now, in90), { companyId }] },
        select: { endDate: true, quantity: true, unitPrice: true, item: { select: { sellingPrice: true } }, documentLines: { where: { document: LIVE_QUOTE }, select: { id: true }, take: 1 } },
        take: 200,
      }),
      [],
    ),
    lastContactOf(companyId, now),
    quiet(db.contact.count({ where: { companyId, ...STILL_THERE } }), 0),
    quiet(db.contact.count({ where: { companyId, leftAt: { gte: new Date(now.getTime() - 90 * DAY) } } }), 0),
    quiet(db.ticket.count({ where: { companyId, status: { in: [...OPEN_TICKET] }, createdAt: { gte: new Date(now.getTime() - 90 * DAY) } } }), 0),
    quiet(db.feedbackResponse.aggregate({ where: { request: { companyId }, submittedAt: { gte: new Date(now.getTime() - 365 * DAY) } }, _avg: { rating: true } }), null),
    buysByBrand(companyId, now),
    quiet(db.installedElsewhere.findMany({ where: { companyId }, orderBy: [{ renewsOn: { sort: "asc", nulls: "last" } }], take: 6, select: { productName: true, renewsOn: true } }), []),
    remarksOf(companyId, viewerId),
    newsOf(companyId),
  ]);
  const h = historyMap?.get(companyId) ?? null;
  // What is past due, as the customer's statement counts it — the figure its page's header shows. The credit view's
  // own sum differs where payments were taken against bills it reads as still open (seen 30 Nov 2026).
  const statement = await quiet(partyStatement("AR", companyId), null);
  const late = statement?.openDocuments.filter((d) => d.daysOverdue > 0) ?? [];
  const renewalValue = renewals.reduce((s, r) => s + Number(r.quantity ?? 1) * Number(r.unitPrice ?? r.item?.sellingPrice ?? 0), 0);
  const quoted = renewals.filter((r) => r.documentLines.length > 0).length;
  const soonUnquoted = renewals.filter((r) => r.endDate && r.endDate <= in30 && r.documentLines.length === 0).length;
  const daysSinceContact = lastContact ? Math.max(0, Math.floor((now.getTime() - lastContact.at.getTime()) / DAY)) : null;
  const riskRemarks = (remarks ?? []).filter((r) => r.kind === "RISK" && now.getTime() - r.createdAt.getTime() <= 90 * DAY).length;
  const lastRemark = (remarks ?? []).reduce<Date | null>((latest, r) => (!latest || r.createdAt > latest ? r.createdAt : latest), null);
  const csatAvg = csat?._avg.rating ?? null;
  const overdue = statement ? late.reduce((t, d) => t + d.rupees, 0) : (h?.overdue ?? 0);
  const oldestOverdueDays = late.reduce((m, d) => Math.max(m, d.daysOverdue), 0);

  const health = healthOf({
    last12: h?.last12Value ?? 0,
    prev12: h?.prev12Value ?? 0,
    overdue,
    oldestOverdueDays,
    onTimeShare: credit?.metrics.onTimeShare ?? null,
    renewalsRenewed: h?.renewalsRenewed ?? 0,
    renewalsLostRecently: h?.renewalsLostRecently ?? 0,
    daysSinceContact,
    riskRemarks,
    openTickets,
    csat: csatAvg,
    contactsLeft,
    hasHistory: !!h && (h.orders > 0 || h.lifetimeValue > 0 || h.liveSubscriptions > 0),
  });
  const signals = signalsOf({
    renewalsSoonUnquoted: soonUnquoted,
    overdue,
    daysSinceContact,
    last12: h?.last12Value ?? 0,
    prev12: h?.prev12Value ?? 0,
    contactsLeft,
    contacts,
    daysSinceRemark: lastRemark ? Math.floor((now.getTime() - lastRemark.getTime()) / DAY) : null,
  });

  return {
    health,
    signals,
    currency: baseCurrency(),
    figures: {
      lifetime: h?.lifetimeValue ?? 0,
      last12: h?.last12Value ?? 0,
      prev12: h?.prev12Value ?? 0,
      firstOrderAt: h?.firstOrderAt ? new Date(h.firstOrderAt) : null,
      overdue,
      oldestOverdueDays,
      avgDaysToPay: h?.avgDaysToPay ?? null,
      termsDays: company.paymentTerms ? (TERMS_DAYS[company.paymentTerms] ?? null) : null,
      onTimeShare: credit?.metrics.onTimeShare ?? null,
      renewals90: { count: renewals.length, value: Math.round(renewalValue), quoted },
      lastContact,
      openTickets,
      csat: csatAvg,
    },
    buys,
    elsewhere: elsewhere.map((e) => ({ product: e.productName, renewsOn: e.renewsOn })),
    remarks: remarks ?? [],
    news: news?.items ?? [],
    newsWatch: news?.watch ?? { on: false, checkedAt: null },
    ready: remarks !== null && news !== null,
  };
}

// ─── News ─────────────────────────────────────────────────────────────────────────────────────────

const NEWS_SYSTEM = [
  "You read news headlines about one company for an Indian IT and software reseller's account manager.",
  "For each headline, write a one-line summary and one practical action the account manager could take as a seller of software licences, cloud, security and IT hardware.",
  "Pick action: LEAD (a chance to sell — expansion, a new office, funding, a new project), TASK (something to do — introduce yourself, call, check), CONTACT (a named new leader worth adding), RISK (layoffs, cost cuts, an acquisition that may move buying elsewhere, trouble), or NONE (not relevant to selling to them).",
  "If a headline is not clearly about this company — another company with a similar name — set action to NONE and say so in the summary.",
  "Answer with only a JSON array: [{\"url\": \"…exactly as given…\", \"summary\": \"…\", \"suggestion\": \"…\", \"action\": \"LEAD|TASK|CONTACT|RISK|NONE\"}]. No other text.",
].join(" ");

type NewsReader = (input: { userId: string; companyName: string; website: string | null; items: { title: string; url: string; source: string | null; date: string | null }[] }) => Promise<NewsReading[]>;
let testReader: NewsReader | null = null;
let testFeed: ((name: string) => Promise<{ title: string; url: string; source: string | null; date: string | null }[]>) | null = null;

/** For the checks: the feed and Deskzo AI's reading come from here. Null puts the real ones back. */
export function setTestNews(feed: typeof testFeed, reader: NewsReader | null) {
  testFeed = feed;
  testReader = reader;
}

const aiReader: NewsReader = async ({ userId, companyName, website, items }) => {
  const prompt = [`Company: ${companyName}${website ? ` (${website})` : ""}`, "Headlines:", ...items.map((n) => `- ${n.date ? n.date.slice(0, 10) : "undated"} | ${n.title}${n.source ? ` (${n.source})` : ""} | ${n.url}`)].join("\n");
  const out = await aiTurn({ userId, feature: "insights.news", system: NEWS_SYSTEM, history: [{ role: "user", text: prompt }], tools: [] });
  return readNewsAnswer(out.text, items.map((n) => n.url));
};

export type NewsCheck = { ok: true; found: number; added: number; read: boolean; note: string | null } | { ok: false; error: string };

/**
 * The company's news looked for now: Google News's headlines for its name (the last 120 days, at most 8), the new ones
 * kept, and Deskzo AI's line and suggestion on them when it can — as `userId`, whose credits it uses. A story already
 * kept isn't kept again, nor read again.
 */
export async function checkNews(companyId: string, userId: string, now = new Date()): Promise<NewsCheck> {
  const company = await db.company.findUnique({ where: { id: companyId }, select: { id: true, name: true, website: true } });
  if (!company) return { ok: false, error: "That customer isn't there any more." };
  let items: { title: string; url: string; source: string | null; date: string | null }[];
  if (testFeed) items = await testFeed(company.name);
  else {
    const found = await newsResearch(company.name);
    if (found.error) return { ok: false, error: found.error };
    items = found.items;
  }
  // Only stories whose headline names the company: Google also matches words in the body, and a common name finds
  // other companies (seen 30 Nov 2026). Then the last 120 days, at most 8.
  items = items.filter((n) => namesCompany(n.title, company.name) && (!n.date || now.getTime() - new Date(n.date).getTime() <= 120 * DAY)).slice(0, 8);
  try {
    const known = new Set((await db.companyNewsItem.findMany({ where: { companyId, url: { in: items.map((n) => n.url) } }, select: { url: true } })).map((r) => r.url));
    const fresh = items.filter((n) => !known.has(n.url));
    let readings: NewsReading[] = [];
    let note: string | null = null;
    if (fresh.length) {
      try {
        readings = await (testReader ?? aiReader)({ userId, companyName: company.name, website: company.website, items: fresh });
      } catch (err) {
        note = err instanceof Error ? err.message : "Deskzo AI couldn't read the news just now.";
      }
    }
    const byUrl = new Map(readings.map((r) => [r.url, r]));
    for (const n of fresh) {
      const r = byUrl.get(n.url);
      await db.companyNewsItem
        .create({
          data: {
            companyId,
            title: n.title.slice(0, 300),
            url: n.url.slice(0, 1000),
            source: n.source?.slice(0, 120) ?? null,
            publishedAt: n.date ? new Date(n.date) : null,
            summary: r?.summary || null,
            suggestion: r?.suggestion || null,
            action: r?.action ?? "NONE",
          },
        })
        .catch((err: unknown) => {
          if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
        });
    }
    await db.companyNewsWatch.updateMany({ where: { companyId }, data: { checkedAt: now } });
    return { ok: true, found: items.length, added: fresh.length, read: readings.length > 0, note };
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: "This workspace can't keep news until its next update." };
    throw err;
  }
}

const NEWS_JOB = "insights.news-watch";

/**
 * The heartbeat's turn: on a Monday, once, the news for every customer an account manager asked to watch — as that
 * person, so their credits and daily limit apply. At most 40 a week; the oldest checked first.
 */
export async function runNewsWatch(now = new Date()): Promise<{ checked: number; reason?: string }> {
  if (!(await moduleAvailableForTenant("companies"))) return { checked: 0, reason: "companies are off" };
  const clock = await workspaceClock();
  if (clock.parts(now).weekday !== 1) return { checked: 0, reason: "not Monday" };
  try {
    await db.dailyJobRun.create({ data: { job: NEWS_JOB, day: clock.calendarDate(now), ranAt: now } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { checked: 0, reason: "already ran" };
    if (notMigratedYet(err)) return { checked: 0, reason: "not migrated" };
    throw err;
  }
  const watched = await db.companyNewsWatch
    .findMany({ where: { byUserId: { not: null }, OR: [{ checkedAt: null }, { checkedAt: { lt: new Date(now.getTime() - 6 * DAY) } }] }, orderBy: { checkedAt: { sort: "asc", nulls: "first" } }, take: 40 })
    .catch(() => []);
  const active = new Set((await db.user.findMany({ where: { id: { in: watched.map((w) => w.byUserId!) }, active: true }, select: { id: true } })).map((u) => u.id));
  let checked = 0;
  for (const w of watched) {
    if (!active.has(w.byUserId!)) continue;
    const out = await checkNews(w.companyId, w.byUserId!, now).catch(() => null);
    if (out?.ok) checked += 1;
  }
  return { checked };
}
