import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Inbox, PenLine, Settings, Store } from "lucide-react";
import { loadSitePage } from "@/actions/site";
import { loadStudioEditor } from "@/actions/site-studio";
import { loadEnquirySummary, loadSiteAdmin, type SiteAdminView } from "@/actions/site-admin";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SiteEditor } from "@/components/sites/site-editor";
import { SitesBar } from "@/components/sites/admin/sites-bar";
import { EnquiryList } from "@/components/sites/admin/enquiry-list";
import { PUBLISH_NEEDS_WORDS } from "@/lib/sites/studio/store";
import { sitePreviewBase, siteQuery } from "@/lib/sites/keys";

/**
 * Website › Overview (Deskzo Sites, owner 4 Dec 2026 — src/lib/sites): the workspace's own website, started from a
 * design and edited here. The "site" module; `site.edit` or `site.publish` opens it — with neither, the page is not
 * found.
 *
 * A website made from a version-2 design is edited in the studio editor (/site/editor), full screen; this page then
 * says where it stands, where it lives, and what its enquiry form has brought in (owner, 6 Dec 2026 — the website's
 * own section of the menu, with Enquiries and Settings beside this page).
 *
 * A workspace may have more websites, as many as its plan allows (src/lib/sites/workspace-sites.ts): `?site=<key>` opens
 * one of the others, and the list above says which there are and offers to add one while the plan has room.
 */

export const metadata = { title: "Website" };

function Address({ admin }: { admin: SiteAdminView | null }) {
  if (!admin) return null;
  if (!admin.published) return <p className="text-sm text-muted">Not published yet. Once it is, it lives at {admin.address ? <span className="font-mono">{admin.address.replace(/^https?:\/\//, "")}</span> : "its own address"}.</p>;
  if (!admin.address) return <p className="text-sm text-muted">Published.</p>;
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
      Live at
      <a href={admin.address} target="_blank" rel="noopener" className="inline-flex items-center gap-1 font-mono text-brand hover:underline">
        {admin.address.replace(/^https?:\/\//, "")}
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
      {admin.searchHidden && <span>· kept out of search engines</span>}
    </p>
  );
}

async function EnquiriesCard({ admin, hasForm }: { admin: SiteAdminView; hasForm: boolean }) {
  const summary = await loadEnquirySummary(admin.key);
  if (!summary) return null;
  const q = siteQuery(admin.key);
  return (
    <section aria-labelledby="site-enquiries" className="space-y-4 rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="site-enquiries" className="flex items-center gap-2 text-base font-semibold text-text">
          <Inbox className="h-4 w-4 text-muted" aria-hidden="true" /> Enquiries
        </h2>
        {summary.total > 0 && (
          <Link href={`/site/enquiries${q}`} className="text-sm font-medium text-brand hover:underline">
            All {summary.total} enquiries
          </Link>
        )}
      </div>
      {summary.total === 0 ? (
        <p className="text-sm text-muted">
          {hasForm
            ? "None yet. Each message sent from the enquiry form on your published website comes here and into Leads."
            : "None yet. Add an Enquiry form section to a page in the editor and publish: each message sent from it comes here and into Leads."}
        </p>
      ) : (
        <>
          <p className="text-sm text-muted">
            {summary.week} in the last 7 days · {summary.month} in the last 30 days
          </p>
          <EnquiryList rows={summary.latest} compact />
        </>
      )}
    </section>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<{ site?: string | string[] }> }) {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const asked = (await searchParams).site;
  const siteKey = typeof asked === "string" ? asked : undefined;
  const studio = await loadStudioEditor(siteKey);
  if (studio) {
    const { site } = studio;
    const q = siteQuery(site.key);
    const admin = await loadSiteAdmin(site.key);
    const hasForm = site.doc.pages.some((p) => p.sections.some((s) => s.type === "enquiryForm" && !s.hidden));
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-text">Website</h1>
          <p className="mt-1 text-sm text-muted">Edit your pages in the editor, then publish. Visitors see the published version until you publish again.</p>
        </div>
        <SitesBar current={site.key} />
        <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-text">{site.name || site.doc.name || "Your website"}</h2>
            <p className="text-sm text-muted">
              Made from {site.template.key} (version {site.template.version}) · {site.doc.pages.length} pages · draft saved {site.draftSavedAt.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} ·{" "}
              {site.live ? `live: version ${site.live.number}` : "not published yet"}
            </p>
            <Address admin={admin} />
            {site.publishNeeds && <p className="text-sm text-warning">{PUBLISH_NEEDS_WORDS[site.publishNeeds] ?? "Publishing isn't open for this site yet."}</p>}
            {site.data.sample && (
              <p className="text-sm text-muted">
                It still has the design&apos;s sample business, products and pictures. Replace them before you publish: the words and pictures in the editor, and the products, prices, contact details and hours in{" "}
                <Link href={`/site/business${q}`} className="font-medium text-brand hover:underline">
                  Business details
                </Link>
                .
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/site/editor${q}`} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3 text-sm font-semibold text-brand-contrast hover:brightness-110">
              <PenLine className="h-4 w-4" aria-hidden="true" /> Open the editor
            </Link>
            <Link href={`/site/business${q}`} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong px-3 text-sm font-medium hover:bg-surface-sunken">
              <Store className="h-4 w-4" aria-hidden="true" /> Business details
            </Link>
            <a href={sitePreviewBase(site.key)} target="_blank" rel="noopener" className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong px-3 text-sm font-medium hover:bg-surface-sunken">
              <ExternalLink className="h-4 w-4" aria-hidden="true" /> Preview the draft
            </a>
            {admin?.mayPublish && (
              <Link href={`/site/settings${q}`} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong px-3 text-sm font-medium hover:bg-surface-sunken">
                <Settings className="h-4 w-4" aria-hidden="true" /> Settings
              </Link>
            )}
          </div>
        </section>
        {admin?.mayPublish && <EnquiriesCard admin={admin} hasForm={hasForm} />}
      </div>
    );
  }
  const data = await loadSitePage(siteKey);
  if (!data) notFound();
  const admin = data.site ? await loadSiteAdmin(data.key) : null;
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
      <SitesBar current={data.key} />
      <Address admin={admin} />
      <SiteEditor data={data} />
    </div>
  );
}
