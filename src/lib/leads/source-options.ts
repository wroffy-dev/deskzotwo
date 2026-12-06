import type { LeadSource, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { tenantKey } from "@/lib/tenancy/cache";
import { BUILT_IN_SOURCE_PICKS, LEAD_SOURCE_LABELS, builtInSourceId, kindOfBuiltInId, type LeadSourcePick } from "@/lib/leads/source";

/**
 * The lead sources a workspace offers, as its own list (owner, 6 Dec 2026: "lead source list should be editable so more
 * sources can be added from settings").
 *
 *   · It starts as Deskzo's own, one per channel (`LeadSource`), kept with fixed ids `lsrc_<channel>` by the migration that
 *     made the table (20261235905000_lead_sources). Those may be renamed, reordered and switched off, never deleted. A
 *     workspace adds its own — "Trade show", "Google Ads", "Dealer meet" — each counting as one of the channels.
 *   · A lead keeps its channel (`source`) beside the source it was given (`sourceOptionId`): scoring, the assignment rules,
 *     the API and the reports go by the channel, as before; the forms, the list and the lead's page say the source's name.
 *   · A lead with no source from the list — made before it, by the API, an integration or an import — reads as its
 *     channel's own source, under whatever name the workspace has given that.
 *   · Switched off, a source is no longer offered on a new lead; the leads that have it keep it, and say it.
 *   · A workspace not migrated yet has no table and no `sourceOptionId`: it is shown Deskzo's own, as before, and saves the
 *     channel.
 */

export type LeadSourceRow = LeadSourcePick & { builtIn: boolean; hidden: boolean; sortOrder: number };

const BUILT_IN: LeadSourceRow[] = BUILT_IN_SOURCE_PICKS.map((p, i) => ({ ...p, builtIn: true, hidden: false, sortOrder: (i + 1) * 10 }));

const ready = new Map<string, boolean>();

/** Whether this workspace has the table and the column yet — asked once a process, remembered once it has. */
export async function leadSourcesReady(): Promise<boolean> {
  const key = await tenantKey().catch(() => "default");
  if (ready.get(key)) return true;
  try {
    await db.leadSourceOption.findFirst({ select: { id: true } });
    await db.lead.findFirst({ select: { sourceOptionId: true } });
    ready.set(key, true);
    return true;
  } catch (err) {
    if (notMigratedYet(err)) return false;
    throw err;
  }
}

/** The workspace's sources in their order — the switched-off ones too when asked. Deskzo's own before the table exists. */
export async function leadSources(opts: { includeHidden?: boolean } = {}): Promise<LeadSourceRow[]> {
  if (!(await leadSourcesReady())) return BUILT_IN;
  return db.leadSourceOption.findMany({
    where: opts.includeHidden ? {} : { hidden: false },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, kind: true, builtIn: true, hidden: true, sortOrder: true },
  });
}

/** What a lead form offers: the sources switched on, in order. */
export async function leadSourcePicks(): Promise<LeadSourcePick[]> {
  return (await leadSources()).map(({ id, name, kind }) => ({ id, name, kind }));
}

/**
 * The source and channel a new lead is saved with, from what was sent: a source of this workspace's list — not one
 * switched off — whose channel it takes; else, from the API, an integration or an older form, the channel alone. A
 * refusal says why.
 */
export async function sourceForSave(input: { sourceOptionId?: string | null; source: LeadSource }): Promise<{ sourceOptionId: string | null; source: LeadSource } | { error: string }> {
  const id = typeof input.sourceOptionId === "string" ? input.sourceOptionId.trim() : "";
  if (!id) return { sourceOptionId: null, source: input.source };
  if (!(await leadSourcesReady())) {
    // A workspace not migrated: a built-in source's id names its channel.
    const kind = kindOfBuiltInId(id);
    return kind ? { sourceOptionId: null, source: kind } : { error: "That lead source no longer exists. Choose another." };
  }
  const option = await db.leadSourceOption.findUnique({ where: { id }, select: { id: true, name: true, kind: true, hidden: true } });
  if (!option) return { error: "That lead source no longer exists. Choose another." };
  if (option.hidden) return { error: `"${option.name}" is switched off as a lead source. Choose another, or switch it back on under Settings › Lead sources.` };
  return { sourceOptionId: option.id, source: option.kind };
}

/** The name each source goes by, the switched-off ones too, and each channel's own source's — for saying a lead's. */
async function sourceNameBook(): Promise<{ byId: Map<string, string>; nameOf: (sourceOptionId: string | null | undefined, kind: LeadSource) => string }> {
  const rows = await leadSources({ includeHidden: true });
  const byId = new Map(rows.map((r) => [r.id, r.name]));
  return {
    byId,
    nameOf: (sourceOptionId, kind) => (sourceOptionId && byId.get(sourceOptionId)) || byId.get(builtInSourceId(kind)) || LEAD_SOURCE_LABELS[kind] || kind,
  };
}

/**
 * Each lead's source as the workspace calls it: `sourceName` beside what the rows already have — the source it was given,
 * else its channel's own. Added before a read is masked (src/lib/leads/masking.ts masks it as it masks `source`).
 */
export async function withSourceNames<T extends { id: string; source: LeadSource }>(rows: T[]): Promise<(T & { sourceName: string })[]> {
  if (rows.length === 0) return [];
  const book = await sourceNameBook();
  let optionOf = new Map<string, string | null>();
  if (await leadSourcesReady()) {
    const found = await db.lead.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { id: true, sourceOptionId: true } });
    optionOf = new Map(found.map((l) => [l.id, l.sourceOptionId]));
  }
  return rows.map((r) => ({ ...r, sourceName: book.nameOf(optionOf.get(r.id), r.source) }));
}

/**
 * The Leads list's Source filter (`source=<id>`): exactly the leads given that source — for one of Deskzo's own, those of
 * its channel given no other source from the list. Nothing for a source that isn't there. An older address naming a
 * channel (`source=EVENT`) is read by `leadListWhere` as the channel, every source counting as it.
 */
export async function leadSourceFilter(sourceOptionId: string): Promise<Prisma.LeadWhereInput[]> {
  if (!(await leadSourcesReady())) {
    const kind = kindOfBuiltInId(sourceOptionId);
    return [kind ? { source: kind } : { id: { in: [] } }];
  }
  const option = await db.leadSourceOption.findUnique({ where: { id: sourceOptionId }, select: { id: true, kind: true, builtIn: true } });
  if (!option) return [{ id: { in: [] } }];
  if (!option.builtIn) return [{ sourceOptionId: option.id }];
  return [{ source: option.kind }, { OR: [{ sourceOptionId: null }, { sourceOptionId: option.id }] }];
}

