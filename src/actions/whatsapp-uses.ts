"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { requireModuleUser } from "@/lib/modules-access";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { contactScope } from "@/lib/authz/contact-access";
import { contactMasker } from "@/lib/contacts/masking";
import { STILL_THERE } from "@/lib/contacts/left";
import { formatMoney } from "@/lib/currency";
import { formatCalendarDay } from "@/lib/time/zone";
import { tradeDocumentLabels } from "@/lib/trade-documents";
import { findTradeDocumentFor } from "@/lib/documents/load";
import { unsendable } from "@/lib/documents/send-email";
import { attachmentName } from "@/lib/documents/email-template";
import { mintRenderGrant } from "@/lib/documents/render-grant";
import { RENDER_PARAM } from "@/lib/documents/render-token";
import { PDF_MAX_BYTES, PdfError, renderPdf } from "@/lib/documents/pdf";
import { renderTarget } from "@/lib/tenancy/render-target";
import { payLinkAsPerson } from "@/lib/collect/link-rights";
import { mayLogFollowUps } from "@/lib/collections/load";
import { factsOf } from "@/lib/collections/chase-server";
import { chaseDues } from "@/lib/collections/chase";
import { approvedTemplates } from "@/lib/inbox/templates";
import { whatsappReady } from "@/lib/inbox/whatsapp";
import { whatsappNumber } from "@/lib/marketing/providers/whatsapp";
import { APPOINTMENT_HOURS, firstName, inSentence, isUseKey, templateProblem, isUseShown, whatsappUseDefinition, type UseKey } from "@/lib/whatsapp-uses/catalogue";
import { inboxNumberFor, installedUseModules, readyUse, saveUseSetting, sendUse, whatsappUseSettings, type UseSetting } from "@/lib/whatsapp-uses/server";
import type { ActionResult } from "@/actions/company";

/**
 * WhatsApp beyond the inbox (owner, 28 Nov 2026 — src/lib/whatsapp-uses): the switches, for somebody who may change the
 * workspace's settings; a document or its pay-now link sent from its page, by somebody who may email documents; and
 * Arjun's chaser, by somebody who follows up payments. Never while viewing as somebody.
 */

export type WhatsAppUsesView = {
  /** The uses this workspace has: a customer message only where its module is installed. */
  uses: UseSetting[];
  templates: { name: string; headerFormat: string | null; blanks: number; body: string }[];
  /** A number in the Customer inbox — needed for documents. */
  inboxNumber: boolean;
  /** Any way to send WhatsApp at all. */
  ready: boolean;
};

export async function getWhatsAppUses(): Promise<WhatsAppUsesView | null> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return null;
  const all = await whatsappUseSettings();
  if (!all) return null;
  const installed = await installedUseModules();
  const uses = all.filter((u) => isUseShown(whatsappUseDefinition(u.key), installed));
  const [templates, number, ready] = await Promise.all([approvedTemplates(), inboxNumberFor(null), whatsappReady()]);
  return { uses, templates: templates.map((t) => ({ name: t.name, headerFormat: t.headerFormat, blanks: t.blanks, body: t.body })), inboxNumber: !!number, ready };
}

export async function saveWhatsAppUse(input: { key: string; enabled: boolean; templateName: string | null; hours?: number[] }): Promise<ActionResult<WhatsAppUsesView>> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return { ok: false, error: "Only somebody who can change the workspace's settings can change this." };
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  if (!isUseKey(input?.key)) return { ok: false, error: "That isn't something WhatsApp is used for here." };
  const use = whatsappUseDefinition(input.key);
  // A customer message of a module that isn't installed here isn't offered, so it isn't switched on either.
  if (!isUseShown(use, await installedUseModules())) return { ok: false, error: "That isn't something WhatsApp is used for here." };
  const enabled = input.enabled === true;
  const templateName = String(input.templateName ?? "").trim() || null;
  if (enabled) {
    if (!templateName) return { ok: false, error: `Choose the approved template ${inSentence(use)} go as before switching it on.` };
    const template = (await approvedTemplates()).find((t) => t.name === templateName) ?? null;
    const problem = templateProblem(use, template);
    if (problem) return { ok: false, error: problem };
  }
  const hours = input.key === "remind.appointment" ? [...new Set((input.hours ?? []).filter((h) => (APPOINTMENT_HOURS as readonly number[]).includes(h)))] : undefined;
  if (input.key === "remind.appointment" && enabled && !hours?.length) return { ok: false, error: "Tick at least one time before the meeting." };
  await saveUseSetting(user.id, input.key, { enabled, templateName, options: hours ? { hours } : {} });
  await recordAudit({
    userId: user.id,
    action: "UPDATE",
    entityType: "WhatsAppUse",
    entityId: input.key,
    entityLabel: `WhatsApp for ${inSentence(use)} ${enabled ? `switched on, as "${templateName}"` : "switched off"}`,
  });
  revalidatePath("/settings/whatsapp-messages");
  const view = await getWhatsAppUses();
  return view ? { ok: true, data: view } : { ok: false, error: "Saved, but the settings couldn't be read back." };
}

// ─── To whom, on a page ──────────────────────────────────────────────────────────────────────────────────────────

export type WhatsAppPerson = { id: string; name: string; phoneEnds: string; primary: boolean };

/** The customer's contacts with a number WhatsApp can use, as this person may see them — the number's last digits only. */
async function peopleWithPhones(userId: string, companyId: string): Promise<WhatsAppPerson[]> {
  const contacts = await db.contact.findMany({
    where: { AND: [{ companyId, phone: { not: null }, ...STILL_THERE }, await contactScope(userId)] },
    orderBy: [{ receivesDocuments: "desc" }, { isPrimary: "desc" }, { name: "asc" }],
    select: { id: true, name: true, phone: true, isPrimary: true },
    take: 50,
  });
  const usable = contacts.filter((c) => !!whatsappNumber(c.phone ?? ""));
  const m = await contactMasker(userId, "list", usable.map((c) => c.id));
  return usable.map((c) => ({ id: c.id, name: (m.active ? m.present(c.id, "name", c.name) : c.name) || "A contact", phoneEnds: whatsappNumber(c.phone!)!.slice(-4), primary: c.isPrimary }));
}

// ─── A document ──────────────────────────────────────────────────────────────────────────────────────────────────

const DOC_USE: Partial<Record<string, UseKey>> = { PROPOSAL: "doc.quote", PROFORMA: "doc.proforma", INVOICE: "doc.invoice" };

export type DocumentWhatsApp = {
  /** Sending the document itself: on, or why not. */
  document: { on: true } | { on: false; why: string } | null;
  /** The pay-now link on its own — an invoice, where it's switched on. */
  payLink: boolean;
  people: WhatsAppPerson[];
};

async function documentSender(id: string): Promise<{ user: { id: string }; doc: NonNullable<Awaited<ReturnType<typeof findTradeDocumentFor>>> } | { error: string }> {
  const user = await requireModuleUser(["sales_documents"]);
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { error: viewingAs };
  if (!(await can(user.id, "documents.send"))) return { error: "Sending documents to customers takes the “Send documents” permission." };
  const doc = await findTradeDocumentFor(user.id, String(id ?? ""));
  if (!doc) return { error: "That document isn't there, or isn't yours to send." };
  return { user, doc };
}

/** What the WhatsApp button on a document offers; null where it offers nothing — the uses are off, or it's not one. */
export async function documentWhatsApp(id: string): Promise<DocumentWhatsApp | null> {
  const found = await documentSender(id).catch(() => null);
  if (!found || "error" in found) return null;
  const { user, doc } = found;
  const key = DOC_USE[doc.docType];
  if (!key) return null;
  const settings = await whatsappUseSettings();
  const docOn = !!settings?.find((u) => u.key === key)?.enabled;
  const payOn = doc.docType === "INVOICE" && !!settings?.find((u) => u.key === "pay.link")?.enabled;
  if (!docOn && !payOn) return null;
  let document: DocumentWhatsApp["document"] = null;
  if (docOn) {
    const blocked = await unsendable(doc);
    document = blocked ? { on: false, why: blocked } : { on: true };
  }
  return { document, payLink: payOn && doc.status !== "DRAFT" && doc.status !== "CANCELLED", people: await peopleWithPhones(user.id, doc.companyId) };
}

/** The document's PDF to one contact — or, with `payLink`, its pay-now link alone. */
export async function sendDocumentWhatsApp(input: { id: string; contactId: string; payLink?: boolean }): Promise<ActionResult<{ to: string }>> {
  const found = await documentSender(input?.id);
  if ("error" in found) return { ok: false, error: found.error };
  const { user, doc } = found;
  const people = await peopleWithPhones(user.id, doc.companyId);
  const person = people.find((p) => p.id === String(input?.contactId ?? ""));
  if (!person) return { ok: false, error: "Choose one of the customer's contacts with a phone number." };
  const contact = await db.contact.findUnique({ where: { id: person.id }, select: { name: true } });
  const first = firstName(contact?.name);
  const total = formatMoney(doc.total, doc.currency);

  if (input.payLink) {
    if (doc.docType !== "INVOICE") return { ok: false, error: "A pay-now link is for an invoice." };
    // A fresh link only from somebody who may make them; otherwise the one accounts made (owner, 2 Dec 2026).
    const link = await payLinkAsPerson(doc.id, user.id);
    if (!link.ok) return { ok: false, error: link.error };
    const out = await sendUse({
      key: "pay.link",
      companyId: doc.companyId,
      contactId: person.id,
      values: [first, doc.docNumber, formatMoney(link.link.amount, doc.currency), link.link.url],
      sentByUserId: user.id,
      label: doc.docNumber,
      tradeDocumentId: doc.id,
    });
    revalidatePath(`/documents/${doc.id}`);
    return out.ok ? { ok: true, data: { to: out.to } } : { ok: false, error: out.error };
  }

  const key = DOC_USE[doc.docType];
  if (!key) return { ok: false, error: `A ${tradeDocumentLabels[doc.docType].toLowerCase()} isn't sent on WhatsApp from here.` };
  const blocked = await unsendable(doc);
  if (blocked) return { ok: false, error: blocked };
  // Asked before the PDF is made: a use that's off, or a template that can't carry it, costs no browser.
  const ready = await readyUse(key);
  if (!ready.ok) return { ok: false, error: ready.error };
  let pdf: Buffer;
  try {
    const grant = await mintRenderGrant(doc.id, user.id);
    const target = await renderTarget(`/documents/${doc.id}/print?${RENDER_PARAM}=${encodeURIComponent(grant)}`);
    pdf = await renderPdf(target.url, { hostRules: target.hostRules });
  } catch (e) {
    return { ok: false, error: e instanceof PdfError ? e.message : "The PDF couldn't be made. Nothing was sent." };
  }
  if (pdf.length > PDF_MAX_BYTES) return { ok: false, error: "The PDF is too big to send this way. Nothing was sent." };
  const day = (d: Date | null) => (d ? formatCalendarDay(d) : null);
  const link = doc.docType === "INVOICE" || doc.docType === "PROFORMA" ? await payLinkAsPerson(doc.id, user.id).catch(() => null) : null;
  const url = link?.ok ? link.link.url : null;
  const values =
    key === "doc.quote"
      ? [first, doc.company.name, doc.docNumber, total, day(doc.validUntil)]
      : key === "doc.proforma"
        ? [first, doc.company.name, doc.docNumber, total, url]
        : [first, doc.company.name, doc.docNumber, total, day(doc.dueDate), url];
  const out = await sendUse({
    key,
    companyId: doc.companyId,
    contactId: person.id,
    values,
    document: { bytes: pdf, mime: "application/pdf", name: attachmentName(tradeDocumentLabels[doc.docType], doc.docNumber) },
    sentByUserId: user.id,
    label: doc.docNumber,
    tradeDocumentId: doc.id,
  });
  revalidatePath(`/documents/${doc.id}`);
  return out.ok ? { ok: true, data: { to: out.to } } : { ok: false, error: out.error };
}

// ─── Arjun's chaser ──────────────────────────────────────────────────────────────────────────────────────────────

async function chaser(): Promise<{ id: string; name: string } | { error: string }> {
  const user = await requireModuleUser("receivables");
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { error: viewingAs };
  if (!(await mayLogFollowUps(user.id))) return { error: "You don't follow up payments." };
  return { id: user.id, name: user.name ?? "Somebody" };
}

/** Who a chaser can go to, for a customer in this person's collections; null when the chaser is off. */
export async function chaseWhatsAppPeople(companyId: string): Promise<ActionResult<WhatsAppPerson[]>> {
  const user = await chaser();
  if ("error" in user) return { ok: false, error: user.error };
  if (!(await whatsappUseSettings())?.find((u) => u.key === "chase.payment")?.enabled) return { ok: false, error: "WhatsApp chasers are off — an admin switches them on in Settings › WhatsApp messages." };
  const facts = await factsOf(user.id, String(companyId ?? ""));
  if (!facts) return { ok: false, error: "Nothing of theirs is in your collections." };
  return { ok: true, data: await peopleWithPhones(user.id, facts.companyId) };
}

/** What's overdue, to one of their contacts — noted on each due as a WhatsApp follow-up, as a chase email is. */
export async function sendChaseWhatsApp(input: { companyId: string; contactId: string }): Promise<ActionResult<{ to: string }>> {
  const user = await chaser();
  if ("error" in user) return { ok: false, error: user.error };
  const facts = await factsOf(user.id, String(input?.companyId ?? ""));
  if (!facts) return { ok: false, error: "Nothing of theirs is in your collections." };
  if (facts.paused) return { ok: false, error: "Reminders to this customer are paused." };
  const dues = chaseDues(facts);
  if (!dues.length) return { ok: false, error: "Nothing of theirs is overdue." };
  const person = (await peopleWithPhones(user.id, facts.companyId)).find((p) => p.id === String(input?.contactId ?? ""));
  if (!person) return { ok: false, error: "Choose one of the customer's contacts with a phone number." };
  const contact = await db.contact.findUnique({ where: { id: person.id }, select: { name: true } });
  const oldest = dues.reduce((a, b) => (b.daysLate > a.daysLate ? b : a));
  const owed = dues.reduce((s, d) => s + d.balanceInr, 0);
  const out = await sendUse({
    key: "chase.payment",
    companyId: facts.companyId,
    contactId: person.id,
    values: [firstName(contact?.name), formatMoney(owed, "INR"), String(dues.length), oldest.label, String(Math.max(oldest.daysLate, 0))],
    sentByUserId: user.id,
    label: `${formatMoney(owed, "INR")} overdue`,
  });
  if (!out.ok) return { ok: false, error: out.error };
  const remarks = `WhatsApp chaser sent by ${user.name} to ${out.to}: ${formatMoney(owed, "INR")} overdue`.slice(0, 1000);
  await db.paymentFollowUp.createMany({
    data: dues.map((d) => ({ companyId: facts.companyId, ...(d.kind === "invoice" ? { documentId: d.id } : { companyProductId: d.id }), byUserId: user.id, channel: "WHATSAPP" as const, remarks })),
  });
  revalidatePath("/collections");
  return { ok: true, data: { to: out.to } };
}
