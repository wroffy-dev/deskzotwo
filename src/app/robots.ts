import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { searchPolicy } from "@/lib/cms/search-policy";
import { closedRobotsRules, publicSiteRobotsRules } from "@/lib/seo/crawlers";
import { classifySiteHost } from "@/lib/sites/host";
import { findLiveSite } from "@/lib/sites/live-site";
import { siteRobotsRules } from "@/lib/sites/studio/seo";
import { classifyHost, protocolFor, requestHost } from "@/lib/tenancy/host";

/**
 * Nothing in here is for a search index or a training corpus — except the public website (below).
 *
 * `robots.txt` is a request, not a control — it is obeyed by the crawlers that were never the
 * problem and ignored by the ones that were. It is worth serving anyway for two reasons: the large
 * declared collectors (GPTBot, ClaudeBot, CCBot, Google-Extended) genuinely do honour it, and it
 * is the artefact an auditor asks to see. The control that does not depend on goodwill is the
 * user-agent block in `src/proxy.ts`, and behind that, the fact that every page worth scraping
 * needs a session.
 *
 * Everything is disallowed for everyone, so there is no list to keep up to date and no new page
 * that is accidentally public. The named agents add nothing technically — `*` already covers
 * them — but naming them means a crawler operator reading this file cannot claim the exclusion was
 * ambiguous, and several of these read their own name in preference to the wildcard. The lists and
 * the rules are in src/lib/seo/crawlers.ts, where the SEO engine reads them too.
 */

/**
 * Every host but one: everything disallowed, as above. The exception is the platform's public website
 * — the bare domain and www. (src/app/platform-site) — which exists to be found: search engines may
 * crawl it, except signing up, and are pointed at its sitemap. AI search crawlers may read it on the
 * same terms (owner decision S-D2: an AI answer that quotes the site links to it); AI training
 * crawlers and the SEO tools' crawlers stay shut out there too. The two AI choices are the CMS's since
 * 5 Oct 2026 (Settings › Search & AI); while it keeps the whole site out of search, no AI crawler is let
 * in and no sitemap is named — search engines still fetch pages, to read their noindex.
 *
 * A customer's published website on its Deskzo Sites host (<workspace>.<SITES_DOMAIN>) is the other exception: it
 * exists to be found too, on the same terms (src/lib/sites/studio/seo.ts `siteRobotsRules`). Shut while it shows
 * its design's sample details, and on a site host with nothing published.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const host = requestHost(await headers());
  const siteHost = typeof host === "string" ? classifySiteHost(host) : null;
  if (siteHost?.kind === "site") {
    const site = await findLiveSite(siteHost.slug);
    if (!site) return { rules: closedRobotsRules() };
    // Kept out of search engines by Website › Settings (owner, 6 Dec 2026): shut, as a site on its sample details is.
    if (site.searchHidden) return { rules: closedRobotsRules() };
    return site.kind === "studio" ? siteRobotsRules({ sample: site.data.sample, origin: site.origin, sitemap: true }) : siteRobotsRules({ sample: false, origin: site.origin, sitemap: false });
  }
  if (typeof host === "string" && classifyHost(host).kind === "root") {
    const policy = await searchPolicy();
    const rules = publicSiteRobotsRules(policy);
    return policy.hidden ? { rules } : { rules, sitemap: `${protocolFor(host)}://${host}/sitemap.xml` };
  }
  return { rules: closedRobotsRules() };
}
