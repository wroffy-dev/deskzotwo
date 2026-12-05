import { notFound, permanentRedirect } from "next/navigation";
import { TEMPLATE_KEY } from "@/lib/sites/catalogue";
import { previewHref } from "@/lib/sites/gallery";

/**
 * A design's pages used to be previewed at /sites/<design>/<page>; they are at /sites/<design>/preview/<page> now,
 * and /sites/<design> is the design's details. Old links land on the same page of the preview.
 */
export default async function OldPreviewAddress({ params }: { params: Promise<{ design: string; page: string[] }> }) {
  const { design, page } = await params;
  const path = page.join("/");
  if (!TEMPLATE_KEY.test(design) || !/^[a-z0-9/-]{1,200}$/.test(path)) notFound();
  permanentRedirect(previewHref(design, path));
}
