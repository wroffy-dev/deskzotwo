import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { loadStudioEditor } from "@/actions/site-studio";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { StudioEditor } from "@/components/sites/studio/editor/editor";
import { configureHref } from "@/lib/sites/configurator";
import { platformDomain, protocolFor } from "@/lib/tenancy/host";
import { siteQuery } from "@/lib/sites/keys";
import { readSiteSwitches } from "@/lib/sites/site-switches";

/**
 * The studio editor of the workspace's version-2 website (/site/editor). A workspace without one, a site made by the
 * first editor, or a person who may neither edit nor publish goes to the Website page, which says what there is.
 * `?site=<key>` opens another of the workspace's websites (src/lib/sites/keys.ts), and `?note=<id>` the Notes panel at a
 * note. What Website › Features switched off isn't offered (src/lib/sites/studio/features.ts).
 */

export const metadata: Metadata = { title: "Website editor" };

/** Where a premium design's plans are chosen: the design's "Configure and buy" on deskzo.com. */
function plansFor(design: string): string {
  const port = process.env.PLATFORM_PORT?.trim();
  const host = `www.${platformDomain()}${port ? `:${port}` : ""}`;
  return `${protocolFor(host)}://${host}${configureHref(design)}`;
}

export default async function EditorPage({ searchParams }: { searchParams: Promise<{ site?: string | string[]; note?: string | string[] }> }) {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const params = await searchParams;
  const asked = params.site;
  const siteKey = typeof asked === "string" ? asked : undefined;
  // `?note=<id>`: a notice about a note (src/lib/sites/notes.ts) opens the Notes panel at it.
  const openNote = typeof params.note === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(params.note) ? params.note : null;
  const data = await loadStudioEditor(siteKey);
  if (!data) redirect(siteKey ? `/site${siteQuery(siteKey)}` : "/site");
  const { featuresOff } = await readSiteSwitches(data.site.key);
  return <StudioEditor initial={data} plansHref={plansFor(data.site.template.key)} featuresOff={featuresOff} openNote={openNote} />;
}
