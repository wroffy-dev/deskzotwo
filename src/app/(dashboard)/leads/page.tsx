import { getWording } from "@/lib/terms/server";
import { slot } from "@/lib/terms/dictionary";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LeadKpiStrip } from "@/components/leads/lead-kpi-strip";
import { countLeadsFor, leadKpisFor, leadPlaceFilterOptions, leadProductFilterOptions, listLeadBoard, listLeadsPaged } from "@/actions/lead";
import { ChipParamFilter, FilterGroup } from "@/components/ui/filter-draft";
import { BrandProductFilters, PlaceFilters } from "@/components/leads/lead-place-product-filters";
import { companiesOutOfReach } from "@/lib/companies/out-of-reach";
import { listAssignableUsers } from "@/actions/company";
import { waitingEnquiries } from "@/actions/website-enquiries";
import { apolloSetup } from "@/lib/apollo/server";
import { Button } from "@/components/ui/button";
import { ViewToggle } from "@/components/leads/view-toggle";
import { LeadsBoard } from "@/components/leads/leads-board";
import { LeadsListTable } from "@/components/leads/leads-list-table";
import { withLeadExtras } from "@/lib/tables/list-extras";
import { myLeadRemindersFor } from "@/lib/lead-reminders";
import { LeadSplitList } from "@/components/leads/lead-split-list";
import { LeadDetail } from "@/components/leads/lead-detail";
import { SplitListShell, SplitListEmpty, SplitListPage, resolveSelected } from "@/components/ui/split-list";
import { getViewMode } from "@/actions/view-mode";
import { LeadsMoreMenu } from "@/components/leads/leads-more-menu";
import { ColumnPicker } from "@/components/ui/table-columns";
import { SortControl } from "@/components/ui/sort-control";
import { LEAD_SORTS } from "@/lib/tables/sort-options";
import { ClearFilters, MoreFilters, ToolbarSearch } from "@/components/ui/filter-toolbar";
import { ListHeader } from "@/components/ui/list-header";
import { SelectParamFilter } from "@/components/ui/select-param-filter";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { Pagination } from "@/components/ui/pagination";
import { PAGE_SIZES, resolvePage, resolvePageSize, totalPages } from "@/lib/pagination";
import { leadStages, stagesOfLeads } from "@/lib/pipeline/server";
import { leadSources } from "@/lib/leads/source-options";
import { viewerReassignControls } from "@/lib/authz/reassign";
import { requireUser } from "@/lib/session";
import { hasEffectivePermission } from "@/actions/permission";
import { listColumns } from "@/lib/custom-fields/server";
import { customFilterParams, customFilterSetup, type CustomFilterParams } from "@/lib/custom-fields/filters";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { QUOTE_FILTERS } from "@/lib/leads/quotes";
import { leadListParamsFrom } from "@/lib/leads/list-params";
import { leadQuotes, seesLeadQuotes } from "@/lib/leads/quote-status";
import { ListFilter, Users } from "lucide-react";
import { nurtureConfig } from "@/lib/nurture/server";
import { copilotConfig } from "@/lib/copilot/settings";
import { teammate } from "@/lib/ai/teammates-server";

/**
 * Every filter the lead pipeline writes to the URL — what "Clear all" clears. Not the view, the pipeline,
 * the page size or the lead open in the split view. `status` has no control of its own here (links from
 * elsewhere set it), but it narrows the list, so clearing everything clears it too.
 */
const LEAD_FILTER_PARAMS = ["q", "stage", "owner", "am", "source", "grade", "quote", "closeFrom", "closeTo", "status", "brand", "item", "country", "state", "city", "added"] as const;

/** The board sorts each column by the lead's own fields; what is worked out from other records only the list ranks. */
const BOARD_SORTS = LEAD_SORTS.filter((o) => o.key !== "lastActivity" && o.key !== "nextFollowUp" && o.key !== "stageChanged");

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    sel?: string;
    status?: string;
    stage?: string;
    /** The team pipeline shown, by its key; the first in use when not given (src/lib/pipeline). */
    pipeline?: string;
    q?: string;
    owner?: string;
    /** The account manager of the lead's company. */
    am?: string;
    closeFrom?: string;
    closeTo?: string;
    source?: string;
    grade?: string;
    /** Has had a quotation sent, hasn't, or is missing one (src/lib/leads/quotes.ts). */
    quote?: string;
    /** A brand, or one product, the lead asks for on its requirement lines (owner, 28 Nov 2026). */
    brand?: string;
    item?: string;
    /** Where the lead's company is (owner, 28 Nov 2026). */
    country?: string;
    state?: string;
    city?: string;
    sort?: string;
    dir?: string;
    page?: string;
    pageSize?: string;
  } & CustomFilterParams>;
}) {
  if (!(await isModuleEnabled("leads"))) return <ModuleDisabledNotice moduleKey="leads" />;
  const user = await requireUser();
  if (!(await hasEffectivePermission(user.id, "leads.view"))) notFound();
  const mayCreate = await hasEffectivePermission(user.id, "leads.create");
  // Ved's lookalikes (owner, 22 Nov 2026 — src/lib/prospects): for whoever may add leads and spend Apollo credits.
  const lookalikes = mayCreate && (await hasEffectivePermission(user.id, "companies.enrich")) && (await apolloSetup()).connected;

  const params = await searchParams;
  // The list unless the board is asked for (owner, 2 Nov 2026: "default lead menu should open list view only").
  const view = params.view === "board" ? "board" : "list";

  const page = resolvePage(params.page);
  const pageSize = resolvePageSize(params.pageSize);
  // One team pipeline at a time (owner, 14 Oct 2026): the board's columns are its stages. The first in
  // use — the main one, unless reordered — when none is asked for, or one no longer in use is.
  const pipelineData = await leadStages();
  const inUse = pipelineData.pipelines.filter((p) => !p.archived);
  const shown = inUse.find((p) => p.key === params.pipeline) ?? inUse[0] ?? pipelineData.pipelines[0]!;
  // Each lead's quotation (owner, 19 Oct 2026): a column, a filter and a card's badge — in a sales
  // pipeline, for somebody who may see sales documents.
  const quotesShown = shown.sales && (await seesLeadQuotes(user.id));
  // Read as every reader of the list reads them (src/lib/leads/list-params.ts).
  const filters = leadListParamsFrom(params as Record<string, string | undefined>, { pipeline: shown.key, quotes: quotesShown });

  // The list is paged; the board shows each column's first cards with its whole count, and "Show more"
  // (src/actions/lead.ts `listLeadBoard`) — every lead at once can't be drawn in a large workspace.
  const [viewMode, listed, board, assignableUsers, productChoices, places, sourceChoices] = await Promise.all([
    getViewMode("leads"),
    view === "list" ? listLeadsPaged({ ...filters, page, pageSize }) : null,
    view === "board" ? listLeadBoard(filters) : null,
    listAssignableUsers(),
    leadProductFilterOptions(),
    leadPlaceFilterOptions(),
    // The workspace's own sources (Settings › Lead sources), the switched-off ones too: leads keep them.
    leadSources({ includeHidden: true }),
  ]);
  const total = listed?.total ?? board?.total ?? 0;

  // Prisma's Decimal is a class instance, not plain data — it can't cross the
  // Server → Client Component boundary as a prop, so serialize it to a string here.
  // The workspace's own stages (Settings → Pipeline, src/lib/pipeline): the board's columns, the filter's
  // choices, and the one each lead shows.
  const listRows = listed?.rows ?? [];
  const stageOf = await stagesOfLeads(listRows);
  const activeStages = pipelineData.stages.filter((s) => !s.archived && s.pipelineId === shown.id);
  const pipelineNames = new Map(pipelineData.pipelines.map((p) => [p.id, p.name]));
  // What the optional columns need beyond the list's query, only where shown (src/lib/tables/list-extras.ts).
  // This person's own "Remind me" on each lead of the page (owner, 31 Oct 2026).
  const myReminders = await myLeadRemindersFor(user.id, listRows.map((l) => l.id));
  const leads = await withLeadExtras(
    listRows.map((lead) => ({
      ...lead,
      estimatedValue: lead.estimatedValue?.toString() ?? null,
      stage: stageOf.get(lead.id)!,
      pipelineName: pipelineNames.get(stageOf.get(lead.id)!.pipelineId) ?? null,
      myReminder: myReminders.get(lead.id) ?? null,
    })),
  );

  const selected = view === "list" && viewMode === "split" ? resolveSelected(leads, params.sel) : null;
  // The split list has no column for it.
  const quotes = quotesShown && view === "list" && viewMode !== "split" ? await leadQuotes(user.id, listRows.map((l) => l.id)) : null;

  // The workspace's own fields (src/lib/custom-fields): the columns the table can show — only the table
  // shows them, so neither the board nor the split list asks for values, though the picker still offers
  // them — and the filter panel, which narrows the board as well.
  const [customColumns, fieldFilters] = await Promise.all([
    listColumns("LEAD", user.id, view === "list" && viewMode !== "split" ? leads.map((l) => l.id) : []),
    customFilterSetup("LEAD", user.id, filters.customFilters),
  ]);
  // The workspace's own words (Settings → Wording, src/lib/terms).
  const w = await getWording();
  const waiting = await waitingEnquiries().catch(() => 0);
  // The last 30 days for the leads these filters match (owner, 29 Nov 2026) — on the list and the board, not the split
  // view, whose pane needs the room. A card that narrows the list keeps every filter already on.
  const split = view === "list" && viewMode === "split";
  const kpis = split ? null : await leadKpisFor(filters).catch(() => null);
  const narrowTo = (key: string, value: string) => {
    const next = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => typeof e[1] === "string" && !!e[1]));
    next.delete("page");
    next.delete("sel");
    next.set(key, value);
    return `/leads?${next.toString()}`;
  };

  return (
    <SplitListPage active={view === "list" && viewMode === "split"}>
      {/*
        One header row (owner, 29 Oct 2026; src/components/ui/list-header.tsx): search, Stage and Owner, the
        rest behind More, then Columns, the views, Export and New lead. Each filter writes the same URL
        parameter it always has, so the board, the table and the split list read the same choice.
      */}
      <ListHeader
        oneRow
        title={slot(w, "Lead pipeline", "lead", "{one} pipeline")}
        subtitle={
          <>
            {inUse.length > 1 ? `${total} in ${shown.name}` : `${total} ${slot(w, "total leads", "lead", "total {many:lower}")}`}
            {waiting > 0 && (
              // Website enquiries held for review (src/lib/lead-capture/review.ts), for whoever decides them — under the count
              // rather than a wide button among the actions, so the header stays one row (owner, 28 Nov 2026).
              <>
                {" · "}
                <Link href="/leads/enquiries" title={`${waiting} website ${waiting === 1 ? "enquiry" : "enquiries"} waiting for review`} className="font-medium text-brand hover:underline">
                  {waiting} to review
                </Link>
              </>
            )}
          </>
        }
        search={<ToolbarSearch paramName="q" placeholder="Search" label={slot(w, "Search title or company", "company", "Search title or {one:lower}")} />}
        filters={
          <>
            <SelectParamFilter searchable variant="pill" hideLabel icon={<ListFilter />} paramName="stage" label="Stage" allLabel="All stages" options={activeStages.map((s) => ({ value: s.key, label: s.label }))} />
            <SelectParamFilter searchable
              variant="pill"
              hideLabel
              icon={<Users />}
              paramName="owner"
              label="Owner"
              allLabel="Everyone"
              options={[{ value: "unassigned", label: "Unassigned" }, ...assignableUsers.map((u) => ({ value: u.id, label: u.name }))]}
            />
            {/*
              Grouped, with short choices as chips, and nothing applied until "Show N leads" (owner, 29 Nov 2026) — the
              count from the address the choices would write (src/actions/lead.ts countLeadsFor).
            */}
            <MoreFilters
              params={["brand", "item", "country", "state", "city", "am", "source", "grade", ...(quotesShown ? ["quote"] : []), ["closeFrom", "closeTo"]]}
              fields={fieldFilters}
              staged={{ count: countLeadsFor.bind(null, shown.key), one: slot(w, "lead", "lead", "{one:lower}"), many: slot(w, "leads", "lead", "{many:lower}") }}
            >
              <FilterGroup title="What they want" params={["brand", "item"]} open>
                {/* By what the lead asks for — its requirement lines (owner, 28 Nov 2026). A new brand clears the product. */}
                <BrandProductFilters brands={productChoices.brands} items={productChoices.items} />
              </FilterGroup>
              {places.length > 0 && (
                <FilterGroup title="Where" params={["country", "state", "city"]}>
                  {/* Where the company is — any of its locations (owner, 28 Nov 2026). A wider choice clears the narrower ones. */}
                  <PlaceFilters places={places} />
                </FilterGroup>
              )}
              <FilterGroup title="Who" params={["am"]}>
                {/* Whose account the lead is on (owner, 30 Oct 2026) — the company's account manager, not the lead's owner. */}
                <SelectParamFilter
                  searchable
                  variant="stacked"
                  paramName="am"
                  label="Account manager"
                  allLabel="Anyone"
                  options={[{ value: "unassigned", label: "Unassigned" }, ...assignableUsers.map((u) => ({ value: u.id, label: u.name }))]}
                />
              </FilterGroup>
              <FilterGroup title="Deal" params={["grade", "quote", "source", "closeFrom", "closeTo"]} open>
                <ChipParamFilter
                  paramName="grade"
                  label="Score"
                  options={[
                    { value: "HOT", label: "Hot" },
                    { value: "WARM", label: "Warm" },
                    { value: "COLD", label: "Cold" },
                  ]}
                />
                {quotesShown && <ChipParamFilter paramName="quote" label="Quotation" options={QUOTE_FILTERS.map((f) => ({ value: f.value, label: f.label }))} />}
                <SelectParamFilter searchable variant="stacked" paramName="source" label="Source" allLabel="Any source" options={sourceChoices.map((s) => ({ value: s.id, label: s.hidden ? `${s.name} (switched off)` : s.name }))} />
                <DateRangePicker variant="stacked" fromParam="closeFrom" toParam="closeTo" label="Expected close" />
              </FilterGroup>
            </MoreFilters>
            <ClearFilters params={LEAD_FILTER_PARAMS} prefixes={[fieldFilters.prefix]} />
          </>
        }
        actions={
          <>
            <SortControl compact options={view === "board" ? BOARD_SORTS : LEAD_SORTS} />
            {/* With the table, which is a laptop's; a phone or tablet lists cards (owner, 29 Nov 2026). */}
            <span className="hidden lg:contents">
              <ColumnPicker variant="toolbar" iconOnly tableKey="leads" customColumns={customColumns.columns} />
            </span>
            <span className="hidden md:contents">
            <ViewToggle
              view={view}
              mode={viewMode}
              otherParams={{
                ...customFilterParams(params),
                status: params.status,
                stage: params.stage,
                pipeline: params.pipeline,
                q: params.q,
                owner: params.owner,
                am: params.am,
                closeFrom: params.closeFrom,
                closeTo: params.closeTo,
                source: params.source,
                grade: params.grade,
                quote: params.quote,
                brand: params.brand,
                item: params.item,
                country: params.country,
                state: params.state,
                city: params.city,
                sort: params.sort,
                dir: params.dir,
              }}
            />
            </span>
            {/* Export and Find lookalikes behind "⋯", so the header is one row (owner, 28 Nov 2026). */}
            <LeadsMoreMenu lookalikes={lookalikes} />
          </>
        }
        primary={
          mayCreate ? (
            <Link href={inUse.length > 1 ? `/leads/new?pipeline=${encodeURIComponent(shown.key)}` : "/leads/new"}>
              <Button size="sm">{slot(w, "New lead", "lead", "New {one:lower}")}</Button>
            </Link>
          ) : undefined
        }
      />

      {inUse.length > 1 && (
        <nav aria-label="Pipelines" className="-mx-4 mt-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 [&>*]:shrink-0 md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0">
          {inUse.map((p) => (
            <Link
              key={p.id}
              href={`/leads?pipeline=${encodeURIComponent(p.key)}${view === "board" ? "&view=board" : ""}`}
              aria-current={p.id === shown.id ? "page" : undefined}
              className={`rounded-full border px-3 py-1 text-sm ${p.id === shown.id ? "border-brand bg-brand-subtle font-medium text-brand" : "border-line text-muted hover:text-text"}`}
            >
              {p.name}
            </Link>
          ))}
        </nav>
      )}

      {kpis && <LeadKpiStrip kpis={kpis} hrefs={{ newLeads: narrowTo("added", "30"), qualified: narrowTo("status", "QUALIFIED"), hot: narrowTo("grade", "HOT") }} />}

      {view === "list" && viewMode === "split" ? (
        <SplitListShell
          countLabel={`${total} ${total === 1 ? slot(w, "lead", "lead", "{one:lower}") : slot(w, "leads", "lead", "{many:lower}")}`}
          listPane={<LeadSplitList leads={leads} selectedId={selected} stages={activeStages} />}
        >
          {selected ? <LeadDetail id={selected} /> : <SplitListEmpty message={slot(w, "No leads match these filters.", "lead", "No {many:lower} match these filters.")} />}
        </SplitListShell>
      ) : (
        <div className="mt-6">
          {view === "list" ? (
            <>
              <LeadsListTable
                leads={leads}
                stages={activeStages}
                assignableUsers={assignableUsers}
                reassign={await viewerReassignControls()}
                nurture={await bulkNurture(user.id)}
                customColumns={customColumns}
                contactDetails={listed?.contactDetails ?? false}
                quotes={quotes}
                shutCompanies={await companiesOutOfReach(user.id, leads.map((l) => l.company.id))}
              />
              <Pagination
                page={page}
                pageSize={pageSize}
                total={total}
                totalPages={totalPages(total, pageSize)}
                pageSizes={PAGE_SIZES}
              />
            </>
          ) : (
            board && <LeadsBoard leads={board.cards} counts={board.counts} stages={activeStages} extras={board.extras} quotes={board.quotes} filters={filters} />
          )}
        </div>
      )}
    </SplitListPage>
  );
}

/**
 * Whether the bulk bar offers nurturing the chosen leads (src/lib/nurture, phase 4): switched on for the workspace,
 * Deskzo AI on, and this person may use it. Their teammate's name for the button.
 */
async function bulkNurture(userId: string): Promise<{ name: string } | null> {
  const [config, ai, mayUse] = await Promise.all([nurtureConfig().catch(() => null), copilotConfig(), hasEffectivePermission(userId, "copilot.use")]);
  if (!config?.enabled || !ai.enabled || !mayUse) return null;
  return { name: (await teammate("tara")).name };
}
