"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ArrowUpDown, Check, ChevronDown } from "lucide-react";
import { AnchoredPopover, insideAnchoredPopover } from "@/components/ui/anchored-popover";
import { DIR_LABELS, resolveSort, type SortOption } from "@/lib/tables/sort-options";
import { cn } from "@/lib/utils";

/**
 * A list's Sort (owner, 31 Oct 2026): what to sort by, a pill opening the app's own list (29 Nov 2026, not the browser's),
 * and beside it the direction — one click turns it round. Kept in the URL as `sort` and `dir`; choosing a new sort
 * opens it in its own direction (newest, highest, soonest first), and either goes back to page one.
 */
export function SortControl({
  options,
  canSeeOrders = false,
  compact = false,
}: {
  options: readonly SortOption[];
  canSeeOrders?: boolean;
  /** The direction as its arrow alone, its words on hover — a crowded header's (the Leads list, owner 28 Nov 2026). */
  compact?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const listId = useId();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [lit, setLit] = useState(0);
  const usable = options.filter((o) => !o.needsOrders || canSeeOrders);
  const current = resolveSort(usable, searchParams.get("sort") ?? undefined, searchParams.get("dir") ?? undefined, { canSeeOrders });
  const option = usable.find((o) => o.key === current.key)!;

  function go(sort: string, dir: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (sort === usable[0]!.key && (dir === null || dir === usable[0]!.dir)) {
      params.delete("sort");
      params.delete("dir");
    } else {
      params.set("sort", sort);
      if (dir === null || dir === usable.find((o) => o.key === sort)?.dir) params.delete("dir");
      else params.set("dir", dir);
    }
    params.delete("page");
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  // The app's own list rather than the browser's (owner, 29 Nov 2026): closed by a click elsewhere or Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (anchor.current?.contains(t) || insideAnchoredPopover(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const choose = (key: string) => {
    setOpen(false);
    if (key !== current.key) go(key, null);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setLit(usable.findIndex((o) => o.key === current.key));
        return setOpen(true);
      }
      setLit((i) => (e.key === "ArrowDown" ? Math.min(i + 1, usable.length - 1) : Math.max(i - 1, 0)));
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      choose(usable[lit]!.key);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  const active = !current.isDefault;
  const flipTo = current.dir === "asc" ? "desc" : "asc";
  const DirIcon = current.dir === "asc" ? ArrowUpNarrowWide : ArrowDownWideNarrow;
  return (
    <div
      className={cn(
        "inline-flex h-8 shrink-0 items-stretch overflow-hidden rounded-lg border bg-surface text-[12.5px] transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/20",
        active ? "border-brand/50 bg-brand-subtle/50" : "border-line-strong",
      )}
    >
      <button
        ref={anchor}
        type="button"
        onClick={() => {
          setLit(usable.findIndex((o) => o.key === current.key));
          setOpen((o) => !o);
        }}
        onKeyDown={onKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`Sort by: ${option.label}`}
        className="inline-flex items-center gap-1 pl-2.5 pr-2 outline-none hover:bg-surface-sunken"
      >
        <ArrowUpDown aria-hidden="true" className={cn("h-[15px] w-[15px] shrink-0", active ? "text-brand" : "text-subtle")} />
        {!compact && (
          <span aria-hidden="true" className="text-muted">
            Sort:
          </span>
        )}
        <span aria-hidden="true" className={cn("max-w-[10rem] truncate font-medium", active ? "text-brand" : "text-text")}>
          {option.label}
        </span>
        <ChevronDown aria-hidden="true" className={cn("h-3.5 w-3.5 shrink-0 text-subtle transition-transform", open && "rotate-180")} />
      </button>
      <AnchoredPopover anchorRef={anchor} open={open} width={220} maxHeight={360}>
        <ul id={listId} role="listbox" aria-label="Sort by" className="p-1">
          {usable.map((o, i) => (
            <li key={o.key} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={o.key === current.key}
                onMouseEnter={() => setLit(i)}
                onClick={() => choose(o.key)}
                className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-text", i === lit && "bg-surface-sunken")}
              >
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {o.key === current.key && <Check aria-hidden="true" className="h-3.5 w-3.5 text-brand" />}
              </button>
            </li>
          ))}
        </ul>
      </AnchoredPopover>
      <button
        type="button"
        onClick={() => go(current.key, flipTo)}
        title={`${DIR_LABELS[option.kind][current.dir]} — click for ${DIR_LABELS[option.kind][flipTo].toLowerCase()}`}
        aria-label={`${DIR_LABELS[option.kind][current.dir]}. Show ${DIR_LABELS[option.kind][flipTo].toLowerCase()}`}
        className={cn("inline-flex items-center gap-1 border-l px-2 hover:bg-surface-sunken", active ? "border-brand/30 text-brand" : "border-line-strong text-muted")}
      >
        <DirIcon aria-hidden="true" className="h-[15px] w-[15px]" />
        {!compact && <span className="hidden sm:inline">{DIR_LABELS[option.kind][current.dir]}</span>}
      </button>
    </div>
  );
}
