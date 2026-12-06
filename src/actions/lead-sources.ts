"use server";

import { revalidatePath } from "next/cache";
import type { LeadSource } from "@prisma/client";
import { db } from "@/lib/db";
import { requireModuleUser } from "@/lib/modules-access";
import { hasEffectivePermission } from "@/actions/permission";
import { recordAudit } from "@/lib/audit";
import { LEAD_SOURCE_LABELS, LEAD_SOURCE_VALUES, type LeadSourcePick } from "@/lib/leads/source";
import { leadSourcePicks, leadSources, leadSourcesReady, type LeadSourceRow } from "@/lib/leads/source-options";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › Lead sources (owner, 6 Dec 2026 — src/lib/leads/source-options.ts): the workspace's own list of where leads
 * come from. Part of Leads, changed by whoever manages settings (`settings.manage`), as the assignment rules are. Deskzo's
 * own are renamed, moved or switched off; one the workspace added is also given another channel while no lead has it, and
 * deleted while no lead has it.
 */

const NOT_YET = "Lead sources aren't ready in this workspace yet — they arrive with the next update. Try again shortly.";
const NO_ACCESS = "Changing lead sources needs the “Manage settings” permission.";
const NAME_MAX = 60;

async function manager() {
  // Part of the leads module — only where the plan has leads.
  const user = await requireModuleUser("leads");
  return (await hasEffectivePermission(user.id, "settings.manage")) ? user : null;
}

const cleanName = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();
const isChannel = (value: unknown): value is LeadSource => typeof value === "string" && (LEAD_SOURCE_VALUES as readonly string[]).includes(value);

async function nameTaken(name: string, exceptId?: string) {
  const found = await db.leadSourceOption.findFirst({ where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  return !!found;
}

/** The leads that have a source: those given it — and, for one of Deskzo's own, those of its channel given no other. */
async function leadsWith(source: { id: string; kind: LeadSource; builtIn: boolean }) {
  return db.lead.count({ where: source.builtIn ? { source: source.kind, OR: [{ sourceOptionId: null }, { sourceOptionId: source.id }] } : { sourceOptionId: source.id } });
}

function changed() {
  revalidatePath("/settings/lead-sources");
  revalidatePath("/leads");
}

export type LeadSourceSetting = LeadSourceRow & { leads: number };

/** Every source, switched-off ones too, with how many leads have each. Null for anybody who may not change them. */
export async function leadSourceSettings(): Promise<LeadSourceSetting[] | null> {
  if (!(await manager())) return null;
  const rows = await leadSources({ includeHidden: true });
  if (!(await leadSourcesReady())) return rows.map((r) => ({ ...r, leads: 0 }));
  const counts = await db.lead.groupBy({ by: ["sourceOptionId", "source"], _count: { _all: true } });
  return rows.map((r) => ({
    ...r,
    leads: counts
      .filter((c) => c.sourceOptionId === r.id || (r.builtIn && c.sourceOptionId === null && c.source === r.kind))
      .reduce((sum, c) => sum + c._count._all, 0),
  }));
}

/** The sources a new lead may be given, in order — for a form that loads them itself (Create › Quick lead). */
export async function leadSourceOptions(): Promise<LeadSourcePick[]> {
  await requireModuleUser("leads");
  return leadSourcePicks();
}

export async function addLeadSource(input: { name: string; kind?: string }): Promise<ActionResult<{ id: string }>> {
  const user = await manager();
  if (!user) return { ok: false, error: NO_ACCESS };
  if (!(await leadSourcesReady())) return { ok: false, error: NOT_YET };
  const name = cleanName(input?.name);
  if (!name) return { ok: false, error: "Give it a name — Trade show, Google Ads, Dealer meet…" };
  if (name.length > NAME_MAX) return { ok: false, error: `Keep the name to ${NAME_MAX} characters.` };
  const kind: LeadSource = isChannel(input?.kind) ? input.kind : "OTHER";
  if (await nameTaken(name)) return { ok: false, error: `There's already a source called "${name}".` };
  const last = await db.leadSourceOption.aggregate({ _max: { sortOrder: true } });
  const row = await db.leadSourceOption.create({
    data: { name, kind, sortOrder: (last._max.sortOrder ?? 0) + 10 },
    select: { id: true },
  });
  await recordAudit({ userId: user.id, action: "CREATE", entityType: "LeadSourceOption", entityId: row.id, entityLabel: `Lead source ${name} (counts as ${LEAD_SOURCE_LABELS[kind]})` });
  changed();
  return { ok: true, data: { id: row.id } };
}

export async function updateLeadSource(input: { id: string; name?: string; hidden?: boolean; kind?: string }): Promise<ActionResult<null>> {
  const user = await manager();
  if (!user) return { ok: false, error: NO_ACCESS };
  if (!(await leadSourcesReady())) return { ok: false, error: NOT_YET };
  const source = await db.leadSourceOption.findUnique({ where: { id: String(input?.id ?? "") }, select: { id: true, name: true, builtIn: true, kind: true, hidden: true } });
  if (!source) return { ok: false, error: "That source no longer exists." };
  const data: { name?: string; hidden?: boolean; kind?: LeadSource } = {};
  const said: string[] = [];
  if (input.name !== undefined) {
    const name = cleanName(input.name);
    if (!name) return { ok: false, error: "A source needs a name." };
    if (name.length > NAME_MAX) return { ok: false, error: `Keep the name to ${NAME_MAX} characters.` };
    if (name !== source.name) {
      if (await nameTaken(name, source.id)) return { ok: false, error: `There's already a source called "${name}".` };
      data.name = name;
      said.push(`renamed from "${source.name}"`);
    }
  }
  if (typeof input.hidden === "boolean" && input.hidden !== source.hidden) {
    // A new lead has to come from somewhere: the last source switched on stays on.
    if (input.hidden && (await db.leadSourceOption.count({ where: { hidden: false, id: { not: source.id } } })) === 0) {
      return { ok: false, error: "That's the only source switched on — a new lead needs one. Switch another on first." };
    }
    data.hidden = input.hidden;
    said.push(input.hidden ? "switched off" : "switched on again");
  }
  if (input.kind !== undefined) {
    if (!isChannel(input.kind)) return { ok: false, error: "Choose which channel it counts as." };
    if (input.kind !== source.kind) {
      // Deskzo's own are their channel.
      if (source.builtIn) return { ok: false, error: "Deskzo's own sources are their own channel. Add a source of your own instead." };
      // Its leads were scored and assigned by the channel it had; they keep it, so the source does too.
      const used = await leadsWith(source);
      if (used > 0) return { ok: false, error: `${used.toLocaleString("en-IN")} lead${used === 1 ? " has" : "s have"} this source, counted as ${LEAD_SOURCE_LABELS[source.kind]}. Add a new source for the other channel instead.` };
      data.kind = input.kind;
      said.push(`now counts as ${LEAD_SOURCE_LABELS[input.kind]}`);
    }
  }
  if (Object.keys(data).length === 0) return { ok: true, data: null };
  await db.leadSourceOption.update({ where: { id: source.id }, data, select: { id: true } });
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "LeadSourceOption", entityId: source.id, entityLabel: `Lead source ${data.name ?? source.name}: ${said.join(", ")}` });
  changed();
  return { ok: true, data: null };
}

/** One place up or down the list. */
export async function moveLeadSource(id: string, direction: "up" | "down"): Promise<ActionResult<null>> {
  const user = await manager();
  if (!user) return { ok: false, error: NO_ACCESS };
  if (!(await leadSourcesReady())) return { ok: false, error: NOT_YET };
  const list = await db.leadSourceOption.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true } });
  const at = list.findIndex((s) => s.id === id);
  const to = direction === "up" ? at - 1 : at + 1;
  if (at < 0 || to < 0 || to >= list.length) return { ok: true, data: null };
  const order = list.map((s) => s.id);
  [order[at], order[to]] = [order[to]!, order[at]!];
  // Renumbered whole, so ties left by older rows can't keep two in one place.
  await db.$transaction(async (tx) => {
    for (const [i, sid] of order.entries()) await tx.leadSourceOption.update({ where: { id: sid }, data: { sortOrder: (i + 1) * 10 }, select: { id: true } });
  });
  changed();
  return { ok: true, data: null };
}

/** A source the workspace added, while no lead has it. Deskzo's own, or one in use, is switched off instead. */
export async function deleteLeadSource(id: string): Promise<ActionResult<null>> {
  const user = await manager();
  if (!user) return { ok: false, error: NO_ACCESS };
  if (!(await leadSourcesReady())) return { ok: false, error: NOT_YET };
  const source = await db.leadSourceOption.findUnique({ where: { id: String(id ?? "") }, select: { id: true, name: true, builtIn: true, kind: true, hidden: true } });
  if (!source) return { ok: true, data: null };
  if (source.builtIn) return { ok: false, error: "Deskzo's own sources can't be deleted. Switch it off instead, and it leaves the forms." };
  const used = await leadsWith(source);
  if (used > 0) return { ok: false, error: `${used.toLocaleString("en-IN")} lead${used === 1 ? " has" : "s have"} this source. Switch it off instead — they keep it.` };
  if (!source.hidden && (await db.leadSourceOption.count({ where: { hidden: false, id: { not: source.id } } })) === 0) {
    return { ok: false, error: "That's the only source switched on — a new lead needs one. Switch another on first." };
  }
  await db.leadSourceOption.delete({ where: { id: source.id } });
  await recordAudit({ userId: user.id, action: "DELETE", entityType: "LeadSourceOption", entityId: source.id, entityLabel: `Lead source ${source.name}` });
  changed();
  return { ok: true, data: null };
}
