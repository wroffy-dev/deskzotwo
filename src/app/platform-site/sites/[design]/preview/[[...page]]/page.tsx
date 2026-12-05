import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteView } from "@/components/sites/render";
import { PreviewShell } from "@/components/sites/studio/preview/shell";
import { StudioSite, studioMeta, studioPage } from "@/components/sites/studio/site";
import { configureHref } from "@/lib/sites/configurator";
import { buildHref, designHref, offeredDesign, previewHref } from "@/lib/sites/gallery";
import { pageAt } from "@/lib/sites/spec";

/**
 * A design's interactive preview on deskzo.com/sites/<design>/preview[/<page>]: the version on offer now, drawn by the
 * same renderer as a customer's site, inside a Deskzo bar with desktop, tablet and phone and the two ways on. The
 * site's own links stay inside the preview. Its bag, checkout, booking and pickup are demos with sample data: they
 * run in the visitor's browser and end in a sample confirmation — nothing is charged, booked, sent or stored.
 */

type Params = { design: string; page?: string[] };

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
  if (!found) return { title: "Design not found" };
  const own = found.studio ? studioMeta(found.studio.doc, found.studio.at).title : found.template.name;
  return { title: `Preview: ${own} (${found.template.name} design)`, robots: { index: false } };
}

export default async function DesignPreview({ params }: { params: Promise<Params> }) {
  const { design, page } = await params;
  const found = await load(design, page);
  if (!found) notFound();
  const { template } = found;
  const base = previewHref(template.key);
  return (
    <PreviewShell
      name={template.name}
      category={template.category.name}
      version={template.version}
      tier={template.tier}
      backHref={designHref(template.key)}
      buildHref={buildHref(template.key)}
      configureHref={configureHref(template.key)}
    >
      {found.studio ? (
        <StudioSite doc={found.studio.doc} data={found.studio.data} at={found.studio.at} mode="demo" base={base} storeKey={`deskzo-demo:${template.key}:${template.version}`} />
      ) : (
        found.v1 && <SiteView spec={template.spec} page={found.v1} base={base} />
      )}
    </PreviewShell>
  );
}
