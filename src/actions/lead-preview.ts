"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireModuleUser } from "@/lib/modules-access";
import { mayAccess, timelineAccess } from "@/lib/authz/access";
import { logActivity } from "@/actions/lead";
import { notifyUser } from "@/lib/notify";
import { leadPath } from "@/lib/record-links";
import { mentionsIn } from "@/lib/chat/rules";
import type { ActionResult } from "@/actions/company";

/**
 * The Leads list's side preview (owner, 29 Nov 2026): a note written there, with @mentions, and a reaction on a note.
 * A note is `logActivity`'s, with all its rules (the lead within reach, its owner told); the people it @mentions are
 * told too, each only where they may open the lead themselves.
 */

const noteSchema = z.object({ leadId: z.string().min(1).max(100), notes: z.string().trim().min(1, "Write a note first.").max(5000) });

export async function addLeadNote(input: unknown): Promise<ActionResult<{ id: string; mentioned: number }>> {
  const user = await requireModuleUser("leads");
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the note." };
  const { leadId, notes } = parsed.data;
  const logged = await logActivity({ leadId, type: "NOTE", notes });
  if (!logged.ok) return logged;

  // "@Priya Sharma" for a colleague named Priya Sharma — told, where the lead is theirs to open.
  const people = await db.user.findMany({ where: { active: true, id: { not: user.id } }, select: { id: true, name: true } });
  const named = mentionsIn(notes, people);
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { title: true, leadSeq: true, ownerUserId: true } });
  let mentioned = 0;
  for (const id of named) {
    if (!lead || id === lead.ownerUserId) continue; // The owner hears of every note already.
    if (!(await mayAccess(id, "leads", "view", leadId))) continue;
    await notifyUser({ userId: id, type: "LEAD_ACTIVITY", title: `${user.name} mentioned you`, message: `${lead.title} — ${notes}`, link: leadPath(lead.leadSeq) });
    mentioned++;
  }
  revalidatePath("/leads");
  return { ok: true, data: { id: logged.data.id, mentioned } };
}

const reactionSchema = z.object({ activityId: z.string().min(1).max(100), emoji: z.enum(["👍", "🎉", "👀"]) });

/** A reaction on a note this person can see on the lead's timeline: on, or off again. */
export async function toggleNoteReaction(input: unknown): Promise<ActionResult<{ on: boolean }>> {
  const user = await requireModuleUser("leads");
  const parsed = reactionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the reaction." };
  const { activityId, emoji } = parsed.data;
  // The note as the timeline shows it to them — on a lead they may open, among the activity they may see.
  const note = await db.activity.findFirst({ where: { AND: [{ id: activityId, type: "NOTE" }, await timelineAccess(user.id, "view")] }, select: { leadId: true } });
  if (!note || !(await mayAccess(user.id, "leads", "view", note.leadId))) return { ok: false, error: "That note isn't there any more." };
  const key = { activityId_userId_emoji: { activityId, userId: user.id, emoji } };
  const had = await db.activityReaction.findUnique({ where: key, select: { id: true } });
  if (had) await db.activityReaction.delete({ where: key });
  else await db.activityReaction.create({ data: { activityId, userId: user.id, emoji } });
  revalidatePath("/leads");
  return { ok: true, data: { on: !had } };
}
