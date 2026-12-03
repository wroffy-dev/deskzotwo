/**
 * The People overview's rules, pure (owner, 29 Nov 2026 — src/lib/hr/overview.ts): where each person stands today, and
 * what a list of people adds up to.
 */

export type TodayState = "IN" | "WFH" | "HALF_DAY" | "ON_LEAVE" | "ABSENT" | "NOT_IN_YET" | "OFF";

export type TodayFacts = {
  /** Their attendance row for today, if any. */
  status: "PRESENT" | "WORK_FROM_HOME" | "HALF_DAY" | "ON_LEAVE" | "ABSENT" | "WEEK_OFF" | "HOLIDAY" | null;
  /** Approved leave covering today. */
  onLeave: boolean;
  /** A holiday for the company (not an optional one) today. */
  holiday: boolean;
  /** Their shift's week off today. */
  weekOff: boolean;
  /** When their day starts, in minutes after midnight, and the grace after it; null where neither shift nor office hours say. */
  startMinute: number | null;
  graceMinutes: number;
  /** Now, in minutes after midnight, on the workspace's clock. */
  nowMinute: number;
};

/** A day starts at ten where nobody has set office hours or a shift. */
export const DEFAULT_START_MINUTE = 10 * 60;

/**
 * Where somebody stands today. Their attendance row decides when there is one. Without one: on approved leave, off (a
 * holiday or their week off), absent once their start and its grace have passed — before that, not in yet. Nobody is
 * called absent before their day has begun.
 */
export function todayState(f: TodayFacts): TodayState {
  switch (f.status) {
    case "PRESENT":
      return "IN";
    case "WORK_FROM_HOME":
      return "WFH";
    case "HALF_DAY":
      return "HALF_DAY";
    case "ON_LEAVE":
      return "ON_LEAVE";
    case "ABSENT":
      return "ABSENT";
    case "WEEK_OFF":
    case "HOLIDAY":
      return "OFF";
  }
  if (f.onLeave) return "ON_LEAVE";
  if (f.holiday || f.weekOff) return "OFF";
  const start = f.startMinute ?? DEFAULT_START_MINUTE;
  return f.nowMinute >= start + Math.max(0, f.graceMinutes) ? "ABSENT" : "NOT_IN_YET";
}

export type TodayCounts = Record<TodayState, number> & { expected: number };

/** How many stand where; `expected` is everyone not off today — what present and absent are a share of. */
export function countToday(states: TodayState[]): TodayCounts {
  const out: TodayCounts = { IN: 0, WFH: 0, HALF_DAY: 0, ON_LEAVE: 0, ABSENT: 0, NOT_IN_YET: 0, OFF: 0, expected: 0 };
  for (const s of states) out[s] += 1;
  out.expected = states.length - out.OFF;
  return out;
}

/** A share as a whole percentage with one decimal, or null where there is nothing to share. */
export function shareOf(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

/** The next time a yearly date comes round, from today (both held as `@db.Date` holds a day), and in how many days. */
export function nextOccurrence(date: Date, today: Date): { on: Date; inDays: number; years: number } {
  let next = new Date(Date.UTC(today.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  if (next < today) next = new Date(Date.UTC(today.getUTCFullYear() + 1, date.getUTCMonth(), date.getUTCDate()));
  return { on: next, inDays: Math.round((next.getTime() - today.getTime()) / 86_400_000), years: next.getUTCFullYear() - date.getUTCFullYear() };
}
