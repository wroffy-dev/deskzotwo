import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, PenLine } from "lucide-react";
import { loadSitePage } from "@/actions/site";
import { loadStudioEditor } from "@/actions/site-studio";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SiteEditor } from "@/components/sites/site-editor";
import { PUBLISH_NEEDS_WORDS } from "@/lib/sites/studio/store";

/**
 * Website (Deskzo Sites, owner 4 Dec 2026 — src/lib/sites): the workspace's own website, started from a
 * design and edited here. The "site" module; `site.edit` or `site.publish` opens it — with neither, the
 * page is not found.
 *
 * A website made from a version-2 design is edited in the studio editor (/site/editor), full screen; this page then
 * says where it stands and opens it.
 */
export default async function Page() {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const studio = await loadStudioEditor();
  if (studio) {
    const { site } = studio;
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-text">Website</h1>
          <p className="mt-1 text-sm text-muted">Edit your pages in the editor, then publish. Visitors see the published version until you publish again.</p>
        </div>
        <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-text">{site.doc.name || "Your website"}</h2>
            <p className="text-sm text-muted">
              Made from {site.template.key} (version {site.template.version}) · {site.doc.pages.length} pages · draft saved {site.draftSavedAt.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} ·{" "}
              {site.live ? `live: version ${site.live.number}` : "not published yet"}
            </p>
            {site.publishNeeds && <p className="text-sm text-warning">{PUBLISH_NEEDS_WORDS[site.publishNeeds] ?? "Publishing isn't open for this site yet."}</p>}
            {site.data.sample && <p className="text-sm text-muted">It still has the design&apos;s sample business, products and pictures. Replace them before you publish.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/site/editor" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3 text-sm font-semibold text-brand-contrast hover:brightness-110">
              <PenLine className="h-4 w-4" aria-hidden="true" /> Open the editor
            </Link>
            <a href="/site/preview" target="_blank" rel="noopener" className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong px-3 text-sm font-medium hover:bg-surface-sunken">
              <ExternalLink className="h-4 w-4" aria-hidden="true" /> Preview the draft
            </a>
          </div>
        </section>
      </div>
    );
  }
  const data = await loadSitePage();
  if (!data) notFound();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-text">Website</h1>
        <p className="mt-1 text-sm text-muted">
          {data.site
            ? "Edit your pages and sections, then publish. Visitors see the published version until you publish again."
            : "Start your website from a design made for your kind of business. You can change everything afterwards."}
        </p>
      </div>
      <SiteEditor data={data} />
    </div>
  );
}
