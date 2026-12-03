import { can } from "@/lib/authz/resolve";
import { openLinkFor, payLinkFor, type PayLinkResult } from "@/lib/collect/links";

/**
 * Who may make a pay-now link, and who may only see one (owner, 2 Dec 2026: "payment link only by accounts and the
 * link shown to sales — permission based"):
 *
 *   · payments.makeLink — make one (accounts, by default), and so put a fresh one in a WhatsApp or a chase email.
 *   · payments.seeLink  — see and copy the one already made, and put that one in what they send (sales, by default).
 *
 * Neither: no link at all. The automatic routes — reminders, the customer's own Pay in the portal — make theirs as
 * before; this is for what a person does.
 */
export type LinkRights = { make: boolean; see: boolean };

export async function linkRightsOf(userId: string): Promise<LinkRights> {
  const [make, see] = await Promise.all([can(userId, "payments.makeLink"), can(userId, "payments.seeLink")]);
  // Making one is seeing it.
  return { make, see: see || make };
}

/**
 * The link a person puts in what they send: a fresh or refreshed one if they may make links, else the open one
 * somebody made, else none — with why, for a send that needs one.
 */
export async function payLinkAsPerson(documentId: string, userId: string): Promise<PayLinkResult> {
  const rights = await linkRightsOf(userId);
  if (rights.make) return payLinkFor(documentId, userId);
  if (!rights.see) return { ok: false, error: "You can't share pay-now links. Ask accounts to send it." };
  const open = await openLinkFor(documentId);
  return open ? { ok: true, link: open } : { ok: false, error: "No pay-now link has been made for this yet. Ask accounts to make one." };
}
