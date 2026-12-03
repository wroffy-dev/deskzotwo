import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { contactAccess, leadAccess } from "@/lib/authz/access";
import { STILL_THERE } from "@/lib/contacts/left";
import { contactMasker } from "@/lib/contacts/masking";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { notMigratedYet } from "@/lib/not-migrated";
import { normalisePhone } from "@/lib/phone";
import { currentTenant } from "@/lib/tenancy/resolve";
import { addMessage, announce, refusedWords, type InboxViewer } from "@/lib/inbox/server";
import { conversationRef, whatsappWindowOpen } from "@/lib/inbox/settings";
import { sendWhatsApp } from "@/lib/inbox/whatsapp";
import { blanksIn, checkStart, fillTemplate, readStart, START_OFF, type StartSettings, type StartTemplate } from "@/lib/inbox/start-shared";

/**
 * Starting a WhatsApp chat from a lead or contact (owner, 27 Nov 2026: "Add a way to start a WhatsApp chat from a lead or
 * contact", then "give admin a option to on off this functionality").
 *
 * WhatsApp lets a business open a chat only with a template Meta approved; after the customer replies, the team may write
 * freely for 24 hours. So: the person on a lead or contact, a number the workspace allows (the team's, or the rep's own),
 * one of the templates an admin listed with its blanks filled — sent, and the conversation in the Inbox, linked to them.
 * With a chat already open within the 24 hours, that one is opened instead and nothing is sent.
 *
 * Off until an admin switches it on (Settings › Customer inbox), from the numbers they allow, with the templates they list,
 * and at most so many a person in 24 hours, since Meta charges for chats a business starts. Asked again on the server for
 * every send: the button not being there is not the gate. Who may: Customer inbox in the plan, View customer
 * conversations, and the person on the lead or contact within their reach; a masked number is never shown, only used.
 *
 * Plain, not "use server": the actions wrap it, and check scripts call it.
 */

const DAY = 86_400_000;

export async function readStartSettings(): Promise<StartSettings> {
  try {
    const row = await db.inboxWhatsappStart.findUnique({ where: { id: "global" } });
    return row ? readStart({ ...row, templates: row.templates as unknown }) : START_OFF;
  } catch (err) {
    if (notMigratedYet(err)) return START_OFF;
    throw err;
  }
}

export async function saveStartSettings(userId: string, input: unknown): Promise<{ ok: true; settings: StartSettings } | { ok: false; error: string }> {
  const checked = checkStart(input);
  if (!checked.ok) return checked;
  const s = checked.settings;
  const data = { enabled: s.enabled, fromTeam: s.fromTeam, fromOwn: s.fromOwn, dailyCap: s.dailyCap, templates: s.templates, updatedById: userId };
  await db.inboxWhatsappStart.upsert({ where: { id: "global" }, create: { id: "global", ...data }, update: data });
  return { ok: true, settings: s };
}

type Channel = { id: string; name: string; displayPhone: string | null; phoneNumberId: string; ownerUserId: string | null };

/** The WhatsApp numbers this person may start a chat from, under these settings. */
export async function startChannels(userId: string, s: StartSettings): Promise<Channel[]> {
  const rows = await db.inboxChannel.findMany({
    where: { kind: "WHATSAPP", active: true, phoneNumberId: { not: null } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, displayPhone: true, phoneNumberId: true, ownerUserId: true },
  });
  return rows.filter((c): c is Channel => !!c.phoneNumberId && ((s.fromTeam && c.ownerUserId === null) || (s.fromOwn && c.ownerUserId === userId)));
}

/** Whether to offer the button at all: switched on, theirs to use, and something to send it from and with. */
export async function mayOfferStart(userId: string): Promise<boolean> {
  const s = await readStartSettings();
  if (!s.enabled || s.templates.length === 0) return false;
  if (!(await moduleAvailableForTenant("inbox")) || !(await can(userId, "inbox.view"))) return false;
  return (await startChannels(userId, s)).length > 0;
}

export type StartFor = { contactId?: string | null; leadId?: string | null };
type Target = { contact: { id: string; name: string; phone: string; companyId: string }; leadId: string | null; shown: string };

/** The person a chat would be with — on the lead, or the contact — when this person reaches them and they have a number. */
async function targetOf(userId: string, ref: StartFor): Promise<Target | { error: string }> {
  let contactId = typeof ref.contactId === "string" && ref.contactId ? ref.contactId : null;
  let leadId: string | null = null;
  if (!contactId && typeof ref.leadId === "string" && ref.leadId) {
    const lead = await db.lead.findFirst({ where: { AND: [{ id: ref.leadId }, await leadAccess(userId, "view")] }, select: { id: true, contactId: true } });
    if (!lead) return { error: "Lead not found." };
    if (!lead.contactId) return { error: "This lead has no contact person yet — add one with their mobile number first." };
    leadId = lead.id;
    contactId = lead.contactId;
  }
  if (!contactId) return { error: "Choose who to write to." };
  const contact = await db.contact.findFirst({
    where: { AND: [{ id: contactId, ...STILL_THERE }, await contactAccess(userId, "view")] },
    select: { id: true, name: true, phone: true, companyId: true, company: { select: { managedByResellerId: true } } },
  });
  if (!contact) return { error: "Contact not found." };
  // A reseller's end customer is the reseller's to talk to (src/lib/companies/end-customers).
  if (contact.company.managedByResellerId) return { error: "This is a reseller's customer — we don't contact them directly." };
  if (!contact.phone?.trim()) return { error: `${contact.name} has no phone number on file.` };
  const masker = await contactMasker(userId, "detail", [contact.id]);
  const shown = masker.active ? (masker.present(contact.id, "phone", contact.phone) ?? "") : contact.phone;
  return { contact: { id: contact.id, name: contact.name, phone: contact.phone, companyId: contact.companyId }, leadId, shown };
}

/** WhatsApp's number for a phone: the digits with the country's code, from the workspace's country when it has none. */
async function waIdOf(phone: string): Promise<string | null> {
  const e164 = normalisePhone(phone, (await currentTenant()).country);
  const digits = e164.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

async function sentToday(userId: string, now: Date): Promise<number> {
  return db.conversationMessage.count({ where: { userId, author: "AGENT", templateName: { not: null }, createdAt: { gte: new Date(now.getTime() - DAY) } } });
}

export type StartOptions = {
  to: { name: string; phone: string };
  channels: { id: string; label: string }[];
  templates: StartTemplate[];
  /** A chat with them still within the 24 hours: opened instead, nothing sent. */
  open: { ref: string } | null;
  /** Templates they may still send in these 24 hours; null, no cap. */
  left: number | null;
};

/** What the dialog offers, or why there's nothing to offer. */
export async function startOptions(userId: string, ref: StartFor, now: Date = new Date()): Promise<{ ok: true; data: StartOptions } | { ok: false; error: string }> {
  const s = await readStartSettings();
  if (!s.enabled || !(await moduleAvailableForTenant("inbox")) || !(await can(userId, "inbox.view"))) return { ok: false, error: "Starting WhatsApp chats isn't switched on here." };
  const channels = await startChannels(userId, s);
  if (!channels.length || !s.templates.length) return { ok: false, error: "There's no WhatsApp number or template to start a chat with yet." };
  const target = await targetOf(userId, ref);
  if ("error" in target) return { ok: false, error: target.error };
  const waId = await waIdOf(target.contact.phone);
  if (!waId) return { ok: false, error: `${target.contact.name}'s number isn't one WhatsApp can use.` };
  const open = await openChat(channels, waId, now);
  return {
    ok: true,
    data: {
      to: { name: target.contact.name, phone: target.shown },
      channels: channels.map((c) => ({ id: c.id, label: `${c.name}${c.displayPhone ? ` · ${c.displayPhone}` : ""}${c.ownerUserId ? " (your own)" : " (team)"}` })),
      templates: s.templates,
      open: open ? { ref: conversationRef(open.seq) } : null,
      left: s.dailyCap === null ? null : Math.max(0, s.dailyCap - (await sentToday(userId, now))),
    },
  };
}

/** An open chat with this number on one of these channels, the customer having written in the last 24 hours. */
async function openChat(channels: { id: string }[], waId: string, now: Date) {
  const c = await db.conversation.findFirst({
    where: { channelId: { in: channels.map((x) => x.id) }, waId, status: "OPEN" },
    orderBy: { lastMessageAt: "desc" },
    select: { id: true, seq: true, lastCustomerAt: true },
  });
  return c && whatsappWindowOpen(c.lastCustomerAt, now) ? c : null;
}

export type StartInput = StartFor & { channelId: string; template: string; values: string[] };

/** Sends the template and opens the conversation — or, with one open within the 24 hours, opens that and sends nothing. */
export async function startChat(viewer: InboxViewer, input: StartInput, now: Date = new Date()): Promise<{ ok: true; ref: string; existing: boolean } | { ok: false; error: string }> {
  const s = await readStartSettings();
  if (!s.enabled || !(await moduleAvailableForTenant("inbox")) || !(await can(viewer.id, "inbox.view"))) return { ok: false, error: "Starting WhatsApp chats isn't switched on here." };
  const channel = (await startChannels(viewer.id, s)).find((c) => c.id === input.channelId);
  if (!channel) return { ok: false, error: "You can't start a chat from that number." };
  const template = s.templates.find((t) => t.name === input.template);
  if (!template) return { ok: false, error: "That template isn't one your admin listed." };
  const values = (Array.isArray(input.values) ? input.values : []).map((v) => String(v ?? "").trim());
  const blanks = blanksIn(template.body);
  if (values.length !== blanks || values.some((v) => !v || v.length > 500)) return { ok: false, error: "Fill in every blank — WhatsApp drops empty ones and shifts the rest." };
  const target = await targetOf(viewer.id, input);
  if ("error" in target) return { ok: false, error: target.error };
  const waId = await waIdOf(target.contact.phone);
  if (!waId) return { ok: false, error: `${target.contact.name}'s number isn't one WhatsApp can use.` };

  const open = await openChat([channel], waId, now);
  if (open) return { ok: true, ref: conversationRef(open.seq), existing: true };
  if (s.dailyCap !== null && (await sentToday(viewer.id, now)) >= s.dailyCap) return { ok: false, error: `You've started ${s.dailyCap} chats in the last 24 hours — the most your company allows. Try again later.` };
  const words = await refusedWords(values.join("\n"));
  if (words) return { ok: false, error: words };

  // The open conversation with them on this number, else a new one — made only once the template has gone.
  const existing = await db.conversation.findFirst({ where: { channelId: channel.id, waId, status: "OPEN" }, orderBy: { lastMessageAt: "desc" }, select: { id: true, seq: true } });
  const sent = await sendWhatsApp({ phoneNumberId: channel.phoneNumberId, to: waId, template: { name: template.name, variables: values } });
  if (!sent.ok) return { ok: false, error: sent.error };
  const conversation =
    existing ??
    (await db.conversation.create({
      data: {
        channelId: channel.id,
        kind: "WHATSAPP",
        waId,
        customerPhone: `+${waId}`,
        customerName: target.contact.name,
        contactId: target.contact.id,
        companyId: target.contact.companyId,
        leadId: target.leadId,
        botActive: false,
        assignedToUserId: viewer.id,
        lastMessageAt: now,
        firstResponseAt: now,
      },
      select: { id: true, seq: true },
    }));
  if (existing) await db.conversation.update({ where: { id: existing.id }, data: { contactId: target.contact.id, companyId: target.contact.companyId, ...(target.leadId ? { leadId: target.leadId } : {}), lastMessageAt: now } });
  const me = await db.user.findUnique({ where: { id: viewer.id }, select: { name: true } });
  await addMessage(conversation.id, "SYSTEM", `${me?.name ?? "Somebody"} started this chat with ${target.contact.name}${target.leadId ? " from their lead" : ""}`, { userId: viewer.id, at: now });
  await addMessage(conversation.id, "AGENT", fillTemplate(template.body, values), { userId: viewer.id, templateName: template.name, externalId: sent.id, delivery: "SENT", at: now });
  await announce(conversation.id, { started: !existing });
  return { ok: true, ref: conversationRef(conversation.seq), existing: false };
}
