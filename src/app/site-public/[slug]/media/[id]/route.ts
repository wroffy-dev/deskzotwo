import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { findLiveSite } from "@/lib/sites/live-site";
import { pictureFile, usesPicture } from "@/lib/sites/pictures";
import { runAsTenant } from "@/lib/tenancy/resolve";

/**
 * A picture on a published website (owner, 6 Dec 2026 — src/lib/sites/pictures.ts), at /media/<id> on the site's own
 * host. Only one the published version or the business's details use: a picture uploaded for a draft, or for another of
 * the workspace's websites, isn't public through this one until it is published here.
 *
 * Sent with the type it was kept as, never sniffed, and a policy that runs nothing if it is opened on its own. Ids are
 * never reused and a picture's bytes never change, so it is cacheable for good.
 */

const plain = (status: number, text: string, extra: Record<string, string> = {}) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...extra } });

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  try {
    const site = await findLiveSite(slug);
    if (!site || site.kind !== "studio" || !usesPicture({ doc: site.doc, data: site.data }, id)) return plain(404, "Not found.");
    const file = await runAsTenant(site.tenant, () => pictureFile(db, id));
    if (!file) return plain(404, "Not found.");
    return new Response(new Uint8Array(file.bytes), {
      status: 200,
      headers: {
        "content-type": file.mime,
        "content-length": String(file.bytes.byteLength),
        "cache-control": "public, max-age=31536000, immutable",
        etag: `"${file.sha256}"`,
        "x-content-type-options": "nosniff",
        "content-disposition": "inline",
        "content-security-policy": "default-src 'none'; sandbox",
      },
    });
  } catch (err) {
    if (notMigratedYet(err)) return plain(404, "Not found.");
    console.error(`[site] a website picture could not be read: ${(err as { code?: string } | null)?.code ?? (err instanceof Error ? err.name : "error")}`);
    return plain(503, "Unavailable.", { "retry-after": "30" });
  }
}
