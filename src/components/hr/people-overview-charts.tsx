"use client";

import { useState } from "react";
import type { AttendanceDayCount, TrendMonth } from "@/lib/hr/overview-history";
import { cn } from "@/lib/utils";

/**
 * The People overview's charts (owner, 29 Nov 2026 — phase 2): headcount over six months, joiners and leavers beside it
 * (two charts, never two scales on one), and attendance day by day through a month. Thin marks on a quiet grid, colours
 * from the app's own tokens so dark mode follows, a legend wherever there is more than one series, and a tooltip on hover.
 */

const W = 600;
const PAD = { top: 16, right: 12, bottom: 24, left: 34 };

function niceMax(n: number): number {
  if (n <= 5) return 5;
  const step = 10 ** Math.floor(Math.log10(n));
  return Math.ceil(n / step) * step;
}

function Grid({ max, height, ticks = 4 }: { max: number; height: number; ticks?: number }) {
  const inner = height - PAD.top - PAD.bottom;
  return (
    <g>
      {Array.from({ length: ticks + 1 }, (_, i) => {
        const value = Math.round((max / ticks) * i);
        const y = PAD.top + inner - (inner / ticks) * i;
        return (
          <g key={i}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} stroke="currentColor" className="text-line" strokeWidth={1} />
            <text x={PAD.left - 6} y={y + 3} textAnchor="end" className="fill-current text-subtle" style={{ fontSize: 10 }}>
              {value}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function Tooltip({ leftPercent, children }: { leftPercent: number; children: React.ReactNode }) {
  return (
    <div
      className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-text shadow-md"
      style={{ left: `${Math.min(Math.max(leftPercent, 12), 88)}%` }}
    >
      {children}
    </div>
  );
}

function Legend({ items }: { items: { label: string; dot: string }[] }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className={cn("h-2.5 w-2.5 rounded-sm", i.dot)} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** Headcount at each month's end: one line, the latest labelled. */
export function HeadcountTrend({ months }: { months: TrendMonth[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const height = 180;
  const inner = height - PAD.top - PAD.bottom;
  const max = niceMax(Math.max(...months.map((m) => m.headcount), 1));
  const step = (W - PAD.left - PAD.right) / Math.max(months.length - 1, 1);
  const x = (i: number) => PAD.left + step * i;
  const y = (v: number) => PAD.top + inner - (v / max) * inner;
  const path = months.map((m, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(m.headcount)}`).join(" ");
  const last = months.length - 1;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${height}`} className="h-auto w-full" role="img" aria-label="Headcount over six months" onMouseLeave={() => setHover(null)}>
        <Grid max={max} height={height} />
        <path d={`${path} L${x(last)},${PAD.top + inner} L${x(0)},${PAD.top + inner} Z`} fill="currentColor" className="text-brand" opacity={0.08} />
        <path d={path} fill="none" stroke="currentColor" className="text-brand" strokeWidth={2} strokeLinejoin="round" />
        {months.map((m, i) => (
          <g key={m.month}>
            <circle cx={x(i)} cy={y(m.headcount)} r={hover === i || i === last ? 4.5 : 3} fill="currentColor" className="text-brand" stroke="var(--color-surface)" strokeWidth={2} />
            <text x={x(i)} y={height - 6} textAnchor="middle" className="fill-current text-muted" style={{ fontSize: 10 }}>
              {m.label}
            </text>
            <rect x={x(i) - step / 2} y={0} width={step} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
          </g>
        ))}
        <text x={x(last)} y={y(months[last]?.headcount ?? 0) - 10} textAnchor="end" className="fill-current text-text" style={{ fontSize: 11, fontWeight: 600 }}>
          {months[last]?.headcount}
        </text>
      </svg>
      {hover !== null && months[hover] && (
        <Tooltip leftPercent={(x(hover) / W) * 100}>
          <span className="font-medium">{months[hover]!.label}</span> · {months[hover]!.headcount} people
        </Tooltip>
      )}
    </div>
  );
}

/** Joiners and leavers each month: two bars side by side. */
export function JoinersLeavers({ months }: { months: TrendMonth[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const height = 160;
  const inner = height - PAD.top - PAD.bottom;
  const max = niceMax(Math.max(...months.flatMap((m) => [m.joined, m.left]), 1));
  const slot = (W - PAD.left - PAD.right) / Math.max(months.length, 1);
  const bar = Math.min(16, slot / 3);
  const h = (v: number) => (v / max) * inner;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${height}`} className="h-auto w-full" role="img" aria-label="Joiners and leavers each month" onMouseLeave={() => setHover(null)}>
        <Grid max={max} height={height} ticks={Math.min(4, max)} />
        {months.map((m, i) => {
          const cx = PAD.left + slot * i + slot / 2;
          return (
            <g key={m.month}>
              {m.joined > 0 && <rect x={cx - bar - 1} y={PAD.top + inner - h(m.joined)} width={bar} height={h(m.joined)} rx={3} fill="currentColor" className="text-success" />}
              {m.left > 0 && <rect x={cx + 1} y={PAD.top + inner - h(m.left)} width={bar} height={h(m.left)} rx={3} fill="currentColor" className="text-danger" />}
              <text x={cx} y={height - 6} textAnchor="middle" className="fill-current text-muted" style={{ fontSize: 10 }}>
                {m.label}
              </text>
              <rect x={cx - slot / 2} y={0} width={slot} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {hover !== null && months[hover] && (
        <Tooltip leftPercent={((PAD.left + slot * hover + slot / 2) / W) * 100}>
          <span className="font-medium">{months[hover]!.label}</span> · {months[hover]!.joined} joined · {months[hover]!.left} left
        </Tooltip>
      )}
      <Legend items={[{ label: "Joined", dot: "bg-success" }, { label: "Left", dot: "bg-danger" }]} />
    </div>
  );
}

const DAY_SERIES = [
  { key: "present", label: "In the office", tone: "text-success", dot: "bg-success" },
  { key: "wfh", label: "From home", tone: "text-info", dot: "bg-info" },
  { key: "halfDay", label: "Half day", tone: "text-brand", dot: "bg-brand" },
  { key: "leave", label: "On leave", tone: "text-warning", dot: "bg-warning" },
  { key: "absent", label: "Absent", tone: "text-danger", dot: "bg-danger" },
] as const;

/** Each day of the month: who was in, at home, on a half day, on leave and absent — stacked, from the attendance rows. */
export function AttendanceByDay({ days }: { days: AttendanceDayCount[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const height = 200;
  const inner = height - PAD.top - PAD.bottom;
  const total = (d: AttendanceDayCount) => d.present + d.wfh + d.halfDay + d.leave + d.absent;
  const max = niceMax(Math.max(...days.map(total), 1));
  const slot = (W - PAD.left - PAD.right) / Math.max(days.length, 1);
  const bar = Math.max(3, Math.min(14, slot - 4));
  const h = (v: number) => (v / max) * inner;
  if (days.length === 0) return <p className="text-sm text-subtle">Nothing recorded this month yet.</p>;
  const hovered = hover !== null ? days[hover] : null;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${height}`} className="h-auto w-full" role="img" aria-label="Attendance day by day" onMouseLeave={() => setHover(null)}>
        <Grid max={max} height={height} />
        {days.map((d, i) => {
          const cx = PAD.left + slot * i + slot / 2;
          // Each segment's top: the baseline less everything stacked under it.
          const heights = DAY_SERIES.map((s) => h(d[s.key]));
          const date = new Date(`${d.day}T00:00:00Z`);
          const label = date.getUTCDate();
          return (
            <g key={d.day} opacity={hover === null || hover === i ? 1 : 0.55}>
              {DAY_SERIES.map((s, k) => {
                if (d[s.key] <= 0) return null;
                const top = PAD.top + inner - heights.slice(0, k + 1).reduce((t, v) => t + v, 0);
                // A 2px gap of the surface between stacked segments.
                return <rect key={s.key} x={cx - bar / 2} y={top} width={bar} height={Math.max(heights[k]! - 2, 1)} rx={2} fill="currentColor" className={s.tone} />;
              })}
              {d.holiday && <circle cx={cx} cy={PAD.top + inner - 4} r={2.5} fill="currentColor" className="text-info" />}
              {(label === 1 || label % 5 === 0 || i === days.length - 1) && (
                <text x={cx} y={height - 6} textAnchor="middle" className="fill-current text-muted" style={{ fontSize: 10 }}>
                  {label}
                </text>
              )}
              <rect x={cx - slot / 2} y={0} width={slot} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {hovered && (
        <Tooltip leftPercent={((PAD.left + slot * hover! + slot / 2) / W) * 100}>
          <p className="font-medium">
            {new Date(`${hovered.day}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}
            {hovered.holiday ? ` · ${hovered.holiday}` : ""}
          </p>
          {total(hovered) === 0 ? (
            <p className="text-muted">Nothing recorded</p>
          ) : (
            DAY_SERIES.filter((s) => hovered[s.key] > 0).map((s) => (
              <p key={s.key} className="flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-sm", s.dot)} aria-hidden />
                {s.label}: {hovered[s.key]}
              </p>
            ))
          )}
        </Tooltip>
      )}
      <Legend items={DAY_SERIES.map((s) => ({ label: s.label, dot: s.dot }))} />
    </div>
  );
}
