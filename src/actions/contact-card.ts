"use server";

import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { isModuleEnabled } from "@/actions/module";
import {
  CardRefusal,
  addContactNote,
  contactCard,
  contactCardActivity,
  contactCardDeals,
  contactCardDocs,
  contactCardNotes,
  type CardDeal,
  type CardDoc,
  type CardNote,
  type ContactCard,
} from "@/lib/contacts/card";
import type { ActivityItem } from "@/lib/activity/types";
import type { ActionResult } from "@/actions/company";

/**
 * The contact card (owner, 29 Nov 2026 — src/lib/contacts/card.ts): opened from a contact's name on a lead, a company or
 * the Contacts list. Reading it takes only what Contacts reaches; a note can't be written while viewing as somebody.
 */

function refused<T>(err: unknown): ActionResult<T> {
  if (err instanceof CardRefusal) return { ok: false, error: err.message };
  throw err;
}

export type ContactCardView = ContactCard & { mayMeet: boolean };

export async function getContactCard(id: string): Promise<ActionResult<ContactCardView>> {
  const user = await requireUser();
  try {
    const [card, calendar, meets] = await Promise.all([contactCard(user.id, String(id ?? "")), isModuleEnabled("calendar"), can(user.id, "meetings.schedule")]);
    return { ok: true, data: { ...card, mayMeet: calendar && meets && !!card.email } };
  } catch (err) {
    return refused(err);
  }
}

export type ContactCardTab =
  | { tab: "activity"; items: ActivityItem[] }
  | { tab: "notes"; items: CardNote[] }
  | { tab: "deals"; items: CardDeal[] }
  | { tab: "docs"; items: CardDoc[] };

export async function getContactCardTab(id: string, tab: string): Promise<ActionResult<ContactCardTab>> {
  const user = await requireUser();
  const contactId = String(id ?? "");
  try {
    if (tab === "notes") return { ok: true, data: { tab, items: await contactCardNotes(user.id, contactId) } };
    if (tab === "deals") return { ok: true, data: { tab, items: await contactCardDeals(user.id, contactId) } };
    if (tab === "docs") return { ok: true, data: { tab, items: await contactCardDocs(user.id, contactId) } };
    return { ok: true, data: { tab: "activity", items: await contactCardActivity(user.id, contactId) } };
  } catch (err) {
    return refused(err);
  }
}

export async function addContactCardNote(input: { id: string; body: string }): Promise<ActionResult<CardNote[]>> {
  const user = await requireUser();
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  try {
    await addContactNote(user.id, String(input?.id ?? ""), String(input?.body ?? ""));
    return { ok: true, data: await contactCardNotes(user.id, String(input?.id ?? "")) };
  } catch (err) {
    return refused(err);
  }
}
