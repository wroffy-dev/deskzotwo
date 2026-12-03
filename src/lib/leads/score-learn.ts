import type { Prisma, PrismaClient } from "@prisma/client";
import { db as defaultDb } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { lessonKeys, SIGNAL_GROUPS, type LearnedModel, type Lesson, type SignalGroup } from "@/lib/leads/score";

/**
 * What a workspace's own won and lost leads teach its lead scores (owner, 28 Nov 2026 — "make lead scoring better and
 * more perfect"; src/lib/leads/score.ts).
 *
 * For each thing a lead is known by when it comes in — where it came from, what it is worth against the usual deal,
 * the company's size and industry, who we talk to — the share of the closed leads that were won, against the share of
 * all of them. One that wins twice as often as the rest moves its points up by 6; half as often, down by 6; in between,
 * in proportion.
 *
 *   · **Enough to go on.** Nothing is learned before 30 leads have closed, both ways; an attribute needs 8 of them.
 *   · **Pulled towards the middle.** Each rate is counted as if 10 more leads had closed at the workspace's own rate, so
 *     three lucky wins don't make a rule.
 *   · **Things that stay put.** Only what a lead had from the start: how often a lead was called or quoted says as much
 *     about how hard somebody worked it as about the customer, and a won lead's company always ends up a customer.
 *   · **The last two years**, at most 5,000 leads; worked out again once a day.
 *
 * `learnFrom` is pure; the rest reads and keeps it.
 */

type Db = PrismaClient | Prisma.TransactionClient;
const DAY = 24 * 60 * 60 * 1000;

export const MIN_CLOSED = 30;
export const MIN_PER_ATTRIBUTE = 8;
const PULL = 10;
const MOST = 6;

export type LearnedFrom = { won: boolean; keys: (string | null)[] };

export function learnFrom(rows: LearnedFrom[]): LearnedModel | null {
  const closed = rows.length;
  const wins = rows.filter((r) => r.won).length;
  if (closed < MIN_CLOSED || wins === 0 || wins === closed) return null;
  const overall = wins / closed;
  const tally = new Map<string, { n: number; w: number }>();
  for (const r of rows) {
    for (const key of r.keys) {
      if (!key) continue;
      const t = tally.get(key) ?? { n: 0, w: 0 };
      t.n += 1;
      if (r.won) t.w += 1;
      tally.set(key, t);
    }
  }
  const lessons: Record<string, Lesson> = {};
  for (const [key, t] of tally) {
    if (t.n < MIN_PER_ATTRIBUTE) continue;
    const pulled = (t.w + PULL * overall) / (t.n + PULL);
    const delta = Math.max(-MOST, Math.min(MOST, Math.round(MOST * Math.log2(pulled / overall))));
    lessons[key] = { delta, rate: t.w / t.n, n: t.n };
  }
  return { overall, closed, lessons };
}

/** The middle value of the deals the workspace won in the last two years — five at least, else null. Pure. */
export function middleOf(values: number[]): number | null {
  const v = values.filter((x) => x > 0).sort((a, b) => a - b);
  if (v.length < 5) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

export type StoredModel = LearnedModel & { typical: number | null; computedAt: string };

/** Learns again from the closed leads and keeps it. */
export async function computeScoreModel(db: Db = defaultDb, now = new Date()): Promise<StoredModel> {
  const since = new Date(now.getTime() - 730 * DAY);
  const won = await db.lead.findMany({ where: { status: "WON", updatedAt: { gte: since }, estimatedValue: { gt: 0 } }, select: { estimatedValue: true }, take: 5000 });
  const typical = middleOf(won.map((l) => Number(l.estimatedValue)));
  const closed = await db.lead.findMany({
    where: { status: { in: ["WON", "LOST", "DISQUALIFIED"] }, updatedAt: { gte: since } },
    orderBy: { updatedAt: "desc" },
    take: 5000,
    select: { status: true, source: true, estimatedValue: true, company: { select: { employeeCount: true, industryId: true } }, contact: { select: { designation: true } } },
  });
  const rows: LearnedFrom[] = closed.map((l) => {
    const k = lessonKeys({
      source: l.source,
      estimatedValue: l.estimatedValue === null ? null : Number(l.estimatedValue),
      typicalDeal: typical,
      employeeCount: l.company.employeeCount,
      contactDesignation: l.contact?.designation ?? null,
      industryId: l.company.industryId,
    });
    return { won: l.status === "WON", keys: [k.source, k.value, k.size, k.role, k.industry] };
  });
  const model = learnFrom(rows) ?? { overall: rows.length ? rows.filter((r) => r.won).length / rows.length : 0, closed: rows.length, lessons: {} };
  const stored: StoredModel = { ...model, typical, computedAt: now.toISOString() };
  const wins = rows.filter((r) => r.won).length;
  try {
    await db.leadScoreModel.upsert({
      where: { id: "global" },
      create: { id: "global", data: stored as unknown as Prisma.InputJsonValue, closed: rows.length, wins, computedAt: now },
      update: { data: stored as unknown as Prisma.InputJsonValue, closed: rows.length, wins, computedAt: now },
    });
  } catch (err) {
    // Two refreshes learning at once: the other kept it.
    const taken = typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
    if (!notMigratedYet(err) && !taken) throw err;
  }
  return stored;
}

/** The kept lessons, learned again when a day old; null when the workspace isn't migrated yet. Never throws. */
export async function scoreModel(db: Db = defaultDb, now = new Date()): Promise<StoredModel | null> {
  try {
    const row = await db.leadScoreModel.findUnique({ where: { id: "global" } });
    if (row && now.getTime() - row.computedAt.getTime() < DAY) return row.data as unknown as StoredModel;
    return await computeScoreModel(db, now);
  } catch (err) {
    if (!notMigratedYet(err)) console.error("[score] learning left out", err instanceof Error ? err.message : err);
    return null;
  }
}

/** The signals an admin left out (Settings › Lead scoring); none where never saved or not migrated. Never throws. */
export async function scoreSignalsOff(db: Db = defaultDb): Promise<SignalGroup[]> {
  try {
    const row = await db.leadScoreSettings.findUnique({ where: { id: "global" }, select: { off: true } });
    return (row?.off ?? []).filter((g): g is SignalGroup => (SIGNAL_GROUPS as readonly string[]).includes(g));
  } catch {
    return [];
  }
}
