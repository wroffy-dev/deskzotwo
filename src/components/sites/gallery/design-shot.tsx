import { DesignPicture } from "@/components/sites/gallery/design-picture";
import { SiteView } from "@/components/sites/render";
import { ScaledSite } from "@/components/sites/studio/preview/scaled";
import { StudioSite, studioPage } from "@/components/sites/studio/site";
import { picturesOn } from "@/lib/sites/design-pictures";
import { offeredDesign, previewHref } from "@/lib/sites/gallery";
import type { HubDesign } from "@/lib/sites/template-hub";
import { pageAt } from "@/lib/sites/spec";

/** How many of the front page's sections a thumbnail draws: enough to fill it, so a long page isn't drawn to be cut off. */
const SECTIONS_SHOWN = 3;

/**
 * A design's front page as a thumbnail: the real website, drawn at a desktop's width and shrunk to the card
 * (`ScaledSite`), its first sections only. The version drawn is the one on offer now, read once a request
 * (`offeredDesign`), so a design on the page twice is read once. If it can't be read, its colour and heading stand in.
 *
 * With `phone`, the same at a phone's width (390), for a version-2 design only: it lays itself out by the width of its
 * own box, where a version-1 design follows the browser's, so it has no phone picture to draw (null, and no stand-in).
 * `sections` draws fewer where the box is smaller: the designs' drawings are large, and a page of thumbnails adds up.
 * `page` draws another of its pages (its path, as "treatments"; the front page by default), as the industry pages do
 * to show what a design holds. A page the design doesn't have draws the stand-in.
 *
 * Where this server has a browser, it is a picture of the page instead (`DesignPicture`, src/lib/sites/design-pictures.ts):
 * drawn, the design's sample headings, words and links were part of every Sites page's HTML, read by search engines
 * as the page's own. `sections` is then not needed: the picture is of the top of the whole page. `eager` loads the
 * picture a page opens on at once. Drawn, its links point into the design's preview (`base`), a real page kept out of
 * search: on deskzo.com the design's own paths, such as /shop, are no page at all.
 */
export async function DesignShot({
  design,
  label,
  phone = false,
  sections = SECTIONS_SHOWN,
  page = "",
  eager = false,
}: {
  design: HubDesign;
  label: string;
  phone?: boolean;
  sections?: number;
  page?: string;
  eager?: boolean;
}) {
  const width = phone ? 390 : 1280;
  const height = phone ? 740 : 800;
  const t = await offeredDesign(design.key).catch(() => null);
  if (t && picturesOn() && (t.studio ? studioPage(t.studio.doc, t.studio.data, page) : !phone && pageAt(t.spec, page))) {
    return <DesignPicture design={t} page={page} device={phone ? "phone" : "desktop"} height={height} label={label} eager={eager} />;
  }
  if (t?.studio) {
    const at = studioPage(t.studio.doc, t.studio.data, page);
    if (at) {
      const top = { ...at, page: { ...at.page, sections: at.page.sections.filter((s) => !s.hidden).slice(0, sections) } };
      return (
        <ScaledSite width={width} height={height} label={label}>
          <StudioSite doc={t.studio.doc} data={t.studio.data} at={top} mode="demo" base={previewHref(t.key)} storeKey={`deskzo-thumb:${t.key}:${page || "home"}:${phone ? "phone" : "desktop"}`} />
        </ScaledSite>
      );
    }
  } else if (t && !phone) {
    const home = pageAt(t.spec, page);
    if (home) {
      const top = { ...home, doc: { ...home.doc, blocks: home.doc.blocks.slice(0, sections) } };
      return (
        <ScaledSite width={width} height={height} label={label}>
          <SiteView spec={t.spec} page={top} base={previewHref(t.key)} />
        </ScaledSite>
      );
    }
  }
  if (phone) return null;
  return (
    <div role="img" aria-label={label} className="flex aspect-[16/10] flex-col gap-3 p-6" style={{ background: `color-mix(in srgb, ${design.accent} 12%, white)` }}>
      <span className="max-w-[80%] text-xl font-bold leading-tight" style={{ color: design.accent }}>
        {design.headline}
      </span>
      {design.action && (
        <span className="self-start rounded-md px-3 py-1.5 text-xs font-semibold text-white" style={{ background: design.accent }}>
          {design.action}
        </span>
      )}
    </div>
  );
}
