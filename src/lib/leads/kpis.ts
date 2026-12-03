import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

/**
 * The strip above the Leads list (owner, 29 Nov 2026): four numbers for the leads the list's filters match, this
 * person's own reach included — the last 30 days against the 30 before, each with a day-by-day line.
 *
 *   · New leads — added in the period.
 *   · Qualified — moves into a Qualified stage in the period (the stage-change notes, src/lib/pipeline/rules.ts).
 *   · First response — for leads added in the period, the hours to the first call, email or meeting logged on them.
 *     Leads nobody has answered yet don't count towards it; they show as "waiting".
 *   · Hot leads — open leads scoring 70 or more now. A score has no history, so it has no trend.
 */

export type Kpi = { value: number | null; previous: number | null; series: number[] };
export type LeadKpis = { newLeads: Kpi; qualified: Kpi; firstResponseHours: Kpi & { waiting: number }; hot: { value: number; open: number } };

const DAY = 86_400_000;
const PERIOD = 30;
/** Enough for a month's first responses in a busy workspace; past it, the average is of the newest. */
const MOST_FOR_RESPONSE = 5000;

const dayIndex = (at: Date, start: number) => Math.floor((at.getTime() - start) / DAY);

function daily(dates: Date[], start: number): number[] {
  const out = new Array<number>(PERIOD).fill(0);
  for (const d of dates) {
    const i = dayIndex(d, start);
    if (i >= 0 && i < PERIOD) out[i]! += 1;
  }
  return out;
}

export async function leadKpis(where: Prisma.LeadWhereInput, now = new Date()): Promise<LeadKpis> {
  const end = now.getTime();
  const start = end - PERIOD * DAY;
  const before = start - PERIOD * DAY;
  const inPeriod = { gte: new Date(start), lte: now };
  const inBefore = { gte: new Date(before), lt: new Date(start) };

  const [added, addedBefore, qualifiedMoves, qualifiedBefore, answered, hot, open] = await Promise.all([
    db.lead.findMany({ where: { AND: [where, { createdAt: inPeriod }] }, select: { createdAt: true } }),
    db.lead.count({ where: { AND: [where, { createdAt: inBefore }] } }),
    db.activity.findMany({ where: { type: "STAGE_CHANGE", occurredAt: inPeriod, notes: { contains: " to QUALIFIED" }, lead: where }, select: { occurredAt: true } }),
    db.activity.count({ where: { type: "STAGE_CHANGE", occurredAt: inBefore, notes: { contains: " to QUALIFIED" }, lead: where } }),
    db.lead.findMany({
      where: { AND: [where, { createdAt: { gte: new Date(before), lte: now } }] },
      orderBy: { createdAt: "desc" },
      take: MOST_FOR_RESPONSE,
      select: {
        createdAt: true,
        activities: { where: { type: { in: ["CALL", "EMAIL", "MEETING"] } }, orderBy: { occurredAt: "asc" }, take: 1, select: { occurredAt: true } },
      },
    }),
    db.lead.count({ where: { AND: [where, { score: { gte: 70 } }, { status: { notIn: ["WON", "LOST", "DISQUALIFIED"] } }] } }),
    db.lead.count({ where: { AND: [where, { status: { notIn: ["WON", "LOST", "DISQUALIFIED"] } }] } }),
  ]);

  // First response, by the day each lead came in.
  const hours = (l: (typeof answered)[number]) => {
    const first = l.activities[0]?.occurredAt;
    return first ? Math.max(0, (first.getTime() - l.createdAt.getTime()) / 3_600_000) : null;
  };
  const now30 = answered.filter((l) => l.createdAt.getTime() >= start);
  const then30 = answered.filter((l) => l.createdAt.getTime() < start);
  const average = (rows: typeof answered) => {
    const hs = rows.map(hours).filter((h): h is number => h !== null);
    return hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : null;
  };
  const responseSeries = new Array<number>(PERIOD).fill(0).map((_, i) => {
    const day = now30.filter((l) => dayIndex(l.createdAt, start) === i);
    return average(day) ?? 0;
  });

  return {
    newLeads: { value: added.length, previous: addedBefore, series: daily(added.map((a) => a.createdAt), start) },
    qualified: { value: qualifiedMoves.length, previous: qualifiedBefore, series: daily(qualifiedMoves.map((q) => q.occurredAt), start) },
    firstResponseHours: { value: average(now30), previous: average(then30), series: responseSeries, waiting: now30.filter((l) => !l.activities.length).length },
    hot: { value: hot, open },
  };
}
