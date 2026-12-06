import { notFound } from "next/navigation";
import { isModuleEnabled } from "@/actions/module";
import { enquiryPeople, loadSiteAdmin } from "@/actions/site-admin";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SitesBar } from "@/components/sites/admin/sites-bar";
import { SiteSettings } from "@/components/sites/admin/site-settings";

export const metadata = { title: "Website settings" };
export const dynamic = "force-dynamic";

/**
 * Website › Settings (owner, 6 Dec 2026 — src/actions/site-admin.ts): the website's name here, its address, who its
 * enquiries go to, and whether search engines may show it. `site.publish` opens it, since each changes what the
 * published website does.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ site?: string | string[] }> }) {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const asked = (await searchParams).site;
  const site = await loadSiteAdmin(typeof asked === "string" ? asked : undefined);
  if (!site || !site.mayPublish) notFound();
  const people = await enquiryPeople();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-text">Website settings</h1>
        <p className="mt-1 text-sm text-muted">For {site.name || site.siteName}. Its pages, words and colours are changed in the editor.</p>
      </div>
      <SitesBar current={site.key} path="/site/settings" />
      <SiteSettings key={site.key} site={site} people={people} />
    </div>
  );
}
