"use client";

import { createContext, Suspense, useContext, useOptimistic, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { RecordPageSkeleton } from "@/components/ui/skeleton";
import { SELECTED_PARAM } from "@/lib/view-mode";

/**
 * Switching records in the split view (owner, 6 Dec 2026: "split view takes time wherever it is used — optimise it
 * for faster switching").
 *
 * Opening a record re-renders the list page on the server, and the open record is the slow part of it: a company
 * asks some forty questions before it draws. Before, nothing moved until all of it had arrived — two or three
 * seconds of the old record with the old row lit, so a click looked missed. Now:
 *
 *   · the row clicked lights at once, and the pane shows a record's outline in place of the record being left, so
 *     nothing on it can be clicked by mistake while the next one comes;
 *   · the open record streams in its own boundary, one a record (keyed by `sel`), so the list moves as soon as it is
 *     ready and the record follows, rather than the whole page waiting on the record.
 *
 * A tab inside the record keeps its `sel`, so it changes in place as before; so does a filter that leaves it open.
 */

type Switching = {
  /** The record a click is opening, until the list arrives with it open — null when nothing is on its way. */
  target: string | null;
  open: (id: string, href: string) => void;
};

const SplitSwitch = createContext<Switching | null>(null);

/** The record a row's link opens — its `sel`. */
function selectedIn(href: string): string | null {
  const q = href.indexOf("?");
  return q < 0 ? null : new URLSearchParams(href.slice(q + 1)).get(SELECTED_PARAM);
}

/** Around the list and its open record: which record a click is opening, for the row and the pane to show at once. */
export function SplitSwitchProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  // Optimistic: it holds while the move is under way and falls back by itself when the move lands, is overtaken by
  // another click, or fails — no state to clear by hand.
  const [target, setTarget] = useOptimistic<string | null>(null);
  const open = (id: string, href: string) =>
    startTransition(() => {
      setTarget(id);
      router.push(href, { scroll: false });
    });
  return <SplitSwitch.Provider value={{ target, open }}>{children}</SplitSwitch.Provider>;
}

/** The open record's pane: the outline while a click is on its way, then the record, streamed in a boundary of its own. */
export function SplitDetail({ children }: { children: ReactNode }) {
  const sel = useSearchParams().get(SELECTED_PARAM) ?? "";
  const switching = useContext(SplitSwitch);
  if (switching?.target && switching.target !== sel) return <RecordPageSkeleton />;
  return (
    <Suspense key={sel} fallback={<RecordPageSkeleton />}>
      {children}
    </Suspense>
  );
}

/**
 * A row in the narrow pane. Deliberately not a table: at a third of the width there's no room to
 * line columns up, so each row leads with the two things people scan for and stacks the rest.
 *
 * Still a link — opened in a new tab with a modifier or the middle button as any link is; a plain click is taken
 * here, so the row lights and the pane changes before the server has answered.
 */
export function SplitRow({
  href,
  active,
  title,
  trailing,
  subtitle,
  badges,
}: {
  href: string;
  active: boolean;
  title: ReactNode;
  /** The figure or date that belongs on the title's line, right-aligned. */
  trailing?: ReactNode;
  subtitle?: ReactNode;
  badges?: ReactNode;
}) {
  const switching = useContext(SplitSwitch);
  const id = selectedIn(href);
  // While a click is on its way, the row it's opening is the lit one — not the one being left.
  const lit = switching?.target ? switching.target === id : active;
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={lit ? "true" : undefined}
      onClick={(e) => {
        if (!switching || !id || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        // The one already open: nothing to fetch.
        if (lit) return;
        switching.open(id, href);
      }}
      className={`block px-4 py-3 transition-colors ${lit ? "bg-brand-subtle" : "hover:bg-surface-sunken"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className={`truncate text-sm font-medium ${lit ? "text-brand" : "text-text"}`}>{title}</span>
        {trailing && <span className="shrink-0 text-sm text-text">{trailing}</span>}
      </div>
      {subtitle && <div className="mt-0.5 truncate text-xs text-subtle">{subtitle}</div>}
      {badges && <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{badges}</div>}
    </Link>
  );
}
