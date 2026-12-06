import type { TenantDb } from "@/lib/db";
import { formatMoney } from "@/lib/currency";
import type { MenuDiet, MenuDish, MenuSection } from "@/lib/sites/block-modules";

/**
 * The Digital menu (owner, 5 Dec 2026 — Phase 0 D): a view-only menu made of the workspace's own items. An item is on
 * it while it has a `DigitalMenuItem` row, which also says veg, non-veg or egg, and whether it's sold out for now. The
 * name, words, category and price are the item's own, so the menu never drifts from the bill.
 *
 * Shown on the website by the menu block (src/lib/sites/live-blocks.ts); kept on the Menu page (/menu). A QR code per
 * table, add-ons and ordering are Phase 1 (Menu & ordering). Every function takes the client it works on.
 */

export type MenuDb = Pick<TenantDb, "digitalMenuItem">;

export type MenuRow = {
  id: string;
  itemId: string;
  name: string;
  category: string | null;
  description: string | null;
  price: number;
  diet: MenuDiet | null;
  soldOut: boolean;
  position: number;
  /** The item is still in use; a retired one stays on the list here but never shows. */
  active: boolean;
};

/** Where an item without a category goes, last. */
export const NO_CATEGORY = "More";

/** Everything on the menu, as the Menu page lists it: by category, then position, then name. */
export async function menuRows(client: MenuDb): Promise<MenuRow[]> {
  const rows = await client.digitalMenuItem.findMany({
    select: {
      id: true,
      itemId: true,
      diet: true,
      soldOut: true,
      position: true,
      item: { select: { name: true, category: true, description: true, sellingPrice: true, active: true } },
    },
  });
  return sortRows(
    rows.map((r) => ({
      id: r.id,
      itemId: r.itemId,
      name: r.item.name,
      category: r.item.category?.trim() || null,
      description: r.item.description?.trim() || null,
      price: Number(r.item.sellingPrice),
      diet: r.diet,
      soldOut: r.soldOut,
      position: r.position,
      active: r.item.active,
    })),
  );
}

export function sortRows(rows: MenuRow[]): MenuRow[] {
  const cat = (r: MenuRow) => r.category ?? "￿";
  return [...rows].sort((a, b) => cat(a).localeCompare(cat(b)) || a.position - b.position || a.name.localeCompare(b.name));
}

/**
 * The menu as a visitor sees it: the items still in use, by category, with prices in the workspace's currency. Pure,
 * given the rows. `price` formats an amount (the workspace's currency by default).
 */
export function menuSections(rows: readonly MenuRow[], price: (amount: number) => string = (n) => formatMoney(n)): MenuSection[] {
  const sections = new Map<string, MenuDish[]>();
  for (const r of sortRows(rows.filter((x) => x.active))) {
    const key = r.category ?? NO_CATEGORY;
    const list = sections.get(key) ?? [];
    list.push({ name: r.name, description: r.description, price: r.price > 0 ? price(r.price) : null, diet: r.diet, soldOut: r.soldOut });
    sections.set(key, list);
  }
  return [...sections].map(([category, dishes]) => ({ category, dishes }));
}

/** The live menu, read now. */
export async function liveMenu(client: MenuDb): Promise<MenuSection[]> {
  return menuSections(await menuRows(client));
}
