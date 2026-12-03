"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Filters chosen in a panel before they apply (owner, 29 Nov 2026 — More filters' "Show N leads"): inside a staged
 * MoreFilters, SelectParamFilter, DateRangePicker and the chips below write here, and nothing reloads until Apply
 * writes it all to the URL at once. Outside one they write the URL as they always have.
 */
export type FilterDraft = {
  get: (key: string) => string;
  /** Set a filter, clearing those it makes stale (a country's state and city). Empty removes it. */
  set: (key: string, value: string, clears?: readonly string[]) => void;
};

export const FilterDraftContext = createContext<FilterDraft | null>(null);

export function useFilterDraft(): FilterDraft | null {
  return useContext(FilterDraftContext);
}

/** What a filter holds now: the draft's, inside a staged panel, or the address's. */
export function useFilterValue(key: string): string {
  const draft = useFilterDraft();
  const searchParams = useSearchParams();
  return draft ? draft.get(key) : (searchParams.get(key) ?? "");
}

/**
 * A titled group of filters that folds away (More filters on the Leads list): its title, how many of its filters are on,
 * and the filters. Open where one of its filters is on, or where `open` says so.
 */
export function FilterGroup({ title, params, open: startOpen = false, children }: { title: string; params: readonly string[]; open?: boolean; children: ReactNode }) {
  const draft = useFilterDraft();
  const searchParams = useSearchParams();
  const on = params.filter((k) => !!(draft ? draft.get(k) : searchParams.get(k))).length;
  const [open, setOpen] = useState(startOpen || on > 0);
  return (
    <section className="border-b border-line pb-2 last:border-b-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between py-1.5 text-left text-[12.5px] font-semibold text-text">
        <span>
          {title}
          {on > 0 && <span className="ml-1.5 rounded-full bg-brand-subtle px-1.5 text-[11px] font-semibold text-brand">{on}</span>}
        </span>
        <ChevronDown aria-hidden="true" className={cn("h-3.5 w-3.5 text-subtle transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="space-y-3 pb-1 pt-1">{children}</div>}
    </section>
  );
}

/** A short choice as chips — tap one to choose it, tap it again to clear it (Score, Quotation). */
export function ChipParamFilter({ paramName, label, options }: { paramName: string; label: string; options: readonly { value: string; label: string }[] }) {
  const draft = useFilterDraft();
  const current = useFilterValue(paramName);
  if (!draft) throw new Error("ChipParamFilter belongs in a staged More filters panel.");
  return (
    <div role="group" aria-label={label}>
      <p className="mb-1 text-xs text-muted">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = current === o.value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => draft.set(paramName, on ? "" : o.value)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs transition-colors",
                on ? "border-brand/50 bg-brand-subtle font-medium text-brand" : "border-line-strong bg-surface text-muted hover:text-text",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
