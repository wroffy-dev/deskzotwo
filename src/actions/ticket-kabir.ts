"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { hasEffectivePermission } from "@/actions/permission";
import { ticketAccess } from "@/lib/authz/access";
import { ticketPath } from "@/lib/record-links";
import { aiUnavailable } from "@/lib/ai/gateway";
import { notMigratedYet } from "@/lib/not-migrated";
import { draftAnswer, kabirNotes, summarise, type KabirNotes } from "@/lib/tickets/kabir";
import type { ActionResult } from "@/actions/company";
import type { TicketPriority, TicketType } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { formatTicketId } from "@/lib/tickets";
import { assignTicket } from "@/actions/ticket";
import { triageFor, type Triage } from "@/lib/tickets/triage";
import { solvedBefore, type SolvedBefore } from "@/lib/tickets/similar";
import { ticketUpdateRefusal } from "@/lib/tickets/who-updates";

const PRIORITIES: TicketPriority[] = ["LOW", "MEDIUM", "HIGH", "URGENT"];
const TYPES: TicketType[] = ["PRODUCT_SUPPORT", "DEMO", "INSTALLATION", "TRAINING", "OTHER"];

/**
 * Kabir on a ticket's page (owner, 29 Nov 2026 — src/lib/tickets/kabir.ts): his draft beside the reply box and his summary
 * of the thread — for whoever may see the ticket; asking him to write one, for whoever may change it (as replying does).
 * What a person asks for is charged to them.
 */

async function ticketFor(userId: string, ticketId: string, action: "view" | "edit") {
  if (!(await hasEffectivePermission(userId, "tickets.view"))) return null;
  return db.ticket.findFirst({ where: { AND: [{ id: String(ticketId ?? "") }, await ticketAccess(userId, action)] }, select: { id: true, ticketSeq: true } });
}

export type KabirView = KabirNotes & { mayAsk: boolean; offWhy: string | null };

export async function kabirForTicket(ticketId: string): Promise<KabirView | null> {
  const user = await requireUser();
  const ticket = await ticketFor(user.id, ticketId, "view");
  if (!ticket) return null;
  const [notes, editable, off] = await Promise.all([kabirNotes(ticket.id), ticketFor(user.id, ticket.id, "edit"), aiUnavailable(user.id, "tickets.draft")]);
  return { ...notes, mayAsk: !!editable && !off, offWhy: off };
}

export async function askKabirToDraft(ticketId: string): Promise<ActionResult<{ text: string }>> {
  const user = await requireUser();
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  const ticket = await ticketFor(user.id, ticketId, "edit");
  if (!ticket) return { ok: false, error: "That ticket isn't yours to answer." };
  const r = await draftAnswer(ticket.id, user.id);
  revalidatePath(ticketPath(ticket.ticketSeq));
  return r.ok ? { ok: true, data: { text: r.text } } : { ok: false, error: r.why };
}

export async function askKabirToSummarise(ticketId: string): Promise<ActionResult<{ text: string }>> {
  const user = await requireUser();
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  const ticket = await ticketFor(user.id, ticketId, "view");
  if (!ticket) return { ok: false, error: "That ticket isn't there any more." };
  const r = await summarise(ticket.id, user.id);
  revalidatePath(ticketPath(ticket.ticketSeq));
  return r.ok ? { ok: true, data: { text: r.text } } : { ok: false, error: r.why };
}

/** A draft put into the reply box (used), or waved away (dismissed) — either way, not offered again. */
export async function settleKabirNote(noteId: string, how: "used" | "dismissed"): Promise<ActionResult<null>> {
  const user = await requireUser();
  try {
    const note = await db.ticketAiNote.findUnique({ where: { id: String(noteId ?? "") }, select: { id: true, ticketId: true } });
    if (!note || !(await ticketFor(user.id, note.ticketId, "view"))) return { ok: false, error: "That isn't there any more." };
    await db.ticketAiNote.update({ where: { id: note.id }, data: how === "used" ? { usedAt: new Date() } : { dismissedAt: new Date() } });
    return { ok: true, data: null };
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: "This works once your workspace has the latest update." };
    throw err;
  }
}

// ─── Triage and "Solved before" (owner, 29 Nov 2026 — phases 3 and 4; rules and history, no AI) ─────────────────────

export type TriageView = Triage & { mayChange: boolean; mayAssign: boolean };

/** Kabir's triage suggestion for a ticket, and what this person may accept of it — null when there's nothing to suggest. */
export async function kabirTriage(ticketId: string): Promise<TriageView | null> {
  const user = await requireUser();
  const ticket = await ticketFor(user.id, ticketId, "view");
  if (!ticket) return null;
  const triage = await triageFor(ticket.id, await ticketAccess(user.id, "view"));
  if (!triage) return null;
  const [edit, assign] = await Promise.all([ticketFor(user.id, ticket.id, "edit"), db.ticket.findFirst({ where: { AND: [{ id: ticket.id }, await ticketAccess(user.id, "assign")] }, select: { id: true } })]);
  return { ...triage, mayChange: !!edit, mayAssign: !!assign };
}

/** Accepting Kabir's triage, all of it or a part: the priority and type as the ticket's editor, the agent as assigning does. */
export async function acceptKabirTriage(input: { ticketId: string; priority?: TicketPriority; type?: TicketType; agentId?: string }): Promise<ActionResult<{ done: string[] }>> {
  const user = await requireUser();
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  const done: string[] = [];
  if (input.priority || input.type) {
    const ticket = await ticketFor(user.id, input.ticketId, "edit");
    if (!ticket) return { ok: false, error: "That ticket isn't yours to change." };
    // Its agent's, or the super admin's, to change (owner, 30 Nov 2026 — src/lib/tickets/who-updates.ts).
    const notYours = await ticketUpdateRefusal(user.id, await db.ticket.findUniqueOrThrow({ where: { id: ticket.id }, select: { assignedToUserId: true } }));
    if (notYours) return { ok: false, error: notYours };
    const priority = input.priority && PRIORITIES.includes(input.priority) ? input.priority : undefined;
    const ticketType = input.type && TYPES.includes(input.type) ? input.type : undefined;
    const before = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id }, select: { priority: true, ticketType: true, title: true } });
    await db.ticket.update({ where: { id: ticket.id }, data: { ...(priority ? { priority } : {}), ...(ticketType ? { ticketType } : {}) } });
    if (priority) done.push(`priority ${priority.toLowerCase()}`);
    if (ticketType) done.push(`type ${ticketType.replaceAll("_", " ").toLowerCase()}`);
    await recordAudit({
      userId: user.id,
      action: "UPDATE",
      entityType: "Ticket",
      entityId: ticket.id,
      entityLabel: `${formatTicketId(ticket.ticketSeq)} — ${before.title}: Kabir's suggestion accepted (${[priority ? `priority ${before.priority} → ${priority}` : null, ticketType ? `type ${before.ticketType} → ${ticketType}` : null].filter(Boolean).join(", ")})`,
    });
  }
  if (input.agentId) {
    // As assigning does — its rule, the support team only, and the person told (src/actions/ticket.ts).
    const r = await assignTicket({ ticketId: input.ticketId, userId: input.agentId });
    if (!r.ok) return { ok: false, error: done.length ? `${done.join(" and ")} set; ${r.error}` : r.error };
    done.push("assigned");
  }
  const seq = await db.ticket.findUnique({ where: { id: input.ticketId }, select: { ticketSeq: true } });
  if (seq) revalidatePath(ticketPath(seq.ticketSeq));
  return { ok: true, data: { done } };
}

/** Kabir's triage waved away for this ticket — not suggested again on it. */
export async function dismissKabirTriage(ticketId: string): Promise<ActionResult<null>> {
  const user = await requireUser();
  const ticket = await ticketFor(user.id, ticketId, "edit");
  if (!ticket) return { ok: false, error: "That ticket isn't yours to change." };
  try {
    await db.ticketAiNote.create({ data: { ticketId: ticket.id, kind: "TRIAGE", text: "", basedOn: "dismissed", chargedToId: user.id, dismissedAt: new Date() } });
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: "This works once your workspace has the latest update." };
    throw err;
  }
  revalidatePath(ticketPath(ticket.ticketSeq));
  return { ok: true, data: null };
}

/** The closed tickets most like this one that this person may open, and how each was answered. */
export async function ticketSolvedBefore(ticketId: string): Promise<SolvedBefore[]> {
  const user = await requireUser();
  const ticket = await ticketFor(user.id, ticketId, "view");
  if (!ticket) return [];
  return solvedBefore(ticket.id, await ticketAccess(user.id, "view"));
}
