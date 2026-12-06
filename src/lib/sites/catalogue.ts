import { Prisma } from "@deskzo/control-client";
import type { ControlClient } from "@/lib/platform/control-db";
import { checkWebsiteSpec, type WebsiteSpec } from "@/lib/sites/spec";
import type { CmsIssue } from "@/lib/cms/types";
import { checkAnySpec, isStudioSpec, studioDataOf, studioSummary } from "@/lib/sites/any-spec";
import { checkSiteDoc, type SiteDoc, type Vertical } from "@/lib/sites/studio/schema";
import { checkSiteData, type SiteData } from "@/lib/sites/studio/data";

/**
 * The Deskzo Sites template catalogue, in the control database: categories, templates and their versions
 * (prisma/control/schema.prisma, site_template_*). Staff make versions; a site keeps the version it was
 * made from (docs/notes/sites-plan-review.md, "Templates").
 *
 * The rules, each enforced here and the first two by the database as well:
 *   · a published version never changes — a change is a new version (a trigger refuses it);
 *   · a retired version is never offered again, and nothing goes back to draft;
 *   · a new site gets the newest published version of a template that is on sale, in a category that is;
 *     a template or category off sale, or one with no published version, can't be newly bought;
 *   · a site already made keeps its version, whatever happens to the template afterwards (`pinnedVersion`).
 *
 * A version holds a version-1 website, or a version-2 one (src/lib/sites/studio) with its sample business data in
 * `data`; src/lib/sites/any-spec.ts tells them apart.
 */

export const TEMPLATE_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Where "Use this design" goes: signing up for Deskzo Sites with that design (src/actions/platform/signup.ts checks it). */
export const designSignupHref = (key: string) => `/signup?product=sites&design=${encodeURIComponent(key)}`;

export type OfferedTemplate = {
  versionId: string;
  templateId: string;
  key: string;
  name: string;
  /** The design's one-line description, as the catalogue shows it. */
  summary: string;
  tier: "FREE" | "PREMIUM";
  version: number;
  category: { key: string; name: string };
  /** Version 1: the website. Version 2: only its name and colour (src/lib/sites/any-spec.ts studioSummary) — its website is `studio`. */
  spec: WebsiteSpec;
  /** A version-2 design: its website and the sample business data a new site starts with. Null for version 1. */
  studio: { doc: SiteDoc; data: SiteData } | null;
};

export class TemplateUnavailable extends Error {
  constructor(message = "This design is no longer available. Pick another one.") {
    super(message);
    this.name = "TemplateUnavailable";
  }
}

function specOf(raw: unknown, where: string): WebsiteSpec {
  const checked = checkWebsiteSpec(raw, "publish");
  if (!checked.ok) throw new Error(`${where}: the stored website doesn't pass its checks (${checked.issues[0]?.path}: ${checked.issues[0]?.message}).`);
  return checked.value;
}

/** A stored version's website of either version, checked as published, with a version-2 design's data. */
function designOf(raw: unknown, data: unknown, where: string): Pick<OfferedTemplate, "spec" | "studio"> {
  if (!isStudioSpec(raw)) return { spec: specOf(raw, where), studio: null };
  const checked = checkSiteDoc(raw, "publish");
  if (!checked.ok) throw new Error(`${where}: the stored website doesn't pass its checks (${checked.issues[0]?.path}: ${checked.issues[0]?.message}).`);
  return { spec: studioSummary(checked.value), studio: { doc: checked.value, data: studioDataOf(data) } };
}

/** The version a new site of template `key` gets, or TemplateUnavailable. */
export async function templateForNewSite(control: ControlClient, key: string): Promise<OfferedTemplate> {
  if (!TEMPLATE_KEY.test(key)) throw new TemplateUnavailable();
  const template = await control.siteTemplate.findUnique({
    where: { key },
    include: {
      category: true,
      versions: { where: { status: "PUBLISHED" }, orderBy: { version: "desc" }, take: 1 },
    },
  });
  if (!template || !template.active || !template.category.active) throw new TemplateUnavailable();
  const v = template.versions[0];
  if (!v) throw new TemplateUnavailable();
  return {
    versionId: v.id,
    templateId: template.id,
    key: template.key,
    name: template.name,
    summary: template.summary,
    tier: template.tier,
    version: v.version,
    category: { key: template.category.key, name: template.category.name },
    ...designOf(v.spec, v.data, `${template.key} v${v.version}`),
  };
}

/**
 * The version `versionId` exactly — for a site already made from it, or a signup that picked it. Refused
 * when it was never published (a draft is staff's), and, when `forNewSite`, when it is no longer the one on
 * offer: somebody who opened the design last week and signs up today gets today's version or a clear "no".
 */
export async function pinnedVersion(control: ControlClient, versionId: string, opts: { forNewSite: boolean }): Promise<OfferedTemplate> {
  const v = await control.siteTemplateVersion.findUnique({ where: { id: versionId }, include: { template: { include: { category: true } } } });
  if (!v || v.status === "DRAFT") throw new TemplateUnavailable();
  if (opts.forNewSite) {
    const offered = await templateForNewSite(control, v.template.key);
    if (offered.versionId !== v.id) throw new TemplateUnavailable("This design has been updated. Open it again to see the new version.");
    return offered;
  }
  return {
    versionId: v.id,
    templateId: v.templateId,
    key: v.template.key,
    name: v.template.name,
    summary: v.template.summary,
    tier: v.template.tier,
    version: v.version,
    category: { key: v.template.category.key, name: v.template.category.name },
    ...designOf(v.spec, v.data, `${v.template.key} v${v.version}`),
  };
}

/** The catalogue as the public site lists it: templates on sale, in categories on sale, with a published version. */
export async function offeredCatalogue(control: ControlClient): Promise<{ key: string; name: string; templates: { key: string; name: string; summary: string; tier: "FREE" | "PREMIUM"; version: number }[] }[]> {
  const categories = await control.siteTemplateCategory.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      templates: {
        where: { active: true, versions: { some: { status: "PUBLISHED" } } },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        include: { versions: { where: { status: "PUBLISHED" }, orderBy: { version: "desc" }, take: 1, select: { version: true } } },
      },
    },
  });
  return categories.map((c) => ({
    key: c.key,
    name: c.name,
    templates: c.templates.map((t) => ({ key: t.key, name: t.name, summary: t.summary, tier: t.tier, version: t.versions[0]?.version ?? 0 })),
  }));
}

export type DraftVersionResult = { ok: true; versionId: string; version: number } | { ok: false; error: string; issues?: CmsIssue[] };

/**
 * A new draft version of a template, with the website checked as a draft. `createdBy` is "staff:<id>" or
 * "script:<name>". Numbered after the template's newest version, whatever its status. A version-2 website takes its
 * sample business data with it (`data`); version 1 has none.
 */
export async function addDraftVersion(control: ControlClient, templateId: string, spec: unknown, createdBy: string, note?: string, data?: unknown): Promise<DraftVersionResult> {
  const checked = checkAnySpec(spec, "draft");
  if (!checked.ok) return { ok: false, error: "The website has problems.", issues: checked.issues };
  const studio = isStudioSpec(checked.value);
  const cleanData = studio ? checkSiteData(data ?? {}) : null;
  if (cleanData && !cleanData.ok) return { ok: false, error: "The sample business data has problems.", issues: cleanData.issues };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const last = await control.siteTemplateVersion.findFirst({ where: { templateId }, orderBy: { version: "desc" }, select: { version: true } });
    const version = (last?.version ?? 0) + 1;
    try {
      const row = await control.siteTemplateVersion.create({
        data: { templateId, version, spec: checked.value as unknown as Prisma.InputJsonValue, ...(cleanData ? { data: cleanData.value as unknown as Prisma.InputJsonValue } : {}), createdBy, note: note?.slice(0, 300) || null },
        select: { id: true, version: true },
      });
      return { ok: true, versionId: row.id, version: row.version };
    } catch (err) {
      // Two drafts at once took the same number: try the next one.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
  return { ok: false, error: "Somebody else is adding a version. Try again." };
}

/**
 * Publishes a draft version: checked as published first. The template's earlier published versions are
 * retired in the same transaction, so exactly one is on offer.
 */
export async function publishVersion(control: ControlClient, versionId: string): Promise<{ ok: true } | { ok: false; error: string; issues?: CmsIssue[] }> {
  const v = await control.siteTemplateVersion.findUnique({ where: { id: versionId } });
  if (!v) return { ok: false, error: "No such version." };
  if (v.status !== "DRAFT") return { ok: false, error: "Only a draft version can be published." };
  const checked = checkAnySpec(v.spec, "publish");
  if (!checked.ok) return { ok: false, error: "The website isn't ready to publish.", issues: checked.issues };
  await control.$transaction(async (tx) => {
    await tx.siteTemplateVersion.updateMany({ where: { templateId: v.templateId, status: "PUBLISHED" }, data: { status: "RETIRED" } });
    await tx.siteTemplateVersion.update({ where: { id: v.id }, data: { status: "PUBLISHED", publishedAt: new Date(), spec: checked.value as unknown as Prisma.InputJsonValue } });
  });
  return { ok: true };
}

export type CatalogueCard = {
  key: string;
  name: string;
  summary: string;
  tier: "FREE" | "PREMIUM";
  version: number;
  /** Drawn from the design itself, for its thumbnail: its colour, its front page's heading and main button. */
  accent: string;
  headline: string;
  action: string | null;
  /** The titles of its front page's first cards ("Check-ups", "Aligners"…) and how many pages it has. */
  highlights: string[];
  pages: number;
  /** A version-2 design: what it does for visitors, and the picture its front page opens with (a drawing's key). */
  studio: { vertical: Vertical; art: string | null; abilities: string[] } | null;
};

/**
 * The catalogue as deskzo.com/sites shows it: categories on sale with their templates on sale, each at its newest
 * published version, with what a card needs to draw it. A version whose website no longer passes its checks is left
 * out rather than shown broken.
 */
export async function catalogueCards(control: ControlClient): Promise<{ key: string; name: string; templates: CatalogueCard[] }[]> {
  const categories = await control.siteTemplateCategory.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      templates: {
        where: { active: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        include: { versions: { where: { status: "PUBLISHED" }, orderBy: { version: "desc" }, take: 1 } },
      },
    },
  });
  return categories.map((c) => ({
    key: c.key,
    name: c.name,
    templates: c.templates.flatMap((t): CatalogueCard[] => {
      const v = t.versions[0];
      if (v && isStudioSpec(v.spec)) {
        const doc = checkSiteDoc(v.spec, "publish");
        return doc.ok ? [studioCard(t, v.version, doc.value)] : [];
      }
      const checked = v ? checkWebsiteSpec(v.spec, "publish") : null;
      if (!v || !checked?.ok) return [];
      const spec = checked.value;
      const home = spec.pages.find((p) => p.slug === "home");
      const hero = home?.doc.blocks.find((b) => b.type === "hero");
      const grid = home?.doc.blocks.find((b) => b.type === "featureGrid");
      const heroProps = hero?.type === "hero" ? hero.props : null;
      return [
        {
          key: t.key,
          name: t.name,
          summary: t.summary,
          tier: t.tier,
          version: v.version,
          accent: spec.theme.accent,
          headline: heroProps?.heading || home?.doc.title || t.name,
          action: heroProps?.primary?.kind === "link" ? heroProps.primary.label : null,
          highlights: grid?.type === "featureGrid" ? grid.props.items.slice(0, 3).map((i) => i.title) : [],
          pages: spec.pages.length,
          studio: null,
        },
      ];
    }),
  }));
}

/**
 * Booking, ordering and checkout say "coming soon": on a published website those pages still tell visitors they aren't
 * open yet and to call (demo/booking.tsx, pickup.tsx, checkout.tsx). Drop the words when they take real bookings and orders.
 */
const ABILITIES: Record<string, string> = {
  productDetail: "Product pages",
  checkout: "Bag and checkout (coming soon)",
  routine: "Routines",
  bookingFlow: "Online booking (coming soon)",
  team: "Team profiles",
  services: "Treatments with prices",
  pickupOrder: "Order for pickup (coming soon)",
  menu: "Visual menu",
  faq: "Questions and answers",
  enquiryForm: "Enquiry form",
};

/** What a version-2 design lets visitors do, in words ("Online booking", "Bag and checkout"). */
export function studioAbilities(doc: SiteDoc): string[] {
  const types = new Set<string>(doc.pages.flatMap((p) => p.sections.filter((s) => !s.hidden).map((s) => s.type)));
  return Object.entries(ABILITIES).flatMap(([type, label]) => (types.has(type) ? [label] : []));
}

/** A version-2 design's card: its colour, its front page's heading and picture, and what it lets visitors do. */
function studioCard(t: { key: string; name: string; summary: string; tier: "FREE" | "PREMIUM" }, version: number, doc: SiteDoc): CatalogueCard {
  const home = doc.pages.find((p) => p.slug === "home");
  const hero = home?.sections.find((s) => s.type === "hero" && !s.hidden);
  const props = hero?.props ?? {};
  const primary = props.primary as { label?: string } | null | undefined;
  const image = props.image as { art?: string } | null | undefined;
  const abilities = studioAbilities(doc);
  return {
    key: t.key,
    name: t.name,
    summary: t.summary,
    tier: t.tier,
    version,
    accent: doc.tokens.colors.accent,
    headline: (typeof props.heading === "string" && props.heading) || doc.name,
    action: primary?.label || null,
    highlights: abilities.slice(0, 3),
    pages: doc.pages.filter((p) => p.kind === "standard").length,
    studio: { vertical: doc.vertical, art: image?.art ?? null, abilities },
  };
}
