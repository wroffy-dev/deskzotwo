"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { requireModuleAccess } from "@/lib/modules-access";
import { controlDb } from "@/lib/platform/control-db";
import { offeredCatalogue, templateForNewSite, TemplateUnavailable } from "@/lib/sites/catalogue";
import { installedBlockModules, openForms } from "@/lib/sites/live-blocks";
import { menuRows } from "@/lib/digital-menu/menu";
import {
  createSiteFromTemplate,
  listRevisions,
  publishDraft,
  readSite,
  restoreToDraft,
  rollback,
  saveDraft,
  type SiteListEntry,
  type SiteResult,
  type SiteView,
} from "@/lib/sites/content";
import { newSiteSlot, siteInPlan, websiteAllowance } from "@/lib/sites/workspace-sites";

/**
 * The Website page's actions (Deskzo Sites, src/lib/sites). The "site" module must be open for the
 * person; `site.edit` changes the draft, `site.publish` puts it live (and rolls back or restores).
 * Every write names the draft version the editor loaded, so two people editing never overwrite each
 * other silently (src/lib/sites/content.ts).
 *
 * A workspace may have more than one website, as many as its plan allows (src/lib/sites/workspace-sites.ts): every
 * action takes which one (`siteKey`; left out, the first) and refuses one the workspace hasn't made or its plan
 * doesn't include now.
 */

const NOT_ALLOWED_EDIT = "You can't change the website.";
const NOT_ALLOWED_PUBLISH = "You can't publish the website.";
const NOT_IN_PLAN = "This website isn't in your plan. Reload the Website page.";

async function person(permission: "site.edit" | "site.publish" | "either") {
  const user = await requireModuleAccess("site");
  if (permission === "either") return (await can(user.id, "site.edit")) || (await can(user.id, "site.publish")) ? user : null;
  return (await can(user.id, permission)) ? user : null;
}

function refresh() {
  revalidatePath("/site");
}

const toInt = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

export type SitePageData = {
  /** Which website the page is on ("site": the first). */
  key: string;
  site: SiteView | null;
  /** Every website the workspace has, how many the plan allows (null: no limit), whether another may be made. */
  sites: SiteListEntry[];
  allowed: number | null;
  canAdd: boolean;
  workspaceSlug: string;
  revisions: { id: string; number: number; note: string | null; publishedAt: Date; live: boolean }[];
  /** Designs to start from, while there is no site yet. */
  catalogue: { key: string; name: string; templates: { key: string; name: string; summary: string; tier: "FREE" | "PREMIUM"; version: number }[] }[];
  mayEdit: boolean;
  mayPublish: boolean;
  /**
   * What a business's own blocks may draw on here (src/lib/sites/block-modules.ts): the modules behind them that are
   * installed — the editor offers only those blocks, and says why a block already on a page won't show — the forms an
   * enquiry block may show, and the categories on the Digital menu.
   */
  blocks: { installed: string[]; forms: { value: string; label: string }[]; menuCategories: string[] };
};

/** What the Website page shows for one of the websites, or null when the person may do nothing with it (or it isn't there). */
export async function loadSitePage(siteKey?: unknown): Promise<SitePageData | null> {
  const user = await person("either");
  if (!user) return null;
  const key = await siteInPlan(siteKey);
  if (!key) return null;
  const [mayEdit, mayPublish, site] = [await can(user.id, "site.edit"), await can(user.id, "site.publish"), await readSite(db, key)];
  if (!site && key !== "site") return null;
  const { sites, allowed, canAdd, workspaceSlug } = await websiteAllowance();
  const revisions = site ? await listRevisions(db, 50, key) : [];
  const catalogue = site ? [] : await offeredCatalogue(controlDb()).catch(() => []);
  const installed = await installedBlockModules();
  const [forms, menu] = await Promise.all([installed.has("forms") ? openForms(null) : {}, installed.has("digital_menu") ? menuRows(db) : []]);
  const blocks = {
    installed: [...installed],
    forms: Object.entries(forms).map(([slug, name]) => ({ value: slug, label: `${name} (/forms/${slug})` })),
    menuCategories: [...new Set(menu.filter((r) => r.active && r.category).map((r) => r.category!))],
  };
  return { key, site, sites, allowed, canAdd, workspaceSlug, revisions, catalogue, mayEdit, mayPublish, blocks };
}

/**
 * Makes a website from a design: the workspace's first, or — with `newSite` ({ key, name }) — one more, when the plan
 * allows it. The first, once made, isn't made again: a second call changes nothing.
 */
export async function startSite(templateKey: unknown, newSite?: unknown): Promise<SiteResult<{ id: string; key: string }>> {
  const user = await person("site.edit");
  if (!user) return { ok: false, error: NOT_ALLOWED_EDIT };
  if (typeof templateKey !== "string") return { ok: false, error: "Pick a design." };
  const slot = await newSiteSlot(newSite);
  if (!slot.ok) return slot;
  try {
    const template = await templateForNewSite(controlDb(), templateKey);
    // A premium design is bought once (owner, 4 Dec 2026); until checkout exists, only free ones start here.
    if (template.tier !== "FREE") return { ok: false, error: "This design is bought separately. Pick a free design for now." };
    const site = await createSiteFromTemplate(db, template, user.id, { key: slot.key, name: slot.name });
    await recordAudit({ userId: user.id, action: "CREATE", entityType: "Site", entityId: site.id, entityLabel: `Website ${slot.first ? "" : `"${slot.key}" `}from ${template.name} v${template.version}` });
    refresh();
    return { ok: true, data: { id: site.id, key: site.key } };
  } catch (err) {
    if (err instanceof TemplateUnavailable) return { ok: false, error: err.message };
    throw err;
  }
}

/** Saves the whole draft (autosave and Save). */
export async function saveSiteDraft(spec: unknown, expectedVersion: unknown, siteKey?: unknown): Promise<SiteResult<{ draftVersion: number }>> {
  const user = await person("site.edit");
  if (!user) return { ok: false, error: NOT_ALLOWED_EDIT };
  const version = toInt(expectedVersion);
  if (!version) return { ok: false, error: "Reload the page and try again." };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  return saveDraft(db, spec, version, user.id, key);
}

/** Puts the draft live as the next published version. */
export async function publishSite(expectedVersion: unknown, note: unknown, siteKey?: unknown): Promise<SiteResult<{ revisionId: string; number: number }>> {
  const user = await person("site.publish");
  if (!user) return { ok: false, error: NOT_ALLOWED_PUBLISH };
  const version = toInt(expectedVersion);
  if (!version) return { ok: false, error: "Reload the page and try again." };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const out = await publishDraft(db, version, user.id, typeof note === "string" ? note : undefined, key);
  if (out.ok) {
    await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Site", entityId: out.data.revisionId, entityLabel: `Website published (version ${out.data.number})` });
    refresh();
  }
  return out;
}

/** Puts the version before back live. */
export async function rollbackSite(siteKey?: unknown): Promise<SiteResult<{ revisionId: string; number: number }>> {
  const user = await person("site.publish");
  if (!user) return { ok: false, error: NOT_ALLOWED_PUBLISH };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const out = await rollback(db, key);
  if (out.ok) {
    await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Site", entityId: out.data.revisionId, entityLabel: `Website rolled back to version ${out.data.number}` });
    refresh();
  }
  return out;
}

/** Copies a published version into the draft. */
export async function restoreSiteRevision(revisionId: unknown, expectedVersion: unknown, siteKey?: unknown): Promise<SiteResult<{ draftVersion: number }>> {
  const user = await person("site.publish");
  if (!user) return { ok: false, error: NOT_ALLOWED_PUBLISH };
  const version = toInt(expectedVersion);
  if (typeof revisionId !== "string" || !version) return { ok: false, error: "Reload the page and try again." };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const out = await restoreToDraft(db, revisionId, version, user.id, key);
  if (out.ok) refresh();
  return out;
}
