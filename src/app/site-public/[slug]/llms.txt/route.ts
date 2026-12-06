import { findLiveSite } from "@/lib/sites/live-site";
import { studioLlms } from "@/lib/sites/studio/seo";

/** /llms.txt on a published version-2 site: a plain summary for AI assistants (src/lib/sites/studio/seo.ts). */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const site = await findLiveSite((await params).slug);
  // Kept out of search engines by Website › Settings: out of AI assistants' summaries too.
  if (!site || site.kind !== "studio" || site.searchHidden) return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  return new Response(studioLlms(site.doc, site.data, { origin: site.origin }), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
}
