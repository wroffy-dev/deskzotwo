import type { ReactNode } from "react";

/**
 * A list page's header (owner, 29 Oct 2026, from the lead pipeline's): the title and its count, then the
 * search box, the filters kept in view, More and Clear, then the page's own actions — Columns, the layout
 * switch, Export, New — on one row where the page has room for it. Where it hasn't, the filters take a row
 * of their own under the title; on a phone they scroll sideways rather than stacking.
 *
 * Only an arrangement: every control in it is the page's own (ToolbarSearch, SelectParamFilter's "pill",
 * MoreFilters, ClearFilters, ColumnPicker's "toolbar", the layout switch) and writes the URL as it always has.
 * Drawn on the server; the controls it holds are the client parts.
 */
export function ListHeader({
  title,
  subtitle,
  search,
  filters,
  actions,
  tabs,
  primary,
  oneRow = false,
}: {
  /**
   * The page's main action — New lead, New company (owner, 29 Nov 2026: phone layouts). On a phone it sits beside the
   * title and the other actions join the filters' sliding row, so the header is the title, the search and one row;
   * wider, it is the last of the actions, as before.
   */
  primary?: ReactNode;
  /**
   * Keep everything on one row wherever it can fit (the Leads list, owner 28 Nov 2026: "further optimize it"): the
   * search box gives up its width before the actions move down. Narrower than that, it wraps as any header does.
   */
  oneRow?: boolean;
  title: ReactNode;
  /** Under the title: the count, "267 total leads". */
  subtitle?: ReactNode;
  /** The list's ToolbarSearch. */
  search?: ReactNode;
  /** The filters kept in view as pills, then MoreFilters and ClearFilters. */
  filters?: ReactNode;
  /** Columns, the layout switch, Export, New — at the row's end. */
  actions?: ReactNode;
  /**
   * Quick views as chips (All, Prospects, Leads…). Given, they take the second row with the actions at its end, so
   * the header is two rows, not three (owner, 17 Nov 2026, Companies: "three lines getting waste").
   */
  tabs?: ReactNode;
}) {
  const actionsBox = (actions || primary) && (
    <div className={`ml-auto hidden flex-wrap items-center justify-end gap-1.5 md:flex ${oneRow ? "@min-[72rem]:shrink-0 @min-[72rem]:flex-nowrap" : ""}`}>
      {actions}
      {primary}
    </div>
  );
  return (
    <div className="@container">
      <div className={`flex flex-wrap items-center gap-x-1.5 gap-y-3 ${oneRow ? "@min-[72rem]:flex-nowrap" : ""}`}>
        <div className="mr-2 flex min-w-0 max-w-full shrink-0 items-start justify-between gap-3 max-md:w-full">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold leading-tight text-text">{title}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
          </div>
          {primary && <div className="shrink-0 md:hidden">{primary}</div>}
        </div>
        {/*
          Sized by its content (flex-auto, not flex-1): when it and the actions don't share a row, the actions move
          down whole, instead of the filters breaking with Clear left alone on a line (owner, 30 Oct 2026, Renewals).
        */}
        {(search || filters || actions) && (
          <div
            className={`order-last flex w-full flex-wrap items-center gap-1.5 @min-[64rem]:order-none @min-[64rem]:w-auto @min-[64rem]:min-w-0 @min-[64rem]:flex-auto ${oneRow ? "@min-[72rem]:flex-1 @min-[72rem]:flex-nowrap" : ""}`}
          >
            {search}
            {/*
              On a phone, one row that scrolls sideways; wider, part of the header's own row. Positioned, so
              the buttons' screen-reader text (sr-only, absolute) scrolls with them rather than widening the page.
            */}
            {(filters || actions) && (
              <div className="relative -mx-4 flex w-[calc(100%+2rem)] items-center gap-1.5 overflow-x-auto px-4 pb-1 [&>*]:shrink-0 md:contents">
                {filters}
                {/* On a phone the actions slide with the filters; wider, they have their own place at the row's end. */}
                {actions && <span className="contents md:hidden">{actions}</span>}
              </div>
            )}
          </div>
        )}
        {!tabs && actionsBox}
      </div>
      {tabs && (
        <div className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-2">
          {/* On a phone the quick views slide sideways too, rather than wrapping to two rows (owner, 29 Nov 2026). */}
          <div className="-mx-4 flex min-w-0 items-center gap-2 overflow-x-auto px-4 pb-1 max-md:w-[calc(100%+2rem)] [&>*]:shrink-0 md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0">{tabs}</div>
          {actionsBox}
        </div>
      )}
    </div>
  );
}
