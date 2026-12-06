"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Eye, EyeOff, Trash2 } from "lucide-react";
import { addLeadSource, deleteLeadSource, moveLeadSource, updateLeadSource, type LeadSourceSetting } from "@/actions/lead-sources";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { confirmAction } from "@/components/ui/confirm";
import { LEAD_SOURCE_LABELS, LEAD_SOURCE_VALUES } from "@/lib/leads/source";

/**
 * The workspace's lead sources (owner, 6 Dec 2026 — src/lib/leads/source-options.ts): renamed in place, moved up or down,
 * switched off or on; one of its own added, given the channel it counts as while no lead has it, or deleted while no lead
 * has it.
 */
export function LeadSourcesManager({ sources }: { sources: LeadSourceSetting[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<string>("OTHER");
  const [names, setNames] = useState<Record<string, string>>({});

  const run = (work: () => Promise<{ ok: true } | { ok: false; error: string }>, after?: () => void) =>
    start(async () => {
      setError(null);
      const r = await work();
      if (!r.ok) return setError(r.error);
      after?.();
      router.refresh();
    });

  const rename = (s: LeadSourceSetting) => {
    const next = (names[s.id] ?? s.name).trim();
    if (next === s.name) return;
    run(() => updateLeadSource({ id: s.id, name: next }));
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3">
          <div className="text-sm font-medium text-text">Add a source</div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem_auto] sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="lead-source-name">Name</Label>
              <Input
                id="lead-source-name"
                value={name}
                maxLength={60}
                placeholder="Trade show, Google Ads, Dealer meet…"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && name.trim() && !pending) run(() => addLeadSource({ name, kind }), () => setName(""));
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-source-kind">Counts as</Label>
              <Select id="lead-source-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                {LEAD_SOURCE_VALUES.map((k) => (
                  <option key={k} value={k}>
                    {LEAD_SOURCE_LABELS[k]}
                  </option>
                ))}
              </Select>
            </div>
            <Button type="button" disabled={pending || !name.trim()} onClick={() => run(() => addLeadSource({ name, kind }), () => setName(""))}>
              Add
            </Button>
          </div>
          <p className="text-xs text-subtle">
            &ldquo;Counts as&rdquo; is the channel lead scoring, the assignment rules and the reports group it under — a trade show
            counts as an Event, a Google Ads campaign as an Advertisement.
          </p>
        </CardContent>
      </Card>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <Card className="overflow-hidden p-0">
        <ul className="divide-y divide-line">
          {sources.map((s, i) => (
            <li key={s.id} className={`flex flex-wrap items-center gap-2 px-4 py-2.5 ${s.hidden ? "bg-surface-sunken" : ""}`}>
              <div className="flex shrink-0 flex-col">
                <button type="button" className="text-muted hover:text-text disabled:opacity-30" disabled={pending || i === 0} onClick={() => run(() => moveLeadSource(s.id, "up"))} aria-label={`Move ${s.name} up`}>
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button type="button" className="text-muted hover:text-text disabled:opacity-30" disabled={pending || i === sources.length - 1} onClick={() => run(() => moveLeadSource(s.id, "down"))} aria-label={`Move ${s.name} down`}>
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </div>
              <Input
                aria-label={`Name of ${s.name}`}
                className={`h-8 w-56 ${s.hidden ? "text-muted" : ""}`}
                value={names[s.id] ?? s.name}
                maxLength={60}
                onChange={(e) => setNames({ ...names, [s.id]: e.target.value })}
                onBlur={() => rename(s)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
              />
              {s.builtIn ? <Badge tone="default">Deskzo&apos;s</Badge> : <Badge tone="blue">Yours</Badge>}
              {s.hidden && <Badge tone="amber">Off</Badge>}
              <span className="text-xs text-muted">
                {s.leads.toLocaleString("en-IN")} lead{s.leads === 1 ? "" : "s"}
              </span>
              <div className="ml-auto flex items-center gap-1">
                {!s.builtIn && (
                  <Select
                    aria-label={`What ${s.name} counts as`}
                    className="h-8 w-44 text-xs"
                    value={s.kind}
                    disabled={pending || s.leads > 0}
                    title={s.leads > 0 ? "Its leads were counted under this channel, so it stays — add a new source for another." : "The channel it counts as"}
                    onChange={(e) => run(() => updateLeadSource({ id: s.id, kind: e.target.value }))}
                  >
                    {LEAD_SOURCE_VALUES.map((k) => (
                      <option key={k} value={k}>
                        Counts as {LEAD_SOURCE_LABELS[k]}
                      </option>
                    ))}
                  </Select>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => run(() => updateLeadSource({ id: s.id, hidden: !s.hidden }))}
                  title={s.hidden ? "Offer it on new leads again" : "Stop offering it on new leads — leads that have it keep it"}
                >
                  {s.hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  {s.hidden ? "Switch on" : "Switch off"}
                </Button>
                {!s.builtIn && s.leads === 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    aria-label={`Delete ${s.name}`}
                    onClick={async () => {
                      if (await confirmAction({ title: `Delete ${s.name}?`, message: "No lead has it. It leaves the list for good.", confirmLabel: "Delete" })) run(() => deleteLeadSource(s.id));
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
