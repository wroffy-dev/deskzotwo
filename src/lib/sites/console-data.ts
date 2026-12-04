import type { SiteTemplateTier, SiteTemplateVersionStatus } from "@deskzo/control-client";
import type { CmsIssue } from "@/lib/cms/types";
import { designStateOf, type DesignState } from "@/lib/console-shared/sites";
import { staffNameMap } from "@/lib/platform/console-guard";
import { controlDb } from "@/lib/platform/control-db";
import { checkWebsiteSpec, type WebsiteSpec } from "@/lib/sites/spec";

/**
 * What the console's "Sites catalogue" pages read (src/app/platform-console/(console)/sites): the Deskzo Sites
 * categories and designs, each design's versions, and one version as a website to look at. Reads only; the
 * changes are src/actions/platform/console-sites.ts. Registered in src/lib/internal-api/ops.ts for the admin app.
 */

/** How many of a version's problems a page lists; the rest are counted. */
const ISSUES_SHOWN = 8;

export type SiteCategoryRow = {
  id: string;
  key: string;
  name: string;
  active: boolean;
  sortOrder: number;
  designs: number;
  /** Designs in it a new customer could have now. */
  onOffer: number;
};

export type SiteDesignRow = {
  id: string;
  key: string;
  name: string;
  summary: string;
  tier: SiteTemplateTier;
  active: boolean;
  sortOrder: number;
  category: { id: string; key: string; name: string; active: boolean };
  /** The published version's number: what a new site gets, when it is on sale. */
  offeredVersion: number | null;
  drafts: number;
  versions: number;
  state: DesignState;
  /** A premium design's one-off price in paise, before GST (site_template_prices); null: none set. */
  price: number | null;
  updatedAt: Date;
};

export type SitesCatalogueBoard = {
  categories: SiteCategoryRow[];
  designs: SiteDesignRow[];
  counts: { categories: number; designs: number; onOffer: number; drafts: number };
};

const DESIGN_INCLUDE = {
  category: { select: { id: true, key: true, name: true, active: true } },
  versions: { select: { version: true, status: true }, orderBy: { version: "desc" } },
  prices: { where: { active: true, currency: "INR" }, select: { amount: true } },
} as const;

type DesignWithVersions = {
  id: string;
  key: string;
  name: string;
  summary: string;
  tier: SiteTemplateTier;
  active: boolean;
  sortOrder: number;
  updatedAt: Date;
  category: { id: string; key: string; name: string; active: boolean };
  versions: { version: number; status: SiteTemplateVersionStatus }[];
  prices: { amount: number }[];
};

function designRow(t: DesignWithVersions): SiteDesignRow {
  const offeredVersion = t.versions.find((v) => v.status === "PUBLISHED")?.version ?? null;
  return {
    id: t.id,
    key: t.key,
    name: t.name,
    summary: t.summary,
    tier: t.tier,
    active: t.active,
    sortOrder: t.sortOrder,
    category: t.category,
    offeredVersion,
    drafts: t.versions.filter((v) => v.status === "DRAFT").length,
    versions: t.versions.length,
    state: designStateOf({ active: t.active, categoryActive: t.category.active, offeredVersion }),
    price: t.prices[0]?.amount ?? null,
    updatedAt: t.updatedAt,
  };
}

/** Every category and design, in the order deskzo.com/sites lists them, whether on sale or not. */
export async function sitesCatalogueBoard(): Promise<SitesCatalogueBoard> {
  const control = controlDb();
  const [categories, templates] = await Promise.all([
    control.siteTemplateCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, key: true, name: true, active: true, sortOrder: true } }),
    control.siteTemplate.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: DESIGN_INCLUDE }),
  ]);
  const designs = templates.map(designRow);
  const order = new Map(categories.map((c, i) => [c.id, i]));
  designs.sort((a, b) => (order.get(a.category.id) ?? 0) - (order.get(b.category.id) ?? 0));
  return {
    categories: categories.map((c) => {
      const mine = designs.filter((d) => d.category.id === c.id);
      return { ...c, designs: mine.length, onOffer: mine.filter((d) => d.state === "on-offer").length };
    }),
    designs,
    counts: {
      categories: categories.length,
      designs: designs.length,
      onOffer: designs.filter((d) => d.state === "on-offer").length,
      drafts: designs.reduce((n, d) => n + d.drafts, 0),
    },
  };
}

export type SiteVersionRow = {
  id: string;
  version: number;
  status: SiteTemplateVersionStatus;
  note: string | null;
  createdByName: string;
  createdAt: Date;
  publishedAt: Date | null;
  pages: number;
  /** Whether it passes the checks a published website must: only a draft that does can be published. */
  publishReady: boolean;
  issues: CmsIssue[];
  issueCount: number;
};

export type SiteDesignDetail = {
  design: SiteDesignRow;
  categories: { id: string; key: string; name: string; active: boolean }[];
  /** Newest first. */
  versions: SiteVersionRow[];
};

/** "staff:<id>" or "script:<name>" (src/lib/sites/catalogue.ts, addDraftVersion), as a name. */
function makerName(createdBy: string, names: Map<string, string>): string {
  if (createdBy.startsWith("staff:")) return names.get(createdBy.slice("staff:".length)) ?? "A former staff member";
  if (createdBy.startsWith("script:")) return `Script (${createdBy.slice("script:".length)})`;
  return names.get(createdBy) ?? createdBy;
}

function pagesOf(spec: unknown): number {
  const pages = (spec as { pages?: unknown } | null)?.pages;
  return Array.isArray(pages) ? pages.length : 0;
}

/** One design with all its versions, by its key; null when there is no such design. */
export async function siteDesignDetail(key: string): Promise<SiteDesignDetail | null> {
  const wanted = String(key ?? "").trim().toLowerCase();
  if (!wanted || wanted.length > 60) return null;
  const control = controlDb();
  const template = await control.siteTemplate.findUnique({ where: { key: wanted }, include: DESIGN_INCLUDE });
  if (!template) return null;
  const [categories, versions] = await Promise.all([
    control.siteTemplateCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, key: true, name: true, active: true } }),
    control.siteTemplateVersion.findMany({ where: { templateId: template.id }, orderBy: { version: "desc" } }),
  ]);
  const names = await staffNameMap(versions.flatMap((v) => (v.createdBy.startsWith("staff:") ? [v.createdBy.slice("staff:".length)] : [v.createdBy])));
  return {
    design: designRow(template),
    categories,
    versions: versions.map((v) => {
      const checked = checkWebsiteSpec(v.spec, "publish");
      const issues = checked.ok ? [] : checked.issues;
      return {
        id: v.id,
        version: v.version,
        status: v.status,
        note: v.note,
        createdByName: makerName(v.createdBy, names),
        createdAt: v.createdAt,
        publishedAt: v.publishedAt,
        pages: pagesOf(v.spec),
        publishReady: checked.ok,
        issues: issues.slice(0, ISSUES_SHOWN),
        issueCount: issues.length,
      };
    }),
  };
}

export type SiteVersionView = {
  design: { key: string; name: string; tier: SiteTemplateTier; state: DesignState };
  version: { id: string; version: number; status: SiteTemplateVersionStatus; note: string | null; createdAt: Date; publishedAt: Date | null; createdByName: string };
  /** The website as a draft reads it, to look at; null when it doesn't pass even a draft's checks. */
  spec: WebsiteSpec | null;
  /** What it lacks to be published (empty when it is ready, or already published). */
  issues: CmsIssue[];
  issueCount: number;
  /** As stored, laid out to read and copy into a new version. */
  json: string;
};

/** One version of a design, any status, to look at — by the design's key and the version's number. */
export async function siteVersionView(key: string, version: number): Promise<SiteVersionView | null> {
  const wanted = String(key ?? "").trim().toLowerCase();
  const n = Number(version);
  if (!wanted || wanted.length > 60 || !Number.isInteger(n) || n < 1) return null;
  const control = controlDb();
  const template = await control.siteTemplate.findUnique({ where: { key: wanted }, include: DESIGN_INCLUDE });
  if (!template) return null;
  const v = await control.siteTemplateVersion.findUnique({ where: { templateId_version: { templateId: template.id, version: n } } });
  if (!v) return null;
  const names = await staffNameMap(v.createdBy.startsWith("staff:") ? [v.createdBy.slice("staff:".length)] : [v.createdBy]);
  const asDraft = checkWebsiteSpec(v.spec, "draft");
  const asPublished = checkWebsiteSpec(v.spec, "publish");
  const issues = asPublished.ok ? [] : asPublished.issues;
  const row = designRow(template);
  return {
    design: { key: row.key, name: row.name, tier: row.tier, state: row.state },
    version: { id: v.id, version: v.version, status: v.status, note: v.note, createdAt: v.createdAt, publishedAt: v.publishedAt, createdByName: makerName(v.createdBy, names) },
    spec: asDraft.ok ? asDraft.value : null,
    issues: issues.slice(0, ISSUES_SHOWN),
    issueCount: issues.length,
    json: JSON.stringify(v.spec, null, 2),
  };
}
