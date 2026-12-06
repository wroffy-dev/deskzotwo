import { Prisma } from "@prisma/client";
import type { TenantDb } from "@/lib/db";
import type { CmsIssue } from "@/lib/cms/types";
import { checkWebsiteSpec, type WebsiteSpec } from "@/lib/sites/spec";
import type { OfferedTemplate } from "@/lib/sites/catalogue";
import { PRIMARY_SITE_KEY } from "@/lib/sites/keys";

/**
 * The workspace's website, in the workspace's own database (prisma/schema.prisma `Site`, `SiteRevision`):
 * one draft that is edited and autosaved, and frozen revisions that are published. Living here, not in the
 * control database, is what keeps one customer's site out of reach of another's (docs/notes/sites-plan-review.md §5).
 *
 *   · made once, from a template version, which it keeps (`createSiteFromTemplate`) — a second call is a no-op;
 *   · the draft is saved whole, checked as a draft; a save made from an older copy is refused (`saveDraft`);
 *   · publishing checks the draft as published and freezes it as revision n+1; the live site points at it and
 *     remembers the one before (`publishDraft`);
 *   · a rollback points the live site back at the one before (`rollback`); "restore" copies any revision into
 *     the draft, to be edited and published again (`restoreToDraft`).
 *
 * Every function takes the client it works on — the current workspace's (`db`), or a check suite's own — and which of
 * the workspace's websites (`siteKey`, src/lib/sites/keys.ts); left out, the first.
 * Permissions and module checks are the caller's (src/actions/site.ts).
 */

export type SiteDb = Pick<TenantDb, "site" | "siteRevision" | "siteData" | "siteDraftSnapshot" | "$transaction">;

export type SiteView = {
  id: string;
  key: string;
  /** What the workspace calls it in its list of websites; null: the site's own name. */
  name: string | null;
  template: { key: string; version: number; versionId: string };
  draft: WebsiteSpec;
  draftVersion: number;
  draftSavedAt: Date;
  live: { revisionId: string; number: number; publishedAt: Date } | null;
  canRollback: boolean;
};

export type SiteResult<T> = { ok: true; data: T } | { ok: false; error: string; issues?: CmsIssue[]; conflict?: { draftVersion: number } };

function draftOf(raw: unknown): WebsiteSpec {
  const checked = checkWebsiteSpec(raw, "draft");
  // A stored draft passed these checks when it was saved; one that no longer does is shown as it is,
  // and the next save says what to fix.
  return checked.ok ? checked.value : (raw as WebsiteSpec);
}

export async function readSite(client: SiteDb, siteKey: string = PRIMARY_SITE_KEY): Promise<SiteView | null> {
  const site = await client.site.findUnique({ where: { key: siteKey } });
  if (!site) return null;
  const live = site.liveRevisionId ? await client.siteRevision.findUnique({ where: { id: site.liveRevisionId }, select: { id: true, number: true, createdAt: true } }) : null;
  return {
    id: site.id,
    key: site.key,
    name: site.name,
    template: { key: site.templateKey, version: site.templateVersion, versionId: site.templateVersionId },
    draft: draftOf(site.draft),
    draftVersion: site.draftVersion,
    draftSavedAt: site.draftSavedAt,
    live: live ? { revisionId: live.id, number: live.number, publishedAt: live.createdAt } : null,
    canRollback: !!site.previousRevisionId,
  };
}

/**
 * Makes one of the workspace's websites from a template version: the first (`key` "site") unless `opts.key` names another,
 * with `opts.name` for the list of websites. Already made: returns it unchanged. A version-2 design's
 * website becomes the draft and its sample business data the site's data (src/lib/sites/studio/store.ts reads them);
 * `publishNeeds` holds publishing back until something is done ("plan": a premium design not bought yet).
 */
export async function createSiteFromTemplate(client: SiteDb, template: OfferedTemplate, byUserId: string | null, opts: { publishNeeds?: string | null; key?: string; name?: string | null } = {}): Promise<SiteView> {
  const key = opts.key ?? PRIMARY_SITE_KEY;
  try {
    await client.$transaction(async (tx) => {
      const site = await tx.site.create({
        data: {
          key,
          name: opts.name ?? null,
          templateVersionId: template.versionId,
          templateKey: template.key,
          templateVersion: template.version,
          draft: (template.studio ? template.studio.doc : template.spec) as unknown as Prisma.InputJsonValue,
          draftSavedById: byUserId,
          publishNeeds: opts.publishNeeds ?? null,
        },
        select: { id: true },
      });
      if (template.studio) await tx.siteData.create({ data: { siteId: site.id, data: template.studio.data as unknown as Prisma.InputJsonValue, updatedById: byUserId } });
    });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
  }
  const view = await readSite(client, key);
  if (!view) throw new Error("The site was not saved.");
  return view;
}

/**
 * Saves the whole draft. `expectedVersion` is the draftVersion the editor loaded: when somebody saved
 * since, nothing is written and the answer says so (the editor reloads, it never merges).
 */
export async function saveDraft(client: SiteDb, spec: unknown, expectedVersion: number, byUserId: string | null, siteKey: string = PRIMARY_SITE_KEY): Promise<SiteResult<{ draftVersion: number }>> {
  const checked = checkWebsiteSpec(spec, "draft");
  if (!checked.ok) return { ok: false, error: "Some of the site needs fixing before it can be saved.", issues: checked.issues };
  // A version-2 site is saved by its own editor (src/lib/sites/studio/store.ts); this one would overwrite it with blocks.
  const current = await client.site.findUnique({ where: { key: siteKey }, select: { draft: true } });
  if ((current?.draft as { v?: unknown } | null)?.v === 2) return { ok: false, error: "This website is edited in the studio editor." };
  const { count } = await client.site.updateMany({
    where: { key: siteKey, draftVersion: expectedVersion },
    data: { draft: checked.value as unknown as Prisma.InputJsonValue, draftVersion: { increment: 1 }, draftSavedAt: new Date(), draftSavedById: byUserId },
  });
  if (count === 0) {
    const site = await client.site.findUnique({ where: { key: siteKey }, select: { draftVersion: true } });
    if (!site) return { ok: false, error: "There is no site yet." };
    return { ok: false, error: "Somebody else saved the site since you opened it. Reload to see their changes.", conflict: { draftVersion: site.draftVersion } };
  }
  return { ok: true, data: { draftVersion: expectedVersion + 1 } };
}

/**
 * Publishes the draft as it is now: checked as published, frozen as the next revision, and made live.
 * `expectedVersion` guards against publishing a draft other than the one the person was looking at.
 */
export async function publishDraft(client: SiteDb, expectedVersion: number, byUserId: string | null, note?: string, siteKey: string = PRIMARY_SITE_KEY): Promise<SiteResult<{ revisionId: string; number: number }>> {
  return client.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; draft: unknown; draftVersion: number; liveRevisionId: string | null }[]>`
      SELECT "id", "draft", "draftVersion", "liveRevisionId" FROM "sites" WHERE "key" = ${siteKey} FOR UPDATE`;
    const site = rows[0];
    if (!site) return { ok: false, error: "There is no site yet." } as const;
    if (site.draftVersion !== expectedVersion) return { ok: false, error: "The site changed since you opened it. Reload, check it, then publish.", conflict: { draftVersion: site.draftVersion } } as const;
    const checked = checkWebsiteSpec(site.draft, "publish");
    if (!checked.ok) return { ok: false, error: "The site isn't ready to publish yet.", issues: checked.issues } as const;
    const last = await tx.siteRevision.findFirst({ where: { siteId: site.id }, orderBy: { number: "desc" }, select: { number: true } });
    const number = (last?.number ?? 0) + 1;
    const rev = await tx.siteRevision.create({
      data: { siteId: site.id, number, spec: checked.value as unknown as Prisma.InputJsonValue, publishedById: byUserId, note: note?.slice(0, 300) || null },
      select: { id: true, number: true },
    });
    await tx.site.update({ where: { id: site.id }, data: { liveRevisionId: rev.id, previousRevisionId: site.liveRevisionId, publishedAt: new Date() } });
    return { ok: true, data: { revisionId: rev.id, number: rev.number } } as const;
  });
}

/** Points the live site back at the revision before; the one it leaves becomes "the one before". */
export async function rollback(client: SiteDb, siteKey: string = PRIMARY_SITE_KEY): Promise<SiteResult<{ revisionId: string; number: number }>> {
  return client.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; liveRevisionId: string | null; previousRevisionId: string | null }[]>`
      SELECT "id", "liveRevisionId", "previousRevisionId" FROM "sites" WHERE "key" = ${siteKey} FOR UPDATE`;
    const site = rows[0];
    if (!site?.previousRevisionId) return { ok: false, error: "There is no earlier version to go back to." } as const;
    const prev = await tx.siteRevision.findFirst({ where: { id: site.previousRevisionId, siteId: site.id }, select: { id: true, number: true } });
    if (!prev) return { ok: false, error: "The earlier version is gone." } as const;
    await tx.site.update({ where: { id: site.id }, data: { liveRevisionId: prev.id, previousRevisionId: site.liveRevisionId, publishedAt: new Date() } });
    return { ok: true, data: { revisionId: prev.id, number: prev.number } } as const;
  });
}

/** Copies a published revision into the draft (the live site doesn't change until it is published). */
export async function restoreToDraft(client: SiteDb, revisionId: string, expectedVersion: number, byUserId: string | null, siteKey: string = PRIMARY_SITE_KEY): Promise<SiteResult<{ draftVersion: number }>> {
  const site = await client.site.findUnique({ where: { key: siteKey }, select: { id: true } });
  if (!site) return { ok: false, error: "There is no site yet." };
  const rev = await client.siteRevision.findFirst({ where: { id: revisionId, siteId: site.id }, select: { spec: true } });
  if (!rev) return { ok: false, error: "No such version." };
  return saveDraft(client, rev.spec, expectedVersion, byUserId, siteKey);
}

/** The published revisions, newest first, for the History panel. */
export async function listRevisions(client: SiteDb, take = 50, siteKey: string = PRIMARY_SITE_KEY): Promise<{ id: string; number: number; note: string | null; publishedAt: Date; live: boolean }[]> {
  const site = await client.site.findUnique({ where: { key: siteKey }, select: { id: true, liveRevisionId: true } });
  if (!site) return [];
  const rows = await client.siteRevision.findMany({ where: { siteId: site.id }, orderBy: { number: "desc" }, take, select: { id: true, number: true, note: true, createdAt: true } });
  return rows.map((r) => ({ id: r.id, number: r.number, note: r.note, publishedAt: r.createdAt, live: r.id === site.liveRevisionId }));
}

/** The live website, as published — what the public site renders — or null while nothing is published. */
export async function liveSpec(client: SiteDb, siteKey: string = PRIMARY_SITE_KEY): Promise<{ revisionId: string; number: number; spec: WebsiteSpec } | null> {
  const site = await client.site.findUnique({ where: { key: siteKey }, select: { liveRevisionId: true } });
  if (!site?.liveRevisionId) return null;
  const rev = await client.siteRevision.findUnique({ where: { id: site.liveRevisionId }, select: { id: true, number: true, spec: true } });
  if (!rev) return null;
  const checked = checkWebsiteSpec(rev.spec, "publish");
  if (!checked.ok) return null;
  return { revisionId: rev.id, number: rev.number, spec: checked.value };
}

export type SiteListEntry = { id: string; key: string; name: string | null; templateKey: string; studio: boolean; published: boolean; createdAt: Date };

/** Every website the workspace has: the first one first, then in the order they were made. */
export async function listSites(client: SiteDb): Promise<SiteListEntry[]> {
  const rows = await client.site.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, key: true, name: true, templateKey: true, draft: true, liveRevisionId: true, createdAt: true } });
  const list = rows.map((r) => ({ id: r.id, key: r.key, name: r.name, templateKey: r.templateKey, studio: (r.draft as { v?: unknown } | null)?.v === 2, published: !!r.liveRevisionId, createdAt: r.createdAt }));
  return [...list.filter((r) => r.key === PRIMARY_SITE_KEY), ...list.filter((r) => r.key !== PRIMARY_SITE_KEY)];
}

/**
 * Whether a website may be shown or edited under the plan: the first always (the "site" module decides that); another
 * only while it is among the first `allowed` in `listSites` order (null: no limit). A plan that drops to fewer keeps the
 * others' drafts, but neither serves nor edits them until it allows them again.
 */
export function siteWithinPlan(list: readonly Pick<SiteListEntry, "key">[], key: string, allowed: number | null): boolean {
  if (key === PRIMARY_SITE_KEY) return true;
  const shown = allowed === null ? list : list.slice(0, Math.max(allowed, 1));
  return shown.some((s) => s.key === key);
}
