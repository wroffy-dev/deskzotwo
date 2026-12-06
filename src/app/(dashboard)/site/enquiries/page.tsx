import Link from "next/link";
import { notFound } from "next/navigation";
import { isModuleEnabled } from "@/actions/module";
import { loadSiteAdmin, loadSiteEnquiries } from "@/actions/site-admin";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SitesBar } from "@/components/sites/admin/sites-bar";
import { EnquiryList } from "@/components/sites/admin/enquiry-list";
import { ENQUIRIES_PER_PAGE } from "@/lib/sites/enquiries";
import { siteQuery } from "@/lib/sites/keys";

export const metadata = { title: "Website enquiries" };
export const dynamic = "force-dynamic";

/**
 * Website › Enquiries (owner, 6 Dec 2026 — src/lib/sites/enquiries.ts): what the website's enquiry form brought in,
 * newest first, each with the lead it made. `site.publish` opens it: the names, numbers and messages of people who wrote
 * in aren't for somebody who only edits the pages. The leads themselves are worked in Leads, as every lead is.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ site?: string | string[]; page?: string | string[] }> }) {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const sp = await searchParams;
  const siteKey = typeof sp.site === "string" ? sp.site : undefined;
  const page = Math.max(1, Math.min(10_000, Number(typeof sp.page === "string" ? sp.page : 1) || 1));
  const admin = await loadSiteAdmin(siteKey);
  if (!admin || !admin.mayPublish) notFound();
  const result = await loadSiteEnquiries(admin.key, page);
  const q = siteQuery(admin.key);
  const pages = result.ok ? Math.max(1, Math.ceil(result.data.total / ENQUIRIES_PER_PAGE)) : 1;
  const pageHref = (n: number) => `/site/enquiries${q ? `${q}&` : "?"}page=${n}`;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-text">Enquiries</h1>
        <p className="mt-1 text-sm text-muted">
          What people sent from the enquiry form on {admin.name || admin.siteName}.{" "}
          {admin.leadsOn ? "Each one is also a lead in Leads, assigned and scored as a website enquiry is." : "Your plan has no Leads, so each one is saved as a contact."}
        </p>
      </div>
      <SitesBar current={admin.key} path="/site/enquiries" />
      {!result.ok ? (
        <p className="text-sm text-danger">{result.error}</p>
      ) : result.data.total === 0 ? (
        <div className="space-y-2 rounded-xl border border-dashed border-line-strong p-6 text-sm text-muted">
          <p className="font-medium text-text">No enquiries yet</p>
          {admin.studio ? (
            <p>
              Add an <span className="font-medium text-text">Enquiry form</span> section to a page in the{" "}
              <Link href={`/site/editor${q}`} className="font-medium text-brand hover:underline">
                editor
              </Link>{" "}
              and publish. Every message sent from it comes here, and into Leads.
            </p>
          ) : (
            <p>This website was made with the earlier editor, whose enquiry form is one of your Forms &amp; Events forms. What it sends is in Forms &amp; events and Leads.</p>
          )}
        </div>
      ) : (
        <>
          <p className="text-sm text-muted">
            {result.data.total} {result.data.total === 1 ? "enquiry" : "enquiries"}
            {pages > 1 ? ` · page ${page} of ${pages}` : ""}
          </p>
          <EnquiryList rows={result.data.rows} />
          {pages > 1 && (
            <nav aria-label="Pages" className="flex items-center justify-between text-sm">
              {page > 1 ? (
                <Link href={pageHref(page - 1)} className="font-medium text-brand hover:underline">
                  Newer
                </Link>
              ) : (
                <span />
              )}
              {page < pages && (
                <Link href={pageHref(page + 1)} className="font-medium text-brand hover:underline">
                  Older
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
