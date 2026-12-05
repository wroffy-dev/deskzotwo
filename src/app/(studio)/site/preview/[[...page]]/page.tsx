import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { loadStudioEditor } from "@/actions/site-studio";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { DraftPreviewShell } from "@/components/sites/studio/preview/draft-shell";
import { StudioSite, studioPage } from "@/components/sites/studio/site";

/**
 * The private preview of the workspace's version-2 draft (/site/preview[/page]), as last saved. Its demos run on the
 * site's own data but send, charge and book nothing.
 */

type Params = { page?: string[] };

export const metadata: Metadata = { title: "Draft preview", robots: { index: false, follow: false } };

export default async function DraftPreview({ params }: { params: Promise<Params> }) {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const data = await loadStudioEditor();
  if (!data) redirect("/site");
  const { page = [] } = await params;
  const at = studioPage(data.site.doc, data.site.data, page.join("/"));
  if (!at) notFound();
  return (
    <DraftPreviewShell name={data.site.doc.name} live={data.site.live?.number ?? null}>
      <StudioSite doc={data.site.doc} data={data.site.data} at={at} mode="demo" base="/site/preview" storeKey={`deskzo-draft:${data.site.id}`} />
    </DraftPreviewShell>
  );
}
