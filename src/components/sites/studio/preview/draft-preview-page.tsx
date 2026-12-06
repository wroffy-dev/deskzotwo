import { redirect } from "next/navigation";
import { loadStudioEditor } from "@/actions/site-studio";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { DraftPreviewShell } from "@/components/sites/studio/preview/draft-shell";
import { notFoundPage, StudioSite, studioPage } from "@/components/sites/studio/site";
import { sitePreviewBase, siteQuery } from "@/lib/sites/keys";

/**
 * One website's private draft preview at one of its pages, as last saved: the workspace's first (/site/preview) or
 * another (/site/previews/<key>). Its demos run on the site's own data but send, charge and book nothing. Its popups
 * open every time and its cookie notice shows, to be checked; an address it doesn't have shows its own 404 page.
 */
export async function DraftPreviewPage({ siteKey, page }: { siteKey: string; page: string[] }) {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const data = await loadStudioEditor(siteKey);
  if (!data) redirect(`/site${siteQuery(siteKey)}`);
  const at = studioPage(data.site.doc, data.site.data, page.join("/")) ?? notFoundPage(data.site.doc);
  return (
    <DraftPreviewShell name={data.site.doc.name} live={data.site.live?.number ?? null} editorHref={`/site/editor${siteQuery(data.site.key)}`}>
      <StudioSite doc={data.site.doc} data={data.site.data} at={at} mode="demo" base={sitePreviewBase(data.site.key)} storeKey={`deskzo-draft:${data.site.id}`} business={data.business} preview />
    </DraftPreviewShell>
  );
}
