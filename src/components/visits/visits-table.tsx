"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { checkInVisit } from "@/actions/visit";
import { Button } from "@/components/ui/button";
import { CompanyLink } from "@/components/companies/company-link";
import type { VisitPurpose, VisitStatus } from "@prisma/client";
import { Badge, Card } from "@/components/ui/card";
import { useClock } from "@/components/time/clock-provider";
import { formatVisitId, visitPurposeLabels, visitStatusLabels, visitStatusTone, visitDuration, formatDuration } from "@/lib/visits";
import { companyPath, visitPath } from "@/lib/record-links";
import { useWording } from "@/components/terms/wording-provider";
import { slot } from "@/lib/terms/dictionary";

type VisitRow = {
  id: string;
  visitSeq: number;
  purpose: VisitPurpose;
  status: VisitStatus;
  scheduledFor: Date | string;
  checkInAt: Date | string | null;
  checkOutAt: Date | string | null;
  agenda: string | null;
  company: { id: string; name: string; companySeq: number };
  contact: { id: string; name: string } | null;
  user: { id: string; name: string };
  _count: { expenses: number };
};

/**
 * Read-only like the Orders table: a visit is worked from its own page, not ticked off in bulk.
 *
 * A client component for the workspace's clock (`useClock`), which the dashboard layout provides.
 */
export function VisitsTable({ visits }: { visits: VisitRow[] }) {
  const clock = useClock();
  const w = useWording();
  const today = clock.today();
  return (
    <>
    {/* Below xl (owner, 29 Nov 2026), a card a visit — when, who, why — with its next step on it. */}
    <Card className="divide-y divide-line p-0 xl:hidden">
      {visits.map((v) => {
        const isToday = clock.dateKey(new Date(v.scheduledFor)) === today;
        return (
          <div key={v.id} className="px-4 py-3">
            <Link href={visitPath(v.visitSeq)} className="block">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-medium text-text">
                  {isToday ? clock.time(v.scheduledFor) : `${clock.dayMonth(v.scheduledFor)}, ${clock.time(v.scheduledFor)}`} · {v.company.name}
                </span>
                <Badge tone={visitStatusTone[v.status]}>{visitStatusLabels[v.status]}</Badge>
              </span>
              <span className="mt-0.5 block truncate text-xs text-muted">
                {[v.contact?.name, visitPurposeLabels[v.purpose], v.user.name].filter(Boolean).join(" · ")}
                {v.status === "CHECKED_IN" && v.checkInAt ? ` · on site ${formatDuration(visitDuration(v.checkInAt, new Date()))}` : ""}
              </span>
            </Link>
            {(v.status === "PLANNED" || v.status === "CHECKED_IN") && (
              <div className="mt-2 flex gap-2">
                {v.status === "PLANNED" ? (
                  <CheckIn id={v.id} />
                ) : (
                  <Link href={visitPath(v.visitSeq)} className="inline-flex h-8 items-center rounded-base bg-brand px-3 text-sm font-medium text-brand-contrast">
                    Write up
                  </Link>
                )}
              </div>
            )}
          </div>
        );
      })}
      {visits.length === 0 && <p className="px-4 py-10 text-center text-sm text-subtle">{slot(w, "No visits match this filter.", "visit", "No {many:lower} match this filter.")}</p>}
    </Card>
    <Card className="overflow-x-auto p-0 max-xl:hidden">
      <table className="w-full text-sm">
        <thead className="border-b border-line bg-surface-sunken text-left text-xs uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2.5">{slot(w, "Visit", "visit", "{one}")}</th>
            <th className="px-4 py-2.5">Status</th>
            <th className="px-4 py-2.5">{slot(w, "Company", "company", "{one}")}</th>
            <th className="px-4 py-2.5">Purpose</th>
            <th className="px-4 py-2.5">Scheduled</th>
            <th className="px-4 py-2.5">On site</th>
            <th className="px-4 py-2.5">Expenses</th>
            <th className="px-4 py-2.5">Rep</th>
          </tr>
        </thead>
        <tbody>
          {visits.map((v) => (
            <tr key={v.id} className="border-b border-line last:border-0 hover:bg-surface-sunken">
              <td className="px-4 py-2.5 font-mono text-xs">
                <Link href={visitPath(v.visitSeq)} className="text-text hover:underline">
                  {formatVisitId(v.visitSeq)}
                </Link>
              </td>
              <td className="px-4 py-2.5">
                <Badge tone={visitStatusTone[v.status]}>{visitStatusLabels[v.status]}</Badge>
              </td>
              <td className="px-4 py-2.5">
                <CompanyLink href={companyPath(v.company.companySeq)} className="text-text hover:underline">
                  {v.company.name}
                </CompanyLink>
                {v.contact && <div className="text-xs text-subtle">{v.contact.name}</div>}
              </td>
              <td className="px-4 py-2.5 text-muted">
                {visitPurposeLabels[v.purpose]}
                {v.agenda && <div className="max-w-xs truncate text-xs text-subtle">{v.agenda}</div>}
              </td>
              <td className="px-4 py-2.5 text-muted">
                {clock.date(v.scheduledFor)}
                <div className="text-xs text-subtle">{clock.time(v.scheduledFor)}</div>
              </td>
              <td className="px-4 py-2.5 text-muted">{formatDuration(visitDuration(v.checkInAt, v.checkOutAt))}</td>
              <td className="px-4 py-2.5 text-muted">
                {v._count.expenses > 0 ? <Badge tone="brand">{v._count.expenses}</Badge> : <span className="text-subtle">—</span>}
              </td>
              <td className="px-4 py-2.5 text-muted">{v.user.name}</td>
            </tr>
          ))}
          {visits.length === 0 && (
            <tr>
              <td colSpan={8} className="px-4 py-10 text-center text-subtle">
                {slot(w, "No visits match this filter.", "visit", "No {many:lower} match this filter.")}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Card>
    </>
  );
}

/** Check in from the list — the same action as the visit's own page. */
function CheckIn({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await checkInVisit(id);
            if (!r.ok) return setError(r.error);
            router.refresh();
          })
        }
      >
        {pending ? "Checking in…" : "Check in"}
      </Button>
      {error && <span className="text-xs text-danger">{error}</span>}
    </span>
  );
}
