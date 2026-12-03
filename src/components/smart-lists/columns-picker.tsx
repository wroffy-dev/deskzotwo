"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { setListColumns } from "@/actions/smart-list-board";
import { BUILT_IN_COLUMNS, CRM_COLUMNS, CRM_GROUPS } from "@/lib/smart-lists/columns";

/**
 * "Columns" on a Smart List's table (owner, 30 Nov 2026 — src/lib/smart-lists/columns.ts): tick the columns this table
 * shows and put them in order — the list's own, Where and Owner, and fields read from the CRM (the company's, its
 * contact person's). Each table keeps its own: the plain Table, and every saved table view. Hiding a column keeps it
 * and its values; Company always shows first.
 */
export function ColumnsPicker({
  workbookId,
  viewId,
  viewName,
  properties,
  shown: initial,
  crmOffered,
  customised,
  onClose,
}: {
  workbookId: string;
  viewId: string | null;
  viewName: string;
  properties: { id: string; name: string }[];
  /** The columns the table shows now, in order. */
  shown: string[];
  /** The CRM columns this person may pick. */
  crmOffered: string[];
  /** Whether this table has a setup of its own (so "Show every column" undoes something). */
  customised: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [shown, setShown] = useState<string[]>(initial);
  const offered = new Set(crmOffered);
  const label = (key: string) =>
    BUILT_IN_COLUMNS.find((c) => c.key === key)?.label ?? properties.find((p) => p.id === key)?.name ?? CRM_COLUMNS.find((c) => c.key === key)?.label ?? key;

  const toggle = (key: string, on: boolean) => setShown((s) => (on ? (s.includes(key) ? s : [...s, key]) : s.filter((k) => k !== key)));
  const move = (key: string, by: -1 | 1) =>
    setShown((s) => {
      const i = s.indexOf(key);
      const j = i + by;
      if (i < 0 || j < 0 || j >= s.length) return s;
      const next = [...s];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  const save = (value: string[] | null) =>
    start(async () => {
      const r = await setListColumns({ workbookId, viewId, shown: value });
      if (!r.ok) return void toast.error(r.error);
      router.refresh();
      onClose();
    });

  const groups: { title: string; keys: string[] }[] = [
    { title: "This list", keys: [...BUILT_IN_COLUMNS.map((c) => c.key), ...properties.map((p) => p.id)] },
    ...CRM_GROUPS.map((g) => ({ title: g.title, keys: CRM_COLUMNS.filter((c) => c.group === g.group && offered.has(c.key)).map((c) => c.key) })),
  ];

  return (
    <Dialog open onClose={onClose} title={`Columns of ${viewName}`}>
      <div className="space-y-4">
        <div>
          <p className="text-xs font-medium text-muted">Shown, in this order</p>
          <ol className="mt-1.5 divide-y divide-line rounded-base border border-line">
            <li className="flex items-center gap-2 px-3 py-1.5 text-sm text-subtle">
              <input type="checkbox" checked disabled aria-label="Company always shows" />
              Company <span className="text-xs">(always first)</span>
            </li>
            {shown.map((key, i) => (
              <li key={key} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                <input type="checkbox" checked onChange={() => toggle(key, false)} aria-label={`Hide ${label(key)}`} />
                <span className="min-w-0 flex-1 truncate text-text">{label(key)}</span>
                {key.startsWith("crm:") && <span className="shrink-0 rounded-full bg-surface-sunken px-1.5 text-[10px] text-subtle">CRM</span>}
                <button type="button" className="rounded-base p-1 text-subtle hover:text-text disabled:opacity-30" onClick={() => move(key, -1)} disabled={i === 0} aria-label={`Move ${label(key)} left`}>
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button type="button" className="rounded-base p-1 text-subtle hover:text-text disabled:opacity-30" onClick={() => move(key, 1)} disabled={i === shown.length - 1} aria-label={`Move ${label(key)} right`}>
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ol>
        </div>
        {groups.map((g) => {
          const hidden = g.keys.filter((k) => !shown.includes(k));
          if (!hidden.length) return null;
          return (
            <div key={g.title}>
              <p className="text-xs font-medium text-muted">{g.title}</p>
              <ul className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                {hidden.map((key) => (
                  <li key={key}>
                    <label className="flex items-center gap-2 text-sm text-text">
                      <input type="checkbox" checked={false} onChange={() => toggle(key, true)} />
                      {label(key)}
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        <p className="text-xs text-subtle">
          CRM columns show each company as it is in the CRM now, as you may see it — change them on the company itself. Hiding a column keeps it and what&apos;s in it.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {customised ? (
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => save(null)}>
              Show every column
            </Button>
          ) : (
            <span />
          )}
          <span className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="button" onClick={() => save(shown)} disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </span>
        </div>
      </div>
    </Dialog>
  );
}
