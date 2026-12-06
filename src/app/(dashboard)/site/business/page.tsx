import Link from "next/link";
import { isModuleEnabled } from "@/actions/module";
import { loadSiteBusiness } from "@/actions/site-studio";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SitesBar } from "@/components/sites/admin/sites-bar";
import { BusinessDetails } from "@/components/sites/admin/business/business-details";
import { siteQuery } from "@/lib/sites/keys";

export const metadata = { title: "Business details" };
export const dynamic = "force-dynamic";

/**
 * Website › Business details (owner, 6 Dec 2026): the products or bakes and their prices, services, team, contact
 * details, hours, and how booking, pickup or delivery works — what a website made from a version-2 design shows from the
 * business's own data (src/lib/sites/studio/data.ts), edited here rather than on its pages. `site.edit` or
 * `site.publish` opens it; once the website is published, only `site.publish` may change it, as it has no draft
 * (src/lib/sites/business-data.ts `mayChangeData`).
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ site?: string | string[]; tab?: string | string[] }> }) {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const sp = await searchParams;
  const siteKey = typeof sp.site === "string" ? sp.site : undefined;
  const view = await loadSiteBusiness(siteKey);
  if (!view) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-text">Business details</h1>
        <p className="max-w-2xl text-sm text-muted">
          There are no business details to change here: this website keeps everything on its pages, or it isn&apos;t one you can edit.{" "}
          <Link href={`/site${siteKey ? siteQuery(siteKey) : ""}`} className="font-medium text-brand hover:underline">
            Back to the website
          </Link>
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-text">Business details</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          What {view.name} shows from your business: {view.vertical === "clinic" ? "your services, your team" : view.vertical === "bakery" ? "your menu and prices" : "your products and prices"}, how to reach you and when you&apos;re open. The pages show these wherever they appear, so you change them once, here.
          {view.published ? " Your website is published, so a saved change shows to visitors at once." : " Visitors see them once the website is published."}
        </p>
      </div>
      <SitesBar current={view.key} path="/site/business" />
      <BusinessDetails key={view.key} view={view} initialTab={typeof sp.tab === "string" ? sp.tab : undefined} />
    </div>
  );
}
