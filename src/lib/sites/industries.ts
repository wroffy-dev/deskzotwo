/**
 * The industries Deskzo Sites' menus list (src/components/sites/chrome/nav.ts): those with designs made for them. Plain
 * data, client-safe. The pages for every kind of business, at deskzo.com/sites/for/<slug> — these and the businesses
 * no design is made for yet (owner, 6 Dec 2026) — are src/lib/sites/industry-pages, read on the server.
 */

/** The industries the Sites menus list, in the catalogue's order. `page`: its page under /sites/for, once written. */
export type SitesIndustry = { category: string; name: string; line: string; page?: string };

export const SITES_INDUSTRIES: readonly SitesIndustry[] = [
  { category: "dental", name: "Dental clinics", line: "Treatments with prices, dentists and clinic hours", page: "dental-clinics" },
  { category: "beauty", name: "Beauty and skincare", line: "Product pages, routines and a bag", page: "skincare-brands" },
  { category: "bakery", name: "Bakeries and cafés", line: "A visual menu and celebration-cake options", page: "bakeries" },
];

/**
 * Where an industry's link goes: its own page, or the template gallery filtered to it until it has one (the address
 * src/lib/sites/template-hub.ts `hubHref` makes, written out here: that module reads the catalogue, and this one is
 * client-safe).
 */
export function industryHref(i: SitesIndustry): string {
  return i.page ? `/sites/for/${i.page}` : `/sites/templates?category=${encodeURIComponent(i.category)}`;
}
