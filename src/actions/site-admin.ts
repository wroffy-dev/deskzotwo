"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { moduleAvailableForTenant, requireModuleAccess } from "@/lib/modules-access";
import { enquirySummary, siteEnquiries, type SiteEnquiryRow } from "@/lib/sites/enquiries";
import { publicSiteUrl } from "@/lib/sites/host";
import { siteInPlan } from "@/lib/sites/workspace-sites";
import { checkSiteDoc, DOC_VERSION } from "@/lib/sites/studio/schema";
import { featureRows, isFeatureKey, type FeatureRow } from "@/lib/sites/studio/features";
import { sectionInstalled } from "@/lib/sites/studio/business-sections";
import { installedBlockModules } from "@/lib/sites/live-blocks";
import { cleanOffline, cleanTakes, readSiteSwitches, writeFeaturesOff, writeOffline, writeTakes, type Offline, type SiteTakes } from "@/lib/sites/site-switches";
import { onlinePayReady } from "@/lib/sites/site-orders";
import { liveStudio } from "@/lib/sites/studio/store";
import { currentTenant } from "@/lib/tenancy/resolve";
import type { ActionResult } from "@/actions/company";

/**
 * Website › Overview, Enquiries and Settings (owner, 6 Dec 2026 — "the website admin panel the customer manages the
 * website from: its settings, leads…"). Each is for one of the workspace's websites (`?site=`, the first when none).
 *
 *   · Overview: `site.edit` or `site.publish`, as the Website page always was.
 *   · Enquiries and Settings: `site.publish`. Enquiries hold the names, numbers and messages of people who wrote in, which
 *     somebody who only edits the pages has no need to see; Settings change what the published site does.
 *   · Features (owner, 6 Dec 2026): `site.publish`, as Settings — what the editor offers, with where each is used.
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
  /** The coming-soon or maintenance screen, while it is on (src/lib/sites/site-switches.ts). */
  offline: Offline | null;
  mayEdit: boolean;
  mayPublish: boolean;
  /** Whether the plan has Leads: without it an enquiry makes a contact only. */
  leadsOn: boolean;
  /** Website › Settings' orders, appointment requests and online payment (src/lib/sites/site-orders.ts). */
  takes: SiteTakes;
  /** Why online payment can't be taken now; null when it can. */
  payBlocked: string | null;
  /** The published site still shows its design's sample details, so it takes nothing whatever is switched on. */
  sampleData: boolean;
};

/** The website a page is about, with what this person may do to it. Null: no website by that name, or nothing allowed. */
export async function loadSiteAdmin(siteKey?: unknown): Promise<SiteAdminView | null> {
  const { mayEdit, mayPublish } = await who();
  if (!mayEdit && !mayPublish) return null;
  const key = await siteInPlan(siteKey);
  if (!key) return null;
  const site = await db.site.findUnique({ where: { key }, select: { key: true, name: true, draft: true, liveRevisionId: true, searchHidden: true, enquiryOwnerUserId: true } });
  if (!site) return null;
  const [tenant, leadsOn, switches, pay, live] = await Promise.all([
    currentTenant(),
    moduleAvailableForTenant("leads"),
    readSiteSwitches(site.key),
    onlinePayReady().catch(() => ({ ok: false as const, why: "Online payment couldn't be checked just now." })),
    liveStudio(db, site.key).catch(() => null),
  ]);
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
    offline: switches.offline,
    mayEdit,
    mayPublish,
    leadsOn,
    takes: switches.takes,
    payBlocked: pay.ok ? null : pay.why,
    sampleData: !!live?.data.sample,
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

export type SiteSettingsInput = { name: string; enquiryOwnerUserId: string | null; searchHidden: boolean; offline?: Offline | null; takes?: SiteTakes };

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
  // Coming soon or maintenance (owner, 6 Dec 2026, as Elementor's maintenance mode): saved first, as it is the one that
  // can be refused (a workspace waiting for its update), so nothing is half saved.
  const offlineBefore = (await readSiteSwitches(key)).offline;
  const offline = input && "offline" in input ? cleanOffline(input.offline) : offlineBefore;
  const offlineChanged = JSON.stringify(offline) !== JSON.stringify(offlineBefore);
  if (offlineChanged) {
    const refused = await writeOffline(key, offline);
    if (refused) return { ok: false, error: refused };
  }
  // Orders and bookings (roadmap Phase 1): online payment only where it can be taken now.
  const takesBefore = (await readSiteSwitches(key)).takes;
  const takes = input && "takes" in input ? cleanTakes(input.takes) : takesBefore;
  if (takes.onlinePay && !takesBefore.onlinePay) {
    const pay = await onlinePayReady();
    if (!pay.ok) return { ok: false, error: pay.why };
  }
  const takesChanged = JSON.stringify(takes) !== JSON.stringify(takesBefore);
  if (takesChanged) {
    const refused = await writeTakes(key, takes);
    if (refused) return { ok: false, error: refused };
  }
  await db.site.update({ where: { key }, data: { name: raw || null, enquiryOwnerUserId: ownerId, searchHidden }, select: { key: true } });
  const changed = [
    (before.name ?? "") !== raw ? `name ${raw ? `"${raw}"` : "cleared"}` : "",
    before.enquiryOwnerUserId !== ownerId ? (ownerId ? "enquiries to one person" : "enquiries by the assignment rules") : "",
    before.searchHidden !== searchHidden ? (searchHidden ? "hidden from search engines" : "shown to search engines") : "",
    offlineChanged ? (offline ? (offline.mode === "soon" ? "coming-soon screen on" : "maintenance screen on") : "open to visitors") : "",
    takes.orders !== takesBefore.orders ? (takes.orders ? "takes orders" : "takes no orders") : "",
    takes.onlinePay !== takesBefore.onlinePay ? (takes.onlinePay ? "online payment on" : "online payment off") : "",
    takes.bookings !== takesBefore.bookings ? (takes.bookings ? "takes appointment requests" : "takes no appointment requests") : "",
  ].filter(Boolean);
  if (changed.length) await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Site", entityId: key, entityLabel: `Website settings: ${changed.join(", ")}` });
  revalidatePath("/site");
  revalidatePath("/site/settings");
  return { ok: true, data: null };
}

export type SiteFeaturesView = { key: string; siteName: string; studio: boolean; rows: FeatureRow[] };

/**
 * Website › Features: every section kind and site-wide feature the editor offers, with where the draft uses each and
 * whether it is switched off. A module's section is listed only where the module is installed, as the library has it.
 */
export async function loadSiteFeatures(siteKey: unknown): Promise<SiteFeaturesView | null> {
  const { mayPublish } = await who();
  if (!mayPublish) return null;
  const key = await siteInPlan(siteKey);
  if (!key) return null;
  const site = await db.site.findUnique({ where: { key }, select: { key: true, draft: true } });
  if (!site) return null;
  const draft = site.draft as { v?: unknown } | null;
  const studio = draft?.v === DOC_VERSION;
  const doc = checkSiteDoc(site.draft, "draft").value;
  if (!studio) return { key, siteName: doc.name || "Your website", studio, rows: [] };
  const [{ featuresOff }, installed] = await Promise.all([readSiteSwitches(key), installedBlockModules()]);
  return { key, siteName: doc.name || "Your website", studio, rows: featureRows(doc, featuresOff, (t) => sectionInstalled(t, installed)) };
}

/** Website › Features, saved whole: the keys switched off. Never changes a page: what is used stays where it is. */
export async function saveSiteFeatures(siteKey: unknown, off: unknown): Promise<ActionResult<null>> {
  const { user, mayPublish } = await who();
  if (!mayPublish) return { ok: false, error: NOT_ALLOWED };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const keys = Array.isArray(off) ? off.filter((k): k is string => typeof k === "string" && isFeatureKey(k)) : [];
  const before = (await readSiteSwitches(key)).featuresOff;
  const refused = await writeFeaturesOff(key, keys);
  if (refused) return { ok: false, error: refused };
  const now = new Set(keys);
  const switchedOff = keys.filter((k) => !before.includes(k));
  const switchedOn = before.filter((k) => !now.has(k));
  if (switchedOff.length || switchedOn.length) {
    const words = [switchedOff.length ? `${switchedOff.length} switched off` : "", switchedOn.length ? `${switchedOn.length} switched on` : ""].filter(Boolean).join(", ");
    await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Site", entityId: key, entityLabel: `Website features: ${words}` });
  }
  revalidatePath("/site/features");
  return { ok: true, data: null };
}
