"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { AnchoredPopover, insideAnchoredPopover } from "@/components/ui/anchored-popover";
import { useFilterDraft } from "@/components/ui/filter-draft";
import { joinParamList, splitParamList } from "@/lib/filters/param-list";
import { cn } from "@/lib/utils";

/**
 * A filter that takes several of a list at once (owner, 2 Dec 2026: "multiple selection of products"), kept in the URL
 * as one parameter of ids joined by commas — `item=a,b` — so a link to one product still works. A button that says
 * what is chosen, opening a searchable checklist. Inside a staged More filters panel the choice waits for its Apply
 * (src/components/ui/filter-draft.tsx); outside one it applies as each box is ticked, back to the first page.
 */
export function MultiParamFilter({
  paramName,
  label,
  allLabel,
  options,
  noun,
  resetParams = ["page"],
  variant = "stacked",
  separator = ",",
  icon,
}: {
  paramName: string;
  label: string;
  /** What it says with nothing chosen: "Any product". */
  allLabel: string;
  options: { value: string; label: string }[];
  /** Several chosen: "3 products". */
  noun: { one: string; many: string };
  resetParams?: string[];
  /**
   * "stacked": the caption above a full-width button, in a panel. "inline": a caption beside it, in a toolbar. "pill": one
   * compact "Product: Any" control, as a list's filter bar has them (SelectParamFilter's pill).
   */
  variant?: "stacked" | "inline" | "pill";
  /** The pill's icon, drawn (`<Package />`). */
  icon?: ReactNode;
  /** What joins the values in the URL: commas for ids, NAME_SEPARATOR for names (src/lib/filters/param-list.ts). */
  separator?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const draft = useFilterDraft();
  const buttonId = useId();
  const anchor = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const chosen = splitParamList(draft ? draft.get(paramName) : (searchParams.get(paramName) ?? ""), separator);
  const chosenSet = new Set(chosen);
  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o.label])), [options]);

  function apply(next: string[]) {
    const value = joinParamList(next, separator);
    if (draft) return draft.set(paramName, value, resetParams.filter((k) => k !== "page"));
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(paramName, value);
    else params.delete(paramName);
    for (const key of resetParams) params.delete(key);
    const q = params.toString();
    router.push(q ? `${pathname}?${q}` : pathname);
  }

  const toggle = (value: string) => apply(chosenSet.has(value) ? chosen.filter((v) => v !== value) : [...chosen, value]);

  // Closes on a press outside it or on Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (anchor.current?.contains(e.target as Node) || insideAnchoredPopover(e.target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  // What is chosen first, then the rest, each as the search narrows them.
  const shown = options.filter((o) => !q || o.label.toLowerCase().includes(q));
  const ordered = [...shown.filter((o) => chosenSet.has(o.value)), ...shown.filter((o) => !chosenSet.has(o.value))];
  const face = chosen.length === 0 ? allLabel : chosen.length === 1 ? (byValue.get(chosen[0]!) ?? `1 ${noun.one}`) : `${chosen.length} ${noun.many}`;

  const active = chosen.length > 0;
  const button =
    variant === "pill" ? (
      <button
        ref={anchor}
        id={buttonId}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${face}`}
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border bg-surface pl-2.5 pr-2 text-[12.5px] transition-colors",
          active ? "border-brand/50 bg-brand-subtle/50" : "border-line-strong hover:bg-surface-sunken",
        )}
      >
        {icon && (
          <span aria-hidden="true" className={cn("shrink-0 [&>svg]:h-[15px] [&>svg]:w-[15px]", active ? "text-brand" : "text-subtle")}>
            {icon}
          </span>
        )}
        <span aria-hidden="true" className="text-muted">
          {label}:
        </span>
        <span aria-hidden="true" className={cn("max-w-[10rem] truncate font-medium", active ? "text-brand" : "text-text")}>
          {face}
        </span>
        <ChevronDown aria-hidden className="h-3.5 w-3.5 shrink-0 text-subtle" />
      </button>
    ) : (
    <button
      ref={anchor}
      id={buttonId}
      type="button"
      onClick={() => setOpen((o) => !o)}
      aria-haspopup="listbox"
      aria-expanded={open}
      className={cn(
        "flex h-9 items-center justify-between gap-2 rounded-lg border bg-surface px-2.5 text-left text-[13px] text-text",
        variant === "stacked" ? "w-full" : "w-60",
        chosen.length ? "border-brand/50" : "border-line-strong",
      )}
    >
      <span className={cn("truncate", !chosen.length && "text-muted")}>{face}</span>
      <ChevronDown aria-hidden className="h-3.5 w-3.5 shrink-0 text-subtle" />
    </button>
    );

  return (
    <div className={variant === "stacked" ? "space-y-1 text-sm" : variant === "pill" ? "contents" : "flex items-center gap-2 text-sm"}>
      {variant !== "pill" && (
        <label htmlFor={buttonId} className={variant === "stacked" ? "block text-[12.5px] font-medium text-muted" : "text-muted"}>
          {label}
        </label>
      )}
      {button}
      <AnchoredPopover anchorRef={anchor} open={open} width={300} maxHeight={360}>
        <div className="p-1.5">
          <div className="relative mb-1">
            <Search aria-hidden className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${noun.many}…`}
              aria-label={`Search ${noun.many}`}
              className="w-full rounded-md border border-line bg-surface py-1.5 pl-7 pr-2 text-sm text-text outline-none focus:border-brand"
            />
          </div>
          {chosen.length > 0 && (
            <div className="flex items-center justify-between px-1.5 py-1 text-xs text-muted">
              <span>{chosen.length} chosen</span>
              <button type="button" onClick={() => apply([])} className="inline-flex items-center gap-1 text-brand hover:underline">
                <X aria-hidden className="h-3 w-3" />
                Clear
              </button>
            </div>
          )}
          <ul role="listbox" aria-multiselectable="true" aria-label={label} className="max-h-64 overflow-y-auto">
            {ordered.length === 0 && <li className="px-2 py-3 text-center text-xs text-subtle">Nothing matches.</li>}
            {ordered.slice(0, 300).map((o) => {
              const on = chosenSet.has(o.value);
              return (
                <li key={o.value} role="option" aria-selected={on}>
                  <button
                    type="button"
                    onClick={() => toggle(o.value)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-text hover:bg-surface-sunken"
                  >
                    <span className={cn("grid h-4 w-4 shrink-0 place-items-center rounded border", on ? "border-brand bg-brand text-brand-contrast" : "border-line-strong")}>
                      {on && <Check aria-hidden className="h-3 w-3" />}
                    </span>
                    <span className="truncate">{o.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </AnchoredPopover>
    </div>
  );
}
