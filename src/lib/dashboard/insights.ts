import type { TreeNode } from "@/lib/dashboard/charts";

/**
 * The sums behind the dashboard's newer widgets (owner, 29 Nov 2026: retention, lead conversion overall and by
 * salesperson, customer locations, the leads overview and a revenue forecast). Pure — no database, no clock — so each
 * rule is checkable (scripts/check-dashboard-insights.ts); src/lib/dashboard/data.ts reads the rows and calls these.
 */

// ─── Shares ─────────────────────────────────────────────────────────────────

/** A share out of 100 to one place, or null when there is nothing to share out. */
export const shareOf = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** "+12 pts vs …" between two shares; "No change" when even; null when either is missing. */
export function pointsDelta(now: number | null, before: number | null, against: string): { delta: string | null; tone: "up" | "down" | "flat" } {
  if (now === null || before === null) return { delta: null, tone: "flat" };
  const d = Math.round((now - before) * 10) / 10;
  if (d === 0) return { delta: `No change ${against}`, tone: "flat" };
  return { delta: `${d > 0 ? "+" : "−"}${Math.abs(d)} pts ${against}`, tone: d > 0 ? "up" : "down" };
}

// ─── Retention ──────────────────────────────────────────────────────────────

/** A company's size as the retention chart splits it; null when nobody recorded how many work there. */
export type SizeGroup = "Small" | "Mid-size" | "Large";
export const SIZE_GROUPS: readonly SizeGroup[] = ["Small", "Mid-size", "Large"];
export const SIZE_WORDS: Record<SizeGroup, string> = { Small: "Small (1–50)", "Mid-size": "Mid-size (51–500)", Large: "Large (500+)" };
export function sizeGroup(employees: number | null | undefined): SizeGroup | null {
  if (!employees || employees < 1) return null;
  return employees <= 50 ? "Small" : employees <= 500 ? "Mid-size" : "Large";
}

/** One subscription whose term ended: the month it ended (`yyyy-mm`), whether it was renewed, its company's size. */
export type Ended = { month: string; renewed: boolean; size: SizeGroup | null };

/**
 * Each month's retention — renewed of those that ended — overall and by size. A month with none ended has no rate
 * (null, drawn as nothing), not 0%. A size with nothing in any month isn't drawn at all.
 */
export function retentionSeries(rows: Ended[], months: string[]) {
  const rate = (pick: (r: Ended) => boolean) =>
    months.map((m) => {
      const ended = rows.filter((r) => r.month === m && pick(r));
      return shareOf(ended.filter((r) => r.renewed).length, ended.length);
    });
  const overall = rate(() => true);
  const bySize = SIZE_GROUPS.map((g) => ({ name: SIZE_WORDS[g], values: rate((r) => r.size === g) })).filter((s) => s.values.some((v) => v !== null));
  return { overall, bySize };
}

// ─── Conversion ─────────────────────────────────────────────────────────────

/** Won of those closed: won, lost and disqualified. */
export function winRate(won: number, closed: number): number | null {
  return shareOf(won, closed);
}

/** Fewer closed leads than this, and a person's rate isn't shown — one won of one is no record. */
export const FEWEST_TO_RATE = 5;

export type ClosedLead = { ownerId: string | null; won: boolean; value: number; createdAt: Date; closedAt: Date };

/** Each person's closed leads, won, rate, value won and days to a win — the most won first. */
export function ownerRows(leads: ClosedLead[], names: Map<string, string>) {
  const by = new Map<string, ClosedLead[]>();
  for (const l of leads) {
    const key = l.ownerId ?? "";
    by.set(key, [...(by.get(key) ?? []), l]);
  }
  return [...by.entries()]
    .map(([id, rows]) => {
      const won = rows.filter((r) => r.won);
      const days = won.map((r) => Math.max(0, Math.round((r.closedAt.getTime() - r.createdAt.getTime()) / 86_400_000)));
      return {
        name: id ? (names.get(id) ?? "Someone who left") : "No owner",
        closed: rows.length,
        won: won.length,
        rate: rows.length >= FEWEST_TO_RATE ? winRate(won.length, rows.length) : null,
        value: Math.round(won.reduce((s, r) => s + r.value, 0)),
        days: days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : null,
      };
    })
    .sort((a, b) => b.won - a.won || b.value - a.value || b.closed - a.closed);
}

/** A lead's status as the overview's Status tab groups it. */
export type StatusGroup = "Open" | "In progress" | "Won" | "Lost";
export const STATUS_GROUPS: readonly StatusGroup[] = ["Open", "In progress", "Won", "Lost"];
export function statusGroup(status: string): StatusGroup {
  if (status === "WON") return "Won";
  if (status === "LOST" || status === "DISQUALIFIED") return "Lost";
  if (status === "NEW" || status === "CONTACTED") return "Open";
  return "In progress";
}

// ─── Places ─────────────────────────────────────────────────────────────────

export type Placed = { country: string | null; state: string | null; city: string | null; value: number };

const tidy = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
/** One spelling for a place: "tamil nadu", "Tamil Nadu " and "TAMIL NADU" are one. */
const keyOf = (s: string) => s.toLowerCase();

/**
 * Country, then state, then city — each with what is there and the places inside it, biggest first, at most `top` a
 * level with the rest as "Other". Nothing recorded reads "Not recorded", kept last.
 */
export function placeTree(rows: Placed[], top = 12): TreeNode[] {
  const levels = ["country", "state", "city"] as const;
  const build = (list: Placed[], depth: number): TreeNode[] => {
    const level = levels[depth]!;
    const groups = new Map<string, { label: string; rows: Placed[] }>();
    for (const r of list) {
      const label = tidy(r[level]) || "Not recorded";
      const k = keyOf(label);
      const g = groups.get(k) ?? { label, rows: [] };
      g.rows.push(r);
      groups.set(k, g);
    }
    const all = [...groups.values()]
      .map((g) => ({ label: g.label, value: Math.round(g.rows.reduce((s, r) => s + r.value, 0) * 100) / 100, rows: g.rows }))
      .filter((n) => n.value > 0)
      .sort((a, b) => b.value - a.value);
    // "Not recorded" always shows, on its own and last — never folded into "Other", which would hide the gap.
    const unknown = all.find((n) => n.label === "Not recorded");
    const nodes = all.filter((n) => n !== unknown);
    const shown = nodes.slice(0, top);
    const rest = nodes.slice(top);
    const out: TreeNode[] = shown.map((n) => ({
      label: n.label,
      value: n.value,
      ...(depth < levels.length - 1 ? { children: build(n.rows, depth + 1) } : {}),
    }));
    if (rest.length) out.push({ label: `Other (${rest.length})`, value: Math.round(rest.reduce((s, n) => s + n.value, 0) * 100) / 100 });
    if (unknown) out.push({ label: unknown.label, value: unknown.value });
    return out;
  };
  return build(rows, 0);
}

// ─── Forecast ───────────────────────────────────────────────────────────────

/** Months of history the forecast needs, and how far ahead it goes. */
export const FORECAST_NEEDS = 6;
export const FORECAST_AHEAD = 3;

/**
 * The next months from a straight line fitted to the months before, with the spread of the months around that line:
 * the likely range is one spread either side, the wide one two — each widening the further ahead (by the square root
 * of how far). Nothing below zero. Null with fewer than `FORECAST_NEEDS` months, or all of them nothing.
 */
export function forecastFrom(history: number[], ahead = FORECAST_AHEAD): { mid: number[]; spread: number[] } | null {
  const n = history.length;
  if (n < FORECAST_NEEDS || history.every((v) => v === 0)) return null;
  const xs = history.map((_, i) => i);
  const mx = (n - 1) / 2;
  const my = history.reduce((a, b) => a + b, 0) / n;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (history[i]! - my), 0) / sxx;
  const at = (x: number) => my + slope * (x - mx);
  const residuals = history.map((v, i) => v - at(i));
  const sd = Math.sqrt(residuals.reduce((a, r) => a + r * r, 0) / Math.max(1, n - 2));
  const mid: number[] = [];
  const spread: number[] = [];
  for (let h = 1; h <= ahead; h++) {
    mid.push(Math.max(0, Math.round(at(n - 1 + h))));
    spread.push(Math.round(sd * Math.sqrt(h)));
  }
  return { mid, spread };
}

/** The `yyyy-mm` months from `from` to `to`, both in. */
export function monthsFrom(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  for (let guard = 0; guard < 240; guard++) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    if (key > to) break;
    out.push(key);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}
/** A `yyyy-mm` moved by whole months. */
export function shiftMonth(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}
