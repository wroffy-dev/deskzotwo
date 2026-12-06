"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { moduleAvailableForTenant, requireModuleAccess } from "@/lib/modules-access";
import { formatItemId } from "@/lib/order-id";
import { itemPaise } from "@/lib/sites/item-prices";
import { siteInPlan } from "@/lib/sites/workspace-sites";
import { moveSiteBooking, moveSiteOrder, siteBookings, siteOrders, type BookingFilter, type OrderFilter, type SiteBookingRow, type SiteOrderRow } from "@/lib/sites/site-orders-admin";
import { liveStudio } from "@/lib/sites/studio/store";
import type { ActionResult } from "@/actions/company";

/**
 * Website › Orders and Bookings (roadmap Phase 1, 6 Dec 2026 — src/lib/sites/site-orders-admin.ts): a website's orders
 * and appointment requests, and moving them on. `site.publish`, as Enquiries: they hold customers' names, numbers and
 * addresses, and moving one on can message the customer.
 */

const NOT_ALLOWED = "You can't manage the website's orders and bookings.";
const NOT_IN_PLAN = "This website isn't in your plan. Reload the Website page.";

async function manager(siteKey: unknown): Promise<{ ok: true; userId: string; key: string } | { ok: false; error: string }> {
  const user = await requireModuleAccess("site");
  if (!(await can(user.id, "site.publish"))) return { ok: false, error: NOT_ALLOWED };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  return { ok: true, userId: user.id, key };
}

export type OrdersView = { rows: SiteOrderRow[]; total: number; open: number };

export async function loadSiteOrders(siteKey: unknown, page: number, filter: OrderFilter): Promise<ActionResult<OrdersView>> {
  const m = await manager(siteKey);
  if (!m.ok) return m;
  return { ok: true, data: await siteOrders(m.key, page, filter === "all" ? "all" : "open") };
}

export type BookingsView = { rows: SiteBookingRow[]; total: number; waiting: number };

export async function loadSiteBookings(siteKey: unknown, page: number, filter: BookingFilter): Promise<ActionResult<BookingsView>> {
  const m = await manager(siteKey);
  if (!m.ok) return m;
  return { ok: true, data: await siteBookings(m.key, page, filter === "all" ? "all" : "upcoming") };
}

/** An order confirmed, ready, completed or cancelled. `told`: what the customer was or wasn't sent, in words. */
export async function moveOrder(siteKey: unknown, id: unknown, to: unknown): Promise<ActionResult<{ told: string | null }>> {
  const m = await manager(siteKey);
  if (!m.ok) return m;
  if (typeof id !== "string" || !id) return { ok: false, error: "That order isn't on this website any more. Reload the page." };
  // Where a pickup order is collected, for the ready message: the address the published site shows.
  const live = await liveStudio(db, m.key).catch(() => null);
  const where = live?.data.business.address.join(", ") ?? "";
  const done = await moveSiteOrder({ siteKey: m.key, id, to, userId: m.userId, where });
  if (!done.ok) return done;
  revalidatePath("/site/orders");
  revalidatePath("/site");
  return { ok: true, data: { told: done.told } };
}

/** An appointment request confirmed, declined or cancelled. */
export async function moveBooking(siteKey: unknown, id: unknown, to: unknown): Promise<ActionResult<{ told: string | null }>> {
  const m = await manager(siteKey);
  if (!m.ok) return m;
  if (typeof id !== "string" || !id) return { ok: false, error: "That request isn't on this website any more. Reload the page." };
  const done = await moveSiteBooking({ siteKey: m.key, id, to, userId: m.userId });
  if (!done.ok) return done;
  revalidatePath("/site/bookings");
  revalidatePath("/site");
  return { ok: true, data: { told: done.told } };
}

// ── Products from CRM items (Website › Business details) ────────────────────────────────────────────────────────────

export type SiteItemOption = { id: string; ref: string; name: string; sku: string; paise: number; buyable: boolean };

const ITEM_SELECT = { id: true, itemSeq: true, name: true, sku: true, sellingPrice: true, taxRatePercent: true, active: true, digitalMenuItem: { select: { soldOut: true } } } as const;

type ItemRow = { id: string; itemSeq: number; name: string; sku: string; sellingPrice: unknown; taxRatePercent: unknown; active: boolean; digitalMenuItem: { soldOut: boolean } | null };

const optionOf = (r: ItemRow): SiteItemOption => ({
  id: r.id,
  ref: formatItemId(r.itemSeq),
  name: r.name,
  sku: r.sku,
  paise: itemPaise(Number(r.sellingPrice), r.taxRatePercent === null ? null : Number(r.taxRatePercent)),
  buyable: r.active && !r.digitalMenuItem?.soldOut,
});

/** Somebody who may change the website's business data, in a plan with Items. */
async function itemReader(): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireModuleAccess("site");
  const [edit, publish] = await Promise.all([can(user.id, "site.edit"), can(user.id, "site.publish")]);
  if (!edit && !publish) return { ok: false, error: "You can't change the website's products." };
  if (!(await moduleAvailableForTenant("items"))) return { ok: false, error: "Your plan has no Items, so products keep their own prices here." };
  return { ok: true };
}

/** CRM items whose name or SKU has what was typed, to link a website product to. Active ones, the first 20 by name. */
export async function searchSiteItems(query: unknown): Promise<ActionResult<SiteItemOption[]>> {
  const ok = await itemReader();
  if (!ok.ok) return ok;
  const typed = typeof query === "string" ? query.trim().slice(0, 120) : "";
  if (typed.length < 2) return { ok: true, data: [] };
  const rows = await db.item.findMany({
    where: { active: true, OR: [{ name: { contains: typed, mode: "insensitive" } }, { sku: { contains: typed, mode: "insensitive" } }] },
    orderBy: { name: "asc" },
    take: 20,
    select: ITEM_SELECT,
  });
  return { ok: true, data: rows.map(optionOf) };
}

/** The CRM items website products are linked to, as the website prices them now. */
export async function siteItemsByIds(ids: unknown): Promise<ActionResult<SiteItemOption[]>> {
  const ok = await itemReader();
  if (!ok.ok) return ok;
  const wanted = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string" && /^[a-z0-9]{8,40}$/i.test(x)).slice(0, 300) : [];
  if (!wanted.length) return { ok: true, data: [] };
  const rows = await db.item.findMany({ where: { id: { in: wanted } }, select: ITEM_SELECT });
  return { ok: true, data: rows.map(optionOf) };
}
