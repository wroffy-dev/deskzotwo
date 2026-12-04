import { normaliseHost } from "@/lib/tenancy/host";
import { PLATFORM_HOSTS, SLUG_PATTERN } from "@/lib/workspace-names";

/**
 * Deskzo Sites' own domain (owner, 4 Dec 2026: "deskzo.site"), set as SITES_DOMAIN. Unset: no host is a
 * site's and nothing here answers — the feature is off on this server.
 *
 *   · <workspace>.<SITES_DOMAIN>  → that workspace's published website (src/app/site-public);
 *   · the bare domain and www.    → nothing yet (the catalogue lives on deskzo.com/sites); later, preview links.
 *
 * Separate from PLATFORM_DOMAIN on purpose: a customer's website never shares an address, cookies or
 * a session with the CRM, so nothing a site shows can read a CRM sign-in.
 */

export type SiteHost = { kind: "site"; slug: string; host: string } | { kind: "siteRoot"; host: string };

export function sitesDomain(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = normaliseHost(env.SITES_DOMAIN);
  const domain = raw ? raw.replace(/:\d+$/, "") : null;
  if (!domain || !domain.includes(".") && domain !== "localhost") return null;
  // Never the CRM's own domain, nor one under it or above it: that would hand workspaces' CRM addresses to the sites.
  const platform = normaliseHost(env.PLATFORM_DOMAIN)?.replace(/:\d+$/, "");
  if (platform && (domain === platform || domain.endsWith(`.${platform}`) || platform.endsWith(`.${domain}`))) return null;
  return domain;
}

/** Whether `host` is one of Sites' — and whose. Null for every other host. */
export function classifySiteHost(host: string, env: NodeJS.ProcessEnv = process.env): SiteHost | null {
  const domain = sitesDomain(env);
  if (!domain) return null;
  const name = host.replace(/:\d+$/, "");
  if (name === domain || name === `www.${domain}`) return { kind: "siteRoot", host };
  if (!name.endsWith(`.${domain}`)) return null;
  const sub = name.slice(0, -(domain.length + 1));
  // One label, a workspace's name, never one of the platform's own (admin, cms…): anything else is nobody's.
  if (sub.includes(".") || PLATFORM_HOSTS.has(sub) || !SLUG_PATTERN.test(sub)) return { kind: "siteRoot", host };
  return { kind: "site", slug: sub, host };
}

/** The folder the site pages are rendered from. It answers on Sites' hosts only (src/proxy.ts). */
export const SITE_FOLDER = "/site-public";

/** Where the proxy sends a request on a site's host: "/site-public/<slug>/<path>". */
export function siteRewritePath(slug: string, pathname: string): string {
  const path = pathname === "/" ? "" : pathname.replace(/\/+$/, "");
  return `${SITE_FOLDER}/${slug}${path}`;
}
