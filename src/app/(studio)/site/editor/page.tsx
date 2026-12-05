import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { loadStudioEditor } from "@/actions/site-studio";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { StudioEditor } from "@/components/sites/studio/editor/editor";
import { configureHref } from "@/lib/sites/configurator";
import { platformDomain, protocolFor } from "@/lib/tenancy/host";

/**
 * The studio editor of the workspace's version-2 website (/site/editor). A workspace without one, a site made by the
 * first editor, or a person who may neither edit nor publish goes to the Website page, which says what there is.
 */

export const metadata: Metadata = { title: "Website editor" };

/** Where a premium design's plans are chosen: the design's "Configure and buy" on deskzo.com. */
function plansFor(design: string): string {
  const port = process.env.PLATFORM_PORT?.trim();
  const host = `www.${platformDomain()}${port ? `:${port}` : ""}`;
  return `${protocolFor(host)}://${host}${configureHref(design)}`;
}

export default async function EditorPage() {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const data = await loadStudioEditor();
  if (!data) redirect("/site");
  return <StudioEditor initial={data} plansHref={plansFor(data.site.template.key)} />;
}
