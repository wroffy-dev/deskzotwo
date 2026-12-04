"use server";

import { Prisma, type StaffRole } from "@deskzo/control-client";
import type { ConsoleResult } from "@/actions/platform/console";
import type { CmsIssue } from "@/lib/cms/types";
import {
  CATEGORY_KEY_MAX,
  DESIGN_KEY_MAX,
  DESIGN_PRICE_MAX_RUPEES,
  DESIGN_SUMMARY_MAX,
  RESERVED_DESIGN_KEYS,
  SITE_JSON_MAX,
  SITE_NAME_MAX,
  VERSION_NOTE_MAX,
  paiseOf,
  siteKeyProblem,
} from "@/lib/console-shared/sites";
import { MANAGERS, clampInt, cleanText, consoleAudit, consoleRefusal, revalidateConsole } from "@/lib/platform/console-guard";
import { controlDb } from "@/lib/platform/control-db";
import { ConsoleRefused } from "@/lib/platform/refused";
import { StaffRefused, requireStaff, type Staff } from "@/lib/platform/staff-session";
import { addDraftVersion, publishVersion } from "@/lib/sites/catalogue";
import { checkWebsiteSpec } from "@/lib/sites/spec";

/**
 * The console's "Sites catalogue" actions (src/app/platform-console/(console)/sites): the Deskzo Sites designs
 * on deskzo.com/sites and what a new customer's website is made from (src/lib/sites/catalogue.ts).
 *
 *   consoleAddSiteCategory        managers  a new category ("Dental clinics")
 *   consoleUpdateSiteCategory     managers  its name and place in the list
 *   consoleSetSiteCategoryOnSale  managers  take it off sale (its designs with it) or put it back
 *   consoleAddSiteDesign          managers  a new design in a category, free or premium, with no version yet
 *   consoleUpdateSiteDesign       managers  its name, summary, category, tier and place
 *   consoleSetSiteDesignOnSale    managers  take it off sale or put it back
 *   consoleSetSiteDesignPrice     managers  a premium design's one-off price, or none (priced on request)
 *   consoleAddSiteVersion         managers  a new draft: a copy of an earlier version, or a website pasted as JSON
 *   consoleReplaceSiteDraft       managers  a draft's website, replaced
 *   consoleDeleteSiteDraft        managers  a draft that will never be published
 *   consolePublishSiteVersion     managers  a draft becomes the version new sites get; the one before is retired
 *
 * A key never changes once made: it is the design's address on deskzo.com/sites and in signup links. Taking
 * something off sale only stops new sites being made from it; a site already made keeps its version, whatever
 * happens here (catalogue.ts, pinnedVersion). A published version never changes (the database refuses it), and
 * nothing is ever deleted but a draft. Every change is in the platform's audit log (`sites.*`).
 */

async function asStaff<T>(roles: readonly StaffRole[], work: (staff: Staff) => Promise<T>): Promise<ConsoleResult<T>> {
  let staff: Staff;
  try {
    staff = await requireStaff(roles);
  } catch (err) {
    if (err instanceof StaffRefused) return { ok: false, error: err.message };
    throw err;
  }
  try {
    return { ok: true, data: await work(staff) };
  } catch (err) {
    const refusal = consoleRefusal(err);
    if (refusal !== null) return { ok: false, error: refusal };
    throw err;
  }
}

const GONE = "That no longer exists. Reload the page.";
const isUnique = (err: unknown) =>
  (err instanceof Prisma.PrismaClientKnownRequestError || (err instanceof Error && err.name === "PrismaClientKnownRequestError")) && (err as { code?: unknown }).code === "P2002";

function idOf(input: unknown): string {
  const id = String(input ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new ConsoleRefused(GONE);
  return id;
}

function keyOf(input: unknown, max: number): string {
  const key = cleanText(input, max + 1).toLowerCase();
  const problem = siteKeyProblem(key, max);
  if (problem) throw new ConsoleRefused(`Key: ${problem}`);
  return key;
}

function nameOf(input: unknown): string {
  const name = cleanText(input, SITE_NAME_MAX).replace(/\s+/g, " ");
  if (name.length < 2) throw new ConsoleRefused("Give it a name — at least two characters.");
  return name;
}

const orderOf = (input: unknown) => clampInt(input, 0, 9999, 0);

function tierOf(input: unknown): "FREE" | "PREMIUM" {
  if (input === "FREE" || input === "PREMIUM") return input;
  throw new ConsoleRefused("Choose free or premium.");
}

/** A website's problems in a sentence the dialog can show: the first few, where each is. */
function problemsInWords(intro: string, issues: CmsIssue[] | undefined): string {
  const list = (issues ?? []).slice(0, 3).map((i) => `${i.path || "the website"}: ${i.message}`);
  const more = (issues?.length ?? 0) - list.length;
  return `${intro}${list.length ? ` ${list.join(" · ")}` : ""}${more > 0 ? ` · and ${more} more` : ""}`;
}

/** A website pasted as JSON, parsed — or a refusal that says where it went wrong. */
function parsedJson(input: unknown): unknown {
  const text = typeof input === "string" ? input : "";
  if (!text.trim()) throw new ConsoleRefused("Paste the website, as JSON.");
  if (text.length > SITE_JSON_MAX) throw new ConsoleRefused(`That is more than ${SITE_JSON_MAX.toLocaleString("en-IN")} characters — far more than a website needs.`);
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new ConsoleRefused(`That isn't valid JSON (${err instanceof Error ? err.message.slice(0, 120) : "it doesn't parse"}).`);
  }
}

function done(): void {
  revalidateConsole();
}

// ─── Categories ──────────────────────────────────────────────────────────────────────────────────

/** Managers: a new category, on sale, empty until a design is added to it. */
export async function consoleAddSiteCategory(input: { key: string; name: string; sortOrder?: number }): Promise<ConsoleResult<{ id: string; key: string }>> {
  return asStaff(MANAGERS, async (staff) => {
    const key = keyOf(input?.key, CATEGORY_KEY_MAX);
    const name = nameOf(input?.name);
    const sortOrder = orderOf(input?.sortOrder);
    try {
      const made = await controlDb().siteTemplateCategory.create({ data: { key, name, sortOrder }, select: { id: true, key: true } });
      await consoleAudit(staff, "sites.category.add", { key, name });
      done();
      return made;
    } catch (err) {
      if (isUnique(err)) throw new ConsoleRefused(`There is a category with the key ${key} already.`);
      throw err;
    }
  });
}

/** Managers: a category's name and its place in the list. Its key stays. */
export async function consoleUpdateSiteCategory(input: { id: string; name: string; sortOrder?: number }): Promise<ConsoleResult<null>> {
  return asStaff(MANAGERS, async (staff) => {
    const id = idOf(input?.id);
    const name = nameOf(input?.name);
    const sortOrder = orderOf(input?.sortOrder);
    const control = controlDb();
    const before = await control.siteTemplateCategory.findUnique({ where: { id }, select: { key: true, name: true, sortOrder: true } });
    if (!before) throw new ConsoleRefused(GONE);
    if (before.name === name && before.sortOrder === sortOrder) return null;
    await control.siteTemplateCategory.update({ where: { id }, data: { name, sortOrder } });
    await consoleAudit(staff, "sites.category.update", { key: before.key, name, ...(before.name !== name ? { was: before.name } : {}), sortOrder });
    done();
    return null;
  });
}

/** Managers: a category off sale (none of its designs can be newly bought, or is listed) or on sale again. */
export async function consoleSetSiteCategoryOnSale(input: { id: string; onSale: boolean }): Promise<ConsoleResult<{ designs: number }>> {
  return asStaff(MANAGERS, async (staff) => {
    const id = idOf(input?.id);
    const onSale = input?.onSale === true;
    const control = controlDb();
    const category = await control.siteTemplateCategory.findUnique({ where: { id }, select: { key: true, active: true, _count: { select: { templates: true } } } });
    if (!category) throw new ConsoleRefused(GONE);
    if (category.active === onSale) throw new ConsoleRefused(onSale ? "It is on sale already." : "It is off sale already.");
    await control.siteTemplateCategory.update({ where: { id }, data: { active: onSale } });
    await consoleAudit(staff, "sites.category.sale", { key: category.key, onSale, designs: category._count.templates });
    done();
    return { designs: category._count.templates };
  });
}

// ─── Designs ─────────────────────────────────────────────────────────────────────────────────────

type DesignInput = { name: string; summary?: string; categoryId: string; tier: "FREE" | "PREMIUM"; sortOrder?: number };

async function designFields(input: DesignInput) {
  const name = nameOf(input?.name);
  const summary = cleanText(input?.summary, DESIGN_SUMMARY_MAX).replace(/\s+/g, " ");
  const tier = tierOf(input?.tier);
  const sortOrder = orderOf(input?.sortOrder);
  const categoryId = idOf(input?.categoryId);
  const category = await controlDb().siteTemplateCategory.findUnique({ where: { id: categoryId }, select: { id: true, key: true } });
  if (!category) throw new ConsoleRefused("Choose a category.");
  return { name, summary, tier, sortOrder, category };
}

/** Managers: a new design, on sale but not offered until a version of it is published. */
export async function consoleAddSiteDesign(input: DesignInput & { key: string }): Promise<ConsoleResult<{ id: string; key: string }>> {
  return asStaff(MANAGERS, async (staff) => {
    const key = keyOf(input?.key, DESIGN_KEY_MAX);
    if ((RESERVED_DESIGN_KEYS as readonly string[]).includes(key)) throw new ConsoleRefused(`Key: ${key} is an address deskzo.com/sites uses itself. Choose another.`);
    const f = await designFields(input);
    try {
      const made = await controlDb().siteTemplate.create({
        data: { key, name: f.name, summary: f.summary, tier: f.tier, sortOrder: f.sortOrder, categoryId: f.category.id },
        select: { id: true, key: true },
      });
      await consoleAudit(staff, "sites.design.add", { key, name: f.name, category: f.category.key, tier: f.tier });
      done();
      return made;
    } catch (err) {
      if (isUnique(err)) throw new ConsoleRefused(`There is a design with the key ${key} already.`);
      throw err;
    }
  });
}

/** Managers: a design's name, summary, category, tier and place. Its key stays; its versions are untouched. */
export async function consoleUpdateSiteDesign(input: DesignInput & { id: string }): Promise<ConsoleResult<null>> {
  return asStaff(MANAGERS, async (staff) => {
    const id = idOf(input?.id);
    const f = await designFields(input);
    const control = controlDb();
    const before = await control.siteTemplate.findUnique({ where: { id }, select: { key: true, name: true, summary: true, tier: true, sortOrder: true, category: { select: { id: true, key: true } } } });
    if (!before) throw new ConsoleRefused(GONE);
    const changed: Record<string, unknown> = {};
    if (before.name !== f.name) changed.name = f.name;
    if (before.summary !== f.summary) changed.summary = true;
    if (before.tier !== f.tier) changed.tier = f.tier;
    if (before.sortOrder !== f.sortOrder) changed.sortOrder = f.sortOrder;
    if (before.category.id !== f.category.id) changed.category = f.category.key;
    if (Object.keys(changed).length === 0) return null;
    await control.siteTemplate.update({ where: { id }, data: { name: f.name, summary: f.summary, tier: f.tier, sortOrder: f.sortOrder, categoryId: f.category.id } });
    await consoleAudit(staff, "sites.design.update", { key: before.key, ...changed });
    done();
    return null;
  });
}

/** Managers: a design off sale (not listed, no new site made from it) or on sale again. Sites already made keep theirs. */
export async function consoleSetSiteDesignOnSale(input: { id: string; onSale: boolean }): Promise<ConsoleResult<null>> {
  return asStaff(MANAGERS, async (staff) => {
    const id = idOf(input?.id);
    const onSale = input?.onSale === true;
    const control = controlDb();
    const design = await control.siteTemplate.findUnique({ where: { id }, select: { key: true, active: true } });
    if (!design) throw new ConsoleRefused(GONE);
    if (design.active === onSale) throw new ConsoleRefused(onSale ? "It is on sale already." : "It is off sale already.");
    await control.siteTemplate.update({ where: { id }, data: { active: onSale } });
    await consoleAudit(staff, "sites.design.sale", { key: design.key, onSale });
    done();
    return null;
  });
}

/**
 * Managers: a premium design's one-off price, in rupees before GST — or none (`rupees` left empty), when it is priced
 * on request. Replaced, never edited: the price before is retired, and an estimate already locked keeps its own.
 */
export async function consoleSetSiteDesignPrice(input: { id: string; rupees: string }): Promise<ConsoleResult<{ amount: number | null }>> {
  return asStaff(MANAGERS, async (staff) => {
    const id = idOf(input?.id);
    const typed = cleanText(input?.rupees, 20);
    const amount = typed ? paiseOf(typed) : null;
    if (typed && amount === null) throw new ConsoleRefused(`Type the price in rupees, like 4999: more than nothing, and at most ₹${DESIGN_PRICE_MAX_RUPEES.toLocaleString("en-IN")}.`);
    const control = controlDb();
    const design = await control.siteTemplate.findUnique({
      where: { id },
      select: { key: true, tier: true, prices: { where: { active: true, currency: "INR" }, select: { amount: true } } },
    });
    if (!design) throw new ConsoleRefused(GONE);
    if (design.tier !== "PREMIUM") throw new ConsoleRefused("A free design has no price. Make it premium first.");
    const was = design.prices[0]?.amount ?? null;
    if (was === amount) return { amount };
    await control.$transaction(async (tx) => {
      await tx.siteTemplatePrice.updateMany({ where: { templateId: id, currency: "INR", active: true }, data: { active: false, retiredAt: new Date() } });
      if (amount !== null) await tx.siteTemplatePrice.create({ data: { templateId: id, currency: "INR", amount, createdBy: `staff:${staff.id}` } });
    });
    await consoleAudit(staff, "sites.design.price", { key: design.key, amount, was });
    done();
    return { amount };
  });
}

// ─── Versions ────────────────────────────────────────────────────────────────────────────────────

/**
 * Managers: a new draft version of a design, numbered after its newest — a copy of one of its versions
 * (`fromVersionId`), or a website pasted as JSON (`json`). Checked as a draft; publishing checks it fully.
 */
export async function consoleAddSiteVersion(input: { designId: string; fromVersionId?: string; json?: string; note?: string }): Promise<ConsoleResult<{ id: string; version: number }>> {
  return asStaff(MANAGERS, async (staff) => {
    const designId = idOf(input?.designId);
    const note = cleanText(input?.note, VERSION_NOTE_MAX);
    const control = controlDb();
    const design = await control.siteTemplate.findUnique({ where: { id: designId }, select: { id: true, key: true } });
    if (!design) throw new ConsoleRefused(GONE);
    const copying = typeof input?.fromVersionId === "string" && input.fromVersionId.trim() !== "";
    if (copying === (typeof input?.json === "string" && input.json.trim() !== "")) throw new ConsoleRefused("Copy an earlier version, or paste a website — one of the two.");
    let spec: unknown;
    let from: number | "json";
    if (copying) {
      const source = await control.siteTemplateVersion.findUnique({ where: { id: idOf(input.fromVersionId) }, select: { templateId: true, version: true, spec: true } });
      if (!source || source.templateId !== design.id) throw new ConsoleRefused("That version isn't one of this design's.");
      spec = source.spec;
      from = source.version;
    } else {
      spec = parsedJson(input.json);
      from = "json";
    }
    const made = await addDraftVersion(control, design.id, spec, `staff:${staff.id}`, note || (from === "json" ? "Pasted as JSON" : `Copy of version ${from}`));
    if (!made.ok) throw new ConsoleRefused(problemsInWords(`${made.error}`, made.issues));
    await consoleAudit(staff, "sites.version.add", { key: design.key, version: made.version, from });
    done();
    return { id: made.versionId, version: made.version };
  });
}

/** Managers: a draft's website, replaced with one pasted as JSON. A published or retired version can't be — that is a new version. */
export async function consoleReplaceSiteDraft(input: { versionId: string; json: string; note?: string }): Promise<ConsoleResult<null>> {
  return asStaff(MANAGERS, async (staff) => {
    const id = idOf(input?.versionId);
    const control = controlDb();
    const v = await control.siteTemplateVersion.findUnique({ where: { id }, select: { status: true, version: true, note: true, template: { select: { key: true } } } });
    if (!v) throw new ConsoleRefused(GONE);
    if (v.status !== "DRAFT") throw new ConsoleRefused("Only a draft can be changed. Make a new version from this one instead.");
    const checked = checkWebsiteSpec(parsedJson(input?.json), "draft");
    if (!checked.ok) throw new ConsoleRefused(problemsInWords("The website has problems.", checked.issues));
    const note = input?.note === undefined ? v.note : cleanText(input.note, VERSION_NOTE_MAX) || null;
    // Only while it is still a draft: somebody may have published it a moment ago.
    const changed = await control.siteTemplateVersion.updateMany({ where: { id, status: "DRAFT" }, data: { spec: checked.value as unknown as Prisma.InputJsonValue, note } });
    if (changed.count !== 1) throw new ConsoleRefused("It was published meanwhile, so it can't be changed. Make a new version from it instead.");
    await consoleAudit(staff, "sites.version.replace", { key: v.template.key, version: v.version });
    done();
    return null;
  });
}

/** Managers: a draft deleted. Its number is not used again while a later version exists. */
export async function consoleDeleteSiteDraft(versionId: string): Promise<ConsoleResult<null>> {
  return asStaff(MANAGERS, async (staff) => {
    const id = idOf(versionId);
    const control = controlDb();
    const v = await control.siteTemplateVersion.findUnique({ where: { id }, select: { status: true, version: true, template: { select: { key: true } } } });
    if (!v) throw new ConsoleRefused(GONE);
    if (v.status !== "DRAFT") throw new ConsoleRefused("Only a draft can be deleted. A published version stays, for the sites made from it.");
    const gone = await control.siteTemplateVersion.deleteMany({ where: { id, status: "DRAFT" } });
    if (gone.count !== 1) throw new ConsoleRefused("It was published meanwhile, so it stays.");
    await consoleAudit(staff, "sites.version.delete", { key: v.template.key, version: v.version });
    done();
    return null;
  });
}

/**
 * Managers: a draft published — checked as a published website first. It becomes what new sites get; the
 * version published before it is retired in the same step. Sites made from earlier versions keep theirs.
 */
export async function consolePublishSiteVersion(versionId: string): Promise<ConsoleResult<{ version: number; retired: number | null; onOffer: boolean }>> {
  return asStaff(MANAGERS, async (staff) => {
    const id = idOf(versionId);
    const control = controlDb();
    const v = await control.siteTemplateVersion.findUnique({
      where: { id },
      select: { templateId: true, version: true, template: { select: { key: true, active: true, category: { select: { active: true } } } } },
    });
    if (!v) throw new ConsoleRefused(GONE);
    const before = await control.siteTemplateVersion.findFirst({ where: { templateId: v.templateId, status: "PUBLISHED" }, select: { version: true } });
    const out = await publishVersion(control, id);
    if (!out.ok) throw new ConsoleRefused(problemsInWords(out.error, out.issues));
    const retired = before?.version ?? null;
    await consoleAudit(staff, "sites.version.publish", { key: v.template.key, version: v.version, retired });
    done();
    return { version: v.version, retired, onOffer: v.template.active && v.template.category.active };
  });
}
