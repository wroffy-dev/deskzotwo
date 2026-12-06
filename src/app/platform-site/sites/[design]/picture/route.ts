import { offeredDesign } from "@/lib/sites/gallery";
import { designPicture, isPictureDevice, PICTURE_PAGE, PICTURE_RECIPE, PICTURE_SHOT, pictureSrc, PictureError, standInPicture } from "@/lib/sites/design-pictures";
import { pageAt } from "@/lib/sites/spec";
import { productBySlug } from "@/lib/sites/studio/data";
import { resolvePath } from "@/lib/sites/studio/schema";

/**
 * A picture of a design's page on deskzo.com/sites (src/lib/sites/design-pictures.ts):
 * /sites/<design>/picture?v=<version>&r=<recipe>&device=desktop|phone[&page=<path>]&w=<width>, as WebP.
 *
 * Only the version on offer, its own pages and the widths the pages use are taken, so nobody can make this server
 * photograph anything else or fill its disk: an older version's or recipe's address moves to the current one's, and
 * anything else is not found. The address holds both, so a picture is kept by browsers for a year. When the browser can't
 * take it, the design's colour and name stand in for a minute, then it is tried again.
 */

const text = (body: string, status: number) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

const webp = (bytes: Buffer, cacheControl: string) =>
  new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "content-type": "image/webp",
      "content-length": String(bytes.byteLength),
      "cache-control": cacheControl,
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });

export async function GET(request: Request, { params }: { params: Promise<{ design: string }> }) {
  const { design } = await params;
  const q = new URL(request.url).searchParams;
  const device = q.get("device");
  const page = q.get("page") ?? "";
  const width = Number(q.get("w"));
  if (!isPictureDevice(device) || page.length > 120 || !PICTURE_PAGE.test(page) || !PICTURE_SHOT[device].widths.includes(width)) return text("Not found.", 404);

  const t = await offeredDesign(design).catch(() => null);
  if (!t) return text("Not found.", 404);
  // One of the design's own pages, as its screen page will draw it (src/components/sites/studio/site.tsx `studioPage`).
  if (t.studio) {
    const found = resolvePath(t.studio.doc, page);
    if (!found || (found.page.kind === "product" && !(found.productSlug && productBySlug(t.studio.data, found.productSlug)))) return text("Not found.", 404);
  } else if (!pageAt(t.spec, page)) {
    return text("Not found.", 404);
  }
  if (q.get("v") !== t.versionId || q.get("r") !== PICTURE_RECIPE) {
    return new Response(null, { status: 302, headers: { location: pictureSrc(t, page, device, width), "cache-control": "no-store" } });
  }

  try {
    return webp(await designPicture({ key: t.key, versionId: t.versionId, page, device, width }), "public, max-age=31536000, immutable");
  } catch (err) {
    console.error(`[sites] a design picture could not be taken (${t.key} ${device} ${page || "home"}): ${err instanceof PictureError ? err.message : err instanceof Error ? err.name : "error"}`);
    return webp(await standInPicture({ name: t.name, accent: t.spec.theme.accent }, device, width), "public, max-age=60");
  }
}
