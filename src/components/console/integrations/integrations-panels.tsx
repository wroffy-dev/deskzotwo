"use client";

import { useId, useState } from "react";
import { Plus, RotateCcw, X } from "lucide-react";
import { consoleRetryWorkspaceIntegration, consoleSetIntegrationOverride, consoleSetIntegrationPlans, consoleSetPlatformIntegration } from "@/actions/platform/console-integrations";
import { ConfirmDialog } from "@/components/console/kit/confirm-dialog";
import { RelativeTime } from "@/components/console/kit/relative-time";
import { RowMenu } from "@/components/console/kit/row-menu";
import { StatusPill } from "@/components/console/kit/status";
import { DataTable, RowActionsCell, RowLink, TBody, THead, Td, Th, Tr } from "@/components/console/kit/table";
import { useConsoleAction } from "@/components/console/kit/use-console-action";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Label } from "@/components/ui/input";
import { OptionCombobox } from "@/components/ui/option-combobox";
import type { IntegrationOverrideView, IntegrationPlanView, IntegrationRowView, IntegrationTroubleView, WorkspaceIntegrationState, WorkspaceIntegrationsView } from "@/lib/platform/integrations-console";
import { cn } from "@/lib/utils";

/**
 * Console › Integrations, and the Integrations panel of Workspace 360 › Plan (owner, 4 Dec 2026 — "console admin should
 * have control over integration which to keep and which to turn off"). The gate these feed:
 * src/lib/integrations/switches.ts; what they change: src/lib/platform/integrations-console.ts.
 */

const KIND_LABEL: Record<IntegrationPlanView["kind"], string> = { EDITION: "Edition", BUNDLE: "Bundle", ADDON: "Add-on", INTERNAL: "Internal" };

function plansText(row: IntegrationRowView, plans: IntegrationPlanView[]): string {
  const base = plans.filter((p) => p.base && p.active);
  const keeping = base.filter((p) => row.plans.includes(p.key));
  const addOns = plans.filter((p) => !p.base && row.plans.includes(p.key));
  const editions = base.length > 0 && keeping.length === base.length ? "Every edition" : keeping.length === 0 ? "No edition" : `${keeping.length} of ${base.length} editions`;
  return addOns.length ? `${editions} · ${addOns.length} add-on${addOns.length === 1 ? "" : "s"}` : editions;
}

// ─── The catalogue ─────────────────────────────────────────────────────────────────────────────────────────────────

export function IntegrationsTable({ rows, plans, manage, sell }: { rows: IntegrationRowView[]; plans: IntegrationPlanView[]; manage: boolean; sell: boolean }) {
  const [switching, setSwitching] = useState<IntegrationRowView | null>(null);
  const [choosing, setChoosing] = useState<IntegrationRowView | null>(null);

  return (
    <>
      <DataTable caption="Integrations" minWidth={860}>
        <THead>
          <Th>Integration</Th>
          <Th>For everyone</Th>
          <Th>Plans</Th>
          <Th>Workspaces given · taken</Th>
          <Th>Trouble</Th>
          {(manage || sell) && <Th srOnly>Actions</Th>}
        </THead>
        <TBody>
          {rows.map((row) => (
            <Tr key={row.key}>
              <Td>
                <span className="block font-medium text-text">{row.name}</span>
                <span className="block text-xs text-muted">
                  {row.categoryLabel}
                  {row.moduleLabel ? ` · in ${row.moduleLabel}` : ""}
                  {row.countries ? ` · ${row.countries.join(", ")} only` : ""}
                </span>
              </Td>
              <Td>
                {row.status === "soon" ? (
                  <StatusPill tone="neutral">Coming soon</StatusPill>
                ) : row.available ? (
                  <StatusPill tone="success">On</StatusPill>
                ) : (
                  <span className="block max-w-xs">
                    <StatusPill tone="danger">Off for everyone</StatusPill>
                    {row.reason && <span className="mt-1 block text-xs break-words text-muted">{row.reason}</span>}
                    {row.changedBy && row.changedAt && (
                      <span className="block text-xs text-subtle">
                        {row.changedBy}, <RelativeTime at={row.changedAt} />
                      </span>
                    )}
                  </span>
                )}
              </Td>
              <Td muted nowrap>
                {row.status === "soon" ? "—" : plansText(row, plans)}
              </Td>
              <Td muted nowrap>
                {row.granted || row.taken ? `${row.granted} · ${row.taken}` : "—"}
              </Td>
              <Td nowrap>
                {row.paused > 0 ? (
                  <StatusPill tone="warning">{row.paused} paused</StatusPill>
                ) : row.failing > 0 ? (
                  <span className="text-xs text-warning">{row.failing} failing</span>
                ) : (
                  <span className="text-xs text-subtle">—</span>
                )}
              </Td>
              {(manage || sell) && (
                <RowActionsCell>
                  {row.status === "live" && (
                    <RowMenu
                      label={`Actions for ${row.name}`}
                      items={[
                        ...(sell ? [{ key: "plans", label: "Choose plans…", onSelect: () => setChoosing(row) }] : []),
                        ...(manage
                          ? [
                              row.available
                                ? { key: "off", label: "Switch off for everyone…", danger: true, onSelect: () => setSwitching(row) }
                                : { key: "on", label: "Switch on again…", onSelect: () => setSwitching(row) },
                            ]
                          : []),
                      ]}
                    />
                  )}
                </RowActionsCell>
              )}
            </Tr>
          ))}
        </TBody>
      </DataTable>
      {manage && <PlatformSwitchDialog row={switching} onClose={() => setSwitching(null)} />}
      {sell && choosing && <PlansDialog row={choosing} plans={plans} onClose={() => setChoosing(null)} />}
    </>
  );
}

function PlatformSwitchDialog({ row, onClose }: { row: IntegrationRowView | null; onClose: () => void }) {
  const { pending, error, run, reset } = useConsoleAction<null>();
  if (!row) return null;
  const off = row.available;
  const close = () => {
    reset();
    onClose();
  };
  return (
    <ConfirmDialog
      open
      onClose={close}
      title={off ? `Switch ${row.name} off for everyone` : `Switch ${row.name} on again`}
      confirmLabel={off ? "Switch off for everyone" : "Switch on again"}
      tone={off ? "danger" : "primary"}
      reason={off ? { label: "Why — workspaces read this", minLength: 5, maxLength: 300, placeholder: "e.g. IndiaMART's API is down; we'll switch it back on once it's fixed" } : undefined}
      pending={pending}
      error={error}
      onConfirm={({ reason }) =>
        run(() => consoleSetPlatformIntegration(row.key, !off, reason), {
          success: off ? `${row.name} is off for every workspace.` : `${row.name} is on again — where plans and companies have it on.`,
          onDone: close,
        })
      }
    >
      {off ? (
        <>
          <p className="text-sm text-text">Every workspace stops using {row.name} within thirty seconds, whatever its plan or its own switch says. None of its code runs for them.</p>
          <p className="text-sm text-muted">What stops: {row.offEffect}</p>
          <p className="text-xs text-muted">Nothing is deleted: connections and settings stay, and it carries on where it left off when switched on again.</p>
        </>
      ) : (
        <p className="text-sm text-text">It comes back for every workspace whose plans keep it and whose company hasn&apos;t switched it off.</p>
      )}
    </ConfirmDialog>
  );
}

function PlansDialog({ row, plans, onClose }: { row: IntegrationRowView; plans: IntegrationPlanView[]; onClose: () => void }) {
  const { pending, error, run, reset } = useConsoleAction<{ plans: number; workspaces: number }>();
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(row.plans));
  const changed = plans.some((p) => chosen.has(p.key) !== row.plans.includes(p.key));
  const close = () => {
    reset();
    onClose();
  };
  const toggle = (key: string) =>
    setChosen((now) => {
      const next = new Set(now);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const groups: { title: string; note: string; plans: IntegrationPlanView[] }[] = [
    { title: "Editions", note: "A workspace has it when one of its editions keeps it.", plans: plans.filter((p) => p.base) },
    { title: "Add-ons and bundles", note: "Ticked: buying it adds this integration, whatever the edition keeps.", plans: plans.filter((p) => !p.base) },
  ];

  return (
    <ConfirmDialog
      open
      wide
      onClose={close}
      title={`Plans that keep ${row.name}`}
      confirmLabel="Save plans"
      pending={pending}
      error={error}
      confirmDisabled={!changed}
      onConfirm={() =>
        run(() => consoleSetIntegrationPlans(row.key, [...chosen]), {
          success: (d) => (d.plans === 0 ? "Nothing changed." : `${d.plans} plan${d.plans === 1 ? "" : "s"} changed — ${d.workspaces} workspace${d.workspaces === 1 ? "" : "s"} worked out again.`),
          onDone: close,
        })
      }
    >
      {groups.map((g) =>
        g.plans.length === 0 ? null : (
          <fieldset key={g.title} className="space-y-2">
            <legend className="text-[13px] font-medium text-text">{g.title}</legend>
            <p className="text-xs text-muted">{g.note}</p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {g.plans.map((p) => (
                <label key={p.key} className={cn("flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2", chosen.has(p.key) ? "border-brand bg-brand-subtle" : "border-line hover:bg-surface-sunken")}>
                  <input type="checkbox" checked={chosen.has(p.key)} onChange={() => toggle(p.key)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-text">{p.name}</span>
                    <span className="block text-xs text-muted">
                      {KIND_LABEL[p.kind]}
                      {p.active ? "" : " · retired"}
                      {p.keeps === "all" ? " · keeps every integration" : ""}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ),
      )}
      <p className="text-xs text-muted">
        Every workspace on a changed plan is worked out again at once. A workspace given or refused {row.name} by hand keeps that; a company that switched it off keeps it off.
      </p>
    </ConfirmDialog>
  );
}

// ─── Workspaces where it's failing ─────────────────────────────────────────────────────────────────────────────────

export function TroublesTable({ rows, canRetry }: { rows: IntegrationTroubleView[]; canRetry: boolean }) {
  return (
    <DataTable caption="Integrations failing in workspaces" minWidth={820}>
      <THead>
        <Th>Workspace</Th>
        <Th>Integration</Th>
        <Th>State</Th>
        <Th>Last error</Th>
        {canRetry && <Th srOnly>Try it now</Th>}
      </THead>
      <TBody>
        {rows.map((t) => (
          <Tr key={`${t.tenantId}:${t.integrationKey}`}>
            <Td>
              <RowLink href={`/workspaces/${t.slug}?tab=plan`}>{t.workspace}</RowLink>
            </Td>
            <Td nowrap>{t.integrationName}</Td>
            <Td nowrap>
              {t.pausedUntil ? (
                <span className="block">
                  <StatusPill tone="warning">Paused</StatusPill>
                  <span className="block text-xs text-muted">
                    tries again <RelativeTime at={t.pausedUntil} />
                  </span>
                </span>
              ) : (
                <span className="text-xs text-warning">
                  {t.failures} failure{t.failures === 1 ? "" : "s"} in a row
                </span>
              )}
            </Td>
            <Td muted className="max-w-md break-words">
              {t.lastError ?? "—"}
              {t.lastErrorAt && (
                <span className="block text-xs text-subtle">
                  <RelativeTime at={t.lastErrorAt} />
                </span>
              )}
            </Td>
            {canRetry && (
              <RowActionsCell>
                <RetryButton tenantId={t.tenantId} integrationKey={t.integrationKey} name={t.integrationName} workspace={t.workspace} />
              </RowActionsCell>
            )}
          </Tr>
        ))}
      </TBody>
    </DataTable>
  );
}

function RetryButton({ tenantId, integrationKey, name, workspace }: { tenantId: string; integrationKey: string; name: string; workspace: string }) {
  const { pending, run } = useConsoleAction<null>();
  return (
    <IconButton
      icon={RotateCcw}
      label={`Try ${name} now in ${workspace}`}
      disabled={pending}
      onClick={() => run(() => consoleRetryWorkspaceIntegration(tenantId, integrationKey), { success: `${name} will be tried again at its next use in ${workspace}.` })}
    />
  );
}

// ─── Overrides ─────────────────────────────────────────────────────────────────────────────────────────────────────

type OverrideRow = Omit<IntegrationOverrideView, "slug" | "workspace" | "integrationName"> & { name: string; slug?: string; workspace?: string };

/** Overrides of every workspace (Console › Integrations), or of one (`showWorkspace` false). */
export function OverridesTable({ rows, manage, showWorkspace = true }: { rows: OverrideRow[]; manage: boolean; showWorkspace?: boolean }) {
  return (
    <DataTable caption="Integration overrides" minWidth={showWorkspace ? 820 : 680}>
      <THead>
        {showWorkspace && <Th>Workspace</Th>}
        <Th>Integration</Th>
        <Th>Override</Th>
        <Th>Why</Th>
        <Th>By</Th>
        <Th>When</Th>
        {manage && <Th srOnly>Remove</Th>}
      </THead>
      <TBody>
        {rows.map((o) => {
          const name = o.name;
          return (
            <Tr key={`${o.tenantId}:${o.integrationKey}`}>
              {showWorkspace && <Td>{o.slug ? <RowLink href={`/workspaces/${o.slug}?tab=plan`}>{o.workspace}</RowLink> : "—"}</Td>}
              <Td className="font-medium">{name}</Td>
              <Td>
                <StatusPill tone={o.granted ? "success" : "danger"}>{o.granted ? "given" : "taken away"}</StatusPill>
              </Td>
              <Td muted className="max-w-md break-words">
                {o.reason || "—"}
              </Td>
              <Td nowrap>{o.byName}</Td>
              <Td muted nowrap>
                <RelativeTime at={o.createdAt} />
              </Td>
              {manage && (
                <RowActionsCell>
                  <RemoveIntegrationOverride tenantId={o.tenantId} integrationKey={o.integrationKey} name={name} />
                </RowActionsCell>
              )}
            </Tr>
          );
        })}
      </TBody>
    </DataTable>
  );
}

function RemoveIntegrationOverride({ tenantId, integrationKey, name }: { tenantId: string; integrationKey: string; name: string }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run, reset } = useConsoleAction<null>();
  const close = () => {
    setOpen(false);
    reset();
  };
  return (
    <>
      <IconButton
        icon={X}
        tone="danger"
        label={`Remove the override on ${name}`}
        onClick={() => {
          reset();
          setOpen(true);
        }}
      />
      <ConfirmDialog
        open={open}
        onClose={close}
        title="Remove override"
        confirmLabel="Remove override"
        pending={pending}
        error={error}
        onConfirm={() => run(() => consoleSetIntegrationOverride(tenantId, integrationKey, null, ""), { success: `${name} follows its plans again.`, onDone: close })}
      >
        <p className="text-sm text-text">{name} goes back to what this workspace&apos;s plans say.</p>
      </ConfirmDialog>
    </>
  );
}

// ─── One workspace ─────────────────────────────────────────────────────────────────────────────────────────────────

const WS_STATE: Record<WorkspaceIntegrationState, { text: string; tone: "success" | "danger" | "neutral" | "warning"; has: boolean }> = {
  added: { text: "given", tone: "success", has: true },
  plan: { text: "From its plans", tone: "neutral", has: true },
  taken: { text: "taken away", tone: "danger", has: false },
  "not-in-plan": { text: "Not in its plans", tone: "neutral", has: false },
  withdrawn: { text: "Off for everyone", tone: "danger", has: false },
};

/** Workspace 360 › Plan › Integrations: where it stands with each, its overrides, and any that keep failing. */
export function WorkspaceIntegrations({ tenantId, view, canOverride, canRetry }: { tenantId: string; view: WorkspaceIntegrationsView; canOverride: boolean; canRetry: boolean }) {
  const troubled = view.rows.filter((r) => r.failures > 0 || r.pausedUntil);
  return (
    <div className="space-y-4">
      {!view.migrated && <p className="text-sm text-warning">The control plane hasn&apos;t had this change&apos;s migration yet, so overrides and health can&apos;t be read.</p>}
      <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-2 xl:grid-cols-3">
        {view.rows.map((r) => {
          const s = WS_STATE[r.state];
          return (
            <li key={r.key} className="flex min-w-0 items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-surface-sunken">
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", s.has && !r.moduleOff ? (r.pausedUntil ? "bg-warning" : "bg-brand") : "bg-subtle")} />
                <span
                  className={cn("min-w-0 truncate text-sm", s.has && !r.moduleOff ? "text-text" : "text-muted")}
                  title={r.moduleOff && r.moduleLabel ? `${r.name} works inside ${r.moduleLabel}, which isn't in its plans` : r.name}
                >
                  {r.name}
                </span>
              </span>
              {r.pausedUntil ? (
                <StatusPill tone="warning">paused</StatusPill>
              ) : r.state === "added" || r.state === "taken" || r.state === "withdrawn" ? (
                <StatusPill tone={s.tone}>{s.text}</StatusPill>
              ) : (
                <span className="shrink-0 text-[11px] whitespace-nowrap text-subtle">{r.moduleOff && s.has ? `needs ${r.moduleLabel}` : s.text}</span>
              )}
            </li>
          );
        })}
      </ul>

      {troubled.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[13px] font-medium text-text">Failing here</h3>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {troubled.map((r) => (
              <li key={r.key} className="flex items-start justify-between gap-3 px-3 py-2">
                <span className="min-w-0 text-sm">
                  <span className="font-medium text-text">{r.name}</span>{" "}
                  <span className="text-muted">
                    {r.pausedUntil ? (
                      <>
                        paused, tries again <RelativeTime at={r.pausedUntil} />
                      </>
                    ) : (
                      `${r.failures} failure${r.failures === 1 ? "" : "s"} in a row`
                    )}
                  </span>
                  {r.lastError && <span className="block text-xs break-words text-muted">{r.lastError}</span>}
                </span>
                {canRetry && <RetryButton tenantId={tenantId} integrationKey={r.key} name={r.name} workspace="this workspace" />}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[13px] font-medium text-text">Overrides</h3>
          {canOverride && view.migrated && <AddIntegrationOverride tenantId={tenantId} rows={view.rows} />}
        </div>
        {view.overrides.length === 0 ? (
          <p className="text-sm text-muted">None — its integrations are exactly what its plans say.</p>
        ) : (
          <OverridesTable rows={view.overrides.map((o) => ({ ...o, tenantId }))} manage={canOverride} showWorkspace={false} />
        )}
      </div>
    </div>
  );
}

function AddIntegrationOverride({ tenantId, rows }: { tenantId: string; rows: WorkspaceIntegrationsView["rows"] }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [granted, setGranted] = useState(true);
  const { pending, error, run, reset } = useConsoleAction<null>();
  const comboId = useId();
  const radioName = useId();
  const chosen = rows.find((r) => r.key === key) ?? null;

  const close = () => {
    setOpen(false);
    reset();
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => {
          reset();
          setKey("");
          setGranted(true);
          setOpen(true);
        }}
      >
        <Plus aria-hidden="true" className="h-4 w-4" />
        Add override
      </Button>
      <ConfirmDialog
        open={open}
        onClose={close}
        title="Override an integration"
        confirmLabel={granted ? "Give it" : "Take it away"}
        tone={granted ? "primary" : "danger"}
        reason={{ label: "Why", minLength: 5, maxLength: 300, placeholder: "Kept with the change — e.g. a pilot of IndiaMART before they upgrade" }}
        pending={pending}
        error={error}
        confirmDisabled={!chosen}
        onConfirm={({ reason }) =>
          chosen &&
          run(() => consoleSetIntegrationOverride(tenantId, chosen.key, granted, reason), {
            success: granted ? `${chosen.name} given — whatever its plans say.` : `${chosen.name} taken away — whatever its plans say.`,
            onDone: close,
          })
        }
      >
        <div className="space-y-1.5">
          <Label htmlFor={comboId}>Integration</Label>
          <OptionCombobox
            id={comboId}
            listLabel="Integrations"
            placeholder="Search integrations…"
            options={rows.map((r) => ({ id: r.key, name: r.name, hint: WS_STATE[r.state].text }))}
            value={key}
            onSelect={(option) => setKey(option?.id ?? "")}
          />
        </div>
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium text-muted">Override</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                [true, "Give it", "It may use the integration whatever its plans say."],
                [false, "Take it away", "It can't use the integration whatever its plans say."],
              ] as const
            ).map(([value, title, note]) => (
              <label key={title} className={cn("flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5", granted === value ? "border-brand bg-brand-subtle" : "border-line hover:bg-surface-sunken")}>
                <input type="radio" name={radioName} checked={granted === value} onChange={() => setGranted(value)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-text">{title}</span>
                  <span className="block text-xs text-muted">{note}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {chosen?.moduleOff && granted && <p className="text-xs text-warning">{chosen.name} works inside {chosen.moduleLabel}, which isn&apos;t in this workspace&apos;s plans — it stays unusable until that module is added too.</p>}
        {chosen?.state === "withdrawn" && <p className="text-xs text-warning">{chosen.name} is off for everyone just now; the override applies once it&apos;s switched on again.</p>}
        <p className="text-xs text-muted">An override stays until it is removed — changing its plans does not clear it. The company&apos;s own switch still applies.</p>
      </ConfirmDialog>
    </>
  );
}
