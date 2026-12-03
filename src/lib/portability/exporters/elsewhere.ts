import { db } from "@/lib/db";
import { throughAccount } from "@/lib/authz/access";
import { NO_EXTRAS, elsewhereExtras, elsewhereNotKeptYet } from "@/lib/customers/elsewhere";
import { categoryLabel, sourceLabel } from "@/lib/customers/elsewhere-rules";
import { elsewhereCategoryOptions } from "@/lib/customers/elsewhere-categories";
import { formatCompanyId } from "@/lib/order-id";
import { reminderLabel } from "../importers/elsewhere";
import type { Exporter } from "./types";

/**
 * Installed elsewhere, as the import template has it (src/lib/portability/importers/elsewhere.ts) — every customer's
 * entries this person may see, as Customers › Installed elsewhere lists them (src/actions/elsewhere.ts `listElsewhere`):
 * the customer's own reach, nothing wider. Customer, product, then seller, so a customer's entries sit together.
 */
export const elsewhereExporter: Exporter = async ({ userId }) => {
  const [scope, categories] = await Promise.all([throughAccount(userId, "view"), elsewhereCategoryOptions()]);
  let rows;
  try {
    rows = await db.installedElsewhere.findMany({
      where: scope,
      orderBy: [{ company: { name: "asc" } }, { productName: "asc" }, { boughtFrom: "asc" }],
      select: {
        id: true,
        productName: true,
        category: true,
        quantity: true,
        boughtFrom: true,
        renewsOn: true,
        yearlyValue: true,
        source: true,
        remindDays: true,
        notes: true,
        company: { select: { name: true, companySeq: true, owner: { select: { name: true } } } },
      },
    });
  } catch (err) {
    if (elsewhereNotKeptYet(err)) return [];
    throw err;
  }
  // Read by name, where the workspace keeps them (src/lib/customers/elsewhere.ts `elsewhereExtras`).
  const extras = await elsewhereExtras(rows.map((r) => r.id));
  return rows.map((r) => ({
    Customer: r.company.name,
    "Customer ID": formatCompanyId(r.company.companySeq),
    Product: r.productName,
    Brand: (extras.get(r.id) ?? NO_EXTRAS).brand ?? "",
    "VIP / Tenant ID": (extras.get(r.id) ?? NO_EXTRAS).licenceId ?? "",
    Category: r.category ? categoryLabel(r.category, categories) : "",
    Quantity: r.quantity ?? "",
    "Bought from": r.boughtFrom ?? "",
    // The @db.Date's own day.
    "Renews on": r.renewsOn ? r.renewsOn.toISOString().slice(0, 10) : "",
    "Value a year": r.yearlyValue === null ? "" : Number(r.yearlyValue),
    "How we know": sourceLabel(r.source),
    Reminder: reminderLabel(r.remindDays),
    Notes: r.notes ?? "",
    // Read by no import: who looks after the customer is the companies file's to say.
    "Account manager": r.company.owner?.name ?? "",
  }));
};
