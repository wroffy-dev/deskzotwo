import { sectionDef, type SectionType, type SiteDoc } from "@/lib/sites/studio/schema";

/**
 * Deskzo Sites' two editions of the editor (owner, 5 Dec 2026: "like Elementor has free and pro version, I want basic
 * website to have basic features of website builder and editor and pro versions for higher plans").
 *
 *   Basic — every Sites plan. The free designs; editing words, pictures and buttons on the page; adding, moving,
 *           duplicating, hiding and deleting the everyday sections; layouts and backgrounds; the site's colours, fonts,
 *           header and footer; desktop, tablet and phone previews; undo, History, private preview and publishing; up to
 *           five pages.
 *   Pro   — higher plans. Premium designs; the sections that sell and book (products, collections, routines,
 *           checkout, treatments, team, appointment booking, menu, order for pickup); settings per screen size
 *           (spacing, alignment, heading size, hiding on a phone or tablet); a section's own colours and heading font;
 *           Deskzo AI edits; up to thirty pages.
 *
 * A Basic site keeps whatever its design already has: Pro sections a design came with stay and can be edited, and
 * nothing is taken away when a plan changes. Basic only stops adding more of what is Pro — in the editor, which locks
 * those controls, and on the server, which refuses a save that adds them (`editionProblems`).
 *
 * Which plans are Pro is a plan setting: a workspace whose entitlements hold the module key `site_pro` (or every
 * module) has Pro (src/actions/site-studio.ts `siteEdition`). Registering `site_pro` for Console › Plans is the plans
 * work's, not this file's. The split itself is a proposal until the owner confirms it.
 */

export type SiteEdition = "basic" | "pro";

export const EDITION_LABEL: Record<SiteEdition, string> = { basic: "Basic", pro: "Pro" };

/** The module key a plan holds to give Pro. */
export const SITE_PRO_MODULE = "site_pro";

export const BASIC_PAGE_LIMIT = 5;

/** The sections that sell, book or show the business's catalogue: added only with Pro. */
export const PRO_SECTIONS: ReadonlySet<SectionType> = new Set<SectionType>(["productGrid", "collectionTiles", "routine", "productDetail", "checkout", "services", "team", "bookingFlow", "menu", "pickupOrder"]);

export const sectionIsPro = (type: SectionType) => PRO_SECTIONS.has(type);

/** What Pro adds, in the words the editor and the plans page use. */
export const PRO_FEATURES: readonly { key: string; label: string }[] = [
  { key: "designs", label: "Premium designs" },
  { key: "sections", label: "Shop, booking and ordering sections" },
  { key: "screens", label: "Settings for each screen size" },
  { key: "style", label: "A section's own colours and heading font" },
  { key: "ai", label: "Deskzo AI edits" },
  { key: "pages", label: "Up to 30 pages (Basic: 5)" },
];

const json = (v: unknown) => JSON.stringify(v ?? null);

/**
 * What a save adds that Basic doesn't include, in words — empty when nothing does (or the site is Pro). Compared with
 * the draft as it was, so what a design already had never counts against it.
 */
export function editionProblems(before: SiteDoc, after: SiteDoc, edition: SiteEdition): string[] {
  if (edition === "pro") return [];
  const problems = new Set<string>();
  const was = new Map(before.pages.flatMap((p) => p.sections.map((s) => [s.id, s] as const)));
  for (const page of after.pages)
    for (const s of page.sections) {
      const old = was.get(s.id);
      if (!old) {
        if (sectionIsPro(s.type)) problems.add(`${sectionDef(s.type).label} is in Pro plans.`);
        if (s.style.tablet || s.style.mobile || s.hideOn?.length) problems.add("Settings for each screen size are in Pro plans.");
        if (s.style.bg || s.style.fg || s.style.bg2 || s.style.headingFont) problems.add("A section's own colours and heading font are in Pro plans.");
        continue;
      }
      if (json(old.style.tablet) !== json(s.style.tablet) || json(old.style.mobile) !== json(s.style.mobile) || json(old.hideOn ?? []) !== json(s.hideOn ?? [])) problems.add("Settings for each screen size are in Pro plans.");
      // Taking an own colour or font away is always allowed: only setting or changing one is Pro.
      // A second colour to fade to (owner, 6 Dec 2026) is one of a section's own colours.
      for (const k of ["bg", "fg", "bg2", "headingFont"] as const) if (s.style[k] && s.style[k] !== old.style[k]) problems.add("A section's own colours and heading font are in Pro plans.");
    }
  if (after.pages.length > BASIC_PAGE_LIMIT && after.pages.length > before.pages.length) problems.add(`Basic has up to ${BASIC_PAGE_LIMIT} pages; Pro has up to 30.`);
  return [...problems];
}
