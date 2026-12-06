import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { findLiveSite } from "@/lib/sites/live-site";
import { siteLive, studioPageLive } from "@/lib/sites/live-blocks";
import { runAsTenant } from "@/lib/tenancy/resolve";
import { pageAt } from "@/lib/sites/spec";
import { productBySlug } from "@/lib/sites/studio/data";
import { resolvePath } from "@/lib/sites/studio/schema";
import { scriptJson, studioJsonLd, studioMetadata } from "@/lib/sites/studio/seo";
import { SiteView } from "@/components/sites/render";
import { StudioSite } from "@/components/sites/studio/site";

/**
 * A workspace's published website (Deskzo Sites), at <workspace>.<SITES_DOMAIN>. The proxy rewrites a
 * site host's request here (src/proxy.ts, src/lib/sites/host.ts) and refuses this folder on every other
 * host; the page checks the host again, so a request that reached it any other way finds nothing.
 *
 * Shows only what was published — never the draft — and only for a workspace that is running and whose plan has the
 * "site" module. Anything else is a plain 404. A site made in the studio editor (version 2, src/lib/sites/studio/)
 * is drawn by the studio renderer with its search and answer-engine data (src/lib/sites/studio/seo.ts); an older one
 * by the first renderer (src/lib/sites/content.ts liveSpec).
 *
 * A business's own blocks (booking, menu, enquiry form) read what they show as the workspace, here, when the page is
 * drawn (src/lib/sites/live-blocks.ts); one whose module isn't installed is left out.
 */

type Params = { slug: string; path?: string[] };

const load = cache(async (slug: string, path: string[] | undefined) => {
  const site = await findLiveSite(slug);
  if (!site) return null;
  const wanted = (path ?? []).join("/");
  // Coming soon or down for maintenance (Website › Settings): that screen, at every address.
  if (site.kind === "studio" && site.offline) return { kind: "offline" as const, site, offline: site.offline };
  if (site.kind === "studio") {
    const at = resolvePath(site.doc, wanted);
    if (!at) return null;
    const product = at.productSlug ? productBySlug(site.data, at.productSlug) : null;
    if (at.productSlug && !product) return null;
    return { kind: "studio" as const, site, page: at.page, product, business: await runAsTenant(site.tenant, () => studioPageLive(at.page.sections)) };
  }
  const page = pageAt(site.spec, wanted);
  if (!page) return null;
  return { kind: "spec" as const, spec: site.spec, page, searchHidden: site.searchHidden, blocks: await runAsTenant(site.tenant, () => siteLive(page)) };
});

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug, path } = await params;
  const found = await load(slug, path);
  if (!found) return { title: "Not found", robots: { index: false } };
  if (found.kind === "offline") return { title: `${found.offline.heading} · ${found.site.doc.name}`, description: found.offline.text, robots: { index: false } };
  if (found.kind === "studio") return studioMetadata(found.site.doc, found.site.data, found.page, found.product, { origin: found.site.origin }, { searchHidden: found.site.searchHidden });
  const { spec, page } = found;
  const hidden = page.doc.seo.noindex || found.searchHidden;
  const title = page.doc.seo.title || page.doc.title;
  return {
    title: page.slug === "home" ? `${spec.name} · ${title}` : `${title} · ${spec.name}`,
    description: page.doc.seo.description || undefined,
    robots: hidden ? { index: false } : undefined,
    icons: [],
  };
}

export default async function Page({ params }: { params: Promise<Params> }) {
  const { slug, path } = await params;
  const found = await load(slug, path);
  if (!found) notFound();
  if (found.kind === "spec") return <SiteView spec={found.spec} page={found.page} live={found.blocks} />;
  if (found.kind === "offline") {
    const { site } = found;
    const home = site.doc.pages.find((p) => p.slug === "home") ?? site.doc.pages[0]!;
    return <StudioSite doc={site.doc} data={site.data} at={{ page: home, product: null }} mode="live" storeKey={`deskzo-site:${slug}`} offline={found.offline} />;
  }
  const { site, page, product, business } = found;
  const ld = studioJsonLd(site.doc, site.data, page, product, { origin: site.origin });
  return (
    <>
      {ld.map((o, i) => (
        // Built from the published site only, and escaped so nothing in it can end the script tag.
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: scriptJson(o) }} />
      ))}
      <StudioSite doc={site.doc} data={site.data} at={{ page, product }} mode="live" storeKey={`deskzo-site:${slug}`} business={business} takes={site.takes} />
    </>
  );
}
