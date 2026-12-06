import type { Metadata } from "next";
import { AI_SEARCH_AGENTS, AI_TRAINING_AGENTS, closedRobotsRules, SEO_AGENTS, type RobotsRule } from "@/lib/seo/crawlers";
import { rupees, type Product, type SiteData } from "@/lib/sites/studio/data";
import { mediaPath, pageHref, type DocPage, type ImageRef, type Section, type SiteDoc } from "@/lib/sites/studio/schema";

/**
 * What search engines and AI answer engines read on a published version-2 site (owner, 5 Dec 2026: "SEO + GEO + AEO
 * ready and as per Google guidelines"):
 *
 *   · each page's title, description, canonical address, Open Graph and card tags (`studioMetadata`);
 *   · structured data as JSON-LD, built from what the page itself shows (Google's rule: markup describes visible
 *     content) — the business as its own kind (Dentist, Bakery, Store) with address, phone and opening hours; the site;
 *     breadcrumbs; a product with its price and stock on its page; the questions and answers of a page's FAQ sections
 *     (`studioJsonLd`);
 *   · /sitemap.xml, /robots.txt and /llms.txt (a plain summary for AI assistants: what the business is, where, when
 *     it's open, its pages, what it sells or treats, and its answers) — `studioSitemap`, `siteRobotsRules`, `studioLlms`.
 *
 * A site still on its design's sample details (`data.sample`) is never indexed: its pages say noindex, its robots.txt
 * disallows everything and its sitemap is empty, so made-up details never reach a search engine. Nothing here invents
 * a fact: no ratings, reviews or prices that the page doesn't show.
 */

export type SiteAddress = { origin: string };

const BUSINESS_TYPE: Record<SiteDoc["vertical"], string> = { clinic: "Dentist", bakery: "Bakery", store: "Store" };
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The words a page leads with: its first section's heading and text, for a description it doesn't have. */
function leadText(page: DocPage): string {
  const first = page.sections.find((s) => !s.hidden);
  if (!first) return "";
  return [str(first.props.body), str(first.props.intro), str(first.props.text)].find(Boolean) ?? "";
}

/**
 * A picture's full address, for link previews and structured data: an uploaded picture on the site's own host, or the
 * business's https picture. Drawings have none: they're the design's, not the business's.
 */
export function pictureUrl(origin: string, image: ImageRef | null | undefined): string | null {
  if (!image) return null;
  if (image.media) return `${origin}${mediaPath(image.media)}`;
  return image.src ?? null;
}

const asImage = (v: unknown): ImageRef | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as ImageRef) : null);

/** The picture a link to the page shows: the product's, else the page's first own picture, else the logo. */
function shareImage(doc: SiteDoc, page: DocPage, product: Product | null, origin: string): string | null {
  const candidates: (ImageRef | null | undefined)[] = [product?.image];
  for (const s of page.sections) if (!s.hidden) candidates.push(asImage(s.props.image), s.style.bgImage);
  candidates.push(doc.chrome.header.logo);
  for (const c of candidates) {
    const url = pictureUrl(origin, c);
    if (url) return url;
  }
  return null;
}

/** The sections that list the business's products: a product's breadcrumb goes through the page that has one. */
const LISTS_PRODUCTS: ReadonlySet<string> = new Set(["productGrid", "collectionTiles", "menu"]);

/** A sentence that ends as one: "No white cast" → "No white cast." */
const sentence = (s: string) => (s && !/[.!?…]$/.test(s) ? `${s}.` : s);

/** Each part of an address once, in order: an area already in the street lines isn't said twice. */
function addressParts(b: SiteData["business"]): string[] {
  const parts = [...b.address.flatMap((line) => line.split(",")), b.area, b.city].map((p) => p.trim()).filter(Boolean);
  return parts.filter((p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i);
}

/**
 * A page with nothing for a search engine: the bag and checkout. Google asks for such pages to be kept out of its
 * index; they stay reachable, are left out of the sitemap and llms.txt, and say noindex.
 */
export const transactionalPage = (page: Pick<DocPage, "sections">) => page.sections.some((s) => s.type === "checkout");

export function pageUrl(origin: string, page: Pick<DocPage, "slug">, product?: Pick<Product, "slug"> | null): string {
  return `${origin}${product ? `/${page.slug}/${product.slug}` : pageHref(page)}`;
}

export function studioMetadata(doc: SiteDoc, data: SiteData, page: DocPage, product: Product | null, at: SiteAddress, opts: { searchHidden?: boolean } = {}): Metadata {
  const pageTitle = product ? product.name : page.seo.title || page.title;
  const title = page.slug === "home" ? `${doc.name} · ${pageTitle}` : `${pageTitle} · ${doc.name}`;
  const description = clip(product ? product.tagline || str(product.description[0]) : page.seo.description || leadText(page) || doc.chrome.footer.blurb, 160) || undefined;
  const url = pageUrl(at.origin, page, product);
  // Kept out of search engines by Website › Settings, as a site still on its sample details is.
  const indexed = !data.sample && !opts.searchHidden && !transactionalPage(page);
  const image = shareImage(doc, page, product, at.origin);
  // The site's own icon (owner, 6 Dec 2026); none at all rather than Deskzo's, which isn't the business's.
  const icon = doc.icon?.media ? mediaPath(doc.icon.media) : null;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    robots: !indexed ? { index: false, follow: !data.sample } : { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } },
    openGraph: { type: "website", url, title: pageTitle, description, siteName: doc.name, locale: "en_IN", ...(image ? { images: [{ url: image }] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title: pageTitle, description, ...(image ? { images: [image] } : {}) },
    formatDetection: { telephone: true, address: true, email: true },
    icons: icon ? { icon: [{ url: icon }], apple: [{ url: icon }] } : [],
  };
}

/** "08:00" → "08:00"; a business's hours as schema.org's OpeningHoursSpecification, one per day. */
function openingHours(data: SiteData) {
  return data.hours.map((h) => ({ "@type": "OpeningHoursSpecification", dayOfWeek: `https://schema.org/${DAY_NAMES[h.day]}`, opens: h.open, closes: h.close }));
}

function faqItems(sections: readonly Section[]): { q: string; a: string }[] {
  return sections
    .filter((s) => s.type === "faq" && !s.hidden)
    .flatMap((s) => (Array.isArray(s.props.items) ? (s.props.items as { q?: unknown; a?: unknown }[]) : []))
    .map((i) => ({ q: str(i.q), a: str(i.a) }))
    .filter((i) => i.q && i.a);
}

/** The JSON-LD for a page: an array of schema.org objects, from what the site shows. */
export function studioJsonLd(doc: SiteDoc, data: SiteData, page: DocPage, product: Product | null, at: SiteAddress): Record<string, unknown>[] {
  const home = `${at.origin}/`;
  const businessId = `${home}#business`;
  const b = data.business;
  const street = b.address.filter(Boolean).join(", ");
  const business: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": BUSINESS_TYPE[doc.vertical],
    "@id": businessId,
    name: doc.name,
    url: home,
    ...(doc.chrome.footer.blurb ? { description: doc.chrome.footer.blurb } : {}),
    ...(pictureUrl(at.origin, doc.chrome.header.logo) ? { logo: pictureUrl(at.origin, doc.chrome.header.logo) } : {}),
    ...(b.phone ? { telephone: b.phone } : {}),
    ...(b.email ? { email: b.email } : {}),
    ...(street || b.city ? { address: { "@type": "PostalAddress", ...(street ? { streetAddress: street } : {}), ...(b.area ? { addressLocality: b.city ? `${b.area}, ${b.city}` : b.area } : b.city ? { addressLocality: b.city } : {}), addressCountry: "IN" } } : {}),
    ...(data.hours.length ? { openingHoursSpecification: openingHours(data) } : {}),
    currenciesAccepted: data.currency,
  };
  const out: Record<string, unknown>[] = [];
  if (page.slug === "home") {
    out.push(business, { "@context": "https://schema.org", "@type": "WebSite", "@id": `${home}#website`, name: doc.name, url: home, inLanguage: "en-IN", publisher: { "@id": businessId } });
  } else {
    // A product's page has no address of its own without the product, so its middle step is the page that lists them.
    const listing = product ? doc.pages.find((p) => p.kind === "standard" && p.slug !== "home" && p.sections.some((s) => !s.hidden && LISTS_PRODUCTS.has(s.type))) : page;
    const crumbs = [{ name: doc.name, item: home }, ...(listing ? [{ name: listing.title, item: pageUrl(at.origin, listing) }] : [])];
    if (product) crumbs.push({ name: product.name, item: pageUrl(at.origin, page, product) });
    out.push({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.item })) });
  }
  if (product) {
    out.push({
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.name,
      description: [sentence(product.tagline), ...product.description].filter(Boolean).join(" "),
      ...(pictureUrl(at.origin, product.image) ? { image: pictureUrl(at.origin, product.image) } : {}),
      brand: { "@type": "Brand", name: doc.name },
      offers: {
        "@type": "Offer",
        url: pageUrl(at.origin, page, product),
        priceCurrency: data.currency,
        price: (product.price / 100).toFixed(2),
        availability: product.available ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        seller: { "@id": businessId },
      },
    });
  }
  const faqs = faqItems(page.sections);
  if (faqs.length) out.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) });
  return out;
}

/** JSON for inside a <script> tag: nothing in it can close the tag or open a comment. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Every page a visitor can reach but checkout, and each product's page, for /sitemap.xml. Empty while the details are samples. */
export function studioSitemap(doc: SiteDoc, data: SiteData, at: SiteAddress, publishedAt: Date, opts: { searchHidden?: boolean } = {}): string {
  const urls: string[] = [];
  if (!data.sample && !opts.searchHidden) {
    for (const p of doc.pages) {
      if (transactionalPage(p)) continue;
      if (p.kind === "product") for (const prod of data.products) urls.push(pageUrl(at.origin, p, prod));
      else urls.push(pageUrl(at.origin, p));
    }
  }
  const lastmod = publishedAt.toISOString();
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${xml(u)}</loc><lastmod>${lastmod}</lastmod></url>`).join("\n")}\n</urlset>\n`;
}

/**
 * /robots.txt on a published site, as Next's robots route takes it (src/app/robots.ts answers it on every host, since
 * the proxy leaves robots.txt alone). The same terms as deskzo.com's own site (owner decision S-D2,
 * src/lib/seo/crawlers.ts): search engines and AI search crawlers may read every page, AI training crawlers and SEO
 * tools' crawlers may not. A version-2 site names its sitemap. Shut to everybody while it still shows its design's
 * sample details, so made-up details are never fetched to be indexed.
 */
export function siteRobotsRules(site: { sample: boolean; origin: string; sitemap: boolean }): { rules: RobotsRule[]; sitemap?: string } {
  if (site.sample) return { rules: closedRobotsRules() };
  const rules: RobotsRule[] = [
    { userAgent: "*", allow: "/" },
    { userAgent: [...AI_SEARCH_AGENTS], allow: "/" },
    { userAgent: [...AI_TRAINING_AGENTS], disallow: "/" },
    { userAgent: [...SEO_AGENTS], disallow: "/" },
  ];
  return site.sitemap ? { rules, sitemap: `${site.origin}/sitemap.xml` } : { rules };
}

/** /llms.txt (llmstxt.org): what the business is, where and when, its pages, what it offers, and its answers. */
export function studioLlms(doc: SiteDoc, data: SiteData, at: SiteAddress): string {
  if (data.sample) return `# ${doc.name}\n\n> This site still shows its design's sample details. Nothing here describes a real business yet.\n`;
  const b = data.business;
  const lines: string[] = [`# ${doc.name}`, ""];
  const about = doc.chrome.footer.blurb || doc.pages.find((p) => p.slug === "home")?.seo.description || "";
  if (about) lines.push(`> ${about}`, "");
  const contact = [
    addressParts(b).length ? `- Address: ${addressParts(b).join(", ")}` : "",
    b.phone ? `- Phone: ${b.phone}` : "",
    b.email ? `- Email: ${b.email}` : "",
    data.hours.length ? `- Open: ${data.hours.map((h) => `${DAY_NAMES[h.day]} ${h.open}–${h.close}`).join("; ")}` : "",
    b.directions ? `- Getting here: ${b.directions}` : "",
  ].filter(Boolean);
  if (contact.length) lines.push("## Contact", ...contact, "");
  const pages = doc.pages.filter((p) => p.kind === "standard" && !transactionalPage(p));
  lines.push("## Pages", ...pages.map((p) => `- [${p.title}](${pageUrl(at.origin, p)})${p.seo.description ? `: ${p.seo.description}` : ""}`), "");
  const productPage = doc.pages.find((p) => p.kind === "product");
  if (data.products.length && productPage) lines.push(doc.vertical === "bakery" ? "## Menu" : "## Products", ...data.products.map((p) => `- [${p.name}](${pageUrl(at.origin, productPage, p)}): ${sentence(p.tagline)} From ${rupees(p.price)}.${p.available ? "" : " Not available right now."}`), "");
  if (data.services.length) lines.push("## Treatments", ...data.services.map((s) => `- ${s.name}: ${s.summary}${s.priceFrom !== null ? ` From ${rupees(s.priceFrom)}.` : ""}`), "");
  if (data.people.length) lines.push("## People", ...data.people.map((p) => `- ${p.name}, ${p.role}${p.qualifications ? ` (${p.qualifications})` : ""}`), "");
  const faqs = doc.pages.flatMap((p) => faqItems(p.sections));
  if (faqs.length) lines.push("## Questions", ...faqs.map((f) => `- ${f.q} ${f.a}`), "");
  return `${lines.join("\n").trim()}\n`;
}
