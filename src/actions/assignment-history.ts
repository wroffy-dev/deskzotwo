"use server";

import { requireUser } from "@/lib/session";
import { mayAccess } from "@/lib/authz/access";
import { assignmentHistory, type AssignmentEntry } from "@/lib/assignments/history";

type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Who looked after a company, customer or lead, and when that changed (owner, 6 Dec 2026 — src/lib/assignments/history.ts).
 * Anyone who may open the record may read it: it names the same people the record already shows.
 */
export async function loadAssignmentHistory(kind: "company" | "lead", id: string): Promise<ActionResult<AssignmentEntry[]>> {
  const user = await requireUser();
  if ((kind !== "company" && kind !== "lead") || typeof id !== "string" || !id) return { ok: false, error: "Nothing to show." };
  const allowed = kind === "company" ? (await mayAccess(user.id, "companies", "view", id)) || (await mayAccess(user.id, "vendors", "view", id)) : await mayAccess(user.id, "leads", "view", id);
  if (!allowed) return { ok: false, error: "You can't see this record." };
  try {
    return { ok: true, data: await assignmentHistory({ kind, id }) };
  } catch (err) {
    console.error("[deskzo] assignment history", kind, id, err);
    return { ok: false, error: "The history couldn't be read just now." };
  }
}
