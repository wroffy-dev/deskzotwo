import type { Metadata } from "next";
import { DraftPreviewPage } from "@/components/sites/studio/preview/draft-preview-page";

/**
 * The private preview of the workspace's version-2 draft (/site/preview[/page]), as last saved. Its demos run on the
 * site's own data but send, charge and book nothing. Another of the workspace's websites is previewed at
 * /site/previews/<key>[/page].
 */

type Params = { page?: string[] };

export const metadata: Metadata = { title: "Draft preview", robots: { index: false, follow: false } };

export default async function DraftPreview({ params }: { params: Promise<Params> }) {
  const { page = [] } = await params;
  return <DraftPreviewPage siteKey="site" page={page} />;
}
