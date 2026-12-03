import { CompanyLink } from "@/components/companies/company-link";
import { Card } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { PAGE_SIZES, totalPages } from "@/lib/pagination";
import { formatQuantity, formatRupees } from "@/lib/accounts/money";
import { formatCalendarDay } from "@/lib/time/zone";
import { cn } from "@/lib/utils";
import type { Cell, ColumnKind, ReportColumn, ReportRow, ReportTable } from "@/components/reports/accounts/table";

/**
 * Draws any Finance → Accounts report (table.ts): amounts and quantities right-aligned in tabular figures, links
 * to whatever a row is about, the totals over the whole filtered set at the foot, the notes on how it was
 * worked out, and the pager. The table scrolls inside its own panel, so a wide report never widens the page.
 */

const numeric = (kind: ColumnKind | undefined) => kind === "qty" || kind === "money" || kind === "cost" || kind === "int" || kind === "days";

function formatValue(value: string | number, kind: ColumnKind | undefined): string {
  if (typeof value === "string") return kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatCalendarDay(value) : value;
  switch (kind) {
    case "money":
      return value === 0 ? "—" : formatRupees(value);
    case "cost":
      // A unit cost keeps its paisa fractions (₹12.3456) only when it has them.
      return formatRupees(value, { decimals: Number.isInteger(Math.round(value * 10000) / 100) ? 2 : 4 });
    case "qty":
      return formatQuantity(value);
    case "int":
    case "days":
      return value.toLocaleString("en-IN");
    default:
      return String(value);
  }
}

function CellView({ cell, column }: { cell: Cell | undefined; column: ReportColumn }) {
  if (cell === null || cell === undefined || cell === "") return null;
  if (typeof cell === "object") {
    return (
      <span className="block min-w-0">
        {cell.href ? (
          <CompanyLink href={cell.href} className="text-brand hover:underline">
            {cell.text}
          </CompanyLink>
        ) : (
          <span className="text-text">{cell.text}</span>
        )}
        {cell.sub && <span className="block text-xs text-subtle">{cell.sub}</span>}
      </span>
    );
  }
  const text = formatValue(cell, column.kind);
  const negative = typeof cell === "number" && cell < 0 && (column.kind === "money" || column.kind === "qty");
  return <span className={cn(numeric(column.kind) && "whitespace-nowrap tabular-nums", negative && "text-danger")}>{text}</span>;
}

/** A figure with its column's name before it — "Debit ₹1,200.00" — for a phone card, where there is no header row. */
function Figure({ cell, column }: { cell: Cell | undefined; column: ReportColumn }) {
  if (cell === null || cell === undefined || cell === "" || cell === 0) return null;
  return (
    <span className="flex items-baseline justify-between gap-3 text-xs">
      <span className="text-subtle">{column.label}</span>
      <CellView cell={cell} column={column} />
    </span>
  );
}

/**
 * Any accounts report on a phone (owner, 29 Nov 2026: the day book ran to 13,545 px with debit and credit off the
 * screen). An entry of several lines — the day book's, the journal's — is one card: what groups them on top, then a
 * line each with its account and figures. A report without such groups is a card a row: its first column as the
 * title, the other words under it, and each figure with its column's name.
 */
function PhoneCards({ table, emptyText, hasTotals }: { table: ReportTable; emptyText?: string; hasTotals: boolean }) {
  const groupCols = table.columns.filter((c) => c.group);
  const textCols = table.columns.filter((c) => !c.group && !numeric(c.kind));
  const figureCols = table.columns.filter((c) => !c.group && numeric(c.kind));
  const groups: ReportRow[][] = [];
  for (const r of table.rows) {
    if (r.continues && groups.length) groups[groups.length - 1]!.push(r);
    else groups.push([r]);
  }
  return (
    <div className="space-y-2 md:hidden">
      {groups.map((rows) => {
        const head = rows[0]!;
        return (
          <Card key={head.id} className={cn("px-3.5 py-3", head.tone && toneClass[head.tone])}>
            {groupCols.length > 0 ? (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
                  {groupCols.map((c, i) => (
                    <span key={c.key} className={i === 0 ? "font-medium text-text" : "text-xs text-subtle"}>
                      <CellView cell={head.cells[c.key]} column={c} />
                    </span>
                  ))}
                </div>
                <div className="mt-2 space-y-2">
                  {rows.map((r) => (
                    // A line's account and words on the left, its figure on the right — "Debit ₹625.00".
                    <div key={r.id} className={cn("flex items-start justify-between gap-3 border-t border-line pt-2 first:border-0 first:pt-0", r.tone && toneClass[r.tone])}>
                      <div className="min-w-0">
                        {textCols.map((c, i) => (
                          <div key={c.key} className={cn("truncate text-sm", i > 0 && "text-xs text-muted")}>
                            <CellView cell={r.cells[c.key]} column={c} />
                          </div>
                        ))}
                      </div>
                      <div className="shrink-0 text-right">
                        {figureCols.map((c) => {
                          const cell = r.cells[c.key];
                          if (cell === null || cell === undefined || cell === "" || cell === 0) return null;
                          return (
                            <div key={c.key} className="text-xs">
                              <span className="text-subtle">{c.label} </span>
                              <CellView cell={cell} column={c} />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                {textCols.slice(0, 1).map((c) => (
                  <div key={c.key} className="text-sm font-medium text-text">
                    <CellView cell={head.cells[c.key]} column={c} />
                  </div>
                ))}
                {textCols.length > 1 && (
                  <div className="mt-0.5 space-y-0.5 text-xs text-muted">
                    {textCols.slice(1).map((c) =>
                      head.cells[c.key] === null || head.cells[c.key] === undefined || head.cells[c.key] === "" ? null : (
                        <div key={c.key}>
                          <span className="text-subtle">{c.label}: </span>
                          <CellView cell={head.cells[c.key]} column={c} />
                        </div>
                      ),
                    )}
                  </div>
                )}
                <div className="mt-1.5 space-y-0.5">
                  {figureCols.map((c) => (
                    <Figure key={c.key} cell={head.cells[c.key]} column={c} />
                  ))}
                </div>
              </>
            )}
          </Card>
        );
      })}
      {table.rows.length === 0 && <Card className="px-4 py-10 text-center text-sm text-subtle">{emptyText ?? "Nothing matches these filters."}</Card>}
      {hasTotals && table.rows.length > 0 && (
        <Card className="space-y-0.5 px-3.5 py-3 font-semibold">
          <div className="text-sm text-text">Total{table.total > table.rows.length ? ` (all ${table.total.toLocaleString("en-IN")})` : ""}</div>
          {table.columns.map((c) =>
            numeric(c.kind) ? <Figure key={c.key} cell={table.totals![c.key]} column={c} /> : null,
          )}
        </Card>
      )}
    </div>
  );
}

const toneClass: Record<NonNullable<ReportRow["tone"]>, string> = {
  muted: "text-subtle",
  strong: "font-semibold",
  warning: "bg-warning-bg/40",
  danger: "bg-danger-bg/40",
};

export function ReportView({ table, emptyText }: { table: ReportTable; emptyText?: string }) {
  const pages = totalPages(table.total, table.pageSize);
  const hasTotals = !!table.totals && Object.keys(table.totals).length > 0;
  return (
    <div className="mt-4">
      <PhoneCards table={table} emptyText={emptyText} hasTotals={hasTotals} />
      <Card className="overflow-x-auto p-0 max-md:hidden">
        <table className="w-full text-sm">
          <caption className="sr-only">
            {table.title}
            {table.subtitle ? ` — ${table.subtitle}` : ""}
          </caption>
          <thead className="border-b border-line bg-surface-sunken text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              {table.columns.map((c) => (
                <th key={c.key} scope="col" className={cn("whitespace-nowrap px-3 py-2.5", numeric(c.kind) && "text-right")}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r) => (
              <tr key={r.id} className={cn("border-line align-top hover:bg-surface-sunken", r.continues ? "" : "border-t first:border-t-0", r.tone && toneClass[r.tone])}>
                {table.columns.map((c) => (
                  <td key={c.key} className={cn("px-3 py-1.5", numeric(c.kind) && "text-right")}>
                    {r.continues && c.group ? null : <CellView cell={r.cells[c.key]} column={c} />}
                  </td>
                ))}
              </tr>
            ))}
            {table.rows.length === 0 && (
              <tr>
                <td colSpan={table.columns.length} className="px-4 py-12 text-center text-subtle">
                  {emptyText ?? "Nothing matches these filters."}
                </td>
              </tr>
            )}
          </tbody>
          {hasTotals && table.rows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-line-strong font-semibold">
                {table.columns.map((c, i) => (
                  <td key={c.key} className={cn("px-3 py-2.5", numeric(c.kind) && "text-right")}>
                    {i === 0 && (table.totals![c.key] === undefined || table.totals![c.key] === null) ? (
                      <span className="text-text">Total{table.total > table.rows.length ? ` (all ${table.total.toLocaleString("en-IN")})` : ""}</span>
                    ) : (
                      <CellView cell={table.totals![c.key]} column={c} />
                    )}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </Card>

      {table.notes && table.notes.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs text-muted">
          {table.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      {table.total > table.pageSize && (
        <Pagination page={table.page} pageSize={table.pageSize} total={table.total} totalPages={pages} pageSizes={PAGE_SIZES} label={table.unit ?? "rows"} />
      )}
    </div>
  );
}
