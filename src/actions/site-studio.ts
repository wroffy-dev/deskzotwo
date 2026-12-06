"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { requireModuleAccess } from "@/lib/modules-access";
import { controlDb } from "@/lib/platform/control-db";
import { pinnedVersion, TemplateUnavailable } from "@/lib/sites/catalogue";
import { createSiteFromTemplate, readSite, type SiteResult } from "@/lib/sites/content";
import {
  publishStudioDraft,
  readStudioSite,
  restoreStudioVersion,
  saveSiteData,
  saveStudioDraft,
  studioHistory,
  type HistoryEntry,
  type StudioSiteView,
} from "@/lib/sites/studio/store";
import { proposeSiteEdit, siteEditProvider, siteEditUnavailable, SiteEditRefusal, type EditTarget, type SiteEditProposal } from "@/lib/sites/studio/ai";
import { checkSiteDoc } from "@/lib/sites/studio/schema";
import { editionProblems, SITE_PRO_MODULE, type SiteEdition } from "@/lib/sites/studio/editions";
import { currentTenant } from "@/lib/tenancy/resolve";
import { studioLive } from "@/lib/sites/live-blocks";
import type { SiteLive } from "@/lib/sites/block-modules";
import { newSiteSlot, siteInPlan, websiteAllowance } from "@/lib/sites/workspace-sites";
import { mayChangeData } from "@/lib/sites/business-data";
import type { SiteData } from "@/lib/sites/studio/data";
import type { CmsIssue } from "@/lib/cms/types";
import type { Vertical } from "@/lib/sites/studio/schema";

/**
 * The studio editor's actions (/site/editor): a version-2 website's draft, its History, publishing, and the
 * business's data, which is saved apart from the pages. The "site" module must be open for the person; `site.edit`
 * changes the draft and the data, `site.publish` puts the draft live and copies an earlier version back into it.
 *
 * Every write names the version the editor loaded (src/lib/sites/studio/store.ts), so two people editing never
 * overwrite each other quietly: the second is told to reload.
 *
 * Every action takes which of the workspace's websites (`siteKey`; left out, the first) and refuses one it hasn't made
 * or its plan doesn't include now (src/lib/sites/workspace-sites.ts).
 */

const NOT_ALLOWED_EDIT = "You can't change the website.";
const NOT_ALLOWED_PUBLISH = "You can't publish the website.";
const RELOAD = "Reload the page and try again.";
const NOT_IN_PLAN = "This website isn't in your plan. Reload the Website page.";

async function person(permission: "site.edit" | "site.publish" | "either") {
  const user = await requireModuleAccess("site");
  if (permission === "either") return (await can(user.id, "site.edit")) || (await can(user.id, "site.publish")) ? user : null;
  return (await can(user.id, permission)) ? user : null;
}

const toInt = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
const toCount = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

function refresh() {
  revalidatePath("/site");
  revalidatePath("/site/editor");
  revalidatePath("/site/business");
}

export type StudioEditorData = {
  site: StudioSiteView;
  history: HistoryEntry[];
  mayEdit: boolean;
  mayPublish: boolean;
  /** The person's name for the top bar. */
  userName: string;
  /** Basic or Pro (src/lib/sites/studio/editions.ts): what the editor offers. */
  edition: SiteEdition;
  /** What the workspace's modules hold now, for its own sections (src/lib/sites/studio/business-sections.ts). */
  business: SiteLive;
};

/**
 * The workspace's edition of the editor: Pro when its plan holds `site_pro` (or every module). SITES_EDITION=basic|pro
 * sets it on a computer that isn't production, to try both.
 */
async function siteEdition(): Promise<SiteEdition> {
  const forced = process.env.NODE_ENV !== "production" ? process.env.SITES_EDITION : undefined;
  if (forced === "basic" || forced === "pro") return forced;
  const tenant = await currentTenant();
  return tenant.entitlements.all || tenant.entitlements.modules.includes(SITE_PRO_MODULE) ? "pro" : "basic";
}

/** What the editor opens with for one of the websites, or null when it isn't a version-2 site, isn't in the plan, or the person may do nothing with it. */
export async function loadStudioEditor(siteKey?: unknown): Promise<StudioEditorData | null> {
  const user = await person("either");
  if (!user) return null;
  const key = await siteInPlan(siteKey);
  if (!key) return null;
  const site = await readStudioSite(db, key);
  if (!site) return null;
  const [mayEdit, mayPublish, history] = [await can(user.id, "site.edit"), await can(user.id, "site.publish"), await studioHistory(db, 40, key)];
  return { site, history, mayEdit, mayPublish, userName: user.name ?? "", edition: await siteEdition(), business: await studioLive(true) };
}

/** The editor's History, newest first. */
export async function loadStudioHistory(siteKey?: unknown): Promise<SiteResult<HistoryEntry[]>> {
  const user = await person("either");
  if (!user) return { ok: false, error: NOT_ALLOWED_EDIT };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  return { ok: true, data: await studioHistory(db, 40, key) };
}

/** Saves the whole draft: autosave, and a labelled copy in History ("Before AI: …") when `label` is given. */
export async function saveStudio(doc: unknown, expectedVersion: unknown, label?: unknown, siteKey?: unknown): Promise<SiteResult<{ draftVersion: number; savedAt: Date }>> {
  const user = await person("site.edit");
  if (!user) return { ok: false, error: NOT_ALLOWED_EDIT };
  const version = toInt(expectedVersion);
  if (!version) return { ok: false, error: RELOAD };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  // Basic can't add what is Pro. Checked against the draft as saved, so what the design already had never counts.
  const edition = await siteEdition();
  if (edition === "basic") {
    const current = await readStudioSite(db, key);
    const over = current ? editionProblems(current.doc, checkSiteDoc(doc, "draft").value, edition) : [];
    if (over.length) return { ok: false, error: `${over.join(" ")} Undo that change, or choose a Pro plan.` };
  }
  return saveStudioDraft(db, doc, version, user.id, typeof label === "string" && label.trim() ? label.trim().slice(0, 200) : undefined, key);
}

/** Puts the draft live as the next published version. Refused while a premium design waits for its plan. */
export async function publishStudio(expectedVersion: unknown, note: unknown, siteKey?: unknown): Promise<SiteResult<{ revisionId: string; number: number }>> {
  const user = await person("site.publish");
  if (!user) return { ok: false, error: NOT_ALLOWED_PUBLISH };
  const version = toInt(expectedVersion);
  if (!version) return { ok: false, error: RELOAD };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const out = await publishStudioDraft(db, version, user.id, typeof note === "string" ? note : undefined, key);
  if (out.ok) {
    await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Site", entityId: out.data.revisionId, entityLabel: `Website published (version ${out.data.number})` });
    refresh();
  }
  return out;
}

/** Copies a published version, or a kept copy of the draft, into the draft. The live site and the business data stay. */
export async function restoreStudio(from: unknown, expectedVersion: unknown, siteKey?: unknown): Promise<SiteResult<{ draftVersion: number; savedAt: Date }>> {
  const user = await person("site.edit");
  if (!user) return { ok: false, error: NOT_ALLOWED_EDIT };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const version = toInt(expectedVersion);
  const f = from && typeof from === "object" ? (from as Record<string, unknown>) : {};
  const revisionId = typeof f.revisionId === "string" ? f.revisionId : undefined;
  const snapshotId = typeof f.snapshotId === "string" ? f.snapshotId : undefined;
  if (!version || (!revisionId && !snapshotId)) return { ok: false, error: RELOAD };
  // Bringing back a published version is a publisher's call, as on the first Website page.
  if (revisionId && !(await can(user.id, "site.publish"))) return { ok: false, error: NOT_ALLOWED_PUBLISH };
  const out = await restoreStudioVersion(db, revisionId ? { revisionId } : { snapshotId }, version, user.id, key);
  if (out.ok) await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Site", entityId: revisionId ?? snapshotId ?? "", entityLabel: "Website draft restored from History" });
  return out;
}

/** Website › Business details: one website's business data, and whether this person may change it now. */
export type SiteBusinessView = {
  key: string;
  /** What the website is called: the workspace's name for it, else the name on the website. */
  name: string;
  vertical: Vertical;
  /** The design it was made from, for the sample notice. */
  design: string;
  data: SiteData;
  version: number;
  published: boolean;
  mayChange: boolean;
  /** The path its product pages live under ("products", "bakes"), for a product's web address; null without one. */
  productBase: string | null;
  /** The kinds of section its draft's pages use, for which tabs it needs (src/lib/sites/business-data.ts `businessTabs`). */
  sections: string[];
};

/**
 * The business data of one of the websites, for Website › Business details. Null when it isn't a version-2 website,
 * isn't in the plan, or the person may neither edit nor publish it.
 */
export async function loadSiteBusiness(siteKey?: unknown): Promise<SiteBusinessView | null> {
  const user = await person("either");
  if (!user) return null;
  const key = await siteInPlan(siteKey);
  if (!key) return null;
  const site = await readStudioSite(db, key);
  if (!site) return null;
  const [edit, publish] = [await can(user.id, "site.edit"), await can(user.id, "site.publish")];
  return {
    key: site.key,
    name: site.name || site.doc.name || "Your website",
    vertical: site.doc.vertical,
    design: site.template.key,
    data: site.data,
    version: site.dataVersion,
    published: !!site.live,
    mayChange: mayChangeData({ edit, publish, published: !!site.live }),
    productBase: site.doc.pages.find((p) => p.kind === "product")?.slug ?? null,
    sections: [...new Set(site.doc.pages.flatMap((p) => p.sections.filter((s) => !s.hidden).map((s) => s.type)))],
  };
}

/**
 * Saves the business's data (products, prices, treatments, team, hours, booking and pickup rules), apart from the pages.
 * It has no draft — a published website shows it at once — so once the website is published it takes `site.publish`
 * (src/lib/sites/business-data.ts `mayChangeData`).
 */
export async function saveStudioData(data: unknown, expectedVersion: unknown, siteKey?: unknown): Promise<SiteResult<{ version: number }> & { issues?: CmsIssue[] }> {
  const user = await person("either");
  if (!user) return { ok: false, error: NOT_ALLOWED_EDIT };
  const version = toCount(expectedVersion);
  if (version === null) return { ok: false, error: RELOAD };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const site = await db.site.findUnique({ where: { key }, select: { liveRevisionId: true } });
  if (!site) return { ok: false, error: RELOAD };
  const [edit, publish] = [await can(user.id, "site.edit"), await can(user.id, "site.publish")];
  if (!mayChangeData({ edit, publish, published: !!site.liveRevisionId })) return { ok: false, error: "Your website is published, so these details go live as soon as they're saved. Changing them takes permission to publish the website." };
  const out = await saveSiteData(db, data, version, user.id, key);
  if (out.ok) {
    await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Site", entityId: "site-data", entityLabel: "Website business details changed" });
    refresh();
  }
  return out;
}

export type StartCheck =
  | { state: "ready"; design: { key: string; name: string; version: number; versionId: string; tier: "FREE" | "PREMIUM"; category: string; summary: string } }
  | { state: "has-site"; studio: boolean; design: string; allowed: number | null }
  /** The workspace has a website, and its plan allows one more: made from this design under a new name. */
  | { state: "add"; design: Extract<StartCheck, { state: "ready" }>["design"]; workspaceSlug: string; count: number; allowed: number | null }
  | { state: "gone"; error: string }
  | { state: "not-allowed" };

/**
 * What "Build a website like this" finds in the workspace (/site/start/<design>/<version>): the exact design version
 * to start from, or why not — a version no longer on offer, or websites made already up to the plan's number. With a
 * website made and room in the plan for another, the design starts one more ("add").
 */
export async function checkStudioStart(design: unknown, versionId: unknown): Promise<StartCheck> {
  const user = await person("site.edit");
  if (!user) return { state: "not-allowed" };
  const existing = await readSite(db);
  const room = existing ? await websiteAllowance() : null;
  if (existing && room && !room.canAdd) return { state: "has-site", studio: !!(await readStudioSite(db)), design: existing.template.key, allowed: room.allowed };
  if (typeof design !== "string" || typeof versionId !== "string") return { state: "gone", error: "That design link is incomplete." };
  try {
    const t = await pinnedVersion(controlDb(), versionId, { forNewSite: true });
    if (t.key !== design) return { state: "gone", error: "That design link is incomplete." };
    const found = { key: t.key, name: t.name, version: t.version, versionId: t.versionId, tier: t.tier, category: t.category.name, summary: t.summary };
    if (room) return { state: "add", design: found, workspaceSlug: room.workspaceSlug, count: room.sites.length, allowed: room.allowed };
    return { state: "ready", design: found };
  } catch (err) {
    if (err instanceof TemplateUnavailable) return { state: "gone", error: err.message };
    throw err;
  }
}

/**
 * Makes a website from the exact design version picked on deskzo.com, as a private draft: the workspace's first, or —
 * with `newSite` ({ key, name }) — one more, when its plan allows. A premium design can be built and edited straight
 * away; publishing waits for its plan (`publishNeeds`). The first, once made, isn't made again.
 */
export async function startStudioSite(design: unknown, versionId: unknown, newSite?: unknown): Promise<SiteResult<{ id: string; key: string }>> {
  const user = await person("site.edit");
  if (!user) return { ok: false, error: NOT_ALLOWED_EDIT };
  if (typeof design !== "string" || typeof versionId !== "string") return { ok: false, error: "Pick a design." };
  const slot = await newSiteSlot(newSite);
  if (!slot.ok) return slot;
  if (slot.first && (await readSite(db))) return { ok: false, error: "This workspace has a website already." };
  try {
    const t = await pinnedVersion(controlDb(), versionId, { forNewSite: true });
    if (t.key !== design) return { ok: false, error: "That design link is incomplete." };
    if (!t.studio && t.tier !== "FREE") return { ok: false, error: "This design is bought separately. Pick a free design for now." };
    const site = await createSiteFromTemplate(db, t, user.id, { publishNeeds: t.studio && t.tier === "PREMIUM" ? "plan" : null, key: slot.key, name: slot.name });
    await recordAudit({ userId: user.id, action: "CREATE", entityType: "Site", entityId: site.id, entityLabel: `Website ${slot.first ? "" : `"${slot.key}" `}from ${t.name} v${t.version}` });
    refresh();
    return { ok: true, data: { id: site.id, key: site.key } };
  } catch (err) {
    if (err instanceof TemplateUnavailable) return { ok: false, error: err.message };
    throw err;
  }
}

// ─── Deskzo AI ─────────────────────────────────────────────────────────────────────────────────────────────

export type StudioAiStatus = { available: boolean; reason: string | null; provider: string };

/** Whether Deskzo AI can edit the website for this person, and where an instruction would be sent. */
export async function studioAiStatus(): Promise<StudioAiStatus> {
  const user = await person("site.edit");
  if (!user) return { available: false, reason: NOT_ALLOWED_EDIT, provider: "" };
  if ((await siteEdition()) === "basic") return { available: false, reason: "Deskzo AI edits are in Pro plans.", provider: "" };
  const reason = await siteEditUnavailable(user.id);
  return { available: !reason, reason, provider: await siteEditProvider() };
}

function targetOf(raw: unknown): EditTarget | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  const id = (v: unknown) => (typeof v === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(v) ? v : null);
  if (t.kind === "site") return { kind: "site" };
  if (t.kind === "page" && id(t.page)) return { kind: "page", page: id(t.page)! };
  if (t.kind === "section" && id(t.section)) return { kind: "section", section: id(t.section)! };
  if (t.kind === "element" && id(t.section) && typeof t.field === "string" && /^[a-zA-Z0-9.]{1,80}$/.test(t.field)) return { kind: "element", section: id(t.section)!, field: t.field };
  return null;
}

/**
 * Asks Deskzo AI for a change to the draft as it is on screen (`doc`, checked as a save checks it). Nothing is saved:
 * the editor shows the proposal, and applying it is an ordinary save. The business's data is read here, never taken
 * from the browser, and isn't changed.
 */
export async function proposeStudioEdit(doc: unknown, instruction: unknown, target: unknown, siteKey?: unknown): Promise<SiteResult<SiteEditProposal>> {
  const user = await person("site.edit");
  if (!user) return { ok: false, error: NOT_ALLOWED_EDIT };
  if ((await siteEdition()) === "basic") return { ok: false, error: "Deskzo AI edits are in Pro plans." };
  const key = await siteInPlan(siteKey);
  if (!key) return { ok: false, error: NOT_IN_PLAN };
  const site = await readStudioSite(db, key);
  if (!site) return { ok: false, error: RELOAD };
  const t = targetOf(target);
  if (!t) return { ok: false, error: "Choose what to change: an element, a section, the page or the whole site." };
  if (typeof instruction !== "string") return { ok: false, error: "Say what to change." };
  const checked = checkSiteDoc(doc, "draft");
  try {
    return { ok: true, data: await proposeSiteEdit({ userId: user.id, instruction, target: t, doc: checked.value, data: site.data }) };
  } catch (err) {
    if (err instanceof SiteEditRefusal) return { ok: false, error: err.message };
    console.error("[site-studio] AI edit failed", err);
    return { ok: false, error: "Deskzo AI couldn't be reached. Try again in a moment." };
  }
}
