"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertCircle, ArrowRight, Briefcase, Cake, CalendarDays, CalendarHeart, PartyPopper, UserPlus, Users, Wallet } from "lucide-react";
import type { OverviewPerson, PeopleOverview } from "@/lib/hr/overview";
import type { TodayState } from "@/lib/hr/overview-rules";
import { shareOf } from "@/lib/hr/overview-rules";
import { Badge, Card } from "@/components/ui/card";
import { formatCurrency } from "@/lib/utils";
import { formatCalendarDay } from "@/lib/time/zone";
import { Ago } from "@/components/ui/ago";
import { cn } from "@/lib/utils";

/**
 * The People overview (owner, 29 Nov 2026 — src/lib/hr/overview.ts): today's attendance, what's waiting, what's coming,
 * leave, payroll and hiring at a glance. Every figure opens the people or the page behind it.
 */

const STATES: { key: Exclude<TodayState, "OFF">; label: string; tone: string; dot: string }[] = [
  { key: "IN", label: "In the office", tone: "text-success", dot: "bg-success" },
  { key: "WFH", label: "Working from home", tone: "text-info", dot: "bg-info" },
  { key: "HALF_DAY", label: "Half day", tone: "text-brand", dot: "bg-brand" },
  { key: "ON_LEAVE", label: "On leave", tone: "text-warning", dot: "bg-warning" },
  { key: "ABSENT", label: "Absent", tone: "text-danger", dot: "bg-danger" },
  { key: "NOT_IN_YET", label: "Not in yet", tone: "text-line-strong", dot: "bg-line-strong" },
];

function Tile({ label, value, note, href, icon: Icon, tone }: { label: string; value: React.ReactNode; note?: React.ReactNode; href?: string; icon: typeof Users; tone: string }) {
  const body = (
    <Card className="flex h-full items-start justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums text-text">{value}</p>
        {note && <p className="mt-1 text-xs text-subtle">{note}</p>}
      </div>
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full", tone)}>
        <Icon className="h-5 w-5" aria-hidden />
      </span>
    </Card>
  );
  return href ? (
    <Link href={href} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-brand">
      {body}
    </Link>
  ) : (
    body
  );
}

function Section({ title, icon: Icon, action, children, className }: { title: string; icon: typeof Users; action?: { href: string; label: string }; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("flex flex-col", className)}>
      <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-3">
        <h2 className="flex items-center gap-2 text-sm font-medium text-text">
          <Icon className="h-4 w-4 text-brand" aria-hidden />
          {title}
        </h2>
        {action && (
          <Link href={action.href} className="inline-flex items-center gap-1 text-xs text-brand hover:underline">
            {action.label}
            <ArrowRight className="h-3 w-3" aria-hidden />
          </Link>
        )}
      </div>
      <div className="flex-1 px-5 py-4">{children}</div>
    </Card>
  );
}

function PeopleList({ people, empty }: { people: OverviewPerson[]; empty?: string }) {
  if (people.length === 0) return empty ? <p className="text-xs text-subtle">{empty}</p> : null;
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {people.map((p) => (
        <li key={p.id}>
          <Link href={p.href} className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-xs text-text hover:bg-surface-sunken">
            {p.name}
            {p.note && <span className="text-subtle">· {p.note}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Today as a ring: each state's share of everybody not off today. */
function TodayRing({ data, picked, onPick }: { data: PeopleOverview; picked: TodayState | null; onPick: (s: TodayState | null) => void }) {
  const total = data.counts.expected;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const lengths = STATES.map((s) => (total > 0 ? (data.counts[s.key] / total) * circumference : 0));
  const arcs = STATES.map((s, i) => ({ ...s, n: data.counts[s.key], length: lengths[i]!, offset: lengths.slice(0, i).reduce((t, l) => t + l, 0) })).filter((a) => a.n > 0);
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
      <svg viewBox="0 0 140 140" className="h-36 w-36 shrink-0 -rotate-90" role="img" aria-label={`${total} expected today`}>
        <circle cx="70" cy="70" r={radius} fill="none" strokeWidth="14" className="text-line" stroke="currentColor" />
        {arcs.map((a) => (
          <circle
            key={a.key}
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            strokeWidth={picked === a.key ? 18 : 14}
            stroke="currentColor"
            className={cn(a.tone, "cursor-pointer transition-all")}
            strokeDasharray={`${Math.max(a.length - 2, 0)} ${circumference}`}
            strokeDashoffset={-a.offset}
            onClick={() => onPick(picked === a.key ? null : a.key)}
          />
        ))}
        <text x="70" y="66" textAnchor="middle" className="rotate-90 fill-current text-text" style={{ transformOrigin: "70px 70px", fontSize: 22, fontWeight: 600 }}>
          {total}
        </text>
        <text x="70" y="86" textAnchor="middle" className="rotate-90 fill-current text-muted" style={{ transformOrigin: "70px 70px", fontSize: 11 }}>
          expected
        </text>
      </svg>
      <ul className="w-full space-y-1.5 text-sm">
        {STATES.map((s) => {
          const n = data.counts[s.key];
          const share = shareOf(n, total);
          const clickable = s.key !== "IN" && n > 0;
          return (
            <li key={s.key}>
              <button
                type="button"
                disabled={!clickable}
                onClick={() => onPick(picked === s.key ? null : s.key)}
                className={cn("flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left", clickable && "hover:bg-surface-sunken", picked === s.key && "bg-surface-sunken")}
              >
                <span className="flex items-center gap-2 text-text">
                  <span className={cn("h-2.5 w-2.5 rounded-full", s.dot)} aria-hidden />
                  {s.label}
                </span>
                <span className="tabular-nums text-muted">
                  {n}
                  {share !== null && n > 0 ? ` (${share}%)` : ""}
                </span>
              </button>
            </li>
          );
        })}
        {data.counts.OFF > 0 && <li className="px-2 pt-1 text-xs text-subtle">{data.counts.OFF} off today (holiday or week off), not counted.</li>}
      </ul>
    </div>
  );
}

const EVENT_ICON = { BIRTHDAY: Cake, ANNIVERSARY: PartyPopper, HOLIDAY: CalendarDays, PAYROLL: Wallet, JOINING: UserPlus } as const;
const EVENT_TONE = { BIRTHDAY: "bg-brand-subtle text-brand", ANNIVERSARY: "bg-warning-bg text-warning", HOLIDAY: "bg-info-bg text-info", PAYROLL: "bg-success-bg text-success", JOINING: "bg-success-bg text-success" } as const;

const PAYROLL_WORDS = { NOT_STARTED: ["Not started", "default"], DRAFT: ["Draft", "amber"], LOCKED: ["Locked", "blue"], PAID: ["Paid", "green"] } as const;

export function PeopleOverviewView({ data }: { data: PeopleOverview }) {
  const [picked, setPicked] = useState<TodayState | null>(null);
  const c = data.counts;
  const inToday = c.IN + c.WFH + c.HALF_DAY;
  const joinedChange = data.joinedThisMonth - data.joinedLastMonth;
  const maxTeam = Math.max(1, ...data.departments.map((d) => d.count));
  const pickedLabel = STATES.find((s) => s.key === picked)?.label;

  return (
    <div className="space-y-4">
      {data.holidayToday && (
        <p className="flex items-center gap-2 rounded-xl border border-line bg-info-bg px-4 py-2.5 text-sm text-info">
          <CalendarHeart className="h-4 w-4" aria-hidden />
          Today is a holiday — {data.holidayToday}.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tile label={data.scopeLabel === "Everyone" ? "Headcount" : "Your team"} value={data.headcount} note={`${data.joinedThisMonth} joined this month`} href="/people" icon={Users} tone="bg-brand-subtle text-brand" />
        <Tile label="In today" value={inToday} note={c.expected > 0 ? `${shareOf(inToday, c.expected)}% of ${c.expected} expected` : "Nobody expected today"} icon={Briefcase} tone="bg-success-bg text-success" />
        <Tile label="On leave today" value={c.ON_LEAVE} note={c.expected > 0 ? `${shareOf(c.ON_LEAVE, c.expected)}% of expected` : undefined} href="/people/leave?view=all" icon={CalendarDays} tone="bg-warning-bg text-warning" />
        <Tile label="Absent" value={c.ABSENT} note={c.NOT_IN_YET > 0 ? `${c.NOT_IN_YET} not in yet` : "Past their start, not in"} href="/people/attendance" icon={AlertCircle} tone="bg-danger-bg text-danger" />
        <Tile
          label="New joiners this month"
          value={data.joinedThisMonth}
          note={joinedChange === 0 ? "Same as last month" : `${joinedChange > 0 ? "+" : ""}${joinedChange} on last month`}
          icon={UserPlus}
          tone="bg-info-bg text-info"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Today" icon={Briefcase} action={{ href: "/people/attendance", label: "Attendance" }} className="lg:col-span-2">
          <TodayRing data={data} picked={picked} onPick={setPicked} />
          {picked && picked !== "IN" && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="text-xs font-medium text-muted">{pickedLabel}</p>
              <PeopleList people={data.who[picked] ?? []} empty="Nobody." />
            </div>
          )}
        </Section>

        <Section title="Needs attention" icon={AlertCircle}>
          {data.attention.length === 0 ? (
            <p className="text-sm text-subtle">Nothing waiting. 🎉</p>
          ) : (
            <ul className="space-y-3">
              {data.attention.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className="flex items-center justify-between gap-2 text-sm text-text hover:underline">
                    {a.label}
                    <Badge tone={a.key === "leave" || a.key === "resignations" ? "amber" : "default"}>{a.count}</Badge>
                  </Link>
                  {a.people && a.people.length > 0 && <PeopleList people={a.people.slice(0, 6)} />}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className={cn("grid gap-4", data.payroll || data.hiring ? "lg:grid-cols-3" : "lg:grid-cols-2")}>
        <Section title="Leave this month" icon={CalendarDays} action={{ href: "/people/leave?view=all", label: "Leave" }}>
          <dl className="space-y-2 text-sm">
            {(
              [
                ["Waiting for a decision", data.leave.pending, "text-warning"],
                ["Approved", data.leave.approvedThisMonth, "text-success"],
                ["Rejected", data.leave.rejectedThisMonth, "text-danger"],
                ["Days taken", data.leave.daysTakenThisMonth, "text-text"],
              ] as const
            ).map(([label, n, tone]) => (
              <div key={label} className="flex justify-between">
                <dt className="text-muted">{label}</dt>
                <dd className={cn("font-medium tabular-nums", tone)}>{n}</dd>
              </div>
            ))}
          </dl>
          {data.leave.awayNextWeek.length > 0 && (
            <div className="mt-3 border-t border-line pt-3">
              <p className="text-xs font-medium text-muted">Away in the next 7 days</p>
              <PeopleList people={data.leave.awayNextWeek} />
            </div>
          )}
        </Section>

        {data.payroll && (
          <Section title={`Payroll · ${data.payroll.label}`} icon={Wallet} action={{ href: data.payroll.href, label: "Payroll" }}>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted">Status</span>
              <Badge tone={PAYROLL_WORDS[data.payroll.status][1]}>{PAYROLL_WORDS[data.payroll.status][0]}</Badge>
            </div>
            {data.payroll.status !== "NOT_STARTED" && (
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-muted">People paid</dt>
                  <dd className="font-medium tabular-nums text-text">{data.payroll.people}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Net pay</dt>
                  <dd className="font-medium tabular-nums text-text">{formatCurrency(data.payroll.netPay)}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-muted">Cost to the company</dt>
                  <dd className="text-lg font-semibold tabular-nums text-text">{formatCurrency(data.payroll.employerCost)}</dd>
                </div>
              </dl>
            )}
          </Section>
        )}

        {data.hiring && (
          <Section title="Hiring" icon={UserPlus} action={{ href: "/people/hiring", label: "Hiring" }}>
            <dl className="space-y-2 text-sm">
              {(
                [
                  ["In the pipeline", data.hiring.inPipeline],
                  ["Offers out", data.hiring.offersOut],
                  ["Accepted, to join", data.hiring.acceptedJoining],
                ] as const
              ).map(([label, n]) => (
                <div key={label} className="flex justify-between">
                  <dt className="text-muted">{label}</dt>
                  <dd className="font-medium tabular-nums text-text">{n}</dd>
                </div>
              ))}
            </dl>
            {data.hiring.joiningSoon.length > 0 && (
              <div className="mt-3 border-t border-line pt-3">
                <p className="text-xs font-medium text-muted">Joining soon</p>
                <PeopleList people={data.hiring.joiningSoon} />
              </div>
            )}
          </Section>
        )}

        <Section title="Coming up" icon={CalendarHeart}>
          {data.events.length === 0 ? (
            <p className="text-sm text-subtle">Nothing in the next two weeks.</p>
          ) : (
            <ul className="space-y-2">
              {data.events.map((e) => {
                const Icon = EVENT_ICON[e.kind];
                const row = (
                  <>
                    <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full", EVENT_TONE[e.kind])}>
                      <Icon className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-text">{e.subtitle}</span>
                      <span className="block text-xs text-muted">{e.title}</span>
                    </span>
                    <span className="shrink-0 text-xs text-subtle">{e.inDays === 0 ? "Today" : e.inDays === 1 ? "Tomorrow" : formatCalendarDay(e.on)}</span>
                  </>
                );
                return (
                  <li key={e.key}>
                    {e.href ? (
                      <Link href={e.href} className="flex items-center gap-3 rounded-md p-1 hover:bg-surface-sunken">
                        {row}
                      </Link>
                    ) : (
                      <div className="flex items-center gap-3 p-1">{row}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>

      <div className={cn("grid gap-4", data.activity ? "lg:grid-cols-2" : "")}>
        <Section title="Headcount by team" icon={Users} action={{ href: "/people", label: "People" }}>
          {data.departments.length === 0 ? (
            <p className="text-sm text-subtle">Nobody yet.</p>
          ) : (
            <ul className="space-y-2">
              {data.departments.map((d) => (
                <li key={d.name}>
                  <Link href={d.href} className="group grid grid-cols-[8rem_1fr_2.5rem] items-center gap-3 text-sm">
                    <span className="truncate text-text group-hover:underline">{d.name}</span>
                    <span className="h-2.5 rounded-full bg-surface-sunken">
                      <span className="block h-2.5 rounded-full bg-brand" style={{ width: `${(d.count / maxTeam) * 100}%` }} />
                    </span>
                    <span className="text-right tabular-nums text-muted">{d.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {data.activity && (
          <Section title="Recent activity" icon={CalendarDays}>
            {data.activity.length === 0 ? (
              <p className="text-sm text-subtle">Nothing yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {data.activity.map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-3 text-sm">
                    <span className="min-w-0 text-text">
                      {a.text}
                      <span className="block text-xs text-subtle">{a.by}</span>
                    </span>
                    <span className="shrink-0 text-xs text-subtle">
                      <Ago at={a.at} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}
      </div>
    </div>
  );
}
