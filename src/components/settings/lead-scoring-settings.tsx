"use client";

import { useState, useTransition } from "react";
import { Gauge, GraduationCap, Target } from "lucide-react";
import { relearnLeadScoring, saveLeadScoring, type LeadScoringView } from "@/actions/lead-scoring";
import { PART_MOST, SIGNAL_GROUPS, SIGNAL_LABELS, type SignalGroup } from "@/lib/leads/score";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useClock } from "@/components/time/clock-provider";
import { baseLocale, basePrefix } from "@/lib/currency";

const pct = (r: number) => `${Math.round(r * 100)}%`;
const GRADE_WORDS = { HOT: "Hot (70 and over)", WARM: "Warm (40–69)", COLD: "Cold (under 40)" } as const;

/**
 * Settings › Lead scoring (owner, 28 Nov 2026 — src/lib/leads/score.ts): how the score is made, the signals it counts,
 * what the workspace's won and lost leads taught it, and whether hot leads really are the ones that get won.
 */
export function LeadScoringSettings({ view: first }: { view: LeadScoringView }) {
  const clock = useClock();
  const [view, setView] = useState(first);
  const [off, setOff] = useState<SignalGroup[]>(first.off);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const changed = [...off].sort().join() !== [...view.off].sort().join();

  const run = (fn: () => Promise<{ ok: true; data: LeadScoringView } | { ok: false; error: string }>, done: string) =>
    start(async () => {
      setError(null);
      setNote(null);
      const r = await fn();
      if (!r.ok) return setError(r.error);
      setView(r.data);
      setOff(r.data.off);
      setNote(done);
    });

  const learning = view.learning;
  const closedAll = view.outcomes.reduce((s, o) => s + o.closed, 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex items-center gap-2 text-sm font-medium text-text">
          <Target className="h-4 w-4 text-brand" aria-hidden="true" />
          Does the score work?
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted">Each lead&apos;s last score before it was won or lost, over the last year: hot leads should be won far more often than cold ones.</p>
          {closedAll === 0 ? (
            <p className="rounded-base bg-surface-sunken px-3 py-2 text-xs text-muted">
              Nothing yet — this starts counting from now, as leads are won and lost. Open leads today: {view.open.HOT} hot, {view.open.WARM} warm, {view.open.COLD} cold.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {view.outcomes.map((o) => (
                <div key={o.grade} className="rounded-base bg-surface-sunken px-3 py-2">
                  <div className="text-xs text-muted">{GRADE_WORDS[o.grade]}</div>
                  <div className="text-lg font-semibold tabular-nums text-text">{o.closed ? pct(o.won / o.closed) : "–"} won</div>
                  <div className="text-[11px] text-subtle">
                    {o.won} of {o.closed} closed · {view.open[o.grade]} open now
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex items-center gap-2 text-sm font-medium text-text">
          <Gauge className="h-4 w-4 text-brand" aria-hidden="true" />
          What counts
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted">
            Out of 100: fit up to {PART_MOST.fit}, intent up to {PART_MOST.intent}, engagement up to {PART_MOST.engagement} and stage up to {PART_MOST.stage}, less what turns a
            lead cold — silence (sooner the further along it is), a close date passed, a follow-up overdue, calls nobody answers, and &ldquo;not interested&rdquo;. Every point
            is shown on the lead with its reason. Untick what shouldn&apos;t count here:
          </p>
          <ul className="space-y-1.5">
            {SIGNAL_GROUPS.map((g) => (
              <li key={g}>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="h-4 w-4" checked={!off.includes(g)} onChange={(e) => setOff((was) => (e.target.checked ? was.filter((x) => x !== g) : [...was, g]))} />
                  <span className="text-text">{SIGNAL_LABELS[g]}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            <Button type="button" size="sm" disabled={pending || !changed} onClick={() => run(() => saveLeadScoring({ off }), "Saved — open leads are scored again over the next few minutes.")}>
              Save
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex items-center gap-2 text-sm font-medium text-text">
          <GraduationCap className="h-4 w-4 text-brand" aria-hidden="true" />
          Learned from your own leads
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {!learning || learning.needs > 0 ? (
            <p className="text-muted">
              {learning ? `${learning.closed} leads closed in the last two years — ` : ""}learning starts once {learning ? `${learning.needs} more` : "30"} have been won or lost. Until
              then the points stay as Deskzo sets them.
            </p>
          ) : (
            <>
              <p className="text-muted">
                From {learning.closed} leads closed in the last two years, {pct(learning.overall)} of them won
                {learning.typical ? `; your usual won deal is about ${basePrefix()}${Math.round(learning.typical).toLocaleString(baseLocale())}, and deal size is judged against it` : ""}. What wins
                more often than that earns more points; what wins less, fewer — up to 6 either way.
                {off.includes("learning") ? " Learning is unticked above, so none of this counts now." : ""}
              </p>
              {learning.lessons.length === 0 ? (
                <p className="text-xs text-subtle">Nothing stands out yet: every kind of lead wins about as often as the rest.</p>
              ) : (
                <ul className="divide-y divide-line rounded-base border border-line">
                  {learning.lessons.map((l) => (
                    <li key={l.label} className="flex items-center justify-between gap-3 px-3 py-1.5">
                      <span className="text-text">{l.label}</span>
                      <span className="flex items-center gap-3 text-xs">
                        <span className="text-muted">
                          won {pct(l.rate)} of {l.leads}
                        </span>
                        <span className={`w-8 text-right font-medium tabular-nums ${l.points > 0 ? "text-success" : "text-danger"}`}>
                          {l.points > 0 ? `+${l.points}` : l.points}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => run(() => relearnLeadScoring(), "Learned again — open leads are scored again over the next few minutes.")}>
              Learn again now
            </Button>
            {learning?.computedAt && <span className="text-xs text-subtle">Last learned {clock.dateTime(learning.computedAt)} · again each day by itself</span>}
          </div>
        </CardContent>
      </Card>
      {note && <p className="text-xs text-success">{note}</p>}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
