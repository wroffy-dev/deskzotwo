"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProjectStatus } from "@prisma/client";
import type { TimelineProject } from "@/actions/project";
import { PROJECT_PIPELINE, projectHealthLabels, projectStatusLabels } from "@/lib/projects/status";
import { cn } from "@/lib/utils";

/**
 * Projects › Timeline (owner, 29 Nov 2026 — phase 2 of the board): a bar a project from its start to its promised day —
 * to the day it ended, once done — the days past a promise still open in red, milestones as diamonds (filled once
 * done), and a line for today. Grouped by stage or by manager; weeks, months or quarters across. Projects with no
 * dates are listed under the chart, to be given some.
 */

type Group = "stage" | "manager";
type Zoom = "weeks" | "months" | "quarters";
const PX_PER_DAY: Record<Zoom, number> = { weeks: 16, months: 4, quarters: 1.6 };
const DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ORDER: ProjectStatus[] = [...PROJECT_PIPELINE, "ON_HOLD", "CANCELLED"];
const ROW = 40;
const KEY = "deskzo-projects-timeline";

const at = (key: string) => Date.parse(`${key}T00:00:00Z`);
const short = (key: string) => `${Number(key.slice(8, 10))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`;

function barTone(p: TimelineProject): string {
  if (p.status === "COMPLETED") return "bg-success/70";
  if (p.status === "CANCELLED") return "bg-line-strong";
  if (p.status === "ON_HOLD") return "bg-warning/70";
  if (p.status === "PROPOSED") return "bg-brand/40";
  return "bg-brand";
}

function Toggle<T extends string>({ value, options, onPick, label }: { value: T; options: [T, string][]; onPick: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex h-8 items-center rounded-lg border border-line-strong bg-surface p-0.5">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onPick(v)} className={cn("h-7 rounded-md px-2.5 text-xs font-medium", value === v ? "bg-surface-sunken text-text" : "text-muted hover:text-text")}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function ProjectTimeline({ projects, today }: { projects: TimelineProject[]; today: string }) {
  const [group, setGroup] = useState<Group>("stage");
  const [zoom, setZoom] = useState<Zoom>("months");
  const scroller = useRef<HTMLDivElement>(null);

  // The grouping and zoom last chosen, in this browser.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { group?: Group; zoom?: Zoom };
      /* eslint-disable react-hooks/set-state-in-effect -- read once from this browser after the first paint */
      if (saved.group === "stage" || saved.group === "manager") setGroup(saved.group);
      if (saved.zoom && saved.zoom in PX_PER_DAY) setZoom(saved.zoom);
      /* eslint-enable react-hooks/set-state-in-effect */
    } catch {
      // No storage: the defaults.
    }
  }, []);
  const remember = (next: { group?: Group; zoom?: Zoom }) => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ group, zoom, ...next }));
    } catch {
      // Not kept; fine.
    }
  };

  const dated = projects.filter((p) => p.start || p.target);
  const undated = projects.filter((p) => !p.start && !p.target);
  const todayMs = at(today);

  // The span: every bar and milestone, and today, from the first of a month to the end of one.
  const span = useMemo(() => {
    const days = [todayMs - 14 * DAY, todayMs + 45 * DAY];
    for (const p of dated) {
      for (const k of [p.start, p.target, p.ended]) if (k) days.push(at(k));
      for (const m of p.milestones) days.push(at(m.due));
    }
    const lo = new Date(Math.min(...days));
    const hi = new Date(Math.max(...days));
    const from = Date.UTC(lo.getUTCFullYear(), lo.getUTCMonth(), 1);
    const to = Date.UTC(hi.getUTCFullYear(), hi.getUTCMonth() + 1, 1);
    // Two years at most, around today.
    const cap = 730 * DAY;
    return to - from > cap ? { from: Math.max(from, todayMs - cap / 2), to: Math.min(to, todayMs + cap / 2) } : { from, to };
  }, [dated, todayMs]);

  const px = PX_PER_DAY[zoom];
  const x = (ms: number) => Math.round(((Math.min(Math.max(ms, span.from), span.to) - span.from) / DAY) * px);
  const width = x(span.to);

  // Today in view when the chart opens.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, x(todayMs) - el.clientWidth / 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, span.from]);

  // Month (or week) marks across the top.
  const marks = useMemo(() => {
    const out: { ms: number; label: string; strong: boolean }[] = [];
    const d = new Date(span.from);
    while (d.getTime() < span.to) {
      const m = d.getUTCMonth();
      const showMonth = zoom !== "quarters" || m % 3 === 0;
      if (showMonth) out.push({ ms: d.getTime(), label: `${MONTHS[m]}${m === 0 || out.length === 0 ? ` ${d.getUTCFullYear()}` : ""}`, strong: true });
      if (zoom === "weeks") {
        for (let w = 8; w <= 22; w += 7) {
          const wd = Date.UTC(d.getUTCFullYear(), m, w);
          if (wd < span.to) out.push({ ms: wd, label: String(w), strong: false });
        }
      }
      d.setUTCMonth(m + 1);
    }
    return out;
  }, [span, zoom]);

  const groups = useMemo(() => {
    const map = new Map<string, { label: string; rank: number; rows: TimelineProject[] }>();
    for (const p of dated) {
      const key = group === "stage" ? p.status : (p.manager?.id ?? "none");
      const label = group === "stage" ? projectStatusLabels[p.status] : (p.manager?.name ?? "No manager");
      const rank = group === "stage" ? ORDER.indexOf(p.status) : 0;
      const g = map.get(key) ?? { label, rank, rows: [] };
      g.rows.push(p);
      map.set(key, g);
    }
    return [...map.values()].sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
  }, [dated, group]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Toggle label="Group by" value={group} options={[["stage", "By stage"], ["manager", "By manager"]]} onPick={(v) => {
            setGroup(v);
            remember({ group: v });
          }} />
        <Toggle label="Zoom" value={zoom} options={[["weeks", "Weeks"], ["months", "Months"], ["quarters", "Quarters"]]} onPick={(v) => {
            setZoom(v);
            remember({ zoom: v });
          }} />
        <ul className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-brand" aria-hidden />Under way</li>
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-danger/80" aria-hidden />Past its promised day</li>
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-success/70" aria-hidden />Completed</li>
          <li className="flex items-center gap-1.5"><span className="h-2 w-2 rotate-45 bg-text" aria-hidden />Milestone done</li>
          <li className="flex items-center gap-1.5"><span className="h-2 w-2 rotate-45 border border-text" aria-hidden />Milestone due</li>
        </ul>
      </div>

      {dated.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface px-6 py-10 text-center text-sm text-subtle">No project has a start or a promised date yet.</p>
      ) : (
        <div className="flex overflow-hidden rounded-xl border border-line bg-surface">
          {/* The names, kept in place while the chart scrolls. */}
          <div className="w-56 shrink-0 border-r border-line sm:w-64">
            <div className="h-9 border-b border-line" />
            {groups.map((g) => (
              <div key={g.label}>
                <div className="flex h-8 items-center gap-2 bg-surface-sunken px-3 text-xs font-medium text-muted">
                  {g.label}
                  <span className="tabular-nums text-subtle">{g.rows.length}</span>
                </div>
                {g.rows.map((p) => (
                  <Link key={p.id} href={`/projects/${p.id}`} className="flex flex-col justify-center border-b border-line px-3 hover:bg-surface-sunken" style={{ height: ROW }}>
                    <span className="truncate text-sm text-text">{p.name}</span>
                    <span className="truncate text-[11px] text-subtle">{p.company}</span>
                  </Link>
                ))}
              </div>
            ))}
          </div>

          <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto">
            <div className="relative" style={{ width }}>
              <div className="relative h-9 border-b border-line">
                {marks.map((m) => (
                  <span key={m.ms} className={cn("absolute top-0 h-full border-l pl-1 pt-2 text-[11px]", m.strong ? "border-line text-muted" : "border-line/50 text-subtle")} style={{ left: x(m.ms) }}>
                    {m.label}
                  </span>
                ))}
              </div>
              {groups.map((g) => (
                <div key={g.label}>
                  <div className="h-8 bg-surface-sunken" />
                  {g.rows.map((p) => {
                    const closed = p.status === "COMPLETED" || p.status === "CANCELLED";
                    const startMs = p.start ? at(p.start) : at(p.target!) - 14 * DAY;
                    const endMs = p.ended && closed ? at(p.ended) : p.target ? at(p.target) : todayMs;
                    const left = x(startMs);
                    const right = Math.max(x(endMs), left + 6);
                    const late = !closed && !!p.target && at(p.target) < todayMs;
                    const lateDays = late ? Math.round((todayMs - at(p.target!)) / DAY) : 0;
                    const title = `${p.name} — ${p.company}\n${p.start ? short(p.start) : "No start"} → ${p.target ? short(p.target) : "no promised day"}${p.ended ? ` · ended ${short(p.ended)}` : ""}${late ? ` · ${lateDays} days late` : ""}\n${projectStatusLabels[p.status]}${!closed && p.health !== "ON_TRACK" ? ` · ${projectHealthLabels[p.health]}` : ""}`;
                    return (
                      <div key={p.id} className="relative border-b border-line" style={{ height: ROW }}>
                        <Link
                          href={`/projects/${p.id}`}
                          title={title}
                          className={cn(
                            "absolute top-1/2 h-4 -translate-y-1/2 rounded-full",
                            barTone(p),
                            !p.start && "opacity-60",
                            !closed && p.health === "OFF_TRACK" && "ring-2 ring-danger/60",
                            !closed && p.health === "AT_RISK" && "ring-2 ring-warning/60",
                          )}
                          style={{ left, width: right - left }}
                        />
                        {late && <span title={`${lateDays} days past ${short(p.target!)}`} className="absolute top-1/2 h-4 -translate-y-1/2 rounded-r-full bg-danger/80" style={{ left: right, width: Math.max(x(todayMs) - right, 3) }} />}
                        {p.milestones.map((m) => (
                          <span
                            key={m.id}
                            title={`${m.name} — ${short(m.due)}${m.done ? " · done" : ""}`}
                            className={cn("absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45", m.done ? "bg-text" : "border border-text bg-surface")}
                            style={{ left: x(at(m.due)) }}
                          />
                        ))}
                      </div>
                    );
                  })}
                </div>
              ))}
              {/* Today. */}
              <div className="pointer-events-none absolute bottom-0 top-0 w-px bg-danger" style={{ left: x(todayMs) }}>
                {/* Under the month marks, not on them (owner, 29 Nov 2026: it sat on "Dec"). */}
                <span className="absolute -left-5 top-10 rounded bg-danger px-1 text-[10px] font-medium text-white">Today</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {undated.length > 0 && (
        <div className="rounded-xl border border-line bg-surface px-4 py-3">
          <p className="text-xs font-medium text-muted">No dates yet — give them a start or a promised day to see them here</p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {undated.map((p) => (
              <li key={p.id}>
                <Link href={`/projects/${p.id}`} className="inline-flex rounded-full border border-line px-2 py-0.5 text-xs text-text hover:bg-surface-sunken">
                  {p.name}
                  <span className="ml-1 text-subtle">· {projectStatusLabels[p.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
