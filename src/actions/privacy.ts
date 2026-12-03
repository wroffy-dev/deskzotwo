"use server";

import { revalidatePath } from "next/cache";
import type { MarketingTopic } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { canViewContacts, mayWorkWithContactsOf } from "@/lib/authz/contact-access";
import { maskContactRows } from "@/lib/contacts/masking";
import { TOPICS } from "@/lib/marketing/topics";
import { oweNotice, privacyView, retryFailedNotices, savePrivacy, type PrivacyView } from "@/lib/privacy/notice";
import { consentRegister, contactPrivacy, HAND_SOURCES, recordConsent, withdrawConsent, type ContactPrivacy, type ConsentRow, type RegisterFilter } from "@/lib/privacy/consents";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › Privacy and each contact's privacy record (owner, 28 Nov 2026 — the DPDP toolkit, phase 1; src/lib/privacy).
 * The notice, its sending and the consent register are for whoever manages the workspace's settings; a contact's own
 * consents for whoever works with that company's contacts — to read, and to record or withdraw as the person asked.
 */

const ADMINS_ONLY = "Only whoever manages the workspace's settings can change this.";
const NOT_WHILE_VIEWING = "Not while viewing as somebody else.";

export async function getPrivacy(): Promise<PrivacyView | null> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return null;
  return privacyView();
}

export async function savePrivacySettings(input: { grievanceName: string; grievanceEmail: string; subject: string; body: string }): Promise<ActionResult<{ version: number; newVersion: boolean }>> {
  const user = await requireUser();
  if (await refuseWhileViewingAs()) return { ok: false, error: NOT_WHILE_VIEWING };
  if (!(await can(user.id, "settings.manage"))) return { ok: false, error: ADMINS_ONLY };
  const grievanceName = String(input?.grievanceName ?? "").trim().slice(0, 120);
  const grievanceEmail = String(input?.grievanceEmail ?? "").trim().toLowerCase().slice(0, 254);
  const subject = String(input?.subject ?? "").trim().slice(0, 200);
  const body = String(input?.body ?? "").trim().slice(0, 8000);
  if (!grievanceName || !grievanceEmail) return { ok: false, error: "Name the person who answers privacy concerns, and their email." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(grievanceEmail)) return { ok: false, error: "That isn't an email address." };
  if (subject.length < 5 || body.length < 40) return { ok: false, error: "Write the notice's subject and words." };
  const saved = await savePrivacy({ grievanceName, grievanceEmail, subject, body }, user.id);
  await recordAudit({
    userId: user.id,
    action: "UPDATE",
    entityType: "PrivacySettings",
    entityId: "default",
    entityLabel: saved.newVersion ? `Privacy notice version ${saved.version} written; grievance officer ${grievanceName}` : `Privacy grievance officer set to ${grievanceName}`,
  });
  revalidatePath("/settings/privacy");
  return { ok: true, data: saved };
}

/** The current notice owed to every existing contact it could go to — sent by the heartbeat. */
export async function sendNoticeToExisting(): Promise<ActionResult<{ owed: number }>> {
  const user = await requireUser();
  if (await refuseWhileViewingAs()) return { ok: false, error: NOT_WHILE_VIEWING };
  if (!(await can(user.id, "settings.manage"))) return { ok: false, error: ADMINS_ONLY };
  const view = await privacyView();
  if (!view.version) return { ok: false, error: "Write the notice first." };
  const owed = await oweNotice({ origin: "existing contacts", userId: user.id });
  await recordAudit({ userId: user.id, action: "CREATE", entityType: "PrivacyNotice", entityId: String(view.version), entityLabel: `Privacy notice version ${view.version} owed to ${owed} existing contacts` });
  revalidatePath("/settings/privacy");
  return { ok: true, data: { owed } };
}

export async function retryPrivacyNotices(): Promise<ActionResult<{ again: number }>> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return { ok: false, error: ADMINS_ONLY };
  const again = await retryFailedNotices();
  revalidatePath("/settings/privacy");
  return { ok: true, data: { again } };
}

/** The consent register, a page at a time — names, emails as the field policy shows them in a list. */
export async function getConsentRegister(filter: RegisterFilter, page = 1): Promise<{ rows: ConsentRow[]; total: number } | null> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage")) || !(await canViewContacts(user.id))) return null;
  const found = await consentRegister(filter ?? {}, Math.max(1, Math.floor(Number(page) || 1)));
  const masked = await maskContactRows(user.id, "list", found.rows.map((r) => ({ id: r.contactId, name: r.contactName, email: r.email, phone: null })));
  return { total: found.total, rows: found.rows.map((r, i) => ({ ...r, contactName: masked[i]!.name, email: masked[i]!.email })) };
}

async function contactOf(contactId: string) {
  return typeof contactId === "string" && contactId ? db.contact.findUnique({ where: { id: contactId }, select: { id: true, name: true, companyId: true } }) : null;
}

/** One contact's consents and notices — for whoever works with that company's contacts. */
export async function getContactPrivacy(contactId: string): Promise<ContactPrivacy | null> {
  const user = await requireUser();
  const c = await contactOf(contactId);
  if (!c || !(await mayWorkWithContactsOf(user.id, c.companyId, "view"))) return null;
  return contactPrivacy(c.id);
}

/** Consent recorded by hand — as the person agreed, with the evidence. */
export async function recordContactConsent(contactId: string, input: { topics: string[]; source: string; evidence: string }): Promise<ActionResult<{ recorded: number }>> {
  const user = await requireUser();
  if (await refuseWhileViewingAs()) return { ok: false, error: NOT_WHILE_VIEWING };
  const c = await contactOf(contactId);
  if (!c || !(await mayWorkWithContactsOf(user.id, c.companyId))) return { ok: false, error: "Contact not found." };
  const topics = (Array.isArray(input?.topics) ? input.topics : []).filter((t): t is MarketingTopic => TOPICS.some((x) => x.key === t));
  const source = HAND_SOURCES.find((s) => s === input?.source);
  const evidence = String(input?.evidence ?? "").trim();
  if (!topics.length) return { ok: false, error: "Tick what they agreed to hear about." };
  if (!source) return { ok: false, error: "Say how they agreed." };
  if (evidence.length < 10) return { ok: false, error: "Say what you can point to — for example “asked on our call of 12 Nov to get offers”." };
  const recorded = await recordConsent(c.id, topics, source, evidence, user.id);
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Contact", entityId: c.id, entityLabel: `${c.name}: consent recorded for ${topics.length} topic(s) (${source.toLowerCase()})` });
  revalidatePath("/settings/privacy");
  return { ok: true, data: { recorded } };
}

/** Consent withdrawn by hand, as the person asked — a topic, some, or everything. */
export async function withdrawContactConsent(contactId: string, input: { topics: string[] | "ALL"; why: string }): Promise<ActionResult<{ withdrawn: number }>> {
  const user = await requireUser();
  if (await refuseWhileViewingAs()) return { ok: false, error: NOT_WHILE_VIEWING };
  const c = await contactOf(contactId);
  if (!c || !(await mayWorkWithContactsOf(user.id, c.companyId))) return { ok: false, error: "Contact not found." };
  const topics = input?.topics === "ALL" ? "ALL" : (Array.isArray(input?.topics) ? input.topics : []).filter((t): t is MarketingTopic => TOPICS.some((x) => x.key === t));
  if (topics !== "ALL" && !topics.length) return { ok: false, error: "Choose what they no longer want." };
  const why = String(input?.why ?? "").trim().slice(0, 300) || "they asked";
  const withdrawn = await withdrawConsent(c.id, topics, why, user.id);
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "Contact", entityId: c.id, entityLabel: `${c.name}: consent withdrawn (${topics === "ALL" ? "everything" : `${withdrawn} topic(s)`}) — ${why}` });
  revalidatePath("/settings/privacy");
  return { ok: true, data: { withdrawn } };
}
