import "./studio.css";
import { productBySlug, type Product, type SiteData } from "@/lib/sites/studio/data";
import { resolvePath, type DocPage, type SiteDoc } from "@/lib/sites/studio/schema";
import { FONT_VARIABLES, SYSTEM_FONT_VARS } from "@/components/sites/studio/fonts";
import { rootVars, toneVars } from "@/components/sites/studio/style";
import { DemoProvider, type SiteMode } from "@/components/sites/studio/demo/store";
import { SectionView } from "@/components/sites/studio/sections";
import { PhoneBar, SiteFooter, SiteHeader } from "@/components/sites/studio/chrome";
import type { Ctx } from "@/components/sites/studio/ui";
import type { SiteLive } from "@/lib/sites/block-modules";

/**
 * A version-2 website, whole: header, the page's sections, footer, and the bag or the phone bar. The same component
 * draws the published site (src/app/site-public), a design's preview, the owner's private preview and the editor's
 * canvas, so what the owner edits is what visitors get.
 *
 * Screen sizes are read from the width of the site's own box (CSS container queries), so a phone-sized frame lays
 * the site out as a phone wherever it is shown.
 */

export type StudioPage = { page: DocPage; product: Product | null };

/** The page (and product) a path shows, or null for a page the site doesn't have. */
export function studioPage(doc: SiteDoc, data: SiteData, path: string): StudioPage | null {
  const found = resolvePath(doc, path);
  if (!found) return null;
  if (found.page.kind !== "product") return { page: found.page, product: null };
  const product = found.productSlug ? productBySlug(data, found.productSlug) : null;
  return product ? { page: found.page, product } : null;
}

/** A page's title and description for the browser tab and search engines. */
export function studioMeta(doc: SiteDoc, at: StudioPage): { title: string; description: string } {
  if (at.product) return { title: `${at.product.name} · ${doc.name}`, description: at.product.tagline || at.page.seo.description };
  const title = at.page.seo.title || at.page.title;
  return { title: at.page.slug === "home" ? `${doc.name} · ${title}` : `${title} · ${doc.name}`, description: at.page.seo.description };
}

export function StudioSite({
  doc,
  data,
  at,
  mode,
  base = "",
  storeKey,
  editing = false,
  business = null,
  className = "",
}: {
  doc: SiteDoc;
  data: SiteData;
  at: StudioPage;
  mode: SiteMode;
  /** Where the site's own paths start when it is shown inside a preview. */
  base?: string;
  /** Where the visitor's bag is kept in the tab (one per site or design). */
  storeKey: string;
  editing?: boolean;
  /** What the workspace's modules hold now (src/lib/sites/live-blocks.ts `studioLive`): none on a design's picture. */
  business?: SiteLive | null;
  className?: string;
}) {
  const productPage = doc.pages.find((p) => p.kind === "product");
  const product = at.product ?? (at.page.kind === "product" ? (data.products[0] ?? null) : null);
  const c: Ctx = { doc, data, page: at.page, product, mode, base, editing, productBase: productPage ? `/${productPage.slug}` : "/products", business };
  const shown = at.page.sections.filter((s) => editing || !s.hidden);
  const firstId = shown[0]?.id;
  return (
    <div
      className={`studio-root studio-tone ${FONT_VARIABLES} @container relative flex min-h-full flex-col ${className}`}
      style={{ ...SYSTEM_FONT_VARS, ...rootVars(doc), ...toneVars(doc, {}) }}
      data-buttons={doc.tokens.buttons}
      data-editing={editing ? "" : undefined}
    >
      <DemoProvider storeKey={storeKey} mode={mode} vertical={doc.vertical} base={base}>
        {!editing && (
          <a href="#studio-main" className="sr-only z-[60] rounded bg-[var(--c-text)] px-4 py-3 text-[var(--c-bg)] focus:not-sr-only focus:absolute focus:left-3 focus:top-3">
            Skip to the content
          </a>
        )}
        <SiteHeader c={c} />
        <main id="studio-main" className="flex-1">
          {shown.map((s) => (
            <SectionView key={s.id} c={c} s={s} first={s.id === firstId} />
          ))}
          {editing && shown.length === 0 && <p className="px-5 py-24 text-center text-[var(--c-muted)]">This page is empty. Add a section from the library on the left.</p>}
        </main>
        <SiteFooter c={c} />
        <PhoneBar c={c} />
      </DemoProvider>
    </div>
  );
}
