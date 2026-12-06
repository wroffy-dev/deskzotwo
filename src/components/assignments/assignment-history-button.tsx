"use client";

import { useState, useTransition } from "react";
import { ArrowRight, UserRoundCog } from "lucide-react";
import { loadAssignmentHistory } from "@/actions/assignment-history";
import { Dialog } from "@/components/ui/dialog";
import type { AssignmentEntry } from "@/lib/assignments/history";

/**
 * "Assignment history": who looked after this company, customer or lead, when that changed, and who changed it (owner,
 * 6 Dec 2026 — src/lib/assignments/history.ts). Read when opened.
 */
export function AssignmentHistoryButton({ kind, id, zone, label = "History" }: { kind: "company" | "lead"; id: string; zone: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<AssignmentEntry[] | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const show = () => {
    setOpen(true);
    setError("");
    start(async () => {
      const result = await loadAssignmentHistory(kind, id);
      if (result.ok) setEntries(result.data);
      else setError(result.error);
    });
  };

  const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: zone }).format(new Date(iso));

  return (
    <>
      <button
        type="button"
        onClick={show}
        className="inline-flex items-center gap-1 rounded text-xs font-medium text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        title="Who looked after it, and when that changed"
      >
        <UserRoundCog className="size-3.5" aria-hidden="true" />
        {label}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Assignment history">
        {error ? (
          <p className="text-sm text-danger">{error}</p>
        ) : pending || !entries ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted">No changes recorded yet. Every change from 6 Dec 2026 on is kept here.</p>
        ) : (
          <div className="space-y-3">
            <ol className="divide-y divide-line">
              {entries.map((e) => (
                <li key={e.id} className="py-2.5 first:pt-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="text-xs font-semibold uppercase tracking-wide text-subtle">
                      {e.roleLabel}
                      {e.companyName && <span className="font-normal normal-case tracking-normal"> · of {e.companyName}</span>}
                    </span>
                    <time dateTime={e.at} className="text-xs text-muted">
                      {when(e.at)}
                    </time>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-text">
                    {e.from ? <span className="text-muted line-through decoration-line-strong">{e.from.name}</span> : <span className="text-muted">Nobody</span>}
                    <ArrowRight className="size-3.5 text-subtle" aria-label="to" />
                    <span className="font-medium">{e.to ? e.to.name : "Nobody"}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {e.by ? (
                      <>
                        By {e.by.name}
                        {e.impersonatedBy && <> (done by {e.impersonatedBy.name}, viewing as them)</>}
                      </>
                    ) : (
                      "Made by Deskzo (an import, a rule or a merge)"
                    )}
                    {e.note && <> · {e.note}</>}
                  </p>
                </li>
              ))}
            </ol>
            <p className="text-xs text-subtle">Changes are kept from 6 Dec 2026 on.</p>
          </div>
        )}
      </Dialog>
    </>
  );
}
