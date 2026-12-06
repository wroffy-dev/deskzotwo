import type { SiteBlockType } from "@/lib/sites/spec";

/**
 * The module behind each of a business website's own blocks (Phase 0 D, 5 Dec 2026), and what such a block draws on
 * when the page is shown. A block whose module isn't installed in the workspace is left out of the live site, and the
 * editor doesn't offer it — so a software reseller's site, which installs none of them, looks and edits as before.
 *
 *   · booking     → Reservations (Phase 0 B): the public reservation page, /reserve/<page>, on the workspace's CRM address.
 *   · menu        → Digital menu (src/lib/digital-menu): the items on the menu, by category.
 *   · enquiryForm → Forms & Events: one of the workspace's forms, /forms/<form>, whose answers make leads as always.
 *   · plans       → none yet: written in the block, until a Memberships module holds plans of its own.
 *
 * Pure: the editor, the renderer and the server all read it.
 */

export const SITE_BLOCK_MODULE: Partial<Record<SiteBlockType, string>> = {
  booking: "reservations",
  menu: "digital_menu",
  enquiryForm: "forms",
};

/** The module's name, for "Install Reservations from Settings › Marketplace". */
export const BLOCK_MODULE_LABEL: Record<string, string> = {
  reservations: "Reservations",
  digital_menu: "Digital menu",
  forms: "Forms & Events",
};

/** The module behind a block, or null when it needs none. */
export function blockModule(type: string): string | null {
  return SITE_BLOCK_MODULE[type as SiteBlockType] ?? null;
}

/** Whether a block shows, given the modules installed in the workspace (in its plan and switched on). */
export function blockShown(type: string, installed: ReadonlySet<string>): boolean {
  const key = blockModule(type);
  return !key || installed.has(key);
}

/** A reservation page's or a form's address (the part after /reserve/ or /forms/): lower-case words and hyphens. */
export const PAGE_ADDRESS = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// ─── What a page's live blocks draw on, read when it is shown (src/lib/sites/live-blocks.ts) ───────────────────

export type MenuDiet = "VEG" | "NON_VEG" | "EGG";

export type MenuDish = { name: string; description: string | null; price: string | null; diet: MenuDiet | null; soldOut: boolean };

export type MenuSection = { category: string; dishes: MenuDish[] };

export type SiteLive = {
  /** The workspace's own CRM address ("https://acme.deskzo.com"): the pages a site frames or links to are there. */
  origin: string;
  /** The modules behind the blocks that are installed. */
  installed: string[];
  /** The Digital menu as it is now, every category on it, in order; null where it isn't installed. */
  menu: MenuSection[] | null;
  /** The forms a block may show — open, on a public link — by address, with their names. */
  forms: Record<string, string>;
  /** The reservation pages a section may link to or show — active — by address, with their titles. Read for version-2
   *  sites only (studioLive); absent elsewhere. */
  reservationPages?: Record<string, string>;
};

/** The words for a dish's mark, as Indian menus print them. */
export const DIET_LABEL: Record<MenuDiet, string> = { VEG: "Veg", NON_VEG: "Non-veg", EGG: "Contains egg" };

/**
 * The sections a menu block shows: only `categories`, in that order, when it names any (matched without regard to
 * case); every one otherwise. Sold-out dishes stay, marked, unless `hideSoldOut`; a section left empty goes.
 */
export function sectionsForBlock(menu: readonly MenuSection[], opts: { categories?: readonly string[]; hideSoldOut?: boolean }): MenuSection[] {
  const wanted = (opts.categories ?? []).map((c) => c.trim().toLowerCase()).filter(Boolean);
  const picked = wanted.length ? wanted.flatMap((w) => menu.filter((s) => s.category.toLowerCase() === w)) : [...menu];
  return picked.map((s) => ({ ...s, dishes: opts.hideSoldOut ? s.dishes.filter((d) => !d.soldOut) : s.dishes })).filter((s) => s.dishes.length > 0);
}
