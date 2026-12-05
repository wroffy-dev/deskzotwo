import { findLiveSite } from "@/lib/sites/live-site";
import { studioLlms } from "@/lib/sites/studio/seo";

/** /llms.txt on a published version-2 site: a plain summary for AI assistants (src/lib/sites/studio/seo.ts). */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const site = await findLiveSite((await params).slug);
  if (!site || site.kind !== "studio") return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  return new Response(studioLlms(site.doc, site.data, { origin: site.origin }), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
}
