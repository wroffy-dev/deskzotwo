import Link from "next/link";
import { cn } from "@/lib/utils";

export function TabNav({
  tabs,
  activeKey,
  paramName = "tab",
  basePath,
  otherParams = {},
  defaultKey = tabs[0]?.key,
}: {
  /** `count`, when given, is a badge beside the label, read out as "Staff, 3". */
  tabs: { key: string; label: string; count?: number }[];
  activeKey: string;
  paramName?: string;
  basePath: string;
  otherParams?: Record<string, string | undefined>;
  /** The tab the page opens on without a `tab` in the address — its link leaves it out. The first, unless said. */
  defaultKey?: string;
}) {
  const baseQuery = Object.fromEntries(Object.entries(otherParams).filter(([, v]) => v)) as Record<string, string>;

  const hrefOf = (key: string) => ({ pathname: basePath, query: key === defaultKey ? baseQuery : { ...baseQuery, [paramName]: key } });
  return (
    <>
    {/*
      On a phone (owner, 29 Nov 2026: a company's 25 tabs wrapped into eight rows), one row that slides, the open tab first;
      wider, wrapped as before.
    */}
    <div className="flex gap-x-1 border-b border-line max-lg:-mx-4 max-lg:overflow-x-auto max-lg:px-4 lg:flex-wrap">
      {tabs.map((t) => {
        const active = activeKey === t.key;
        return (
          <Link
            key={t.key}
            href={hrefOf(t.key)}
            className={cn(
              "-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium",
              active ? "border-brand text-text max-lg:order-first" : "border-transparent text-muted hover:text-text",
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <>
                {/* The comma is for a screen reader, so the badge is not run into the word before it. */}
                <span className="sr-only">, </span>
                <span
                  className={cn(
                    "ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-5 tabular-nums",
                    active ? "bg-brand-subtle text-brand" : "bg-surface-sunken text-muted",
                  )}
                >
                  {t.count}
                </span>
              </>
            )}
          </Link>
        );
      })}
    </div>
    {/* Many tabs on a phone: all of them in a list, a tap away — no script needed. */}
    {tabs.length > 6 && (
      <details className="group lg:hidden">
        <summary className="cursor-pointer list-none py-1.5 text-right text-xs font-medium text-brand">All {tabs.length} sections</summary>
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-surface p-2">
          {tabs.map((t) => (
            <Link key={t.key} href={hrefOf(t.key)} className={cn("truncate rounded-md px-2 py-1.5 text-sm", activeKey === t.key ? "bg-brand-subtle font-medium text-brand" : "text-text hover:bg-surface-sunken")}>
              {t.label}
              {t.count !== undefined ? ` · ${t.count}` : ""}
            </Link>
          ))}
        </div>
      </details>
    )}
    </>
  );
}
