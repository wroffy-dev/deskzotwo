/**
 * Which columns a Smart List's table shows, and in what order (owner, 30 Nov 2026 — "when we create a smart list is there
 * any option to select what all columns needs to be shown?", then "installed elsewhere data? order data? contact
 * person?"; phase 1: the picker, and the company's and its contact person's fields from the CRM).
 *
 * A column is named by a key: a list's own column by its id, "where" and "owner" for the two every company list has,
 * and "crm:<field>" for one read from the CRM — always as it is there now, read-only, as this person may see it
 * (src/lib/smart-lists/crm-values.ts). A table's setup is `{ order, hidden }`, kept per table (WorkbookColumnSetup): a
 * column it doesn't name shows, after the ones it orders — so a column added later turns up — except a CRM column,
 * which shows only once somebody picks it. No setup: every column, as before.
 *
 * Nothing here reads a database: the page, the picker and the checks share it.
 */

export type ColumnSetup = { order: string[]; hidden: string[] };

export const BUILT_IN_COLUMNS = [
  { key: "where", label: "Where" },
  { key: "owner", label: "Owner" },
] as const;

export type CrmGroup = "Company" | "Contact person" | "Orders" | "Installed elsewhere";

/** `contacts`: only for whoever may see contacts; `orders`: only for whoever may see orders, with Orders switched on. */
export type CrmColumn = { key: string; label: string; group: CrmGroup; contacts?: true; orders?: true; wide?: true };

/** The groups the picker shows them under, in order. */
export const CRM_GROUPS: readonly { group: CrmGroup; title: string }[] = [
  { group: "Company", title: "From the CRM — the company" },
  { group: "Contact person", title: "From the CRM — its contact person" },
  { group: "Orders", title: "From the CRM — its orders with us" },
  { group: "Installed elsewhere", title: "From the CRM — what it uses from others" },
];

/**
 * The CRM's fields a company list may show — phase 1 (30 Nov 2026): the company itself and its contact person; phase 2:
 * its orders with us (live ones: not cancelled or rejected, not ended) and what it has installed elsewhere.
 */
export const CRM_COLUMNS: readonly CrmColumn[] = [
  { key: "crm:city", label: "City", group: "Company" },
  { key: "crm:state", label: "State", group: "Company" },
  { key: "crm:gstin", label: "GSTIN", group: "Company" },
  { key: "crm:website", label: "Website", group: "Company" },
  { key: "crm:caller", label: "Caller", group: "Company" },
  { key: "crm:type", label: "Type", group: "Company" },
  { key: "crm:stage", label: "Stage", group: "Company" },
  { key: "crm:industry", label: "Industry", group: "Company" },
  { key: "crm:tags", label: "Tags", group: "Company", wide: true },
  { key: "crm:employees", label: "Employees", group: "Company" },
  { key: "crm:since", label: "In Deskzo since", group: "Company" },
  { key: "crm:contact", label: "Contact person", group: "Contact person" },
  { key: "crm:contactDesignation", label: "Designation", group: "Contact person" },
  { key: "crm:contactPhone", label: "Contact phone", group: "Contact person", contacts: true },
  { key: "crm:contactEmail", label: "Contact email", group: "Contact person", contacts: true, wide: true },
  { key: "crm:activeOrders", label: "Active orders", group: "Orders", orders: true },
  { key: "crm:products", label: "Products ordered", group: "Orders", orders: true, wide: true },
  { key: "crm:lastOrder", label: "Last order", group: "Orders", orders: true },
  { key: "crm:nextRenewal", label: "Next renewal", group: "Orders", orders: true },
  { key: "crm:orderValue", label: "Active order value", group: "Orders", orders: true },
  { key: "crm:elsewhere", label: "Installed elsewhere", group: "Installed elsewhere", wide: true },
  { key: "crm:elsewhereCategory", label: "Elsewhere — category", group: "Installed elsewhere", wide: true },
  { key: "crm:elsewhereRenewal", label: "Renews elsewhere", group: "Installed elsewhere", wide: true },
  { key: "crm:elsewhereValue", label: "Elsewhere — a year", group: "Installed elsewhere" },
];

export const isCrmKey = (key: string) => key.startsWith("crm:");
export const crmColumn = (key: string) => CRM_COLUMNS.find((c) => c.key === key) ?? null;

const MAX_KEYS = 120;

/** A setup as somebody sent it, kept to the keys `allowed` — anything else is dropped, each key once. */
export function cleanSetup(raw: unknown, allowed: Set<string>): ColumnSetup {
  const r = raw && typeof raw === "object" ? (raw as { order?: unknown; hidden?: unknown }) : {};
  const list = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter((k): k is string => typeof k === "string" && allowed.has(k)))].slice(0, MAX_KEYS);
  return { order: list(r.order), hidden: list(r.hidden) };
}

/** A setup as it was stored, read — or null when there's none (or it isn't one). */
export function setupOf(raw: unknown): ColumnSetup | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { order?: unknown; hidden?: unknown };
  if (!Array.isArray(r.order) && !Array.isArray(r.hidden)) return null;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : []);
  return { order: strings(r.order), hidden: strings(r.hidden) };
}

/**
 * The columns a table shows, in order. `base`: the columns it has by default, in their own order (Where, Owner, then the
 * list's own columns); `crm`: the CRM columns this person may be shown. A CRM column shows only when the setup orders it.
 */
export function shownColumns(setup: ColumnSetup | null, base: string[], crm: string[]): string[] {
  if (!setup) return [...base];
  const hidden = new Set(setup.hidden);
  const ordered = new Map(setup.order.map((k, i) => [k, i]));
  const crmOk = new Set(crm);
  const picked = [...base, ...setup.order.filter((k) => isCrmKey(k) && crmOk.has(k) && !base.includes(k))].filter((k) => !hidden.has(k));
  // Those it orders first, in its order; then the rest in their own.
  return picked
    .map((k, i) => ({ k, rank: ordered.has(k) ? ordered.get(k)! : setup.order.length + i }))
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.k);
}

/** The setup that shows exactly `shown`, in that order, out of `base` and the CRM's columns. */
export function setupFor(shown: string[], base: string[]): ColumnSetup {
  const on = new Set(shown);
  return { order: [...shown], hidden: base.filter((k) => !on.has(k)) };
}
