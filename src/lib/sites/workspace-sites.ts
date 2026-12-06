import { db } from "@/lib/db";
import { websitesAllowed } from "@/lib/entitlements";
import { listSites, siteWithinPlan, type SiteListEntry } from "@/lib/sites/content";
import { checkNewSiteKey, siteKeyOf } from "@/lib/sites/keys";
import { currentTenant } from "@/lib/tenancy/resolve";

/**
 * The current workspace's websites against its plan (owner, 6 Dec 2026 — "multiple websites depending on the plan"):
 * which it has, how many the plan allows (src/lib/entitlements.ts `websitesAllowed`; null: no limit), and whether one
 * more may be made. The Website page and the editors' actions read this; permissions are theirs.
 */

export type WebsiteAllowance = {
  sites: SiteListEntry[];
  /** Websites the plan allows; null: no limit. */
  allowed: number | null;
  /** Whether another website may be made now. */
  canAdd: boolean;
  /** The workspace's own name in addresses, for "<name>.<workspace>.<SITES_DOMAIN>". */
  workspaceSlug: string;
};

export async function websiteAllowance(): Promise<WebsiteAllowance> {
  const [tenant, sites] = await Promise.all([currentTenant(), listSites(db)]);
  const allowed = websitesAllowed(tenant.entitlements);
  return { sites, allowed, canAdd: sites.length > 0 && (allowed === null || sites.length < allowed), workspaceSlug: tenant.slug };
}

/**
 * The website a request names (`?site=` or an action's argument), when it is one the workspace has and its plan allows
 * now. Null otherwise — a made-up key, or a website the plan has dropped below. Nothing named: the first website.
 */
export async function siteInPlan(raw: unknown): Promise<string | null> {
  const key = siteKeyOf(raw);
  if (!key) return null;
  const { sites, allowed } = await websiteAllowance();
  return siteWithinPlan(sites, key, allowed) ? key : null;
}

/**
 * Checks what was asked for one more website — `{ key, name }`, the address name and what to call it — against the plan
 * and the websites there are. Nothing asked (null or undefined): the first website, made when there is none yet.
 */
export async function newSiteSlot(raw: unknown): Promise<{ ok: true; key: string; name: string | null; first: boolean } | { ok: false; error: string }> {
  if (raw === undefined || raw === null) return { ok: true, key: "site", name: null, first: true };
  const r = typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const key = checkNewSiteKey(r.key);
  if (!key.ok) return key;
  const name = typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 80) : null;
  const { sites, allowed, canAdd } = await websiteAllowance();
  if (sites.length === 0) return { ok: false, error: "Make the workspace's first website before adding another." };
  if (!canAdd) return { ok: false, error: allowed === 1 ? "Your plan includes one website. Choose a plan with more to add another." : `Your plan includes ${allowed} websites, and they are all made. Choose a plan with more to add another.` };
  if (sites.some((s) => s.key === key.key)) return { ok: false, error: `There is a website called "${key.key}" already. Choose another address name.` };
  return { ok: true, key: key.key, name, first: false };
}
