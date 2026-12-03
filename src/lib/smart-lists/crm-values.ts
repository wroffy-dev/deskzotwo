import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { companyMasker } from "@/lib/companies/masking";
import { contactMasker } from "@/lib/contacts/masking";
import { STILL_THERE } from "@/lib/contacts/left";
import { designationNamesOf } from "@/lib/contacts/designations";
import { relationshipTypeLabels } from "@/lib/validation/company";
import { workspaceClock } from "@/lib/time/workspace";
import { CRM_COLUMNS, isCrmKey } from "@/lib/smart-lists/columns";
import { orderAccess } from "@/lib/authz/access";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { elsewhereExtras } from "@/lib/customers/elsewhere";
import { elsewhereCategoryOptions } from "@/lib/customers/elsewhere-categories";
import { categoryLabel, productWithBrand } from "@/lib/customers/elsewhere-rules";
import { formatCalendarDay } from "@/lib/time/zone";
import { formatCurrency } from "@/lib/utils";

/**
 * The CRM's columns of a company Smart List (owner, 30 Nov 2026 — src/lib/smart-lists/columns.ts): each company's own
 * fields and its contact person's, read now for the companies on screen — as this person may see them, masked where a
 * company list masks them (the website, the address, the GSTIN; src/lib/companies/masking.ts) and a contact's phone and
 * email masked as the Contacts list masks them (src/lib/contacts/masking.ts). Contacts' phone and email only for whoever
 * may see contacts at all.
 *
 * The contact person: the company's primary contact, else the first one added — never somebody who has left.
 *
 * Phase 2: its orders with us — only those this person may see (orderAccess), for whoever may see orders with Orders
 * switched on; live means not cancelled or rejected and not ended — and what it has installed elsewhere, which goes
 * with the company (no permission of its own, as its tab).
 */

/** The CRM columns this person may be shown. */
export async function crmColumnsFor(userId: string): Promise<string[]> {
  const [contacts, orders] = await Promise.all([can(userId, "contacts.view"), (async () => (await can(userId, "orders.view")) && (await moduleAvailableForTenant("orders")))()]);
  return CRM_COLUMNS.filter((c) => (!c.contacts || contacts) && (!c.orders || orders)).map((c) => c.key);
}

const words = (v: string) => v.charAt(0) + v.slice(1).toLowerCase().replaceAll("_", " ");

/** companyId → CRM column key → its text, for the `keys` asked about. Only companies the caller already may see. */
export async function crmValues(userId: string, companyIds: string[], keys: string[]): Promise<Record<string, Record<string, string>>> {
  const allowed = new Set(await crmColumnsFor(userId));
  const want = new Set(keys.filter((k) => isCrmKey(k) && allowed.has(k)));
  const ids = [...new Set(companyIds)].slice(0, 1000);
  const out: Record<string, Record<string, string>> = {};
  if (!want.size || !ids.length) return out;

  const companies = await db.company.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      website: true,
      stage: true,
      relationshipType: true,
      tags: true,
      employeeCount: true,
      createdAt: true,
      industry: { select: { name: true } },
      assignedTo: { select: { name: true } },
      locations: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1, select: { city: true, state: true, gstNumber: true } },
    },
  });
  const masker = await companyMasker(userId, "list", ids);
  const clock = await workspaceClock();
  for (const c of companies) {
    const shown = masker.forCompany(c.id);
    const place = c.locations[0] ? shown.location(c.locations[0]) : null;
    const row: Record<string, string> = {};
    const put = (key: string, value: string | null | undefined) => {
      if (want.has(key) && value) row[key] = value;
    };
    put("crm:city", place?.city);
    put("crm:state", place?.state);
    put("crm:gstin", place?.gstNumber);
    put("crm:website", shown.present("website", c.website));
    put("crm:caller", c.assignedTo?.name);
    put("crm:type", relationshipTypeLabels[c.relationshipType as keyof typeof relationshipTypeLabels] ?? words(c.relationshipType));
    put("crm:stage", words(c.stage));
    put("crm:industry", c.industry?.name);
    put("crm:tags", c.tags.join(", "));
    put("crm:employees", c.employeeCount ? c.employeeCount.toLocaleString("en-IN") : null);
    put("crm:since", clock.date(c.createdAt));
    out[c.id] = row;
  }

  // The contact person, when any of theirs is asked for.
  if (["crm:contact", "crm:contactDesignation", "crm:contactPhone", "crm:contactEmail"].some((k) => want.has(k))) {
    const people = await db.contact.findMany({
      where: { companyId: { in: ids }, ...STILL_THERE },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      select: { id: true, companyId: true, name: true, email: true, phone: true, designation: true },
    });
    const first = new Map<string, (typeof people)[number]>();
    for (const p of people) if (!first.has(p.companyId)) first.set(p.companyId, p);
    const chosen = [...first.values()];
    const [mask, titles] = await Promise.all([contactMasker(userId, "list", chosen.map((p) => p.id)), designationNamesOf(chosen.map((p) => p.id))]);
    for (const [companyId, p] of first) {
      const row = (out[companyId] ??= {});
      const name = mask.present(p.id, "name", p.name);
      if (want.has("crm:contact") && name) row["crm:contact"] = name;
      const title = titles[p.id] ?? (p.designation && p.designation !== "OTHER" ? words(p.designation) : "");
      if (want.has("crm:contactDesignation") && title) row["crm:contactDesignation"] = title;
      const phone = mask.present(p.id, "phone", p.phone);
      if (want.has("crm:contactPhone") && phone) row["crm:contactPhone"] = phone;
      const email = mask.present(p.id, "email", p.email);
      if (want.has("crm:contactEmail") && email) row["crm:contactEmail"] = email;
    }
  }
  // Its orders with us (phase 2): live ones — not cancelled or rejected, not ended — as this person may see orders.
  if (["crm:activeOrders", "crm:products", "crm:lastOrder", "crm:nextRenewal", "crm:orderValue"].some((k) => want.has(k))) {
    const dayStart = new Date(`${clock.today()}T00:00:00.000Z`);
    const orders = await db.companyProduct.findMany({
      where: { AND: [await orderAccess(userId, "view"), { companyId: { in: ids }, orderStatus: { notIn: ["CANCELLED", "REJECTED"] } }] },
      orderBy: { createdAt: "desc" },
      select: { companyId: true, quantity: true, unitPrice: true, createdAt: true, bookedAt: true, endDate: true, item: { select: { name: true } } },
    });
    const byCompany = new Map<string, typeof orders>();
    for (const o of orders) byCompany.set(o.companyId, [...(byCompany.get(o.companyId) ?? []), o]);
    for (const [companyId, list] of byCompany) {
      const row = (out[companyId] ??= {});
      const live = list.filter((o) => !o.endDate || o.endDate >= dayStart);
      if (want.has("crm:activeOrders") && live.length) row["crm:activeOrders"] = String(live.length);
      const names = [...new Set(live.map((o) => o.item.name))];
      if (want.has("crm:products") && names.length) row["crm:products"] = names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", ");
      const last = list.reduce<Date | null>((m, o) => {
        const at = o.bookedAt ?? o.createdAt;
        return !m || at > m ? at : m;
      }, null);
      if (want.has("crm:lastOrder") && last) row["crm:lastOrder"] = clock.date(last);
      const next = live.filter((o) => o.endDate).sort((a, b) => a.endDate!.getTime() - b.endDate!.getTime())[0];
      if (want.has("crm:nextRenewal") && next?.endDate) row["crm:nextRenewal"] = `${clock.date(next.endDate)} · ${next.item.name}`;
      const value = live.reduce((sum, o) => sum + (o.unitPrice ? Number(o.unitPrice) * o.quantity : 0), 0);
      if (want.has("crm:orderValue") && value > 0) row["crm:orderValue"] = formatCurrency(value);
    }
  }

  // What it has installed elsewhere (phase 2): every entry, the next renewal from today on.
  if (["crm:elsewhere", "crm:elsewhereCategory", "crm:elsewhereRenewal", "crm:elsewhereValue"].some((k) => want.has(k))) {
    const entries = await db.installedElsewhere.findMany({
      where: { companyId: { in: ids } },
      orderBy: [{ renewsOn: { sort: "asc", nulls: "last" } }, { productName: "asc" }],
      select: { id: true, companyId: true, productName: true, category: true, renewsOn: true, yearlyValue: true },
    });
    const [extras, categories] = await Promise.all([elsewhereExtras(entries.map((e) => e.id)), elsewhereCategoryOptions()]);
    const today = clock.today();
    const byCompany = new Map<string, typeof entries>();
    for (const e of entries) byCompany.set(e.companyId, [...(byCompany.get(e.companyId) ?? []), e]);
    for (const [companyId, list] of byCompany) {
      const row = (out[companyId] ??= {});
      const named = list.map((e) => productWithBrand(extras.get(e.id)?.brand, e.productName));
      if (want.has("crm:elsewhere")) row["crm:elsewhere"] = named.length > 3 ? `${named.slice(0, 3).join(", ")} +${named.length - 3}` : named.join(", ");
      const cats = [...new Set(list.map((e) => e.category).filter((c): c is string => !!c))].map((c) => categoryLabel(c, categories).split(" — ")[0]!);
      if (want.has("crm:elsewhereCategory") && cats.length) row["crm:elsewhereCategory"] = cats.join(", ");
      const next = list.find((e) => e.renewsOn && e.renewsOn.toISOString().slice(0, 10) >= today);
      if (want.has("crm:elsewhereRenewal") && next?.renewsOn) row["crm:elsewhereRenewal"] = `${formatCalendarDay(next.renewsOn)} · ${productWithBrand(extras.get(next.id)?.brand, next.productName)}`;
      const value = list.reduce((sum, e) => sum + (e.yearlyValue ? Number(e.yearlyValue) : 0), 0);
      if (want.has("crm:elsewhereValue") && value > 0) row["crm:elsewhereValue"] = formatCurrency(value);
    }
  }
  return out;
}
