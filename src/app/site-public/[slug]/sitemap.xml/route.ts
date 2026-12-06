import { findLiveSite } from "@/lib/sites/live-site";
import { studioSitemap } from "@/lib/sites/studio/seo";

/** /sitemap.xml on a published version-2 site (src/lib/sites/studio/seo.ts). Nothing for any other address. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const site = await findLiveSite((await params).slug);
  if (!site || site.kind !== "studio") return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  return new Response(studioSitemap(site.doc, site.data, { origin: site.origin }, site.publishedAt, { searchHidden: site.searchHidden }), { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300" } });
}
