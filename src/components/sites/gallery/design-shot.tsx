import { SiteView } from "@/components/sites/render";
import { ScaledSite } from "@/components/sites/studio/preview/scaled";
import { StudioSite, studioPage } from "@/components/sites/studio/site";
import { offeredDesign } from "@/lib/sites/gallery";
import type { HubDesign } from "@/lib/sites/template-hub";
import { pageAt } from "@/lib/sites/spec";

/** How many of the front page's sections a thumbnail draws: enough to fill it, so a long page isn't drawn to be cut off. */
const SECTIONS_SHOWN = 3;

/**
 * A design's front page as a thumbnail: the real website, drawn at a desktop's width and shrunk to the card
 * (`ScaledSite`), its first sections only. The version drawn is the one on offer now, read once a request
 * (`offeredDesign`), so a design on the page twice is read once. If it can't be read, its colour and heading stand in.
 */
export async function DesignShot({ design, label }: { design: HubDesign; label: string }) {
  const t = await offeredDesign(design.key).catch(() => null);
  if (t?.studio) {
    const at = studioPage(t.studio.doc, t.studio.data, "");
    if (at) {
      const top = { ...at, page: { ...at.page, sections: at.page.sections.filter((s) => !s.hidden).slice(0, SECTIONS_SHOWN) } };
      return (
        <ScaledSite width={1280} height={800} label={label}>
          <StudioSite doc={t.studio.doc} data={t.studio.data} at={top} mode="demo" storeKey={`deskzo-thumb:${t.key}:desktop`} />
        </ScaledSite>
      );
    }
  } else if (t) {
    const home = pageAt(t.spec, "");
    if (home) {
      const top = { ...home, doc: { ...home.doc, blocks: home.doc.blocks.slice(0, SECTIONS_SHOWN) } };
      return (
        <ScaledSite width={1280} height={800} label={label}>
          <SiteView spec={t.spec} page={top} />
        </ScaledSite>
      );
    }
  }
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
