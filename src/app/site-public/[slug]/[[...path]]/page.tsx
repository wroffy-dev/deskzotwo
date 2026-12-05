import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { moduleEntitled } from "@/lib/entitlements";
import { liveSpec } from "@/lib/sites/content";
import { siteLive } from "@/lib/sites/live-blocks";
import { classifySiteHost } from "@/lib/sites/host";
import { pageAt } from "@/lib/sites/spec";
import { requestHost } from "@/lib/tenancy/host";
import { tenantBySlug } from "@/lib/tenancy/registry";
import { runAsTenant } from "@/lib/tenancy/resolve";
import { SiteView } from "@/components/sites/render";

/**
 * A workspace's published website (Deskzo Sites), at <workspace>.<SITES_DOMAIN>. The proxy rewrites a
 * site host's request here (src/proxy.ts, src/lib/sites/host.ts) and refuses this folder on every other
 * host; the page checks the host again, so a request that reached it any other way finds nothing.
 *
 * Shows only what was published (src/lib/sites/content.ts liveSpec) — never the draft — and only for a
 * workspace that is running and whose plan has the "site" module. Anything else is a plain 404.
 *
 * A business's own blocks (booking, menu, enquiry form) read what they show as the workspace, here, when the page is
 * drawn (src/lib/sites/live-blocks.ts); one whose module isn't installed is left out.
 */

type Params = { slug: string; path?: string[] };

const load = cache(async (slug: string, path: string[] | undefined) => {
  const host = requestHost(await headers());
  const site = typeof host === "string" ? classifySiteHost(host) : null;
  if (!site || site.kind !== "site" || site.slug !== slug) return null;
  const tenant = await tenantBySlug(slug);
  if (!tenant || tenant.status !== "ACTIVE" || tenant.moving) return null;
  if (!moduleEntitled(tenant.entitlements, tenant.country, "site")) return null;
  return runAsTenant(tenant, async () => {
    const live = await liveSpec(db);
    if (!live) return null;
    const page = pageAt(live.spec, (path ?? []).join("/"));
    return page ? { spec: live.spec, page, blocks: await siteLive(page) } : null;
  });
});

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug, path } = await params;
  const found = await load(slug, path);
  if (!found) return { title: "Not found", robots: { index: false } };
  const { spec, page } = found;
  const title = page.doc.seo.title || page.doc.title;
  return {
    title: page.slug === "home" ? `${spec.name} · ${title}` : `${title} · ${spec.name}`,
    description: page.doc.seo.description || undefined,
    robots: page.doc.seo.noindex ? { index: false } : undefined,
    icons: [],
  };
}

export default async function Page({ params }: { params: Promise<Params> }) {
  const { slug, path } = await params;
  const found = await load(slug, path);
  if (!found) notFound();
  return <SiteView spec={found.spec} page={found.page} live={found.blocks} />;
}
