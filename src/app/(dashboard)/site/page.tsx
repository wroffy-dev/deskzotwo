import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, PenLine, Plus } from "lucide-react";
import { loadSitePage } from "@/actions/site";
import { loadStudioEditor } from "@/actions/site-studio";
import { isModuleEnabled } from "@/actions/module";
import { ModuleDisabledNotice } from "@/components/settings/module-disabled-notice";
import { SiteEditor } from "@/components/sites/site-editor";
import { PUBLISH_NEEDS_WORDS } from "@/lib/sites/studio/store";
import { siteHostLabel, sitePreviewBase, siteQuery } from "@/lib/sites/keys";
import { sitesDomain } from "@/lib/sites/host";
import { websiteAllowance } from "@/lib/sites/workspace-sites";
import { platformDomain, protocolFor } from "@/lib/tenancy/host";

/**
 * Website (Deskzo Sites, owner 4 Dec 2026 — src/lib/sites): the workspace's own website, started from a
 * design and edited here. The "site" module; `site.edit` or `site.publish` opens it — with neither, the
 * page is not found.
 *
 * A website made from a version-2 design is edited in the studio editor (/site/editor), full screen; this page then
 * says where it stands and opens it.
 *
 * A workspace may have more websites, as many as its plan allows (src/lib/sites/workspace-sites.ts): `?site=<key>` opens
 * one of the others, and the list above says which there are and offers to add one while the plan has room.
 */

/** Deskzo's design gallery, where every design has "Build a website like this" (it comes back to /site/start/…). */
function galleryHref(): string {
  const port = process.env.PLATFORM_PORT?.trim();
  const host = `${platformDomain()}${port ? `:${port}` : ""}`;
  return `${protocolFor(host)}://${host}/sites`;
}

/** The workspace's websites, which one is open, and "Add a website" while the plan allows another. */
async function SitesBar({ current }: { current: string }) {
  const { sites, allowed, canAdd, workspaceSlug } = await websiteAllowance();
  if (sites.length === 0) return null;
  const domain = sitesDomain();
  if (sites.length === 1 && !canAdd) return null;
  return (
    <nav aria-label="Your websites" className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-3">
      <span className="text-sm text-muted">
        Websites: {sites.length}
        {allowed === null ? "" : ` of ${allowed}`}
      </span>
      {sites.map((s, i) => {
        const shown = allowed === null || i < Math.max(allowed, 1);
        const label = s.name || (s.key === "site" ? "Main website" : s.key);
        return (
          <Link
            key={s.key}
            href={`/site${siteQuery(s.key)}`}
            aria-current={s.key === current ? "page" : undefined}
            title={domain ? `${siteHostLabel(workspaceSlug, s.key)}.${domain}` : undefined}
            className={`inline-flex h-8 items-center rounded-md border px-3 text-sm ${s.key === current ? "border-brand bg-brand/10 font-semibold text-text" : "border-line-strong text-text hover:bg-surface-sunken"} ${shown ? "" : "opacity-50"}`}
          >
            {label}
            {!shown && " (not in your plan)"}
          </Link>
        );
      })}
      {canAdd && (
        <a href={galleryHref()} className="inline-flex h-8 items-center gap-1 rounded-md border border-dashed border-line-strong px-3 text-sm font-medium text-brand hover:bg-surface-sunken">
          <Plus className="h-4 w-4" aria-hidden="true" /> Add a website
        </a>
      )}
    </nav>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<{ site?: string | string[] }> }) {
  if (!(await isModuleEnabled("site"))) return <ModuleDisabledNotice moduleKey="site" />;
  const asked = (await searchParams).site;
  const siteKey = typeof asked === "string" ? asked : undefined;
  const studio = await loadStudioEditor(siteKey);
  if (studio) {
    const { site } = studio;
    const q = siteQuery(site.key);
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-text">Website</h1>
          <p className="mt-1 text-sm text-muted">Edit your pages in the editor, then publish. Visitors see the published version until you publish again.</p>
        </div>
        <SitesBar current={site.key} />
        <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-text">{site.name || site.doc.name || "Your website"}</h2>
            <p className="text-sm text-muted">
              Made from {site.template.key} (version {site.template.version}) · {site.doc.pages.length} pages · draft saved {site.draftSavedAt.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} ·{" "}
              {site.live ? `live: version ${site.live.number}` : "not published yet"}
            </p>
            {site.publishNeeds && <p className="text-sm text-warning">{PUBLISH_NEEDS_WORDS[site.publishNeeds] ?? "Publishing isn't open for this site yet."}</p>}
            {site.data.sample && <p className="text-sm text-muted">It still has the design&apos;s sample business, products and pictures. Replace them before you publish.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/site/editor${q}`} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-3 text-sm font-semibold text-brand-contrast hover:brightness-110">
              <PenLine className="h-4 w-4" aria-hidden="true" /> Open the editor
            </Link>
            <a href={sitePreviewBase(site.key)} target="_blank" rel="noopener" className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong px-3 text-sm font-medium hover:bg-surface-sunken">
              <ExternalLink className="h-4 w-4" aria-hidden="true" /> Preview the draft
            </a>
          </div>
        </section>
      </div>
    );
  }
  const data = await loadSitePage(siteKey);
  if (!data) notFound();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-text">Website</h1>
        <p className="mt-1 text-sm text-muted">
          {data.site
            ? "Edit your pages and sections, then publish. Visitors see the published version until you publish again."
            : "Start your website from a design made for your kind of business. You can change everything afterwards."}
        </p>
      </div>
      <SitesBar current={data.key} />
      <SiteEditor data={data} />
    </div>
  );
}
