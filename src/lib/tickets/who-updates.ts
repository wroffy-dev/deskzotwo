import { actingAsSuperAdmin } from "@/lib/authz/super-admin";

/**
 * Who may change a ticket's status, priority and type (owner, 30 Nov 2026: "ticket can be updated by anyone today — it
 * should be updated by the agent assigned on it only or super admin… like status etc"): the agent it is assigned to, or
 * the workspace's super admin acting as themselves. An unassigned ticket is assigned first — by whoever may assign —
 * and then its agent works it.
 *
 * On top of the ticket's own reach (src/lib/authz/access.ts `ticketAccess`), never instead of it. Asked by every action
 * that changes those (src/actions/ticket.ts, src/actions/ticket-kabir.ts) — the public API and the bulk bar go through
 * them — and by the ticket page, which shows the controls only to those who may. Commenting and assigning keep their own
 * rules. What Deskzo does by itself — a customer's reply reopening a ticket, a workflow, an import — is not a person
 * updating it, and is not asked.
 */

export const NOT_THE_AGENT = "Only the agent this ticket is assigned to, or the super admin, can change it.";
export const NOT_ASSIGNED_YET = "Assign this ticket first — then its agent, or the super admin, can change it.";

export async function mayUpdateTicket(userId: string, ticket: { assignedToUserId: string | null }): Promise<boolean> {
  if (ticket.assignedToUserId && ticket.assignedToUserId === userId) return true;
  return actingAsSuperAdmin(userId);
}

/** Why not, in words — or null when they may. */
export async function ticketUpdateRefusal(userId: string, ticket: { assignedToUserId: string | null }): Promise<string | null> {
  if (await mayUpdateTicket(userId, ticket)) return null;
  return ticket.assignedToUserId ? NOT_THE_AGENT : NOT_ASSIGNED_YET;
}
