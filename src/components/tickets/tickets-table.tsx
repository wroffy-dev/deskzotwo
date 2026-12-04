"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CompanyLink } from "@/components/companies/company-link";
import { useRouter } from "next/navigation";
import type { TicketPriority, TicketStatus, TicketType } from "@prisma/client";
import { bulkUpdateTickets } from "@/actions/ticket";
import { ticketStatusValues, ticketPriorityValues } from "@/lib/validation/ticket";
import { Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { SearchSelect } from "@/components/ui/search-select";
import { BulkBar, Checkbox, useRowSelection } from "@/components/ui/bulk-select";
import { useClock } from "@/components/time/clock-provider";
import { formatOrderId } from "@/lib/order-id";
import { companyPath, ticketPath } from "@/lib/record-links";
import { useWording } from "@/components/terms/wording-provider";
import { slot } from "@/lib/terms/dictionary";
import {
  formatTicketId,
  getTicketSlaStatus,
  ticketPriorityTones,
  ticketStatusTones,
  ticketTypeLabels,
} from "@/lib/tickets";

type TicketRow = {
  id: string;
  ticketSeq: number;
  title: string;
  status: TicketStatus;
  priority: TicketPriority;
  ticketType: TicketType;
  createdAt: string | Date;
  updatedAt: string | Date;
  /** `owner`: its account manager — whose customer it is, for support (owner, 2 Dec 2026). */
  company: { id: string; name: string; companySeq: number; owner?: { id: string; name: string } | null };
  companyProduct: { id: string; orderSeq: number } | null;
  assignedTo: { id: string; name: string } | null;
};

export function TicketsTable({
  tickets,
  showCompany = true,
  /** Passing agents turns on row selection and the bulk bar; the company tab omits it. */
  bulkAgents,
  shutCompanies = [],
}: {
  tickets: TicketRow[];
  showCompany?: boolean;
  bulkAgents?: { id: string; name: string }[];
  /** Companies among these the person can't open (src/lib/companies/out-of-reach.ts). */
  shutCompanies?: string[];
}) {
  const router = useRouter();
  const clock = useClock();
  const w = useWording();
  const selection = useRowSelection(tickets);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [assignedToUserId, setAssignedToUserId] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");

  const bulkEnabled = !!bulkAgents;
  const hasChanges = !!assignedToUserId || !!status || !!priority;
  const columnCount = (showCompany ? 10 : 8) + (bulkEnabled ? 1 : 0);

  function apply() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await bulkUpdateTickets({
        ticketIds: selection.ids,
        assignedToUserId,
        status,
        priority,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setNotice(`Updated ${result.data.count} ${slot(w, "ticket(s)", "ticket", "{one:lower}(s)")}.`);
      setAssignedToUserId("");
      setStatus("");
      setPriority("");
      selection.clear();
      router.refresh();
    });
  }

  return (
    <>
      {bulkEnabled && (
        <div className="hidden px-4 pt-4 lg:block">
          <BulkBar count={selection.count} onClear={selection.clear} error={error} notice={notice}>
            {/*
              The bulk bar is a row of bare controls — the first option carries the caption on
              screen, and an unselected option is not a name.
            */}
            <SearchSelect
              aria-label="Agent"
              value={assignedToUserId}
              onChange={(e) => setAssignedToUserId(e.target.value)}
              className="h-9 w-52"
              searchPlaceholder="Search agents…"
            >
              <option value="">Agent — no change</option>
              <option value="unassign">Unassign</option>
              {bulkAgents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </SearchSelect>
            <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-44">
              <option value="">Status — no change</option>
              {ticketStatusValues.map((s) => (
                <option key={s} value={s}>
                  {s.replaceAll("_", " ")}
                </option>
              ))}
            </Select>
            <Select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} className="h-9 w-44">
              <option value="">Priority — no change</option>
              {ticketPriorityValues.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
            <Button size="sm" disabled={!hasChanges || isPending} onClick={apply}>
              {isPending ? "Applying…" : "Apply"}
            </Button>
          </BulkBar>
        </div>
      )}

      {/* Below lg, a card a ticket (owner, 29 Nov 2026: the columns squeezed to a word a line on a phone); a tap opens it. */}
      <ul className="divide-y divide-line lg:hidden">
        {tickets.map((t) => {
          const sla = getTicketSlaStatus(t.priority, t.status, t.createdAt, clock);
          return (
            <li key={t.id} className="relative px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={ticketPath(t.ticketSeq)} className="font-mono text-xs font-medium text-brand after:absolute after:inset-0">
                  {formatTicketId(t.ticketSeq)}
                </Link>
                <span className="shrink-0 text-xs text-subtle">{clock.date(t.updatedAt)}</span>
              </div>
              <div className="mt-0.5 text-sm font-medium text-text">{t.title}</div>
              <div className="mt-0.5 truncate text-xs text-muted">
                {[showCompany ? t.company.name : null, showCompany && t.company.owner ? `AM ${t.company.owner.name}` : null, t.assignedTo?.name ?? "Unassigned"].filter(Boolean).join(" · ")}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge tone={ticketStatusTones[t.status]}>{t.status.replaceAll("_", " ")}</Badge>
                <Badge tone={ticketPriorityTones[t.priority]}>{t.priority}</Badge>
                <Badge tone={sla.tone}>{sla.label}</Badge>
              </div>
            </li>
          );
        })}
        {tickets.length === 0 && <li className="px-4 py-6 text-center text-sm text-subtle">{slot(w, "No tickets found.", "ticket", "No {many:lower} found.")}</li>}
      </ul>

      <table className="hidden w-full text-sm lg:table">
        <thead className="border-b border-line bg-surface-sunken text-left text-xs uppercase tracking-wide text-muted">
          <tr>
            {bulkEnabled && (
              <th className="w-10 px-4 py-2.5">
                <Checkbox
                  checked={selection.allSelected}
                  onChange={selection.toggleAll}
                  aria-label={slot(w, "Select all tickets on this page", "ticket", "Select all {many:lower} on this page")}
                />
              </th>
            )}
            <th className="px-4 py-2.5">{slot(w, "Ticket", "ticket", "{one}")}</th>
            {showCompany && <th className="px-4 py-2.5">{slot(w, "Company", "company", "{one}")}</th>}
            {/* One company's tab leaves it out: it would say the same on every row. */}
            {showCompany && <th className="px-4 py-2.5">Account manager</th>}
            <th className="px-4 py-2.5">{slot(w, "Order", "order", "{one}")}</th>
            <th className="px-4 py-2.5">Type</th>
            <th className="px-4 py-2.5">Priority</th>
            <th className="px-4 py-2.5">Status</th>
            <th className="px-4 py-2.5">SLA</th>
            <th className="px-4 py-2.5">Assigned to</th>
            <th className="px-4 py-2.5">Updated</th>
          </tr>
        </thead>
        <tbody>
          {tickets.map((t) => {
            const sla = getTicketSlaStatus(t.priority, t.status, t.createdAt, clock);
            return (
              <tr key={t.id} className="border-b border-line last:border-0 hover:bg-surface-sunken">
                {bulkEnabled && (
                  <td className="px-4 py-2.5">
                    <Checkbox
                      checked={selection.isSelected(t.id)}
                      onChange={() => selection.toggle(t.id)}
                      aria-label={`Select ${formatTicketId(t.ticketSeq)}`}
                    />
                  </td>
                )}
                <td className="px-4 py-2.5">
                  <Link href={ticketPath(t.ticketSeq)} className="font-medium text-text hover:underline">
                    {formatTicketId(t.ticketSeq)}
                  </Link>
                  <div className="text-muted">{t.title}</div>
                </td>
                {showCompany && (
                  <td className="px-4 py-2.5 text-muted">
                    <CompanyLink shut={shutCompanies.includes(t.company.id)} href={companyPath(t.company.companySeq)} className="hover:underline">
                      {t.company.name}
                    </CompanyLink>
                  </td>
                )}
                {showCompany && <td className="px-4 py-2.5 text-muted">{t.company.owner?.name ?? "—"}</td>}
                <td className="px-4 py-2.5 text-muted">
                  {t.companyProduct ? formatOrderId(t.companyProduct.orderSeq) : "Free Support"}
                </td>
                <td className="px-4 py-2.5 text-muted">{ticketTypeLabels[t.ticketType]}</td>
                <td className="px-4 py-2.5">
                  <Badge tone={ticketPriorityTones[t.priority]}>{t.priority}</Badge>
                </td>
                <td className="px-4 py-2.5">
                  <Badge tone={ticketStatusTones[t.status]}>{t.status.replaceAll("_", " ")}</Badge>
                </td>
                <td className="px-4 py-2.5">
                  <Badge tone={sla.tone}>{sla.label}</Badge>
                </td>
                <td className="px-4 py-2.5 text-muted">{t.assignedTo?.name ?? "Unassigned"}</td>
                <td className="px-4 py-2.5 text-muted">{clock.date(t.updatedAt)}</td>
              </tr>
            );
          })}
          {tickets.length === 0 && (
            <tr>
              <td colSpan={columnCount} className="px-4 py-6 text-center text-subtle">
                {slot(w, "No tickets found.", "ticket", "No {many:lower} found.")}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
