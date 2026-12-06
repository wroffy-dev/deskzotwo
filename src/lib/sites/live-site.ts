import { headers } from "next/headers";
import { cache } from "react";
import { db } from "@/lib/db";
import { moduleEntitled, websitesAllowed } from "@/lib/entitlements";
import { listSites, liveSpec, siteWithinPlan } from "@/lib/sites/content";
import { PRIMARY_SITE_KEY } from "@/lib/sites/keys";
import { classifySiteHost } from "@/lib/sites/host";
import { liveStudio } from "@/lib/sites/studio/store";
import { withItemPrices } from "@/lib/sites/item-prices";
import { offlineWords, readSiteSwitches, TAKES_NOTHING } from "@/lib/sites/site-switches";
import { takesNow } from "@/lib/sites/site-orders";
import { requestHost } from "@/lib/tenancy/host";
import { tenantBySlug } from "@/lib/tenancy/registry";
import { runAsTenant } from "@/lib/tenancy/resolve";

/**
 * The published website a request on a site's host is for (src/app/site-public/): only on that workspace's own site
 * host, only for a running workspace whose plan has the "site" module, and only what was published. A site made in
 * the studio editor (version 2) comes back as its document and the business's data; an older one as its spec.
 *
 * Which of the workspace's websites comes from the host (src/lib/sites/host.ts): the first on <workspace>.<SITES_DOMAIN>,
 * another on <name>.<workspace>.<SITES_DOMAIN> — and that one only while the plan's number of websites includes it
 * (src/lib/sites/content.ts `siteWithinPlan`).
 *
 * With either comes the workspace (`tenant`), for what a page reads as the workspace when it is drawn: a business's own
 * blocks and sections (src/lib/sites/live-blocks.ts). Server-side only: never handed to the page's client parts.
 *
 * And which website it is (`key`), and whether Website › Settings keeps it out of search engines (`searchHidden`,
 * owner 6 Dec 2026): its pages then say noindex, its robots.txt is shut and its sitemap is empty.
 *
 * And, for a studio site, the words of Website › Settings' coming-soon or maintenance screen while it is on (`offline`,
 * src/lib/sites/site-switches.ts): every page shows that instead, kept out of search engines as above. And what it
 * takes (`takes`): orders, appointment requests and online payment, as Website › Settings has them — nothing while the
 * site still has its design's sample details.
 */

/** The site's own address, as visitors and search engines see it. */
export function siteOrigin(host: string, proto: string | null): string {
  const scheme = proto === "http" || proto === "https" ? proto : /(^|\.)localhost(:\d+)?$/.test(host) ? "http" : "https";
  return `${scheme}://${host}`;
}

export const findLiveSite = cache(async (slug: string) => {
  const h = await headers();
  const host = requestHost(h);
  const site = typeof host === "string" ? classifySiteHost(host) : null;
  if (!site || site.kind !== "site" || site.slug !== slug || typeof host !== "string") return null;
  const tenant = await tenantBySlug(slug);
  if (!tenant || tenant.status !== "ACTIVE" || tenant.moving) return null;
  if (!moduleEntitled(tenant.entitlements, tenant.country, "site")) return null;
  const key = site.siteKey;
  if (key !== PRIMARY_SITE_KEY && !siteWithinPlan(await runAsTenant(tenant, () => listSites(db)), key, websitesAllowed(tenant.entitlements))) return null;
  const origin = siteOrigin(host, h.get("x-forwarded-proto"));
  const [studio, settings, switches] = await runAsTenant(tenant, () => Promise.all([liveStudio(db, key), db.site.findUnique({ where: { key }, select: { searchHidden: true } }), readSiteSwitches(key)]));
  const searchHidden = settings?.searchHidden === true;
  if (studio) {
    // Products linked to CRM items take the item's price and availability (roadmap Phase 1): the pages and the orders alike.
    studio.data = await runAsTenant(tenant, () => withItemPrices(db, studio.data));
    const offline = switches.offline ? offlineWords(switches.offline) : null;
    // Orders and appointment requests (Website › Settings): none from a site still showing its design's sample details.
    // Online payment only while the workspace's gateway can take it (src/lib/sites/site-orders.ts `onlinePayReady`).
    const takes = studio.data.sample ? TAKES_NOTHING : await runAsTenant(tenant, () => takesNow(switches.takes));
    return { kind: "studio" as const, origin, tenant, key, searchHidden: searchHidden || !!offline, offline, takes, ...studio };
  }
  const live = await runAsTenant(tenant, () => liveSpec(db, key));
  return live ? { kind: "spec" as const, origin, tenant, key, searchHidden, spec: live.spec } : null;
});
