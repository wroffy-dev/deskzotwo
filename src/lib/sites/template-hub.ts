import { cache } from "react";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { catalogueCards, type CatalogueCard } from "@/lib/sites/catalogue";

/**
 * deskzo.com/sites/templates — every design on sale in one place, to browse, search and filter (the owner, 6 Dec 2026:
 * "this kind of template page", after a hosting company's template gallery). It reads the same catalogue as
 * deskzo.com/sites (`catalogueCards`): only categories and designs on sale, each at its newest published version, and a
 * version that no longer passes its checks is left out. Nothing here writes.
 */

export type HubDesign = CatalogueCard & { category: { key: string; name: string } };
export type HubIndustry = { key: string; name: string; designs: HubDesign[] };
export type HubTier = "FREE" | "PREMIUM";
export type HubFilter = { q: string; industry: string | null; tier: HubTier | null };

/** The longest search kept: anything past it is cut off, not refused. */
export const HUB_QUERY_MAX = 80;

/** The industries with a design on sale, in the catalogue's order, each design knowing its industry. Read once a request. */
export const templateHub = cache(async (): Promise<HubIndustry[]> => {
  if (!controlConfigured()) return [];
  const categories = await catalogueCards(controlDb()).catch(() => []);
  return categories
    .filter((c) => c.templates.length)
    .map((c) => ({ key: c.key, name: c.name, designs: c.templates.map((t) => ({ ...t, category: { key: c.key, name: c.name } })) }));
});

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : Array.isArray(v) ? (v[0] ?? "") : "");

/** The page's filters from its address (`?q=`, `?category=`, `?tier=free|premium`); an industry that isn't on sale is no filter. */
export function hubFilter(query: Record<string, string | string[] | undefined>, industries: HubIndustry[]): HubFilter {
  const q = one(query.q).replace(/\s+/g, " ").trim().slice(0, HUB_QUERY_MAX);
  const wanted = one(query.category);
  const tier = one(query.tier).toLowerCase();
  return {
    q,
    industry: industries.some((i) => i.key === wanted) ? wanted : null,
    tier: tier === "free" ? "FREE" : tier === "premium" ? "PREMIUM" : null,
  };
}

/** The page's address with these filters; one left out is off. */
export function hubHref(f: Partial<HubFilter> = {}): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.industry) p.set("category", f.industry);
  if (f.tier) p.set("tier", f.tier.toLowerCase());
  const s = p.toString();
  return `/sites/templates${s ? `?${s}` : ""}`;
}

/** Lower case, without accents, so "cafe" finds "cafés". */
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** What a search looks through: the design's name, summary, industry, its front page's heading, and what it lets visitors do. */
function haystack(d: HubDesign): string {
  return fold([d.name, d.summary, d.category.name, d.headline, d.action ?? "", ...d.highlights, ...(d.studio?.abilities ?? []), d.tier === "FREE" ? "free" : "premium"].join(" "));
}

/** Whether a design has every word of the search in it. An empty search matches everything. */
export function matchesSearch(d: HubDesign, q: string): boolean {
  const words = fold(q).split(" ").filter(Boolean);
  if (!words.length) return true;
  const text = haystack(d);
  return words.every((w) => text.includes(w));
}

/** The designs that pass every filter, in the catalogue's order. */
export function filterDesigns(industries: HubIndustry[], f: HubFilter): HubDesign[] {
  return industries
    .filter((i) => !f.industry || i.key === f.industry)
    .flatMap((i) => i.designs)
    .filter((d) => (!f.tier || d.tier === f.tier) && matchesSearch(d, f.q));
}

/**
 * The designs the page opens with, at most `n`: one from each industry in turn, so every industry is in it, and within
 * an industry the editor's designs (version 2) before the older ones.
 */
export function featuredDesigns(industries: HubIndustry[], n = 6): HubDesign[] {
  const queues = industries.map((i) => [...i.designs.filter((d) => d.studio), ...i.designs.filter((d) => !d.studio)]);
  const out: HubDesign[] = [];
  for (let round = 0; out.length < n && queues.some((q) => q.length > round); round++) {
    for (const q of queues) if (q[round] && out.length < n) out.push(q[round]);
  }
  return out;
}
