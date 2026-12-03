"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { notMigratedYet } from "@/lib/not-migrated";
import { canViewContacts, contactIdsInScope } from "@/lib/authz/contact-access";
import { contactAccess } from "@/lib/authz/access";
import { contactMasker } from "@/lib/contacts/masking";
import { workspaceClock } from "@/lib/time/workspace";
import type { FilledField } from "@/lib/email-contacts/server";
import type { ActionResult } from "@/actions/company";

/**
 * Contacts › Updated from email (owner, 29 Nov 2026 — src/lib/email-contacts): the contacts "Contacts from email" filled
 * from signatures, a day at a time, each with what it filled and the email it came from — and Undo, which puts a field
 * back to blank only while it still holds what was filled (one somebody has changed since is theirs).
 *
 * Who sees a fill: the person in whose mailbox the email was read, and whoever manages the workspace's settings — as the
 * suggestions — and only for contacts they may open, with each value shown as their field access shows it.
 */

export type FillView = {
  id: string;
  contact: { id: string; name: string; company: string | null };
  fields: { field: FilledField["field"]; label: string; value: string; stillThere: boolean }[];
  fromEmail: string;
  subject: string | null;
  at: string;
  mailbox: string | null;
  undone: boolean;
  mayUndo: boolean;
};

const LABEL: Record<FilledField["field"], string> = { phone: "Phone", linkedinUrl: "LinkedIn", designationId: "Designation" };

async function viewer() {
  const user = await requireUser();
  return { user, admin: await can(user.id, "settings.manage") };
}

const fieldsOf = (v: unknown): FilledField[] => (Array.isArray(v) ? (v as FilledField[]).filter((f) => f && typeof f.field === "string" && f.field in LABEL) : []);

/** A day's fills (`yyyy-mm-dd`, the workspace's; today by default), newest first, with the days around it to step to. */
export async function listEmailFills(dayKey?: string): Promise<{ day: string; today: string; rows: FillView[]; admin: boolean } | null> {
  const { user, admin } = await viewer();
  if (!(await canViewContacts(user.id))) return null;
  const clock = await workspaceClock();
  const today = clock.today();
  const day = typeof dayKey === "string" && clock.startOfDay(dayKey) && dayKey <= today ? dayKey : today;
  const from = clock.startOfDay(day)!;
  const to = clock.endOfDay(day)!;
  let rows;
  try {
    rows = await db.emailContactFill.findMany({
      where: { filledAt: { gte: from, lt: to }, ...(admin ? {} : { mailboxUserId: user.id }) },
      orderBy: { filledAt: "desc" },
      take: 500,
    });
  } catch (err) {
    if (notMigratedYet(err)) return { day, today, rows: [], admin };
    throw err;
  }
  // Only contacts this person may open, as they see them.
  const contactIds = [...new Set(rows.map((r) => r.contactId))];
  const [contacts, editable, masker] = await Promise.all([
    db.contact.findMany({
      where: { AND: [{ id: { in: contactIds } }, await contactAccess(user.id, "view")] },
      select: { id: true, name: true, phone: true, linkedinUrl: true, designationId: true, designationRef: { select: { name: true } }, company: { select: { name: true } } },
    }),
    contactIdsInScope(user.id, contactIds, "edit"),
    contactMasker(user.id, "list", contactIds),
  ]);
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const mayEdit = new Set(editable);
  const mailboxes = admin ? new Map((await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.mailboxUserId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name])) : new Map<string, string>();
  const out: FillView[] = [];
  for (const r of rows) {
    const c = byId.get(r.contactId);
    if (!c) continue;
    const current = { phone: c.phone, linkedinUrl: c.linkedinUrl, designationId: c.designationId } as Record<FilledField["field"], string | null>;
    const fields = fieldsOf(r.fields).map((f) => {
      const stillThere = (current[f.field] ?? "") === f.after;
      const value = f.field === "phone" ? (masker.present(c.id, "phone", f.shown) ?? "") : f.shown;
      return { field: f.field, label: LABEL[f.field], value, stillThere };
    });
    out.push({
      id: r.id,
      contact: { id: c.id, name: masker.present(c.id, "name", c.name) ?? c.name, company: c.company?.name ?? null },
      fields,
      fromEmail: r.fromEmail,
      subject: r.subject,
      at: r.filledAt.toISOString(),
      mailbox: admin ? (mailboxes.get(r.mailboxUserId) ?? null) : null,
      undone: !!r.undoneAt,
      mayUndo: !r.undoneAt && mayEdit.has(c.id) && fields.some((f) => f.stillThere),
    });
  }
  return { day, today, rows: out, admin };
}

/** Puts a fill's fields back to blank — each only while it still holds what was filled. */
export async function undoEmailFill(id: string): Promise<ActionResult<{ cleared: string[]; kept: string[] }>> {
  const { user, admin } = await viewer();
  if (await refuseWhileViewingAs()) return { ok: false, error: "Not while viewing as somebody else." };
  const fill = typeof id === "string" && id ? await db.emailContactFill.findUnique({ where: { id } }).catch(() => null) : null;
  if (!fill || (!admin && fill.mailboxUserId !== user.id)) return { ok: false, error: "That update isn't there any more." };
  if (fill.undoneAt) return { ok: false, error: "It has been undone already." };
  if (!(await contactIdsInScope(user.id, [fill.contactId], "edit")).length) return { ok: false, error: "You can't change that contact." };
  const contact = await db.contact.findUnique({ where: { id: fill.contactId }, select: { id: true, name: true, phone: true, linkedinUrl: true, designationId: true } });
  if (!contact) return { ok: false, error: "That contact isn't there any more." };
  const current = { phone: contact.phone, linkedinUrl: contact.linkedinUrl, designationId: contact.designationId } as Record<FilledField["field"], string | null>;
  const data: Record<string, unknown> = {};
  const cleared: string[] = [];
  const kept: string[] = [];
  for (const f of fieldsOf(fill.fields)) {
    if ((current[f.field] ?? "") !== f.after) {
      kept.push(LABEL[f.field]);
      continue;
    }
    if (f.field === "designationId") Object.assign(data, { designationId: null, designation: "OTHER" });
    else data[f.field] = null;
    cleared.push(LABEL[f.field]);
  }
  const claimed = await db.emailContactFill.updateMany({ where: { id: fill.id, undoneAt: null }, data: { undoneAt: new Date(), undoneById: user.id } });
  if (claimed.count !== 1) return { ok: false, error: "It has been undone already." };
  if (cleared.length) await db.contact.update({ where: { id: contact.id }, data });
  await recordAudit({
    userId: user.id,
    action: "UPDATE",
    entityType: "Contact",
    entityId: contact.id,
    entityLabel: `${contact.name}: ${cleared.length ? `${cleared.join(", ")} taken back off` : "nothing taken off"} — undoing what an email signature filled${kept.length ? ` (${kept.join(", ")} changed since, kept)` : ""}`,
  });
  revalidatePath("/contacts/suggested");
  return { ok: true, data: { cleared, kept } };
}
