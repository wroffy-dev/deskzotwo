import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { companyIdByName } from "@/lib/companies/by-name";
import { canSeeCompany } from "@/lib/authz/company-scope";
import { mayAccessAccount } from "@/lib/authz/access";
import { NO_EXTRAS, dayOf, elsewhereExtras, elsewhereExtrasReady, elsewhereNotKeptYet, elsewhereSchema } from "@/lib/customers/elsewhere";
import { ELSEWHERE_SOURCES, sourceLabel, type ElsewhereCategoryOption } from "@/lib/customers/elsewhere-rules";
import { elsewhereCategoryOptions } from "@/lib/customers/elsewhere-categories";
import { formatCompanyId } from "@/lib/order-id";
import { createRow, diff, diffDate, errorRow, seqFromKey, updateRow, RowReader, type FieldChange, type Importer, type ImportContext, type PlannedRow, type Resolved } from "./types";

/**
 * Installed elsewhere from a spreadsheet (owner, 29 Nov 2026: "product name, start and end date validity in Installed
 * elsewhere, reseller name in Bought from", and a Brand beside the product — a distributor's licence list of thousands of
 * customers, in one go). What a customer uses that it didn't buy from us, as the customer's "Installed elsewhere" tab
 * keeps it (src/lib/customers/elsewhere.ts).
 *
 *   · **Which customer.** `Customer ID` (COM-000123, what the export writes), else `Customer` by name — in any legal
 *     form, as every importer finds a company (src/lib/companies/by-name.ts). Never made here: a product is noted
 *     against a customer that is already in Deskzo, so import the companies first.
 *   · **Which entry.** The same product from the same seller at that customer — names compared ignoring case, a blank
 *     Bought from being "no seller" — so the same file again changes nothing, and an edited one corrects what differs.
 *     A customer may well run the same product bought from two resellers; those are two entries.
 *   · **Whose.** As the tab asks (src/actions/elsewhere.ts `saveElsewhere`): a customer this person may see, and change.
 *     One out of sight answers as a name nobody has; one in sight but not theirs to change refuses the row, saying so.
 *   · **Rules.** The form's own (`elsewhereSchema`), so a file can't hold what the form wouldn't. A category or a
 *     "How we know" Deskzo doesn't have is left out, said so, the entry still brought — another system's words aren't
 *     a typo worth stopping thousands of rows for (as the companies import treats a Source, owner 28 Oct 2026).
 *   · **Blank means leave alone**, as everywhere (./types.ts). A new entry takes the tab's defaults: "The customer told
 *     us", and a reminder 90 days before it renews. `Reminder` "None" turns the reminder off.
 *   · **Quiet.** Nothing is raised on import; the reminders run on the heartbeat as for an entry typed in
 *     (`runElsewhereReminders`).
 */

type Existing = {
  id: string;
  productName: string;
  brand: string | null;
  licenceId: string | null;
  category: string | null;
  quantity: number | null;
  boughtFrom: string | null;
  renewsOn: Date | null;
  yearlyValue: Prisma.Decimal | null;
  source: string;
  notes: string | null;
  remindDays: number | null;
};

type Row = {
  company: { id: string; name: string };
  productName: string;
  boughtFrom: string | null;
  brand?: string;
  licenceId?: string;
  category?: string;
  quantity?: number;
  renewsOn?: Date;
  yearlyValue?: number;
  source?: string;
  notes?: string;
  /** null: the reminder turned off. Undefined: not in the row. */
  remindDays?: number | null;
  existing: Existing | null;
  notice?: string;
};

// Brand and VIP / Tenant ID aren't here: they are read by name (`elsewhereExtras`), ready for a workspace not migrated yet.
const SELECT = { id: true, productName: true, category: true, quantity: true, boughtFrom: true, renewsOn: true, yearlyValue: true, source: true, notes: true, remindDays: true } as const;
const COMPANY = { id: true, name: true, ownerUserId: true, relationshipType: true } as const;

const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const dayKey = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
export const reminderLabel = (days: number | null) => (days ? `${days} days before` : "None");

/** A category cell: its key or its name, as the workspace's list (Settings › Lists) has it. */
function categoryOf(text: string, options: readonly ElsewhereCategoryOption[]): string | null {
  const t = words(text);
  return options.find((o) => words(o.key) === t || words(o.name) === t)?.key ?? null;
}

/** "How we know": a choice's label or key, or its gist — "invoice", "licence", "estimate", "customer said". */
function sourceOf(text: string): string | null {
  const t = words(text);
  const exact = ELSEWHERE_SOURCES.find((s) => words(s.key) === t || words(s.label) === t);
  if (exact) return exact.key;
  if (/\binvoice|\blicen[cs]e|\bsaw\b|\bpo\b|\bpurchase order/.test(t)) return "SAW_INVOICE";
  if (/\bestimate|\bguess|\bthink/.test(t)) return "ESTIMATE";
  if (/\bcustomer|\btold|\bsaid|\bclient/.test(t)) return "CUSTOMER_SAID";
  return null;
}

/** The Reminder cell: "None" (off), or days before — "30", "30 days", "30 days before". */
function reminderOf(text: string): { value?: number | null; error?: string } {
  const t = words(text);
  if (!t) return {};
  if (["none", "no", "never", "off", "0", "no reminder"].includes(t)) return { value: null };
  const m = /^(\d{1,3})(?: days?)?(?: before)?$/.exec(t);
  if (!m) return { error: `Reminder "${text}" isn't a number of days before, like "30 days before", or "None".` };
  const days = Number(m[1]);
  if (days < 1 || days > 365) return { error: `Reminder is 1 to 365 days before, or "None" — not ${days}.` };
  return { value: days };
}

/** Read once per file: whether the workspace keeps a brand and a VIP / Tenant ID yet (src/lib/customers/elsewhere.ts). */
const extrasReadiness = new WeakMap<ImportContext, ReturnType<typeof elsewhereExtrasReady>>();
function extrasReadyFor(ctx: ImportContext) {
  let found = extrasReadiness.get(ctx);
  if (!found) {
    found = elsewhereExtrasReady();
    extrasReadiness.set(ctx, found);
  }
  return found;
}

/** Read once per file: the workspace's categories. */
const categoryLists = new WeakMap<ImportContext, Promise<ElsewhereCategoryOption[]>>();
function categoriesFor(ctx: ImportContext) {
  let found = categoryLists.get(ctx);
  if (!found) {
    found = elsewhereCategoryOptions();
    categoryLists.set(ctx, found);
  }
  return found;
}

async function resolve(row: Record<string, string>, ctx: ImportContext): Promise<Resolved<Row>> {
  const r = new RowReader(row);
  const notices: string[] = [];

  // ── Which customer ──
  const idCell = r.text("Customer ID");
  const nameCell = r.text("Customer");
  let company: Prisma.CompanyGetPayload<{ select: typeof COMPANY }> | null = null;
  if (idCell) {
    const seq = seqFromKey("COM", idCell);
    if (seq === null) return { error: `Customer ID "${idCell}" isn't a customer's ID, like ${formatCompanyId(123)}. Leave it empty to find the customer by name.` };
    company = await db.company.findUnique({ where: { companySeq: seq }, select: COMPANY });
  } else if (nameCell) {
    const id = await companyIdByName(nameCell);
    company = id ? await db.company.findUnique({ where: { id }, select: COMPANY }) : null;
  } else {
    return { error: "Customer is required — the customer's name, or its Customer ID." };
  }
  // One out of sight is no customer here, by either road (audit H-6 follow-up, as the contacts import answers).
  if (!company || !(await canSeeCompany(ctx.actorUserId, company))) {
    return { error: idCell ? `No customer with ID ${idCell}.` : `No customer called "${nameCell}". Import the companies first, or correct the spelling.` };
  }
  if (!(await mayAccessAccount(ctx.actorUserId, "edit", company))) {
    return { error: `${company.name} is a customer you may see but not change. Take its rows out, or ask whoever looks after the account.` };
  }

  // ── The cells ──
  const productName = r.text("Product");
  if (!productName) return { error: "Product is required — what they use, like Adobe Creative Cloud." };
  const boughtFrom = r.text("Bought from") || null;
  // Brand and VIP / Tenant ID, where the workspace keeps them yet; said so, and left out, where it doesn't.
  const typedBrand = r.text("Brand");
  const typedLicence = r.text("VIP / Tenant ID");
  const kept = typedBrand || typedLicence ? await extrasReadyFor(ctx) : { brand: false, licenceId: false };
  if (typedBrand && !kept.brand) notices.push("Brand is kept once this workspace has its next update — left out");
  if (typedLicence && !kept.licenceId) notices.push("VIP / Tenant ID is kept once this workspace has its next update — left out");
  const brand = kept.brand ? typedBrand : "";
  const licenceId = kept.licenceId ? typedLicence : "";
  const quantity = r.number("Quantity");
  const renewsOn = r.date("Renews on");
  const yearlyValue = r.number("Value a year");
  if (r.error) return { error: r.error };
  if (quantity !== undefined && !Number.isInteger(quantity)) return { error: `Quantity "${r.text("Quantity")}" isn't a whole number.` };
  const reminder = reminderOf(r.text("Reminder"));
  if (reminder.error) return { error: reminder.error };

  const categoryCell = r.text("Category");
  const category = categoryCell ? categoryOf(categoryCell, await categoriesFor(ctx)) : null;
  if (categoryCell && !category) notices.push(`Category "${categoryCell}" isn't on the list (Settings › Lists) — left out`);
  const sourceCell = r.text("How we know");
  const source = sourceCell ? sourceOf(sourceCell) : null;
  if (sourceCell && !source) notices.push(`How we know "${sourceCell}" isn't one of: ${ELSEWHERE_SOURCES.map((s) => s.label).join(", ")} — left out`);
  const notes = r.text("Notes");

  // The form's rules, on what the row gives (src/lib/customers/elsewhere.ts).
  const checked = elsewhereSchema.safeParse({
    productName,
    boughtFrom,
    ...(brand ? { brand } : {}),
    ...(licenceId ? { licenceId } : {}),
    ...(category ? { category } : {}),
    ...(quantity !== undefined ? { quantity } : {}),
    ...(renewsOn ? { renewsOn: dayKey(renewsOn) } : {}),
    ...(yearlyValue !== undefined ? { yearlyValue } : {}),
    ...(source ? { source } : {}),
    ...(notes ? { notes } : {}),
    ...(reminder.value !== undefined ? { remindDays: reminder.value } : {}),
  });
  if (!checked.success) return { error: checked.error.issues[0]?.message ?? "Something in this row isn't right." };

  // ── Which entry ──
  let existing: Omit<Existing, "brand" | "licenceId"> | null;
  try {
    existing = await db.installedElsewhere.findFirst({
      where: {
        companyId: company.id,
        productName: { equals: productName, mode: "insensitive" },
        boughtFrom: boughtFrom ? { equals: boughtFrom, mode: "insensitive" } : null,
      },
      orderBy: { createdAt: "asc" },
      select: SELECT,
    });
  } catch (err) {
    if (elsewhereNotKeptYet(err)) return { error: "This workspace can't keep Installed elsewhere until its next update." };
    throw err;
  }

  return {
    value: {
      company: { id: company.id, name: company.name },
      productName,
      boughtFrom,
      brand: brand || undefined,
      licenceId: licenceId || undefined,
      category: category ?? undefined,
      quantity,
      renewsOn: renewsOn ? dayOf(dayKey(renewsOn))! : undefined,
      yearlyValue,
      source: source ?? undefined,
      notes: notes || undefined,
      remindDays: reminder.value,
      existing: existing ? { ...existing, ...(brand || licenceId ? ((await elsewhereExtras([existing.id])).get(existing.id) ?? NO_EXTRAS) : NO_EXTRAS) } : null,
      ...(notices.length ? { notice: notices.join("; ") } : {}),
    },
  };
}

const keyOf = (e: Row) => `${e.company.id}:${e.productName.toLowerCase()}:${(e.boughtFrom ?? "").toLowerCase()}`;
const labelOf = (e: Row) => `${e.company.name}: ${e.productName}${e.boughtFrom ? ` from ${e.boughtFrom}` : ""}`;

/** Our own item of that name, if the product is one we sell — as the tab links one (src/actions/elsewhere.ts). */
async function itemNamed(name: string): Promise<string | null> {
  const item = await db.item.findFirst({ where: { name: { equals: name.trim(), mode: "insensitive" } }, select: { id: true } }).catch(() => null);
  return item?.id ?? null;
}

function changesOf(e: Row, x: Existing, categories: readonly ElsewhereCategoryOption[]): (FieldChange | null)[] {
  const name = (key: string | null) => (key ? (categories.find((c) => c.key === key)?.name ?? key) : "");
  return [
    diff("Product", x.productName, e.productName),
    e.brand ? diff("Brand", x.brand, e.brand) : null,
    e.licenceId ? diff("VIP / Tenant ID", x.licenceId, e.licenceId) : null,
    e.category ? diff("Category", name(x.category), name(e.category)) : null,
    e.quantity !== undefined ? diff("Quantity", x.quantity ?? "", e.quantity) : null,
    e.renewsOn ? diffDate("Renews on", x.renewsOn, e.renewsOn) : null,
    e.yearlyValue !== undefined && Number(x.yearlyValue ?? NaN) !== e.yearlyValue ? { field: "Value a year", from: x.yearlyValue === null ? "(empty)" : String(Number(x.yearlyValue)), to: String(e.yearlyValue) } : null,
    e.source ? diff("How we know", sourceLabel(x.source), sourceLabel(e.source)) : null,
    e.notes ? diff("Notes", x.notes, e.notes) : null,
    e.remindDays !== undefined ? diff("Reminder", reminderLabel(x.remindDays), reminderLabel(e.remindDays)) : null,
  ];
}

export const elsewhereImporter: Importer = {
  templateColumns: ["Customer", "Customer ID", "Product", "Brand", "VIP / Tenant ID", "Category", "Quantity", "Bought from", "Renews on", "Value a year", "How we know", "Reminder", "Notes"],
  // Written by the export, read by nothing here: who looks after the customer is the companies import's to say.
  extraColumns: ["Account manager"],
  headerAliases: {
    Customer: ["Company", "Company name", "Customer name", "Account name", "End customer", "End user name"],
    Product: ["Product name", "Software", "Solution"],
    Brand: ["Make", "Manufacturer", "OEM", "Publisher"],
    // The customer's own number with the maker (owner, 30 Nov 2026: "Membership Number in VIP/Tenant").
    "VIP / Tenant ID": ["VIP/Tenant", "VIP", "VIP number", "VIP ID", "Tenant ID", "Membership number", "Licence ID", "License ID", "Subscription ID", "Contract number"],
    Quantity: ["Qty", "Seats", "Licences", "Licenses", "Users"],
    "Bought from": ["Reseller", "Reseller name", "Seller", "Vendor", "Supplier", "Purchased from", "Bought through"],
    "Renews on": ["Renewal date", "Renews", "Next renewal", "Expiry date", "Expires on"],
    "Value a year": ["Yearly value", "Annual value", "Value per year"],
    Reminder: ["Remind", "Remind before"],
  },

  async plan(row, line, ctx) {
    const resolved = await resolve(row, ctx);
    if ("error" in resolved) return errorRow(line, [row.Customer, row.Product].filter(Boolean).join(": "), resolved.error);
    const e = resolved.value;
    const key = keyOf(e);
    const said = (planned: PlannedRow): PlannedRow => (e.notice ? { ...planned, notice: e.notice } : planned);
    if (!e.existing) {
      // The same product from the same seller twice in one file: which row to believe is the uploader's call.
      if (ctx.pendingKeys.has(key)) return errorRow(line, labelOf(e), `${e.productName}${e.boughtFrom ? ` from ${e.boughtFrom}` : ""} is in this file twice for ${e.company.name}.`);
      const categories = await categoriesFor(ctx);
      return said(createRow(line, key, labelOf(e), {
        Customer: e.company.name,
        Product: e.productName,
        Brand: e.brand,
        "VIP / Tenant ID": e.licenceId,
        Category: e.category ? (categories.find((c) => c.key === e.category)?.name ?? e.category) : undefined,
        Quantity: e.quantity,
        "Bought from": e.boughtFrom,
        "Renews on": e.renewsOn,
        "Value a year": e.yearlyValue,
        "How we know": sourceLabel(e.source ?? "CUSTOMER_SAID"),
        Reminder: reminderLabel(e.remindDays === undefined ? 90 : e.remindDays),
        Notes: e.notes,
      }));
    }
    return said(updateRow(line, key, labelOf(e), changesOf(e, e.existing, await categoriesFor(ctx))));
  },

  async apply(row, ctx) {
    const resolved = await resolve(row, ctx);
    if ("error" in resolved) throw new Error(resolved.error);
    const e = resolved.value;
    const fields = {
      ...(e.brand ? { brand: e.brand } : {}),
      ...(e.licenceId ? { licenceId: e.licenceId } : {}),
      ...(e.category ? { category: e.category } : {}),
      ...(e.quantity !== undefined ? { quantity: e.quantity } : {}),
      ...(e.renewsOn ? { renewsOn: e.renewsOn } : {}),
      ...(e.yearlyValue !== undefined ? { yearlyValue: new Prisma.Decimal(e.yearlyValue) } : {}),
      ...(e.source ? { source: e.source } : {}),
      ...(e.notes ? { notes: e.notes } : {}),
      ...(e.remindDays !== undefined ? { remindDays: e.remindDays } : {}),
    };
    if (e.existing) {
      const renamed = e.existing.productName !== e.productName;
      await db.installedElsewhere.update({
        where: { id: e.existing.id },
        data: { ...fields, ...(renamed ? { productName: e.productName, itemId: await itemNamed(e.productName) } : {}), updatedById: ctx.actorUserId },
      });
      return;
    }
    await db.installedElsewhere.create({
      data: {
        ...fields,
        companyId: e.company.id,
        productName: e.productName,
        boughtFrom: e.boughtFrom,
        itemId: await itemNamed(e.productName),
        createdById: ctx.actorUserId,
        updatedById: ctx.actorUserId,
      },
    });
  },
};
