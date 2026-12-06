import { PLATFORM_HOSTS } from "@/lib/workspace-names";

/**
 * Which of a workspace's websites (owner, 6 Dec 2026 — "a workspace can have multiple websites depending on its plan").
 *
 * Every website is a `sites` row with its own `key`. The first one keeps the key "site" and the workspace's own
 * address, <workspace>.<SITES_DOMAIN>; every other one is named when it is made, and its key is the first label of its
 * address, <key>.<workspace>.<SITES_DOMAIN> (src/lib/sites/host.ts). How many a workspace may have is its plan's
 * `websites` (src/lib/entitlements.ts `websitesAllowed`).
 *
 * Plain functions, client-safe.
 */

/** The first website's key: the one every workspace had before there could be more. */
export const PRIMARY_SITE_KEY = "site";

/** Lower-case letters, digits and single hyphens, 2–30 long, starting with a letter: one label of an address. */
const KEY_PATTERN = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){1,29}$/;

/** Words a website may not be called: the first one's own key, and the names the platform keeps for itself. */
const RESERVED = new Set([PRIMARY_SITE_KEY, "www", "mail", "api", "app", "preview", "draft"]);

/** A site key taken from a request: the first website's when none is given; null when it isn't one a site could have. */
export function siteKeyOf(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return PRIMARY_SITE_KEY;
  if (typeof raw !== "string") return null;
  return raw === PRIMARY_SITE_KEY || KEY_PATTERN.test(raw) ? raw : null;
}

/** Checks the address name asked for a new website. */
export function checkNewSiteKey(raw: unknown): { ok: true; key: string } | { ok: false; error: string } {
  const key = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!key) return { ok: false, error: "Give the website an address name." };
  if (!KEY_PATTERN.test(key)) return { ok: false, error: "An address name is 2 to 30 lower-case letters, digits or hyphens, starting with a letter." };
  if (RESERVED.has(key) || PLATFORM_HOSTS.has(key)) return { ok: false, error: `"${key}" is kept for Deskzo. Choose another name.` };
  return { ok: true, key };
}

/** Where `/site`, the editor and the preview open a website: the first one needs no `?site=`. */
export function siteQuery(key: string): string {
  return key === PRIMARY_SITE_KEY ? "" : `?site=${encodeURIComponent(key)}`;
}

/** The website's public host label: the workspace's own for the first, "<key>.<workspace>" for the others. */
export function siteHostLabel(workspaceSlug: string, key: string): string {
  return key === PRIMARY_SITE_KEY ? workspaceSlug : `${key}.${workspaceSlug}`;
}

/** Where a website's draft preview is: /site/preview for the first, /site/previews/<key> for each other. */
export function sitePreviewBase(key: string): string {
  return key === PRIMARY_SITE_KEY ? "/site/preview" : `/site/previews/${encodeURIComponent(key)}`;
}
