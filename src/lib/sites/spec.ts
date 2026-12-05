import type { BlockType } from "@/components/site/blocks/types";
import type { CmsIssue, PageDocument } from "@/lib/cms/types";
import { checkPageDocumentWith, PAGE_SLUG, PAGE_SLUG_MAX_DEPTH, PAGE_SLUG_MAX_LENGTH, type ValidationMode } from "@/lib/cms/validate";

/**
 * A customer's website, whole: what Deskzo Sites stores, edits, publishes and renders
 * (docs/notes/sites-plan-review.md). A template version holds one (with sample content); a site's
 * draft and each published revision hold one.
 *
 * Its pages are the marketing site's own page documents ({ title, seo, blocks }, src/lib/cms/types.ts),
 * checked by the same field specs (src/lib/cms/validate.ts) — with fewer block types, and none of the
 * things that only mean something on deskzo.com: no "sign up to Deskzo" buttons and no product previews.
 * So nothing here is HTML, every link is checked, and an image can only be one of the site's own files.
 *
 * Pure: no database and nothing server-only, so the editor can run the same checks in the browser
 * (the server always checks again).
 */

export const SPEC_VERSION = 1 as const;

/**
 * The block types a customer's site may use. The last four are a business's own (Phase 0 D, 5 Dec 2026): booking,
 * menu, plans and enquiry form, each shown only where the module behind it is installed (src/lib/sites/block-modules.ts).
 */
export const SITE_BLOCK_TYPES = ["hero", "pageHeader", "featureGrid", "richText", "imageText", "stats", "faq", "cta", "testimonial", "booking", "menu", "plans", "enquiryForm"] as const satisfies readonly BlockType[];
export type SiteBlockType = (typeof SITE_BLOCK_TYPES)[number];

/** How many pages a site may have at most, whatever its plan says (the plan's own limit is checked by the caller). */
export const MAX_SITE_PAGES = 50;

export const SITE_FONTS = ["inter", "serif", "rounded"] as const;
export type SiteFont = (typeof SITE_FONTS)[number];

export type SiteTheme = {
  /** The brand colour: buttons, links, headings' accents. "#rrggbb". */
  accent: string;
  font: SiteFont;
};

export type SitePage = {
  /** "home" for the front page; otherwise its address on the site, PAGE_SLUG ("treatments", "about/team"). */
  slug: string;
  /** Shown in the header menu, in the order of the pages. */
  inNav: boolean;
  doc: PageDocument;
};

export type WebsiteSpec = {
  v: typeof SPEC_VERSION;
  /** The business's name, as the header and the page titles show it. */
  name: string;
  theme: SiteTheme;
  pages: SitePage[];
};

export type SpecChecked = { ok: true; value: WebsiteSpec; media: string[] } | { ok: false; issues: CmsIssue[]; media: string[] };

const HEX = /^#[0-9a-f]{6}$/;
const CONTROL = /[\u0000-\u001f\u007f]/g;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A page's address problem, or null: the front page is "home"; others are lower-case words and hyphens. */
export function sitePageSlugProblem(slug: string): string | null {
  if (slug === "home") return null;
  if (!slug) return "Give the page an address.";
  if (slug.length > PAGE_SLUG_MAX_LENGTH) return `An address is at most ${PAGE_SLUG_MAX_LENGTH} characters.`;
  if (!PAGE_SLUG.test(slug)) return "Use lower-case letters, numbers and hyphens, with / between levels.";
  if (slug.split("/").length > PAGE_SLUG_MAX_DEPTH) return `An address has at most ${PAGE_SLUG_MAX_DEPTH} levels.`;
  if (slug.split("/")[0] === "media" || slug.split("/")[0] === "preview") return "This address is used by the site itself.";
  return null;
}

/**
 * Anything left in a checked page that belongs to deskzo.com only: a button that signs somebody up to
 * Deskzo, or a picture of Deskzo's own product. The field specs allow both (the marketing site uses them).
 */
function platformOnlyIssues(value: unknown, path: string, out: CmsIssue[], blockId?: string): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => platformOnlyIssues(v, `${path}[${i}]`, out, blockId));
    return;
  }
  if (!isObj(value)) return;
  const inBlock = typeof value.id === "string" && typeof value.type === "string" && isObj(value.props) ? value.id : blockId;
  if (value.kind === "signup") out.push({ path, message: "A button here must be a link.", ...(inBlock ? { blockId: inBlock } : {}) });
  if (value.kind === "preview") out.push({ path, message: "Use one of your own images here.", ...(inBlock ? { blockId: inBlock } : {}) });
  for (const [k, v] of Object.entries(value)) {
    if (k === "previewTabs" && Array.isArray(v) && v.length) out.push({ path: `${path}.${k}`, message: "Product previews can't be used on your site.", ...(inBlock ? { blockId: inBlock } : {}) });
    else platformOnlyIssues(v, path ? `${path}.${k}` : k, out, inBlock);
  }
}

/**
 * Checks a whole website. "draft" lets half-written blocks through (autosave); "publish" asks for
 * everything a live site needs. Unknown fields are dropped and text cleaned, as the CMS does.
 * `media` lists every "/media/<id>" the site uses — the caller checks they are this site's own files.
 */
export function checkWebsiteSpec(input: unknown, mode: ValidationMode): SpecChecked {
  const issues: CmsIssue[] = [];
  const media = new Set<string>();
  if (!isObj(input)) return { ok: false, issues: [{ path: "", message: "Not a website." }], media: [] };
  if (input.v !== SPEC_VERSION) issues.push({ path: "v", message: "This website was saved by a newer or older editor." });

  const name = typeof input.name === "string" ? input.name.replace(CONTROL, "").trim().slice(0, 120) : "";
  if (!name && mode === "publish") issues.push({ path: "name", message: "Give the site a name." });

  const rawTheme = isObj(input.theme) ? input.theme : {};
  const accent = typeof rawTheme.accent === "string" ? rawTheme.accent.trim().toLowerCase() : "";
  if (!HEX.test(accent)) issues.push({ path: "theme.accent", message: "Pick a colour." });
  const font = (SITE_FONTS as readonly string[]).includes(rawTheme.font as string) ? (rawTheme.font as SiteFont) : "inter";

  const rawPages = Array.isArray(input.pages) ? input.pages : [];
  if (!Array.isArray(input.pages)) issues.push({ path: "pages", message: "A website needs pages." });
  if (rawPages.length > MAX_SITE_PAGES) issues.push({ path: "pages", message: `A site has at most ${MAX_SITE_PAGES} pages.` });

  const pages: SitePage[] = [];
  const slugs = new Set<string>();
  rawPages.slice(0, MAX_SITE_PAGES).forEach((raw, i) => {
    const p = `pages[${i}]`;
    const page = isObj(raw) ? raw : {};
    const slug = typeof page.slug === "string" ? page.slug.trim().toLowerCase() : "";
    const slugProblem = sitePageSlugProblem(slug);
    if (slugProblem) issues.push({ path: `${p}.slug`, message: slugProblem });
    else if (slugs.has(slug)) issues.push({ path: `${p}.slug`, message: "Two pages have this address." });
    slugs.add(slug);
    const checked = checkPageDocumentWith(page.doc, mode, SITE_BLOCK_TYPES);
    for (const id of checked.media) media.add(id);
    if (!checked.ok) {
      for (const it of checked.issues) issues.push({ ...it, path: it.path ? `${p}.doc.${it.path}` : `${p}.doc` });
      return;
    }
    platformOnlyIssues(checked.value.blocks, `${p}.doc.blocks`, issues);
    pages.push({ slug, inNav: page.inNav !== false, doc: checked.value });
  });
  if (!slugs.has("home")) issues.push({ path: "pages", message: "A website needs a front page (home)." });

  const value: WebsiteSpec = { v: SPEC_VERSION, name, theme: { accent, font }, pages };
  return issues.length ? { ok: false, issues, media: [...media] } : { ok: true, value, media: [...media] };
}

/** The page at `slug` ("" and "home" are the front page), or null. */
export function pageAt(spec: WebsiteSpec, slug: string): SitePage | null {
  const want = slug.replace(/^\/+|\/+$/g, "").toLowerCase() || "home";
  return spec.pages.find((p) => p.slug === want) ?? null;
}

/** The header menu: the pages marked for it, front page first. */
export function navOf(spec: WebsiteSpec): { label: string; href: string }[] {
  const pages = spec.pages.filter((p) => p.inNav);
  pages.sort((a, b) => (a.slug === "home" ? -1 : b.slug === "home" ? 1 : 0));
  return pages.map((p) => ({ label: p.doc.title, href: p.slug === "home" ? "/" : `/${p.slug}` }));
}
