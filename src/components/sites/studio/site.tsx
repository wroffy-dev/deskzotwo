import "./studio.css";
import { productBySlug, type Product, type SiteData } from "@/lib/sites/studio/data";
import { COOKIE_TEXT, cleanHref, mediaPath, NOT_FOUND_DEFAULT, resolvePath, type DocPage, type Popup, type SiteDoc } from "@/lib/sites/studio/schema";
import { FONT_VARIABLES, SYSTEM_FONT_VARS } from "@/components/sites/studio/fonts";
import { customFontCss, rootVars, toneVars } from "@/components/sites/studio/style";
import { DemoProvider, type SiteMode } from "@/components/sites/studio/demo/store";
import { SectionView } from "@/components/sites/studio/sections";
import { ChatButton, PhoneBar, SiteFooter, SiteHeader } from "@/components/sites/studio/chrome";
import { link, type Ctx } from "@/components/sites/studio/ui";
import { Picture } from "@/components/sites/studio/art";
import { CookieBar, HeaderOffset, MotionWatcher, PopupShell } from "@/components/sites/studio/site-extras";
import type { SiteLive } from "@/lib/sites/block-modules";
import type { SiteTakes } from "@/lib/sites/offline";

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

/**
 * The page a visitor sees at an address the site doesn't have (owner, 6 Dec 2026, as Elementor's 404 page): the site's
 * own words, or Deskzo's, with the header, footer and a way back to the front page.
 */
export function notFoundPage(doc: SiteDoc): StudioPage {
  const words = { heading: doc.notFound?.heading || NOT_FOUND_DEFAULT.heading, text: doc.notFound?.text || NOT_FOUND_DEFAULT.text };
  const page: DocPage = {
    id: "not-found",
    slug: "not-found",
    title: words.heading,
    inNav: false,
    kind: "standard",
    seo: { title: words.heading, description: "" },
    sections: [
      { id: "not-found", type: "pageIntro", props: { eyebrow: "Page not found", heading: words.heading, intro: words.text, image: null }, style: { layout: "plain", align: "center", padBottom: "s" } },
      { id: "not-found-back", type: "buttons", props: { buttons: [{ action: { label: "Go to the front page", href: "/" }, look: "filled" }] }, style: { align: "center", padTop: "none", padBottom: "xl" } },
    ],
  };
  return { page, product: null };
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
  preview = false,
  offline = null,
  takes = null,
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
  /** The owner's own preview: its popups open every time and the cookie notice shows, so both can be checked. */
  preview?: boolean;
  /** Website › Settings' coming-soon or maintenance screen (owner, 6 Dec 2026): shown instead of every page. */
  offline?: { heading: string; text: string } | null;
  /** The published site's orders, appointment requests and online payment, as Website › Settings has them. */
  takes?: SiteTakes | null;
  className?: string;
}) {
  const productPage = doc.pages.find((p) => p.kind === "product");
  const product = at.product ?? (at.page.kind === "product" ? (data.products[0] ?? null) : null);
  const c: Ctx = { doc, data, page: at.page, product, mode, base, editing, productBase: productPage ? `/${productPage.slug}` : "/products", business };
  const shown = at.page.sections.filter((s) => editing || !s.hidden);
  const firstId = shown[0]?.id;
  // Popups and the cookie notice are for visitors (and the owner checking them), never the editor or a design's picture.
  const visitors = !editing && !offline && (mode === "live" || preview);
  const fontCss = customFontCss(doc);
  const popups = visitors ? (doc.popups ?? []).filter((p) => p.on && (p.where === "all" || p.where === at.page.id || (p.where === "home" && at.page.slug === "home"))) : [];
  return (
    <div
      className={`studio-root studio-tone ${FONT_VARIABLES} @container relative flex min-h-full flex-col ${doc.tokens.cardBorder || doc.tokens.cardShadow ? "studio-cards" : ""} ${className}`}
      style={{ ...SYSTEM_FONT_VARS, ...rootVars(doc), ...toneVars(doc, {}) }}
      data-buttons={doc.tokens.buttons}
      data-editing={editing ? "" : undefined}
    >
      {fontCss && <style>{fontCss}</style>}
      <DemoProvider storeKey={storeKey} mode={mode} vertical={doc.vertical} base={base} takes={takes}>
        {!editing && (
          <a href="#studio-main" className="sr-only z-[60] rounded bg-[var(--c-text)] px-4 py-3 text-[var(--c-bg)] focus:not-sr-only focus:absolute focus:left-3 focus:top-3">
            Skip to the content
          </a>
        )}
        {offline ? (
          <Offline c={c} words={offline} />
        ) : (
          <>
            <SiteHeader c={c} />
            <main id="studio-main" className="flex-1">
              {shown.map((s) => (
                <SectionView key={s.id} c={c} s={s} first={s.id === firstId} />
              ))}
              {editing && shown.length === 0 && <p className="px-5 py-24 text-center text-[var(--c-muted)]">This page is empty. Add a section from the library on the left.</p>}
            </main>
            <SiteFooter c={c} />
          </>
        )}
        <ChatButton c={c} />
        {!offline && <PhoneBar c={c} />}
        {!editing && <MotionWatcher />}
        {!editing && at.page.sections.some((s) => s.style.sticky === "top" && !s.hidden) && <HeaderOffset />}
        {popups.map((p) => (
          <PopupShell key={p.id} popup={p} storeKey={storeKey} always={preview} label={p.heading || "Message"}>
            <PopupBody c={c} p={p} />
          </PopupShell>
        ))}
        {visitors && doc.cookies && <CookieBar storeKey={storeKey} text={doc.cookies.text || COOKIE_TEXT} policy={doc.cookies.policy ? (cleanHref(doc.cookies.policy) ? link(c, cleanHref(doc.cookies.policy)!) : null) : null} />}
      </DemoProvider>
    </div>
  );
}

/** A popup's words, picture and button, drawn with the page and opened by PopupShell when its moment comes. */
function PopupBody({ c, p }: { c: Ctx; p: Popup }) {
  const bar = p.look === "bar";
  return (
    <div className={bar ? "mx-auto flex max-w-6xl flex-col gap-3 py-4 pl-5 pr-16 @3xl:flex-row @3xl:items-center @3xl:justify-between" : ""}>
      {p.image && !bar && (
        <div className="aspect-[16/9] overflow-hidden">
          <Picture image={p.image} className="h-full w-full" />
        </div>
      )}
      <div className={bar ? "space-y-1" : "space-y-3 p-6 pr-14"}>
        <h2 className={`studio-h ${bar ? "text-lg" : "text-2xl"}`}>{p.heading}</h2>
        {p.text && <p className="leading-relaxed text-[var(--c-muted)]">{p.text}</p>}
      </div>
      {p.action && (
        <div className={bar ? "shrink-0" : "px-6 pb-6"}>
          <a href={link(c, p.action.href)} className="studio-btn">
            {p.action.label}
          </a>
        </div>
      )}
    </div>
  );
}

/**
 * Website › Settings' coming-soon or maintenance screen: the logo or name, the words, and how to reach the business,
 * on the site's own colours and fonts. Nothing else of the site is shown while it is on.
 */
function Offline({ c, words }: { c: Ctx; words: { heading: string; text: string } }) {
  const h = c.doc.chrome.header;
  const logo = h.logo?.media ? mediaPath(h.logo.media) : h.logo?.src;
  const b = c.data.business;
  return (
    <main id="studio-main" className="flex flex-1 items-center justify-center px-5 py-24">
      <div className="max-w-xl space-y-6 text-center">
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- the business's own logo, uploaded or at its own https address
          <img src={logo} alt={c.doc.name} className="mx-auto h-14 w-auto max-w-[16rem] object-contain" />
        ) : (
          <p className="studio-h text-2xl">{c.doc.name}</p>
        )}
        <h1 className="studio-h text-4xl @3xl:text-5xl">{words.heading}</h1>
        {words.text && <p className="text-lg leading-relaxed text-[var(--c-muted)]">{words.text}</p>}
        {(b.phone || b.email) && (
          <p className="flex flex-wrap justify-center gap-x-6 gap-y-2">
            {b.phone && (
              <a href={`tel:${b.phone.replace(/[^\d+]/g, "")}`} className="underline underline-offset-4">
                {b.phone}
              </a>
            )}
            {b.email && (
              <a href={`mailto:${b.email}`} className="underline underline-offset-4">
                {b.email}
              </a>
            )}
          </p>
        )}
      </div>
    </main>
  );
}
