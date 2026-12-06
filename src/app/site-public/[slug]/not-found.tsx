import { headers } from "next/headers";
import { findLiveSite } from "@/lib/sites/live-site";
import { classifySiteHost } from "@/lib/sites/host";
import { requestHost } from "@/lib/tenancy/host";
import { notFoundPage, StudioSite } from "@/components/sites/studio/site";

export const metadata = { title: "Page not found", robots: { index: false } };

/**
 * A published website's own 404 page (owner, 6 Dec 2026, as Elementor's): an address the site doesn't have answers 404
 * with the site's header and footer and its words for it (Website editor › Site › Page not found). A not-found page
 * isn't handed the address's parts, so the site is found from the host, as the page itself does. An older (version 1)
 * site, or no site at all, gets the plain one.
 */
export default async function SiteNotFound() {
  const host = requestHost(await headers());
  const at = typeof host === "string" ? classifySiteHost(host) : null;
  const slug = at?.kind === "site" ? at.slug : null;
  const site = slug ? await findLiveSite(slug) : null;
  if (!site || site.kind !== "studio" || site.offline) {
    return (
      <main className="flex min-h-screen items-center justify-center p-8 text-center">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Page not found</h1>
          <p className="text-gray-600">There is nothing at this address.</p>
        </div>
      </main>
    );
  }
  return <StudioSite doc={site.doc} data={site.data} at={notFoundPage(site.doc)} mode="live" storeKey={`deskzo-site:${slug}`} />;
}
