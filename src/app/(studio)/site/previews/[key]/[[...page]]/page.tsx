import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DraftPreviewPage } from "@/components/sites/studio/preview/draft-preview-page";
import { siteKeyOf } from "@/lib/sites/keys";

/**
 * The private draft preview of another of the workspace's websites (/site/previews/<key>[/page]) — the first one's is
 * /site/preview. Its own path, not "?site=", so the links inside the preview keep to the same website.
 */

type Params = { key: string; page?: string[] };

export const metadata: Metadata = { title: "Draft preview", robots: { index: false, follow: false } };

export default async function OtherDraftPreview({ params }: { params: Promise<Params> }) {
  const { key, page = [] } = await params;
  const siteKey = siteKeyOf(decodeURIComponent(key));
  if (!siteKey) notFound();
  return <DraftPreviewPage siteKey={siteKey} page={page} />;
}
