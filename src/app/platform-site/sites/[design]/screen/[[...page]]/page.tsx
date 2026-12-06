import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteView } from "@/components/sites/render";
import { StudioSite, studioPage } from "@/components/sites/studio/site";
import { PICTURE_SHOT } from "@/lib/sites/design-picture-src";
import { offeredDesign, previewHref } from "@/lib/sites/gallery";
import { pageAt } from "@/lib/sites/spec";

/**
 * A design's page as its picture is taken (src/lib/sites/design-pictures.ts): deskzo.com/sites/<design>/screen[/<page>],
 * the version on offer drawn at the browser window's full size, with nothing of deskzo.com showing — its header,
 * footer, cookie notice and chat are hidden, so the picture is the design alone. Kept out of search; the preview
 * (/sites/<design>/preview) is the page for visitors.
 */

type Params = { design: string; page?: string[] };

/** Everything on the page but the design is hidden: what isn't it, doesn't hold it and isn't inside it. */
const ONLY_THE_DESIGN = `body *:not(:has(#design-screen)):not(#design-screen):not(#design-screen *) { display: none !important; }
html, body { overflow: hidden !important; background: #fff !important; }`;

async function load(design: string, page: string[] | undefined) {
  const template = await offeredDesign(design);
  if (!template) return null;
  const path = (page ?? []).join("/");
  if (template.studio) {
    const at = studioPage(template.studio.doc, template.studio.data, path);
    return at ? { template, studio: { ...template.studio, at }, v1: null } : null;
  }
  const shown = pageAt(template.spec, path);
  return shown ? { template, studio: null, v1: shown } : null;
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { design, page } = await params;
  const found = await load(design, page);
  return { title: found ? `Picture: ${found.template.name}` : "Design not found", robots: { index: false, follow: false } };
}

export default async function DesignScreen({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<{ device?: string | string[] }> }) {
  const [{ design, page }, { device }] = await Promise.all([params, searchParams]);
  const found = await load(design, page);
  if (!found) notFound();
  const { template } = found;
  const base = previewHref(template.key);
  // A phone's picture: the design in a box a phone wide (src/lib/sites/design-picture-src.ts `screenHref`).
  const width = device === "phone" ? PICTURE_SHOT.phone.width : undefined;
  return (
    <>
      <style>{ONLY_THE_DESIGN}</style>
      <div id="design-screen" className="fixed inset-y-0 left-0 z-[2147483647] overflow-hidden bg-white" style={{ width: width ?? "100%" }}>
        {found.studio ? (
          <StudioSite doc={found.studio.doc} data={found.studio.data} at={found.studio.at} mode="demo" base={base} storeKey={`deskzo-screen:${template.key}:${template.version}`} />
        ) : (
          found.v1 && <SiteView spec={template.spec} page={found.v1} base={base} />
        )}
      </div>
    </>
  );
}
