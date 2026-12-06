import Link from "next/link";
import { notFound } from "next/navigation";
import { isModuleEnabled } from "@/actions/module";
import { loadSiteAdmin, loadSiteFeatures } from "@/actions/site-admin";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SitesBar } from "@/components/sites/admin/sites-bar";
import { SiteFeatures } from "@/components/sites/admin/site-features";
import { siteQuery } from "@/lib/sites/keys";

export const metadata = { title: "Website features" };
export const dynamic = "force-dynamic";

/**
 * Website › Features (owner, 6 Dec 2026 — src/lib/sites/studio/features.ts): every kind of section and every site-wide
 * setting the editor offers, which of them the website uses and where, and a switch to stop the editor offering what
 * isn't wanted. `site.publish` opens it, as Settings.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ site?: string | string[] }> }) {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const asked = (await searchParams).site;
  const admin = await loadSiteAdmin(typeof asked === "string" ? asked : undefined);
  if (!admin || !admin.mayPublish) notFound();
  const features = await loadSiteFeatures(admin.key);
  if (!features) notFound();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-text">Website features</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Everything the editor offers for {admin.name || admin.siteName}, and where the website uses it. Switch off what you don&apos;t need and the editor stops offering it, so it&apos;s simpler to work in. Nothing on your pages
          changes.
        </p>
      </div>
      <SitesBar current={admin.key} path="/site/features" />
      {features.studio ? (
        <SiteFeatures key={admin.key} siteKey={admin.key} rows={features.rows} editorHref={`/site/editor${siteQuery(admin.key)}`} />
      ) : (
        <p className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">
          This website was made with the first editor, which has a fixed set of blocks. Features can be switched on and off for websites made in the new editor.{" "}
          <Link href={`/site${siteQuery(admin.key)}`} className="font-medium text-brand hover:underline">
            Back to the website
          </Link>
        </p>
      )}
    </div>
  );
}
