import type { FieldDef, SectionDef } from "@/lib/sites/studio/schema";

/**
 * A business's own sections on a version-2 site (Phase 0 D, 6 Dec 2026): each shows what one of its Deskzo modules
 * holds, read when the page is drawn (src/lib/sites/live-blocks.ts `studioLive`). A section whose module isn't
 * installed (in the plan and switched on) isn't offered in the editor's library and is left out of the live site, so the
 * site of a business without them edits and looks as before.
 *
 *   · reservation → Reservations: a button to, or a frame of, a reservation page — /reserve/<page> on the
 *                   workspace's own address (src/app/(public)/reserve).
 *   · digitalMenu → Digital menu: the items on the menu now, by category, with veg, non-veg or egg, prices and what is
 *                   sold out (src/lib/digital-menu). The studio's own `menu` is the site's product list; this is the
 *                   restaurant's menu from its items, so the website and the bill always agree.
 *
 * The first editor's plans and enquiry form are the studio's own `priceTable` and `enquiryForm`, so they aren't here.
 *
 * Kept apart from schema.ts, whose `SECTIONS` spreads these in. Pure, and only types from schema.ts, so no cycle runs.
 */

const L = (...pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));
const eyebrow: FieldDef = { key: "eyebrow", label: "Small label above", kind: "text", max: 60 };
const heading: FieldDef = { key: "heading", label: "Heading", kind: "text", max: 140 };
const intro: FieldDef = { key: "intro", label: "Introduction", kind: "text", max: 400, multiline: true };

export const BUSINESS_SECTIONS = {
  reservation: {
    type: "reservation",
    label: "Reservations",
    description: "A table or a room, booked on your reservation page from Reservations: a button to it, or the page itself here.",
    group: "Your modules",
    single: true,
    fields: [
      eyebrow,
      heading,
      intro,
      { key: "page", label: "Reservation page", kind: "text", max: 80, pick: "reservationPage", help: "One of your open pages from Reservations › Tables & pages." },
      { key: "display", label: "Shown as", kind: "select", options: L(["button", "A button to the page"], ["embed", "The page itself, here"]) },
      { key: "label", label: "Button words", kind: "text", max: 40 },
      { key: "note", label: "A line under it", kind: "text", max: 240 },
    ],
    layouts: L(["card", "In a card"], ["plain", "On the page"]),
    fresh: () => ({ eyebrow: "", heading: "Book a table", intro: "", page: "", display: "button", label: "Book a table", note: "" }),
  },
  digitalMenu: {
    type: "digitalMenu",
    label: "Digital menu",
    description: "Your menu from Digital menu: dishes by category, marked veg, non-veg or egg, with prices and what's sold out today.",
    group: "Your modules",
    fields: [
      eyebrow,
      heading,
      intro,
      { key: "categories", label: "Only these categories, in this order", kind: "lines", itemLabel: "category", oneLine: true, max: 80, maxItems: 30, help: "Named as in Digital menu. Leave it empty for the whole menu." },
      { key: "hidePrices", label: "Leave prices off", kind: "toggle" },
      { key: "hideSoldOut", label: "Leave out sold-out dishes", kind: "toggle" },
      { key: "note", label: "Small print", kind: "text", max: 240 },
    ],
    layouts: L(["columns", "Two columns"], ["list", "One column"]),
    fresh: () => ({ eyebrow: "", heading: "Our menu", intro: "", categories: [], hidePrices: false, hideSoldOut: false, note: "" }),
  },
} as const satisfies Record<string, SectionDef>;

/** The module behind each: the keys src/lib/modules.ts registers. */
export const BUSINESS_SECTION_MODULE: Readonly<Record<string, string>> = { reservation: "reservations", digitalMenu: "digital_menu" };

/** The module a section needs, or null for every other section. */
export const sectionModule = (type: string): string | null => BUSINESS_SECTION_MODULE[type] ?? null;

/** Whether a section is offered, and shown, given the modules installed in the workspace. */
export const sectionInstalled = (type: string, installed: ReadonlySet<string> | readonly string[]): boolean => {
  const key = sectionModule(type);
  if (!key) return true;
  return Array.isArray(installed) ? installed.includes(key) : (installed as ReadonlySet<string>).has(key);
};
