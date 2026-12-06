import Link from "next/link";
import { Plus } from "lucide-react";
import { siteHostLabel, siteQuery } from "@/lib/sites/keys";
import { sitesDomain } from "@/lib/sites/host";
import { websiteAllowance } from "@/lib/sites/workspace-sites";
import { platformDomain, protocolFor } from "@/lib/tenancy/host";

/**
 * Which of the workspace's websites a Website page is about (owner, 6 Dec 2026 — src/lib/sites/workspace-sites.ts), on
 * Overview, Enquiries and Settings alike: each link opens the same page for another website, and "Add a website" shows
 * while the plan has room. Nothing when there is one website and no room for another.
 */

/** Deskzo's design gallery, where every design has "Build a website like this" (it comes back to /site/start/…). */
export function galleryHref(): string {
  const port = process.env.PLATFORM_PORT?.trim();
  const host = `${platformDomain()}${port ? `:${port}` : ""}`;
  return `${protocolFor(host)}://${host}/sites`;
}

export async function SitesBar({ current, path = "/site" }: { current: string; /** The Website page each link opens. */ path?: string }) {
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
            href={`${path}${siteQuery(s.key)}`}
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
