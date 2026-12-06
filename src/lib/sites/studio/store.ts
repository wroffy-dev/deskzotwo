import { Prisma } from "@prisma/client";
import type { CmsIssue } from "@/lib/cms/types";
import type { SiteDb, SiteResult } from "@/lib/sites/content";
import { checkSiteDoc, DOC_VERSION, type SiteDoc } from "@/lib/sites/studio/schema";
import { checkSiteData, emptySiteData, type SiteData } from "@/lib/sites/studio/data";
import { PRIMARY_SITE_KEY } from "@/lib/sites/keys";

/**
 * A version-2 website in the workspace's own database: the same `sites` row and published revisions as version 1
 * (src/lib/sites/content.ts), with two things beside them —
 *
 *   · the business's data (`site_data`): products, treatments, team, hours, booking and pickup rules. Saved on its
 *     own, with its own version guard. Publishing, rolling back or restoring the pages never touches it, so a price
 *     or a booking rule is never undone by a page rollback, and pages never hold an order or an appointment;
 *   · copies of the draft (`site_draft_snapshots`) for the editor's History: one at most every ten minutes while
 *     autosaving, and one before every AI change, labelled with what was asked.
 *
 * Every function takes the client it works on, and which of the workspace's websites (`siteKey`, src/lib/sites/keys.ts;
 * left out, the first). Permissions, module checks and the plan's number of websites are the caller's
 * (src/actions/site-studio.ts).
 */

export type StudioSiteView = {
  id: string;
  key: string;
  /** What the workspace calls it in its list of websites; null: the site's own name. */
  name: string | null;
  template: { key: string; version: number; versionId: string };
  doc: SiteDoc;
  draftVersion: number;
  draftSavedAt: Date;
  live: { revisionId: string; number: number; publishedAt: Date } | null;
  canRollback: boolean;
  /** What publishing waits for: "plan" (a premium design to buy first), or null. */
  publishNeeds: string | null;
  data: SiteData;
  dataVersion: number;
};

export type HistoryEntry =
  | { kind: "snapshot"; id: string; label: string | null; at: Date; draftVersion: number }
  | { kind: "revision"; id: string; number: number; note: string | null; at: Date; live: boolean };

const SNAPSHOT_EVERY_MS = 10 * 60_000;
const SNAPSHOTS_KEPT = 60;

export const PUBLISH_NEEDS_WORDS: Record<string, string> = {
  plan: "This is a premium design. Choose a plan for it before publishing; your draft stays as it is until then.",
};

/** One of the workspace's version-2 websites, or null when there is none by that key (or it is a version-1 site). */
export async function readStudioSite(client: SiteDb, siteKey: string = PRIMARY_SITE_KEY): Promise<StudioSiteView | null> {
  const site = await client.site.findUnique({ where: { key: siteKey }, include: { data: true } });
  if (!site || (site.draft as { v?: unknown } | null)?.v !== DOC_VERSION) return null;
  const live = site.liveRevisionId ? await client.siteRevision.findUnique({ where: { id: site.liveRevisionId }, select: { id: true, number: true, createdAt: true } }) : null;
  // A stored draft passed its checks when it was saved; cleaning it again only fills what a newer schema added.
  const doc = checkSiteDoc(site.draft, "draft").value;
  return {
    id: site.id,
    key: site.key,
    name: site.name,
    template: { key: site.templateKey, version: site.templateVersion, versionId: site.templateVersionId },
    doc,
    draftVersion: site.draftVersion,
    draftSavedAt: site.draftSavedAt,
    live: live ? { revisionId: live.id, number: live.number, publishedAt: live.createdAt } : null,
    canRollback: !!site.previousRevisionId,
    publishNeeds: site.publishNeeds,
    data: site.data ? checkSiteData(site.data.data).value : emptySiteData(),
    dataVersion: site.data?.version ?? 0,
  };
}

async function snapshot(client: SiteDb, siteId: string, draftVersion: number, doc: SiteDoc, label: string | null, byUserId: string | null) {
  await client.siteDraftSnapshot.create({ data: { siteId, draftVersion, doc: doc as unknown as Prisma.InputJsonValue, label: label?.slice(0, 200) || null, createdById: byUserId } });
  const old = await client.siteDraftSnapshot.findMany({ where: { siteId }, orderBy: { createdAt: "desc" }, skip: SNAPSHOTS_KEPT, select: { id: true } });
  if (old.length) await client.siteDraftSnapshot.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
}

/**
 * Saves the whole version-2 draft. `expectedVersion` is the draftVersion the editor loaded; when somebody saved since,
 * nothing is written and the answer says so. `label` keeps a copy in History now ("Before AI: …"); otherwise one is
 * kept when the last is ten minutes old.
 */
export async function saveStudioDraft(client: SiteDb, raw: unknown, expectedVersion: number, byUserId: string | null, label?: string, siteKey: string = PRIMARY_SITE_KEY): Promise<SiteResult<{ draftVersion: number; savedAt: Date }>> {
  const checked = checkSiteDoc(raw, "draft");
  if (!checked.ok) return { ok: false, error: "Some of the site needs fixing before it can be saved.", issues: checked.issues };
  const site = await client.site.findUnique({ where: { key: siteKey }, select: { id: true, draft: true, draftVersion: true } });
  if (!site) return { ok: false, error: "There is no site yet." };
  if ((site.draft as { v?: unknown } | null)?.v !== DOC_VERSION) return { ok: false, error: "This site was made with the earlier editor." };
  const savedAt = new Date();
  const { count } = await client.site.updateMany({
    where: { key: siteKey, draftVersion: expectedVersion },
    data: { draft: checked.value as unknown as Prisma.InputJsonValue, draftVersion: { increment: 1 }, draftSavedAt: savedAt, draftSavedById: byUserId },
  });
  if (count === 0) {
    const now = await client.site.findUnique({ where: { key: siteKey }, select: { draftVersion: true } });
    return { ok: false, error: "Somebody else saved the site since you opened it. Reload to see their changes.", conflict: { draftVersion: now?.draftVersion ?? site.draftVersion } };
  }
  const last = await client.siteDraftSnapshot.findFirst({ where: { siteId: site.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  if (label || !last || savedAt.getTime() - last.createdAt.getTime() >= SNAPSHOT_EVERY_MS) await snapshot(client, site.id, expectedVersion + 1, checked.value, label ?? null, byUserId);
  return { ok: true, data: { draftVersion: expectedVersion + 1, savedAt } };
}

/** Keeps a copy of the draft as it is now, labelled ("Before AI: Make this hero more premium"). */
export async function snapshotDraft(client: SiteDb, label: string, byUserId: string | null, siteKey: string = PRIMARY_SITE_KEY): Promise<void> {
  const site = await client.site.findUnique({ where: { key: siteKey }, select: { id: true, draft: true, draftVersion: true } });
  if (!site || (site.draft as { v?: unknown } | null)?.v !== DOC_VERSION) return;
  await snapshot(client, site.id, site.draftVersion, checkSiteDoc(site.draft, "draft").value, label, byUserId);
}

/**
 * Publishes the version-2 draft: checked as published, frozen as the next revision, made live. Refused while
 * something must be done first (`publishNeeds`). The business data is already live and isn't copied.
 */
export async function publishStudioDraft(client: SiteDb, expectedVersion: number, byUserId: string | null, note?: string, siteKey: string = PRIMARY_SITE_KEY): Promise<SiteResult<{ revisionId: string; number: number }>> {
  return client.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; draft: unknown; draftVersion: number; liveRevisionId: string | null; publishNeeds: string | null }[]>`
      SELECT "id", "draft", "draftVersion", "liveRevisionId", "publishNeeds" FROM "sites" WHERE "key" = ${siteKey} FOR UPDATE`;
    const site = rows[0];
    if (!site) return { ok: false, error: "There is no site yet." } as const;
    if (site.publishNeeds) return { ok: false, error: PUBLISH_NEEDS_WORDS[site.publishNeeds] ?? "Publishing isn't open for this site yet." } as const;
    if (site.draftVersion !== expectedVersion) return { ok: false, error: "The site changed since you opened it. Reload, check it, then publish.", conflict: { draftVersion: site.draftVersion } } as const;
    const checked = checkSiteDoc(site.draft, "publish");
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

/** Copies a published revision, or a kept copy of the draft, into the draft. The live site and the data don't change. */
export async function restoreStudioVersion(client: SiteDb, from: { revisionId?: string; snapshotId?: string }, expectedVersion: number, byUserId: string | null, siteKey: string = PRIMARY_SITE_KEY): Promise<SiteResult<{ draftVersion: number; savedAt: Date }>> {
  const site = await client.site.findUnique({ where: { key: siteKey }, select: { id: true } });
  if (!site) return { ok: false, error: "There is no site yet." };
  let doc: unknown = null;
  let label = "";
  if (from.revisionId) {
    const rev = await client.siteRevision.findFirst({ where: { id: from.revisionId, siteId: site.id }, select: { spec: true, number: true } });
    doc = rev?.spec ?? null;
    label = rev ? `Restored published version ${rev.number}` : "";
  } else if (from.snapshotId) {
    const snap = await client.siteDraftSnapshot.findFirst({ where: { id: from.snapshotId, siteId: site.id }, select: { doc: true, createdAt: true } });
    doc = snap?.doc ?? null;
    label = snap ? `Restored the copy from ${snap.createdAt.toISOString().slice(0, 16).replace("T", " ")}` : "";
  }
  if ((doc as { v?: unknown } | null)?.v !== DOC_VERSION) return { ok: false, error: "No such version." };
  return saveStudioDraft(client, doc, expectedVersion, byUserId, label, siteKey);
}

/** The editor's History: kept copies of the draft and published revisions, newest first. */
export async function studioHistory(client: SiteDb, take = 40, siteKey: string = PRIMARY_SITE_KEY): Promise<HistoryEntry[]> {
  const site = await client.site.findUnique({ where: { key: siteKey }, select: { id: true, liveRevisionId: true } });
  if (!site) return [];
  const [snaps, revs] = await Promise.all([
    client.siteDraftSnapshot.findMany({ where: { siteId: site.id }, orderBy: { createdAt: "desc" }, take, select: { id: true, label: true, createdAt: true, draftVersion: true } }),
    client.siteRevision.findMany({ where: { siteId: site.id }, orderBy: { number: "desc" }, take, select: { id: true, number: true, note: true, createdAt: true } }),
  ]);
  const out: HistoryEntry[] = [
    ...snaps.map((s) => ({ kind: "snapshot" as const, id: s.id, label: s.label, at: s.createdAt, draftVersion: s.draftVersion })),
    ...revs.map((r) => ({ kind: "revision" as const, id: r.id, number: r.number, note: r.note, at: r.createdAt, live: r.id === site.liveRevisionId })),
  ];
  return out.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, take);
}

/**
 * Saves the business data, whole, with its own version guard. Pages are untouched. A site whose design carried no data
 * has no row yet (`readStudioSite` reads it as version 0): its first save makes it, and a second made at the same moment
 * is refused by the row's one-per-site key rather than overwriting the first.
 */
export async function saveSiteData(client: SiteDb, raw: unknown, expectedVersion: number, byUserId: string | null, siteKey: string = PRIMARY_SITE_KEY): Promise<SiteResult<{ version: number }> & { issues?: CmsIssue[] }> {
  const checked = checkSiteData(raw);
  if (!checked.ok) return { ok: false, error: "Some of the details need fixing.", issues: checked.issues };
  const site = await client.site.findUnique({ where: { key: siteKey }, select: { id: true } });
  if (!site) return { ok: false, error: "There is no site yet." };
  if (expectedVersion === 0) {
    const made = await client.siteData
      .create({ data: { siteId: site.id, data: checked.value as unknown as Prisma.InputJsonValue, version: 1, updatedById: byUserId } })
      .then(() => true)
      .catch(() => false);
    return made ? { ok: true, data: { version: 1 } } : { ok: false, error: "Somebody else changed these details since you opened them. Reload to see their changes." };
  }
  const { count } = await client.siteData.updateMany({ where: { siteId: site.id, version: expectedVersion }, data: { data: checked.value as unknown as Prisma.InputJsonValue, version: { increment: 1 }, updatedById: byUserId } });
  if (count === 0) return { ok: false, error: "Somebody else changed these details since you opened them. Reload to see their changes." };
  return { ok: true, data: { version: expectedVersion + 1 } };
}

/** The live version-2 website and the business data, for the public site — or null while nothing is published. */
export async function liveStudio(client: SiteDb, siteKey: string = PRIMARY_SITE_KEY): Promise<{ revisionId: string; number: number; publishedAt: Date; doc: SiteDoc; data: SiteData } | null> {
  const site = await client.site.findUnique({ where: { key: siteKey }, select: { liveRevisionId: true, data: true } });
  if (!site?.liveRevisionId) return null;
  const rev = await client.siteRevision.findUnique({ where: { id: site.liveRevisionId }, select: { id: true, number: true, spec: true, createdAt: true } });
  if (!rev || (rev.spec as { v?: unknown } | null)?.v !== DOC_VERSION) return null;
  const checked = checkSiteDoc(rev.spec, "publish");
  if (!checked.ok) return null;
  return { revisionId: rev.id, number: rev.number, publishedAt: rev.createdAt, doc: checked.value, data: site.data ? checkSiteData(site.data.data).value : emptySiteData() };
}
