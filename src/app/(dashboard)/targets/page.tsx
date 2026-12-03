import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { listTargets, targetCapabilities, targetOptions } from "@/actions/target";
import { listSchemes } from "@/actions/incentive";
import { Card } from "@/components/ui/card";
import { SelectParamFilter } from "@/components/ui/select-param-filter";
import { TargetCard } from "@/components/targets/target-card";
import { SetTargetsDialog } from "@/components/targets/set-targets-dialog";
import { metricsOffered, scopeLabels } from "@/lib/targets/metrics";
import type { TargetScope } from "@prisma/client";
import { isModuleEntitled, moduleAvailableForTenant } from "@/lib/modules-access";

export default async function TargetsPage({
  searchParams,
}: {
  searchParams: Promise<{ metric?: string; scope?: string; show?: string; departmentId?: string; status?: string }>;
}) {
  const enabled = await isModuleEnabled("targets");
  if (!enabled) return <ModuleDisabledNotice moduleKey="targets" />;

  const params = await searchParams;
  // Leads, won or made, are measured only where the plan has leads (owner, 14 Oct 2026).
  const leadMetrics = await moduleAvailableForTenant("leads");
  const [targets, caps, options, schemes] = await Promise.all([
    listTargets(params),
    targetCapabilities(),
    targetOptions(),
    // Empty for anybody who may not manage incentives, which is what hides the picker — and for a
    // workspace whose plan has no incentives.
    isModuleEntitled("incentives").then((has) => (has ? listSchemes() : [])),
  ]);

  // Counted from the measured figures, so the summary can't disagree with the cards below it.
  const atRisk = targets.filter((t) => t.progress.status === "AT_RISK").length;
  const behind = targets.filter((t) => t.progress.status === "BEHIND").length;
  const met = targets.filter((t) => t.progress.status === "MET").length;
  const onTrack = targets.filter((t) => t.progress.status === "ON_TRACK" || t.progress.status === "AHEAD").length;

  // The summary as chips that also narrow the list (owner, 29 Nov 2026 — phone layouts); the counts stay the whole list's.
  const STATUS_GROUPS: Record<string, string[]> = { risk: ["AT_RISK"], behind: ["BEHIND"], track: ["ON_TRACK", "AHEAD"], met: ["MET"] };
  const picked = params.status && STATUS_GROUPS[params.status] ? params.status : null;
  const shown = picked ? targets.filter((t) => STATUS_GROUPS[picked]!.includes(t.progress.status)) : targets;
  const chipHref = (status: string | null) => {
    const next = new URLSearchParams(Object.entries(params).filter(([k, v]) => typeof v === "string" && k !== "status") as [string, string][]);
    if (status) next.set("status", status);
    const q = next.toString();
    return q ? `/targets?${q}` : "/targets";
  };
  const chips = [
    { key: null, label: `All ${targets.length}`, tone: "" },
    { key: "risk", label: `At risk ${atRisk}`, tone: atRisk ? "text-danger" : "" },
    { key: "behind", label: `Behind ${behind}`, tone: behind ? "text-warning" : "" },
    { key: "track", label: `On track ${onTrack}`, tone: onTrack ? "text-success" : "" },
    { key: "met", label: `Met ${met}`, tone: met ? "text-success" : "" },
  ];

  return (
    <div className="animate-fade-rise">
      <div className="flex flex-wrap items-start justify-between gap-3 max-md:flex-nowrap max-md:items-center">
        <div>
          <h1 className="text-xl font-semibold text-text">Targets</h1>
          <p className="mt-1 text-sm text-muted max-md:hidden">
            What people and teams have been asked to hit, against what actually happened. Nothing is stored except the
            target — the achievement is worked out from the records each time this page loads, so a cancelled invoice
            reduces it the moment it&apos;s cancelled.
          </p>
        </div>
        {caps.manage && <SetTargetsDialog options={options} leadMetrics={leadMetrics} />}
      </div>

      {/* On a phone the four counts are chips that also narrow the list. */}
      <div className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1 [&>*]:shrink-0 md:hidden">
        {chips.map((c) => {
          const on = picked === c.key;
          return (
            <a
              key={c.label}
              href={chipHref(c.key)}
              aria-current={on ? "page" : undefined}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${on ? "border-brand bg-brand-subtle text-brand" : `border-line bg-surface ${c.tone || "text-muted"}`}`}
            >
              {c.label}
            </a>
          );
        })}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 max-md:hidden">
        <Stat label="Met" value={met} tone="success" hint="already there" />
        <Stat label="On track" value={onTrack} tone="success" hint="at or ahead of pace" />
        <Stat label="Behind" value={behind} tone="warning" hint="catchable with a good week" />
        <Stat label="At risk" value={atRisk} tone="danger" hint="well behind, past half way" />
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3 max-md:-mx-4 max-md:mt-2 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-4 max-md:pb-1 max-md:[&>*]:shrink-0">
        <SelectParamFilter
          paramName="metric"
          label="Measure"
          options={metricsOffered(leadMetrics).map((m) => ({ value: m.key, label: m.label }))}
        />
        <SelectParamFilter
          paramName="scope"
          label="Whose"
          options={(Object.keys(scopeLabels) as TargetScope[]).map((s) => ({ value: s, label: scopeLabels[s] }))}
        />
        <SelectParamFilter
          paramName="show"
          label="Period"
          allLabel="Current & upcoming"
          options={[
            { value: "past", label: "Finished" },
            { value: "all", label: "Everything" },
          ]}
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
        {shown.map((t) => (
          <TargetCard key={t.id} target={t} showWho schemes={caps.manage ? schemes : undefined} />
        ))}
      </div>

      {picked && shown.length === 0 && targets.length > 0 && (
        <Card className="mt-4 px-6 py-8 text-center text-sm text-subtle">None of these targets are in that state.</Card>
      )}

      {targets.length === 0 && (
        <Card className="mt-4 px-6 py-10 text-center text-sm text-subtle">
          No targets set for this period. A sales person&apos;s number, a caller&apos;s connections, a team&apos;s
          collections — whatever the team is actually judged on.
        </Card>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: number;
  hint: string;
  tone: "success" | "warning" | "danger";
}) {
  return (
    <Card className="px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-subtle">{label}</div>
      <div
        className={`mt-1 text-2xl font-semibold tabular-nums ${
          value === 0 ? "text-text" : tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-danger"
        }`}
      >
        {value}
      </div>
      <div className="mt-0.5 text-xs text-muted">{hint}</div>
    </Card>
  );
}
