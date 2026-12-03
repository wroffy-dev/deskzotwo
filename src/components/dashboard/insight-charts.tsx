"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { shortRupees, type ForecastData, type PeopleData, type TabsData, type Tone, type TreeData, type TreeNode } from "@/lib/dashboard/charts";

/**
 * The dashboard's newer widgets (owner, 29 Nov 2026): the leads overview in tabs, customer locations clicked down from
 * country to city, conversion by salesperson, and income with a forecast. Plain elements and inline SVG, every colour a
 * token, like the rest of src/components/dashboard/dashboard-charts.tsx.
 */

const MIX = (pct: number, into: string) => `color-mix(in srgb, var(--brand) ${pct}%, ${into})`;
/** Light to deep: the overview's bar reads left to right like the reference. */
const STEPS = [MIX(22, "var(--surface)"), MIX(45, "var(--surface)"), MIX(75, "var(--surface)"), "var(--brand)", MIX(70, "var(--text)"), "var(--text-subtle)"];
const TONE_CLASS: Record<Tone, string> = { up: "text-success", down: "text-danger", warn: "text-warning", flat: "text-muted" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function Empty({ height, children }: { height: number; children: ReactNode }) {
  return (
    <div className="grid place-items-center text-center text-sm text-subtle" style={{ height }}>
      {children}
    </div>
  );
}

/** "95%  +12 pts vs the month before" — the figure a chart opens with. */
export function Headline({ value, delta, tone }: { value: string; delta: string | null; tone: Tone }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="text-2xl font-semibold tracking-tight text-text">{value}</span>
      {delta && <span className={cn("text-[13px]", TONE_CLASS[tone])}>{delta}</span>}
    </div>
  );
}

// ─── Leads overview ──────────────────────────────────────────────────────────

export function TabsView({ data, height }: { data: TabsData; height: number }) {
  const [at, setAt] = useState(0);
  const tab = data.tabs[at] ?? data.tabs[0]!;
  const total = tab.items.reduce((a, b) => a + b.value, 0);
  return (
    <div className="flex flex-col gap-3" style={{ height }}>
      <div role="tablist" className="grid rounded-lg bg-surface-sunken p-0.5 text-[13px]" style={{ gridTemplateColumns: `repeat(${data.tabs.length}, minmax(0,1fr))` }}>
        {data.tabs.map((t, i) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={i === at}
            onClick={() => setAt(i)}
            className={cn("truncate rounded-md px-2 py-1", i === at ? "bg-surface font-medium text-text shadow-sm" : "text-muted hover:text-text")}
          >
            {t.label}
          </button>
        ))}
      </div>
      {total === 0 ? (
        <Empty height={height - 48}>{tab.empty}</Empty>
      ) : (
        <>
          <div className="flex h-3 gap-0.5 overflow-hidden rounded" aria-hidden="true">
            {tab.items.map((it, i) =>
              it.value > 0 ? <div key={it.label} className="h-full rounded-sm" style={{ flex: it.value, background: STEPS[i % STEPS.length] }} /> : null,
            )}
          </div>
          <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
            {tab.items.map((it, i) => {
              const share = Math.round((it.value / total) * 100);
              const label = (
                <>
                  <span className="h-2 w-2 flex-none rounded-full" style={{ background: STEPS[i % STEPS.length] }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-text">{it.label}</span>
                    {it.note && <span className="block truncate text-[11px] text-subtle">{it.note}</span>}
                  </span>
                </>
              );
              return (
                <li key={it.label} className="flex items-center gap-2">
                  {it.href ? (
                    <Link href={it.href} className="flex min-w-0 flex-1 items-center gap-2 hover:underline">
                      {label}
                    </Link>
                  ) : (
                    <span className="flex min-w-0 flex-1 items-center gap-2">{label}</span>
                  )}
                  <span className="whitespace-nowrap text-[13px] tabular-nums text-text">{it.value.toLocaleString()}</span>
                  <span className="w-11 rounded bg-surface-sunken px-1 text-center text-[11.5px] tabular-nums text-muted">{share}%</span>
                </li>
              );
            })}
          </ul>
          <p className="truncate text-[11px] text-subtle">{tab.about}</p>
        </>
      )}
    </div>
  );
}

// ─── Customer locations ──────────────────────────────────────────────────────

export function DrillView({ data, height }: { data: TreeData; height: number }) {
  const [path, setPath] = useState<TreeNode[]>([]);
  const here = path.length ? (path[path.length - 1]!.children ?? []) : data.items;
  const total = here.reduce((a, b) => a + b.value, 0);
  const max = Math.max(0, ...here.map((n) => n.value));
  const show = (v: number) => (data.money ? shortRupees(v, 1) : v.toLocaleString());
  if (data.items.length === 0) return <Empty height={height}>{data.empty}</Empty>;
  return (
    <div className="flex flex-col gap-2" style={{ height }}>
      <div className="flex min-h-6 items-center gap-1 text-[12.5px] text-muted">
        {path.length > 0 && (
          <button type="button" onClick={() => setPath((p) => p.slice(0, -1))} className="inline-flex items-center gap-0.5 rounded px-1 text-brand hover:underline">
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back
          </button>
        )}
        <span className="truncate">
          {path.length ? path.map((p) => p.label).join(" › ") : `By ${data.levels[0]!.toLowerCase()}`}
          {path.length < data.levels.length ? ` — by ${data.levels[path.length]!.toLowerCase()}` : ""}
        </span>
      </div>
      <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {here.map((n) => {
          const deeper = !!n.children?.length;
          const row = (
            <>
              <span className="flex items-center justify-between gap-2 text-[13px]">
                <span className="flex min-w-0 items-center gap-1 truncate text-text">
                  {n.label}
                  {deeper && <ChevronRight className="h-3.5 w-3.5 flex-none text-subtle" aria-hidden="true" />}
                </span>
                <span className="whitespace-nowrap tabular-nums text-muted">
                  <span className="text-text" title={data.money ? formatCurrency(n.value) : undefined}>
                    {show(n.value)}
                  </span>{" "}
                  · {total ? Math.round((n.value / total) * 100) : 0}%
                </span>
              </span>
              <span className="mt-1 block h-1.5 overflow-hidden rounded bg-surface-sunken">
                <span className="block h-full rounded bg-brand" style={{ width: `${max ? (n.value / max) * 100 : 0}%` }} />
              </span>
            </>
          );
          return (
            <li key={n.label}>
              {deeper ? (
                <button type="button" onClick={() => setPath((p) => [...p, n])} className="block w-full text-left hover:opacity-80" title={`Show ${n.label} by ${data.levels[path.length + 1]?.toLowerCase()}`}>
                  {row}
                </button>
              ) : (
                <div>{row}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ─── Conversion by salesperson ───────────────────────────────────────────────

const TH = "pb-1.5 text-[11.5px] font-medium uppercase tracking-wide text-subtle";

export function PeopleView({ data, asBars, height }: { data: PeopleData; asBars: boolean; height: number }) {
  if (data.rows.length === 0) return <Empty height={height}>{data.empty}</Empty>;
  if (asBars) {
    const rated = data.rows.filter((r) => r.rate !== null).sort((a, b) => b.rate! - a.rate!);
    if (rated.length === 0) return <Empty height={height}>Nobody has closed {data.fewest} leads in this period yet — too few to give a win rate.</Empty>;
    return (
      <div className="grid content-center items-center gap-x-3 gap-y-3 overflow-hidden" style={{ height, gridTemplateColumns: "minmax(0,auto) minmax(0,1fr) 44px" }}>
        {rated.slice(0, 8).flatMap((r) => [
          <span key={`n${r.name}`} className="truncate text-right text-[13px] text-muted">
            {r.name}
          </span>,
          <div key={`b${r.name}`} className="h-3.5 overflow-hidden rounded bg-surface-sunken" title={`${r.won} won of ${r.closed} closed`}>
            <div className="h-full rounded bg-brand" style={{ width: `${r.rate}%` }} />
          </div>,
          <span key={`v${r.name}`} className="text-right text-[13px] font-medium tabular-nums text-text">
            {r.rate}%
          </span>,
        ])}
      </div>
    );
  }
  return (
    <div className="overflow-y-auto" style={{ height }}>
      <div className="grid items-center gap-x-3" style={{ gridTemplateColumns: "minmax(0,1.3fr) auto auto auto minmax(0,1fr) auto" }}>
        <span className={TH}>Person</span>
        <span className={cn(TH, "text-right")}>Closed</span>
        <span className={cn(TH, "text-right")}>Won</span>
        <span className={cn(TH, "text-right")}>Win %</span>
        <span className={cn(TH, "text-right")}>Value won</span>
        <span className={cn(TH, "text-right")}>Days</span>
        {data.rows.flatMap((r) => [
          <span key={`n${r.name}`} className="truncate py-1.5 text-[13px] text-text">
            {r.name}
          </span>,
          <span key={`c${r.name}`} className="text-right text-[13px] tabular-nums text-muted">
            {r.closed}
          </span>,
          <span key={`w${r.name}`} className="text-right text-[13px] tabular-nums text-text">
            {r.won}
          </span>,
          <span key={`r${r.name}`} className="text-right text-[13px] tabular-nums" title={r.rate === null ? `Fewer than ${data.fewest} closed — too few to judge` : undefined}>
            {r.rate === null ? <span className="text-subtle">–</span> : <span className="font-medium text-text">{r.rate}%</span>}
          </span>,
          <span key={`v${r.name}`} className="truncate text-right text-[13px] tabular-nums text-muted" title={formatCurrency(r.value)}>
            {r.value ? shortRupees(r.value, 1) : "–"}
          </span>,
          <span key={`d${r.name}`} className="text-right text-[13px] tabular-nums text-muted" title="Average days from a lead coming in to it being won">
            {r.days ?? "–"}
          </span>,
        ])}
      </div>
      <p className="mt-2 text-[11px] text-subtle">Win % shows once someone has closed {data.fewest} leads. Days: from a lead coming in to it being won, on average.</p>
    </div>
  );
}

// ─── Income and forecast ─────────────────────────────────────────────────────

function niceMax(v: number) {
  if (v <= 0) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

export function ForecastView({ data, height }: { data: ForecastData; height: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (data.empty) return <Empty height={height}>{data.empty}</Empty>;
  const n = data.keys.length;
  const all = [...data.actual, ...data.highWide].filter((v): v is number => v !== null);
  const max = niceMax(Math.max(1, ...all) * 1.05);
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  const y = (v: number) => 100 - (v / max) * 100;
  const line = (vals: (number | null)[]) =>
    vals
      .map((v, i) => (v === null ? null : `${x(i).toFixed(2)} ${y(v).toFixed(2)}`))
      .reduce<string[]>((acc, p, i, arr) => {
        if (p === null) return acc;
        acc.push(`${i === 0 || arr[i - 1] === null ? "M" : "L"}${p}`);
        return acc;
      }, [])
      .join(" ");
  const band = (lo: (number | null)[], hi: (number | null)[]) => {
    const idx = lo.map((v, i) => (v !== null && hi[i] !== null ? i : -1)).filter((i) => i >= 0);
    if (idx.length < 2) return "";
    const top = idx.map((i) => `${x(i).toFixed(2)} ${y(hi[i]!).toFixed(2)}`);
    const bottom = [...idx].reverse().map((i) => `${x(i).toFixed(2)} ${y(lo[i]!).toFixed(2)}`);
    return `M${top.join(" L")} L${bottom.join(" L")} Z`;
  };
  const firstAhead = data.forecast.findIndex((v) => v !== null);
  const L = 52, T = 6, B = 22;
  const label = (k: string) => `${MONTHS[Number(k.slice(5, 7)) - 1]}${k.slice(5, 7) === "01" ? ` ${k.slice(2, 4)}` : ""}`;
  const step = Math.max(1, Math.ceil(n / 8));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  return (
    <div className="flex flex-col gap-2" style={{ height }}>
      <Headline {...data.headline} />
      <div className="relative min-h-0 flex-1">
        {ticks.map((v) => (
          <div key={v}>
            <div className="absolute border-t border-line/60" style={{ left: L, right: 0, top: `calc(${T}px + ${(100 - (v / max) * 100) / 100} * (100% - ${T + B}px))` }} />
            <div className="absolute -translate-y-1/2 text-right text-[11px] tabular-nums text-subtle" style={{ left: 0, width: L - 8, top: `calc(${T}px + ${(100 - (v / max) * 100) / 100} * (100% - ${T + B}px))` }}>
              {shortRupees(v, 1)}
            </div>
          </div>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute overflow-visible" style={{ left: L, top: T, width: `calc(100% - ${L}px)`, height: `calc(100% - ${T + B}px)` }} aria-hidden="true">
          {firstAhead >= 0 && <rect x={x(firstAhead)} y={0} width={100 - x(firstAhead)} height={100} fill="var(--brand)" fillOpacity={0.04} />}
          <path d={band(data.lowWide, data.highWide)} fill="var(--brand)" fillOpacity={0.12} stroke="none" />
          <path d={band(data.low, data.high)} fill="var(--brand)" fillOpacity={0.28} stroke="none" />
          <path d={line(data.actual)} fill="none" stroke="var(--text)" strokeWidth={1.8} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          <path d={line(data.forecast)} fill="none" stroke="var(--brand)" strokeWidth={1.8} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
          {firstAhead >= 0 && <line x1={x(firstAhead)} x2={x(firstAhead)} y1={0} y2={100} stroke="var(--line-strong)" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        </svg>
        {firstAhead >= 0 && (
          <>
            <span className="absolute text-[11px] text-subtle" style={{ left: L + 4, top: 0 }}>
              Historical
            </span>
            <span className="absolute text-[11px] text-subtle" style={{ left: `calc(${L}px + ${x(firstAhead) / 100} * (100% - ${L}px) + 4px)`, top: 0 }}>
              Forecast
            </span>
          </>
        )}
        {data.keys.map((k, i) =>
          (n - 1 - i) % step === 0 ? (
            <div key={k} className="absolute bottom-0 -translate-x-1/2 whitespace-nowrap text-[11px] text-subtle" style={{ left: `calc(${L}px + ${x(i) / 100} * (100% - ${L}px))` }}>
              {label(k)}
            </div>
          ) : null,
        )}
        <div className="absolute flex" style={{ left: L, right: 0, top: T, bottom: B }} onMouseLeave={() => setHover(null)}>
          {data.keys.map((k, i) => (
            <div key={k} className="h-full flex-1" onMouseEnter={() => setHover(i)} />
          ))}
        </div>
        {hover !== null && (
          <div
            className="pointer-events-none absolute z-[3] whitespace-nowrap rounded-lg border border-line bg-surface-raised px-2.5 py-[7px] text-xs shadow-md"
            style={{ top: T, left: `calc(${L}px + ${x(hover) / 100} * (100% - ${L}px))`, transform: hover >= n / 2 ? "translateX(calc(-100% - 10px))" : "translateX(10px)" }}
          >
            <div className="mb-1 font-medium text-text">
              {MONTHS[Number(data.keys[hover]!.slice(5, 7)) - 1]} {data.keys[hover]!.slice(0, 4)}
            </div>
            {data.actual[hover] !== null && (
              <div className="text-muted">
                {hover > firstAhead && firstAhead >= 0 ? "So far" : "Income"} <span className="pl-2 font-medium text-text">{formatCurrency(data.actual[hover]!)}</span>
              </div>
            )}
            {hover > firstAhead && firstAhead >= 0 && data.forecast[hover] !== null && (
              <>
                <div className="text-muted">
                  Forecast <span className="pl-2 font-medium text-text">{formatCurrency(data.forecast[hover]!)}</span>
                </div>
                <div className="text-subtle">
                  Likely {shortRupees(data.low[hover]!, 1)} – {shortRupees(data.high[hover]!, 1)}
                </div>
              </>
            )}
          </div>
        )}
      </div>
      <p className="truncate text-[11px] text-subtle" title={data.note}>
        {data.note}
      </p>
    </div>
  );
}
