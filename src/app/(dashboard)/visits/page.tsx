import { getWording } from "@/lib/terms/server";
import { slot } from "@/lib/terms/dictionary";
import Link from "next/link";
import type { VisitStatus, VisitPurpose } from "@prisma/client";
import { listVisitsPaged, listVisitAssignees } from "@/actions/visit";
import { isModuleEnabled } from "@/actions/module";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { ClearFilters, MoreFilters, ToolbarSearch } from "@/components/ui/filter-toolbar";
import { ListHeader } from "@/components/ui/list-header";
import { ListFilter, Users } from "lucide-react";
import { SelectParamFilter } from "@/components/ui/select-param-filter";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { VisitsTable } from "@/components/visits/visits-table";
import { Pagination } from "@/components/ui/pagination";
import { workspaceClock } from "@/lib/time/workspace";
import { PAGE_SIZES, resolvePage, resolvePageSize, totalPages } from "@/lib/pagination";
import { visitPurposeValues, visitPurposeLabels, visitStatusValues, visitStatusLabels } from "@/lib/visits";

const asStatus = (v?: string) => (visitStatusValues.includes(v as VisitStatus) ? (v as VisitStatus) : undefined);
const asPurpose = (v?: string) => (visitPurposeValues.includes(v as VisitPurpose) ? (v as VisitPurpose) : undefined);

export default async function VisitsPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    purpose?: string;
    rep?: string;
    q?: string;
    from?: string;
    to?: string;
    page?: string;
    pageSize?: string;
  }>;
}) {
  const enabled = await isModuleEnabled("visits");
  if (!enabled) return <ModuleDisabledNotice moduleKey="visits" />;

  const params = await searchParams;
  const page = resolvePage(params.page);
  const pageSize = resolvePageSize(params.pageSize);

  const [result, assignees] = await Promise.all([
    listVisitsPaged({
      status: asStatus(params.status),
      purpose: asPurpose(params.purpose),
      userId: params.rep,
      search: params.q,
      from: params.from,
      to: params.to,
      page,
      pageSize,
    }),
    listVisitAssignees(),
  ]);
  const w = await getWording();

  // Quick views on a phone (owner, 29 Nov 2026): today, what's coming, what's under way, what's done.
  const today = (await workspaceClock()).today();
  const quickHref = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(
      Object.entries(params).filter(([k, v]) => typeof v === "string" && k !== "page" && k !== "status" && k !== "from" && k !== "to") as [string, string][],
    );
    for (const [k, v] of Object.entries(changes)) if (v !== null) next.set(k, v);
    const q = next.toString();
    return q ? `/visits?${q}` : "/visits";
  };
  const quick = [
    { label: "Today", href: quickHref({ from: today, to: today }), on: params.from === today && params.to === today && !params.status },
    { label: "Coming up", href: quickHref({ status: "PLANNED", from: today }), on: params.status === "PLANNED" && params.from === today && !params.to },
    { label: "Checked in", href: quickHref({ status: "CHECKED_IN" }), on: params.status === "CHECKED_IN" && !params.from },
    { label: "Done", href: quickHref({ status: "COMPLETED" }), on: params.status === "COMPLETED" && !params.from },
    { label: "All", href: quickHref({}), on: !params.status && !params.from && !params.to },
  ];

  return (
    <div className="animate-fade-rise">
      <ListHeader
        title={slot(w, "Field visits", "visit")}
        subtitle={
          <>
            {result.total} {slot(w, "visit(s)", "visit", "{one:lower}(s)")}
            {result.openCount > 0 && ` · ${result.openCount} still open`}
          </>
        }
        search={<ToolbarSearch paramName="q" placeholder="Search" label={slot(w, "Search company, agenda or outcome", "company", "Search {one:lower}, agenda or outcome")} />}
        filters={
          <>
            <SelectParamFilter
              variant="pill"
              icon={<ListFilter />}
              paramName="status"
              label="Status"
              options={visitStatusValues.map((s) => ({ value: s, label: visitStatusLabels[s] }))}
            />
            <SelectParamFilter searchable
              variant="pill"
              icon={<Users />}
              paramName="rep"
              label="Rep"
              allLabel="Everyone visible"
              options={assignees.map((u) => ({ value: u.id, label: u.name }))}
            />
            <MoreFilters params={["purpose", ["from", "to"]]}>
              <SelectParamFilter
                variant="stacked"
                paramName="purpose"
                label="Purpose"
                options={visitPurposeValues.map((p) => ({ value: p, label: visitPurposeLabels[p] }))}
              />
              <DateRangePicker variant="stacked" fromParam="from" toParam="to" label="Scheduled" />
            </MoreFilters>
            <ClearFilters params={["q", "status", "purpose", "rep", "from", "to"]} />
          </>
        }
        primary={
          <Link href="/visits/new" className="md:hidden">
            <Button size="sm">+ Plan</Button>
          </Link>
        }
        actions={
          <Link href="/visits/new" className="max-md:hidden">
            <Button size="sm">{slot(w, "Plan visit", "visit", "Plan {one:lower}")}</Button>
          </Link>
        }
      />
      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [&>*]:shrink-0 md:hidden">
        {quick.map((c) => (
          <Link
            key={c.label}
            href={c.href}
            aria-current={c.on ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${c.on ? "border-brand bg-brand-subtle text-brand" : "border-line bg-surface text-muted"}`}
          >
            {c.label}
          </Link>
        ))}
      </div>

      {result.total === 0 && !params.q && !params.status && (
        <Card className="mt-5 px-4 py-3 text-sm text-muted">
          Nothing planned yet. A visit records why you went, what came of it, and what it cost — plan one and the
          travel can be claimed straight against it.
        </Card>
      )}

      <div className="mt-5">
        <VisitsTable visits={result.rows} />
      </div>

      <Pagination
        page={page}
        pageSize={pageSize}
        total={result.total}
        totalPages={totalPages(result.total, pageSize)}
        pageSizes={PAGE_SIZES}
      />
    </div>
  );
}
