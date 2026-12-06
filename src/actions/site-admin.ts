"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { moduleAvailableForTenant, requireModuleAccess } from "@/lib/modules-access";
import { enquirySummary, siteEnquiries, type SiteEnquiryRow } from "@/lib/sites/enquiries";
import { publicSiteUrl } from "@/lib/sites/host";
import { siteInPlan } from "@/lib/sites/workspace-sites";
import { DOC_VERSION } from "@/lib/sites/studio/schema";
import { currentTenant } from "@/lib/tenancy/resolve";
import type { ActionResult } from "@/actions/company";

/**
 * Website › Overview, Enquiries and Settings (owner, 6 Dec 2026 — "the website admin panel the customer manages the
 * website from: its settings, leads…"). Each is for one of the workspace's websites (`?site=`, the first when none).
 *
 *   · Overview: `site.edit` or `site.publish`, as the Website page always was.
 *   · Enquiries and Settings: `site.publish`. Enquiries hold the names, numbers and messages of people who wrote in, which
 *     somebody who only edits the pages has no need to see; Settings change what the published site does.
 */

const NOT_ALLOWED = "You can't manage the website.";
const NOT_IN_PLAN = "This website isn't in your plan. Reload the Website page.";

async function who() {
  const user = await requireModuleAccess("site");
  const [mayEdit, mayPublish] = await Promise.all([can(user.id, "site.edit"), can(user.id, "site.publish")]);
  return { user, mayEdit, mayPublish };
}

export type SiteAdminView = {
  key: string;
  /** What the workspace calls it; null: the site's own name. */
  name: string | null;
  /** The site's own name, from its pages. */
  siteName: string;
  /** Made in the studio editor (version 2): only these have the enquiry form. */
  studio: boolean;
  /** Its public address; null where Sites is off on this server. */
  address: string | null;
  published: boolean;
  searchHidden: boolean;
  enquiryOwnerUserId: string | null;
  mayEdit: boolean;
  mayPublish: boolean;
  /** Whether the plan has Leads: without it an enquiry makes a contact only. */
  leadsOn: boolean;
};

/** The website a page is about, with what this person may do to it. Null: no website by that name, or nothing allowed. */
export async function loadSiteAdmin(siteKey?: unknown): Promise<SiteAdminView | null> {
  const { mayEdit, mayPublish } = await who();
  if (!mayEdit && !mayPublish) return null;
  const key = await siteInPlan(siteKey);
  if (!key) return null;
  const site = await db.site.findUnique({ where: { key }, select: { key: true, name: true, draft: true, liveRevisionId: true, searchHidden: true, enquiryOwnerUserId: true } });
  if (!site) return null;
  const [tenant, leadsOn] = await Promise.all([currentTenant(), moduleAvailableForTenant("leads")]);
  const draft = site.draft as { v?: unknown; name?: unknown } | null;
  const siteName = typeof draft?.name === "string" && draft.name.trim() ? draft.name.trim() : "Your website";
  return {
    key: site.key,
    name: site.name,
    siteName,
    studio: draft?.v === DOC_VERSION,
    address: publicSiteUrl(tenant.slug, site.key),
    published: !!site.liveRevisionId,
    searchHidden: site.searchHidden,
    enquiryOwnerUserId: site.enquiryOwnerUserId,
    mayEdit,
    mayPublish,
    leadsOn,
  };
}

export type EnquiriesView = { rows: SiteEnquiryRow[]; total: number };

/** A website's enquiries, a page at a time. */
export async function loadSiteEnquiries(siteKey: unknown, page: number): Promise<ActionResult<EnquiriesView>> {
  const { mayPublish } = await who();
  if (!mayPublish) return { ok: false, error: NOT_ALLOWED };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  return { ok: true, data: await siteEnquiries(key, page) };
}

/** For the Overview: the last week's and month's enquiries, and the latest few. Null for somebody who can't see them. */
export async function loadEnquirySummary(siteKey: unknown): Promise<Awaited<ReturnType<typeof enquirySummary>> | null> {
  const { mayPublish } = await who();
  if (!mayPublish) return null;
  const key = await siteInPlan(siteKey);
  return key ? enquirySummary(key) : null;
}

/** Who enquiries may go to: everybody active. */
export async function enquiryPeople(): Promise<{ id: string; name: string }[]> {
  const { mayPublish } = await who();
  if (!mayPublish) return [];
  return db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

export type SiteSettingsInput = { name: string; enquiryOwnerUserId: string | null; searchHidden: boolean };

/** Website › Settings, saved whole. */
export async function saveSiteSettings(siteKey: unknown, input: SiteSettingsInput): Promise<ActionResult<null>> {
  const { user, mayPublish } = await who();
  if (!mayPublish) return { ok: false, error: NOT_ALLOWED };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const raw = typeof input?.name === "string" ? input.name.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
  if (raw.length > 80) return { ok: false, error: "Keep the name to 80 characters." };
  const ownerId = typeof input?.enquiryOwnerUserId === "string" && input.enquiryOwnerUserId ? input.enquiryOwnerUserId : null;
  if (ownerId && !(await db.user.findFirst({ where: { id: ownerId, active: true }, select: { id: true } }))) return { ok: false, error: "Choose somebody who still works here." };
  const searchHidden = input?.searchHidden === true;
  const before = await db.site.findUnique({ where: { key }, select: { name: true, enquiryOwnerUserId: true, searchHidden: true } });
  if (!before) return { ok: false, error: NOT_IN_PLAN };
  await db.site.update({ where: { key }, data: { name: raw || null, enquiryOwnerUserId: ownerId, searchHidden } });
  const changed = [
    (before.name ?? "") !== raw ? `name ${raw ? `"${raw}"` : "cleared"}` : "",
    before.enquiryOwnerUserId !== ownerId ? (ownerId ? "enquiries to one person" : "enquiries by the assignment rules") : "",
    before.searchHidden !== searchHidden ? (searchHidden ? "hidden from search engines" : "shown to search engines") : "",
  ].filter(Boolean);
  if (changed.length) await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Site", entityId: key, entityLabel: `Website settings: ${changed.join(", ")}` });
  revalidatePath("/site");
  revalidatePath("/site/settings");
  return { ok: true, data: null };
}
