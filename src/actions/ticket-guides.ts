"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { hasEffectivePermission } from "@/actions/permission";
import { can } from "@/lib/authz/resolve";
import { ticketAccess } from "@/lib/authz/access";
import { ticketPath } from "@/lib/record-links";
import { aiUnavailable } from "@/lib/ai/gateway";
import { recordAudit } from "@/lib/audit";
import { formatTicketId } from "@/lib/tickets";
import { notMigratedYet } from "@/lib/not-migrated";
import { AI_KNOWLEDGE_LIMITS, normaliseText } from "@/lib/ai-knowledge/chunk";
import { knowledgeName } from "@/lib/ai-knowledge/upload";
import { addKnowledgeFile, knowledgeFile } from "@/lib/ai-knowledge/store";
import type { KnowledgeHit } from "@/lib/ai-knowledge/search";
import { guideLike, guideNote, guideOfTicket, guidesWaiting, worthWriting, writeGuide, type GuideNote, type WorthWriting } from "@/lib/tickets/guide";
import type { ActionResult } from "@/actions/company";

/**
 * Guides from solved tickets (owner, 29 Nov 2026 — Kabir on tickets, phase 5; src/lib/tickets/guide.ts). Asking Kabir for
 * one: whoever may open the ticket, charged to them. Saving it to AI Knowledge: whoever may manage AI Knowledge
 * (settings.manage), as every other change there — anybody else sends it to them for approval. Never while viewing as
 * somebody; every save in the audit trail.
 */

async function ticketFor(userId: string, ticketId: string) {
  if (!(await hasEffectivePermission(userId, "tickets.view"))) return null;
  return db.ticket.findFirst({ where: { AND: [{ id: String(ticketId ?? "") }, await ticketAccess(userId, "view")] }, select: { id: true, ticketSeq: true, title: true, status: true } });
}

export type TicketGuideView = {
  /** The ticket's guide as this person may see it: a draft only by its writer or an approver. */
  guide: (GuideNote & { savedAs: string | null }) | null;
  solved: boolean;
  mayWrite: boolean;
  maySave: boolean;
  offWhy: string | null;
};

export async function ticketGuide(ticketId: string): Promise<TicketGuideView | null> {
  const user = await requireUser();
  const ticket = await ticketFor(user.id, ticketId);
  if (!ticket) return null;
  const solved = ticket.status === "RESOLVED" || ticket.status === "CLOSED";
  const [note, maySave, off] = await Promise.all([guideOfTicket(ticket.id), can(user.id, "settings.manage"), solved ? aiUnavailable(user.id, "tickets.guide") : Promise.resolve(null)]);
  const visible = note && (note.state === "saved" || note.byId === user.id || maySave) ? note : null;
  const savedAs = visible?.fileId ? ((await knowledgeFile(visible.fileId))?.name ?? null) : null;
  return { guide: visible ? { ...visible, savedAs } : null, solved, mayWrite: solved && !off, maySave, offWhy: off };
}

export async function askKabirForGuide(ticketId: string): Promise<ActionResult<{ noteId: string }>> {
  const user = await requireUser();
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  const ticket = await ticketFor(user.id, ticketId);
  if (!ticket) return { ok: false, error: "That ticket isn't there any more." };
  const r = await writeGuide(ticket.id, user.id);
  revalidatePath(ticketPath(ticket.ticketSeq));
  revalidatePath("/settings/ai-knowledge");
  return r.ok ? { ok: true, data: { noteId: r.noteId } } : { ok: false, error: r.why };
}

/** The name and text a person gave a guide, checked as AI Knowledge's own editor checks them. */
function checked(input: { name: string; content: string }): { name: string; content: string } | string {
  let name = knowledgeName(String(input?.name ?? "").trim());
  if (!name) return `Give the guide a name, in under ${AI_KNOWLEDGE_LIMITS.nameChars} characters.`;
  if (!/\.(md|markdown|txt)$/i.test(name)) name = `${name}.md`;
  const content = normaliseText(String(input?.content ?? ""));
  if (!content.trim()) return "The guide is empty.";
  if (content.length > AI_KNOWLEDGE_LIMITS.fileChars) return "That's too long for one guide — split it.";
  return { name, content };
}

async function settled(ticketId: string) {
  const t = await db.ticket.findUnique({ where: { id: ticketId }, select: { ticketSeq: true } });
  if (t) revalidatePath(ticketPath(t.ticketSeq));
  revalidatePath("/settings/ai-knowledge");
}

/** A guide, checked and edited, saved to AI Knowledge as a team-only file — by whoever may manage AI Knowledge. */
export async function saveTicketGuide(input: { noteId: string; name: string; content: string }): Promise<ActionResult<{ name: string }>> {
  const user = await requireUser();
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  if (!(await can(user.id, "settings.manage"))) return { ok: false, error: "Only somebody who can manage AI Knowledge can save it there — send it to them for approval instead." };
  const note = await guideNote(String(input?.noteId ?? ""));
  if (!note || note.state === "saved") return { ok: false, error: "That guide isn't waiting any more." };
  const ok = checked(input);
  if (typeof ok === "string") return { ok: false, error: ok };
  const added = await addKnowledgeFile(user.id, ok.name, ok.content);
  if ("error" in added) return { ok: false, error: added.error };
  await db.ticketAiNote.update({ where: { id: note.id }, data: { text: ok.content.slice(0, AI_KNOWLEDGE_LIMITS.fileChars), basedOn: `file:${added.id}`, usedAt: new Date() } });
  const ticket = await db.ticket.findUnique({ where: { id: note.ticketId }, select: { ticketSeq: true } });
  await recordAudit({
    userId: user.id,
    action: "CREATE",
    entityType: "AiKnowledgeFile",
    entityId: added.id,
    entityLabel: `AI Knowledge: ${ok.name} added — Kabir's guide from ${ticket ? formatTicketId(ticket.ticketSeq) : "a ticket"}${note.byId !== user.id ? `, written for ${note.by}` : ""}`,
  });
  await settled(note.ticketId);
  return { ok: true, data: { name: ok.name } };
}

/** A draft guide, checked and edited by its writer, sent to whoever may manage AI Knowledge. */
export async function sendTicketGuideForApproval(input: { noteId: string; name: string; content: string }): Promise<ActionResult<null>> {
  const user = await requireUser();
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  const note = await guideNote(String(input?.noteId ?? ""));
  if (!note || note.byId !== user.id || note.state !== "draft") return { ok: false, error: "That guide isn't yours to send." };
  const ok = checked(input);
  if (typeof ok === "string") return { ok: false, error: ok };
  await db.ticketAiNote.update({ where: { id: note.id }, data: { text: ok.content.slice(0, AI_KNOWLEDGE_LIMITS.fileChars), basedOn: `waiting:${ok.name}` } });
  await settled(note.ticketId);
  return { ok: true, data: null };
}

/** A guide thrown away — by its writer, or whoever may manage AI Knowledge. A saved one stays: delete the file instead. */
export async function discardTicketGuide(noteId: string): Promise<ActionResult<null>> {
  const user = await requireUser();
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  try {
    const note = await guideNote(String(noteId ?? ""));
    if (!note || note.state === "saved" || (note.byId !== user.id && !(await can(user.id, "settings.manage")))) return { ok: false, error: "That guide isn't yours to discard." };
    await db.ticketAiNote.update({ where: { id: note.id }, data: { dismissedAt: new Date() } });
    await settled(note.ticketId);
    return { ok: true, data: null };
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: "This works once your workspace has the latest update." };
    throw err;
  }
}

/** The AI Knowledge passage that covers a ticket's problem, for "Solved before" — for whoever may open the ticket. */
export async function ticketGuideLike(ticketId: string): Promise<KnowledgeHit | null> {
  const user = await requireUser();
  const ticket = await ticketFor(user.id, ticketId);
  return ticket ? guideLike(ticket.title) : null;
}

export type GuidesFromTickets = {
  waiting: (GuideNote & { seq: number; title: string })[];
  /** Null when this person can't open tickets. */
  worth: WorthWriting[] | null;
  mayWrite: boolean;
};

/** AI Knowledge's "From tickets": guides sent for approval (and this person's own drafts), and problems solved often with no guide yet. */
export async function guidesFromTickets(): Promise<GuidesFromTickets | null> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return null;
  const [waiting, seesTickets, off] = await Promise.all([guidesWaiting(user.id), hasEffectivePermission(user.id, "tickets.view"), aiUnavailable(user.id, "tickets.guide")]);
  const tickets = await db.ticket.findMany({ where: { id: { in: waiting.map((w) => w.ticketId) } }, select: { id: true, ticketSeq: true, title: true } });
  return {
    waiting: waiting.map((w) => {
      const t = tickets.find((x) => x.id === w.ticketId);
      return { ...w, seq: t?.ticketSeq ?? 0, title: t?.title ?? "A deleted ticket" };
    }),
    worth: seesTickets ? await worthWriting(await ticketAccess(user.id, "view")) : null,
    mayWrite: seesTickets && !off,
  };
}
