import { notFound } from "next/navigation";
import { loadSitePage } from "@/actions/site";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SiteEditor } from "@/components/sites/site-editor";

/**
 * Website (Deskzo Sites, owner 4 Dec 2026 — src/lib/sites): the workspace's own website, started from a
 * design and edited here. The "site" module; `site.edit` or `site.publish` opens it — with neither, the
 * page is not found.
 */
export default async function Page() {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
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
