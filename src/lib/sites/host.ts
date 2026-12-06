import { normaliseHost, protocolFor } from "@/lib/tenancy/host";
import { PLATFORM_HOSTS, SLUG_PATTERN } from "@/lib/workspace-names";
import { checkNewSiteKey, PRIMARY_SITE_KEY, siteHostLabel } from "@/lib/sites/keys";

/**
 * Deskzo Sites' own domain (owner, 4 Dec 2026: "deskzo.site"), set as SITES_DOMAIN. Unset: no host is a
 * site's and nothing here answers — the feature is off on this server.
 *
 *   · <workspace>.<SITES_DOMAIN>  → that workspace's published website (src/app/site-public), its first;
 *   · <name>.<workspace>.<SITES_DOMAIN> → another of its websites, the one whose key is <name> (src/lib/sites/keys.ts);
 *   · the bare domain and www.    → nothing yet (the catalogue lives on deskzo.com/sites); later, preview links.
 *
 * Separate from PLATFORM_DOMAIN on purpose: a customer's website never shares an address, cookies or
 * a session with the CRM, so nothing a site shows can read a CRM sign-in.
 */

/** `siteKey`: which of the workspace's websites — "site" for the first, on the workspace's own address. */
export type SiteHost = { kind: "site"; slug: string; siteKey: string; host: string } | { kind: "siteRoot"; host: string };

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
  const labels = name.slice(0, -(domain.length + 1)).split(".");
  // A workspace's name, never one of the platform's own (admin, cms…), with at most one website's name before it.
  // Anything else is nobody's.
  const slug = labels[labels.length - 1];
  if (labels.length > 2 || PLATFORM_HOSTS.has(slug) || !SLUG_PATTERN.test(slug)) return { kind: "siteRoot", host };
  if (labels.length === 1) return { kind: "site", slug, siteKey: PRIMARY_SITE_KEY, host };
  const key = checkNewSiteKey(labels[0]);
  return key.ok ? { kind: "site", slug, siteKey: key.key, host } : { kind: "siteRoot", host };
}

/**
 * A website's public address, as visitors type it: "https://acme.deskzo.site", "https://bakery.acme.deskzo.site". Null
 * where Sites is off on this server (no SITES_DOMAIN). On a development server, with the port the app answers on.
 */
export function publicSiteUrl(workspaceSlug: string, siteKey: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const domain = sitesDomain(env);
  if (!domain) return null;
  const port = env.PLATFORM_PORT?.trim();
  const host = `${siteHostLabel(workspaceSlug, siteKey)}.${domain}${port ? `:${port}` : ""}`;
  return `${protocolFor(host)}://${host}`;
}

/** The folder the site pages are rendered from. It answers on Sites' hosts only (src/proxy.ts). */
export const SITE_FOLDER = "/site-public";

/** Where the proxy sends a request on a site's host: "/site-public/<slug>/<path>". */
export function siteRewritePath(slug: string, pathname: string): string {
  const path = pathname === "/" ? "" : pathname.replace(/\/+$/, "");
  return `${SITE_FOLDER}/${slug}${path}`;
}
