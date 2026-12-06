import { DESIGNED_PAGES } from "@/lib/sites/industry-pages/designed";
import { PLANNED_PAGES } from "@/lib/sites/industry-pages/planned";
import type { IndustryPage } from "@/lib/sites/industry-pages/types";

export type { DesignedPage, IndustryPage, IndustryShowcase, NeedIcon, PlannedPage, SampleEnquiry, ShowcaseIcon } from "@/lib/sites/industry-pages/types";

/**
 * Every page under deskzo.com/sites/for (src/app/platform-site/sites/for), designed first, then the businesses no design
 * is made for yet. Server-side: the Sites menus link to the index (/sites/for) and read only
 * src/lib/sites/industries.ts, so none of these words reach a visitor's browser as script.
 */
export const INDUSTRY_PAGES: readonly IndustryPage[] = [...DESIGNED_PAGES, ...PLANNED_PAGES];

export function industryPage(slug: string): IndustryPage | null {
  return INDUSTRY_PAGES.find((p) => p.slug === slug) ?? null;
}

/** The design keys a page names, for whether any is on sale: its designs, or the closest ones to start from. */
export function pageDesigns(p: IndustryPage): string[] {
  return p.kind === "designed" ? p.designs : p.closest.map((c) => c.design);
}

/**
 * The pages a visitor can open now, from the designs on sale (`onSale`: their keys): one shown on designs while one of
 * them is; one for a business no design is made for yet while any design is (Sites is sold from this server).
 */
export function pagesShown(onSale: ReadonlySet<string>): Set<string> {
  if (!onSale.size) return new Set();
  return new Set(INDUSTRY_PAGES.filter((p) => p.kind === "planned" || p.designs.some((k) => onSale.has(k))).map((p) => p.slug));
}
