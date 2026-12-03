"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { canSeeCompany } from "@/lib/authz/company-scope";
import { mayAccessAccount } from "@/lib/authz/access";
import { requireModuleUser } from "@/lib/modules-access";
import { refuseWhileViewingAs } from "@/lib/session";
import { notMigratedYet } from "@/lib/not-migrated";
import { companyPath } from "@/lib/record-links";
import { notifyUser } from "@/lib/notify";
import { toPlain } from "@/lib/serialize";
import { checkNews, companyInsights, type CompanyInsights } from "@/lib/customers/insights";
import { checkRemark, REMARK_WORDS } from "@/lib/customers/insight-rules";
import type { ActionResult } from "@/actions/company";

/**
 * A customer's Insights tab (src/lib/customers/insights.ts). Seen by whoever may see the customer; remarks, the weekly
 * news watch and acting on news by whoever may change it (owner, 30 Nov 2026) — the customer's own access, no
 * permission of its own. A remark is changed or taken away only by whoever wrote it. Every change is in the audit trail.
 */

const ACCOUNT = { id: true, name: true, companySeq: true, ownerUserId: true, relationshipType: true } as const;

async function seen(companyId: string) {
  const user = await requireModuleUser("companies");
  const company = await db.company.findUnique({ where: { id: String(companyId ?? "") }, select: ACCOUNT });
  if (!company || !(await canSeeCompany(user.id, company))) return null;
  return { user, company };
}

async function editing(companyId: string): Promise<{ user: { id: string }; company: { id: string; name: string; companySeq: number; ownerUserId: string | null } } | string> {
  const refused = await refuseWhileViewingAs();
  if (refused) return refused;
  const s = await seen(companyId);
  if (!s) return "Customer not found.";
  if (!(await mayAccessAccount(s.user.id, "edit", s.company))) return "You can't change this customer's details.";
  return s;
}

export async function insightsFor(companyId: string): Promise<{ data: CompanyInsights; canEdit: boolean } | null> {
  const s = await seen(companyId);
  if (!s) return null;
  const [data, canEdit] = await Promise.all([companyInsights(s.company.id, s.user.id), mayAccessAccount(s.user.id, "edit", s.company)]);
  return toPlain({ data, canEdit });
}

const refresh = () => revalidatePath("/companies");

// ─── Remarks ──────────────────────────────────────────────────────────────────────────────────────

export async function saveRemark(input: { companyId: string; id?: string | null; kind: string; body: string; pinned?: boolean }): Promise<ActionResult<{ id: string }>> {
  const e = await editing(input?.companyId);
  if (typeof e === "string") return { ok: false, error: e };
  const checked = checkRemark(input);
  if (!checked.ok) return checked;
  try {
    let id = input.id ? String(input.id) : null;
    if (id) {
      const current = await db.companyRemark.findFirst({ where: { id, companyId: e.company.id, deletedAt: null }, select: { authorId: true } });
      if (!current) return { ok: false, error: "That remark isn't there any more." };
      if (current.authorId !== e.user.id) return { ok: false, error: "Only whoever wrote a remark can change it." };
      await db.companyRemark.update({ where: { id }, data: { kind: checked.kind, body: checked.body } });
    } else {
      id = (await db.companyRemark.create({ data: { companyId: e.company.id, kind: checked.kind, body: checked.body, authorId: e.user.id }, select: { id: true } })).id;
    }
    if (checked.pinned) await pin(e.company.id, id);
    await recordAudit({ userId: e.user.id, action: input.id ? "UPDATE" : "CREATE", entityType: "Company", entityId: e.company.id, entityLabel: `${e.company.name}: ${REMARK_WORDS[checked.kind].toLowerCase()} remark ${input.id ? "changed" : "added"}` });
    refresh();
    return { ok: true, data: { id } };
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: "This workspace can't keep remarks until its next update." };
    throw err;
  }
}

/** One pinned remark a customer: this one, the rest let go. */
async function pin(companyId: string, id: string) {
  await db.$transaction(async (tx) => {
    await tx.companyRemark.updateMany({ where: { companyId, pinned: true, id: { not: id } }, data: { pinned: false } });
    await tx.companyRemark.update({ where: { id }, data: { pinned: true } });
  });
}

export async function pinRemark(companyId: string, id: string, pinned: boolean): Promise<ActionResult<null>> {
  const e = await editing(companyId);
  if (typeof e === "string") return { ok: false, error: e };
  const row = await db.companyRemark.findFirst({ where: { id: String(id ?? ""), companyId: e.company.id, deletedAt: null }, select: { id: true } }).catch(() => null);
  if (!row) return { ok: false, error: "That remark isn't there any more." };
  if (pinned) await pin(e.company.id, row.id);
  else await db.companyRemark.update({ where: { id: row.id }, data: { pinned: false } });
  await recordAudit({ userId: e.user.id, action: "UPDATE", entityType: "Company", entityId: e.company.id, entityLabel: `${e.company.name}: a remark ${pinned ? "pinned as the account plan" : "unpinned"}` });
  refresh();
  return { ok: true, data: null };
}

export async function deleteRemark(companyId: string, id: string): Promise<ActionResult<null>> {
  const e = await editing(companyId);
  if (typeof e === "string") return { ok: false, error: e };
  const row = await db.companyRemark.findFirst({ where: { id: String(id ?? ""), companyId: e.company.id, deletedAt: null }, select: { id: true, authorId: true } }).catch(() => null);
  if (!row) return { ok: false, error: "That remark isn't there any more." };
  if (row.authorId !== e.user.id) return { ok: false, error: "Only whoever wrote a remark can take it away." };
  await db.companyRemark.update({ where: { id: row.id }, data: { deletedAt: new Date(), pinned: false } });
  await recordAudit({ userId: e.user.id, action: "DELETE", entityType: "Company", entityId: e.company.id, entityLabel: `${e.company.name}: a remark taken away` });
  refresh();
  return { ok: true, data: null };
}

// ─── News ─────────────────────────────────────────────────────────────────────────────────────────

/** "Check for news" — once in ten minutes a customer, so it can't be pressed into a flood of feed and AI calls. */
const lastAsked = new Map<string, number>();

export async function checkCompanyNews(companyId: string): Promise<ActionResult<{ found: number; added: number; read: boolean; note: string | null }>> {
  const refused = await refuseWhileViewingAs();
  if (refused) return { ok: false, error: refused };
  const s = await seen(companyId);
  if (!s) return { ok: false, error: "Customer not found." };
  const now = Date.now();
  if (now - (lastAsked.get(s.company.id) ?? 0) < 10 * 60_000) return { ok: false, error: "News for this customer was looked for a few minutes ago — try again shortly." };
  lastAsked.set(s.company.id, now);
  if (lastAsked.size > 5000) lastAsked.clear();
  const out = await checkNews(s.company.id, s.user.id);
  if (!out.ok) return out;
  refresh();
  return { ok: true, data: { found: out.found, added: out.added, read: out.read, note: out.note } };
}

export async function setNewsWatch(companyId: string, on: boolean): Promise<ActionResult<null>> {
  const e = await editing(companyId);
  if (typeof e === "string") return { ok: false, error: e };
  try {
    if (on) await db.companyNewsWatch.upsert({ where: { companyId: e.company.id }, create: { companyId: e.company.id, byUserId: e.user.id }, update: { byUserId: e.user.id } });
    else await db.companyNewsWatch.deleteMany({ where: { companyId: e.company.id } });
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: "This workspace can't watch news until its next update." };
    throw err;
  }
  await recordAudit({ userId: e.user.id, action: "UPDATE", entityType: "Company", entityId: e.company.id, entityLabel: `${e.company.name}: weekly news ${on ? "turned on" : "turned off"}` });
  refresh();
  return { ok: true, data: null };
}

/**
 * A news item acted on: TASK raises a task for the account manager (or this person, when there's none) with the story
 * and the suggestion; LEAD and CONTACT are marked acted on and say where to go; DISMISS hides it.
 */
export async function actOnNews(itemId: string, act: "TASK" | "LEAD" | "CONTACT" | "DISMISS"): Promise<ActionResult<{ href: string | null }>> {
  const item = await db.companyNewsItem.findUnique({ where: { id: String(itemId ?? "") }, select: { id: true, companyId: true, title: true, url: true, suggestion: true } }).catch(() => null);
  if (!item) return { ok: false, error: "That story isn't there any more." };
  const e = await editing(item.companyId);
  if (typeof e === "string") return { ok: false, error: e };
  const now = new Date();
  let href: string | null = null;
  if (act === "DISMISS") {
    await db.companyNewsItem.update({ where: { id: item.id }, data: { dismissedAt: now, actedById: e.user.id } });
  } else {
    if (act === "TASK") {
      const owner = e.company.ownerUserId ? await db.user.findFirst({ where: { id: e.company.ownerUserId, active: true }, select: { id: true } }) : null;
      const assignee = owner?.id ?? e.user.id;
      await db.task.create({
        data: {
          title: `News: ${item.title}`.slice(0, 200),
          description: [item.suggestion, item.url].filter(Boolean).join("\n\n"),
          dueDate: new Date(now.getTime() + 3 * 86_400_000),
          companyId: e.company.id,
          assignedToUserId: assignee,
          createdByUserId: e.user.id,
        },
      });
      if (assignee !== e.user.id) {
        await notifyUser({ userId: assignee, type: "TASK_ASSIGNED", title: `A task from ${e.company.name}'s news`, message: item.title.slice(0, 160), link: "/tasks" }).catch(() => undefined);
      }
    }
    if (act === "LEAD") href = `/leads/new?companyId=${encodeURIComponent(e.company.id)}`;
    if (act === "CONTACT") href = companyPath(e.company.companySeq);
    await db.companyNewsItem.update({ where: { id: item.id }, data: { actedAt: now, actedById: e.user.id } });
  }
  await recordAudit({ userId: e.user.id, action: "UPDATE", entityType: "Company", entityId: e.company.id, entityLabel: `${e.company.name}: news "${item.title.slice(0, 80)}" — ${act === "DISMISS" ? "dismissed" : act === "TASK" ? "made a task" : act === "LEAD" ? "turned into a lead" : "contact to add"}` });
  refresh();
  return { ok: true, data: { href } };
}
