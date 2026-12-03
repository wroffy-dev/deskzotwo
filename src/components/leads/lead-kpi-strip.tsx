"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronUp, TrendingDown, TrendingUp } from "lucide-react";
import type { Kpi, LeadKpis } from "@/lib/leads/kpis";
import { cn } from "@/lib/utils";

/**
 * Four numbers above the Leads list (owner, 29 Nov 2026 — src/lib/leads/kpis.ts): the last 30 days against the 30
 * before, each with its line; a card that can narrow the list does so when clicked. Folded away by whoever doesn't
 * want it — remembered on this browser only.
 */

const HIDDEN_KEY = "deskzo.leads.kpis.hidden";

function Sparkline({ points, good }: { points: number[]; good: boolean }) {
  if (points.length < 2 || points.every((p) => p === 0)) return <span className="h-7 w-20" aria-hidden="true" />;
  const most = Math.max(...points);
  const least = Math.min(...points);
  const span = most - least || 1;
  const d = points.map((p, i) => `${i ? "L" : "M"}${((i * 80) / (points.length - 1)).toFixed(1)},${(26 - ((p - least) / span) * 22).toFixed(1)}`).join("");
  return (
    <svg viewBox="0 0 80 28" className={cn("h-7 w-20 shrink-0", good ? "text-success" : "text-danger")} aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** "+12%", where both periods have a number; `lowerIsBetter` for a response time. */
function change(kpi: Kpi, lowerIsBetter = false): { text: string; good: boolean } | null {
  if (kpi.value === null || kpi.previous === null || kpi.previous === 0) return null;
  const pct = Math.round(((kpi.value - kpi.previous) / kpi.previous) * 100);
  if (pct === 0) return { text: "same", good: true };
  const better = lowerIsBetter ? pct < 0 : pct > 0;
  if (lowerIsBetter) return { text: `${Math.abs(pct)}% ${pct < 0 ? "faster" : "slower"}`, good: better };
  return { text: `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`, good: better };
}

const hoursText = (h: number | null) => (h === null ? "—" : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h.toFixed(1)} h` : `${Math.round(h / 24)} d`);

function Card({ label, value, delta, note, series, href, first }: { label: string; value: string; delta: { text: string; good: boolean } | null; note?: string; series?: { points: number[]; good: boolean }; href?: string; first?: boolean }) {
  const body = (
    <>
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-0.5 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <span className="text-xl font-semibold tabular-nums text-text">{value}</span>{" "}
          {delta && (
            <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", delta.good ? "text-success" : "text-danger")}>
              {delta.good ? <TrendingUp aria-hidden="true" className="h-3 w-3" /> : <TrendingDown aria-hidden="true" className="h-3 w-3" />}
              {delta.text}
            </span>
          )}
          {note && <div className="truncate text-[11px] text-subtle">{note}</div>}
        </div>
        {series && (
          <span className="hidden sm:block">
            <Sparkline points={series.points} good={series.good} />
          </span>
        )}
      </div>
    </>
  );
  // A phone slides the four sideways, each a small tile (owner, 29 Nov 2026); wider, a grid as before.
  const box = cn("block min-w-[9rem] shrink-0 px-4 py-3 sm:min-w-0", !first && "border-l border-line");
  return href ? (
    <Link href={href} className={cn(box, "transition-colors hover:bg-surface-sunken")} title={`Show these leads`}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

export function LeadKpiStrip({ kpis, hrefs }: { kpis: LeadKpis; hrefs: { newLeads: string; qualified: string; hot: string } }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- this browser's choice, read once it is in the browser
      setHidden(localStorage.getItem(HIDDEN_KEY) === "1");
    } catch {
      // No storage (a private window): shown.
    }
  }, []);
  const fold = (next: boolean) => {
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, next ? "1" : "0");
    } catch {
      // Not remembered; it still folds for now.
    }
  };

  if (hidden) {
    return (
      <button type="button" onClick={() => fold(false)} className="mt-3 text-xs font-medium text-brand hover:underline">
        Show the last 30 days
      </button>
    );
  }

  const n = change(kpis.newLeads);
  const q = change(kpis.qualified);
  const r = change(kpis.firstResponseHours, true);
  return (
    <section aria-label="The last 30 days" className="relative mt-4 overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex overflow-x-auto sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-4">
        <Card first label="New leads · 30 days" value={(kpis.newLeads.value ?? 0).toLocaleString("en-IN")} delta={n} series={{ points: kpis.newLeads.series, good: n?.good ?? true }} href={hrefs.newLeads} />
        <Card label="Qualified · 30 days" value={(kpis.qualified.value ?? 0).toLocaleString("en-IN")} delta={q} series={{ points: kpis.qualified.series, good: q?.good ?? true }} href={hrefs.qualified} />
        <Card
          label="First response"
          value={hoursText(kpis.firstResponseHours.value)}
          delta={r}
          note={kpis.firstResponseHours.waiting > 0 ? `${kpis.firstResponseHours.waiting} still waiting` : undefined}
          series={{ points: kpis.firstResponseHours.series, good: r?.good ?? true }}
        />
        <Card label="Hot leads" value={kpis.hot.value.toLocaleString("en-IN")} delta={null} note={`of ${kpis.hot.open.toLocaleString("en-IN")} open`} href={hrefs.hot} />
      </div>
      <button type="button" onClick={() => fold(true)} title="Hide the last 30 days" aria-label="Hide the last 30 days" className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-md text-subtle hover:bg-surface-sunken hover:text-text">
        <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
    </section>
  );
}
