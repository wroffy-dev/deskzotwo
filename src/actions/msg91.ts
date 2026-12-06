"use server";

import { revalidatePath } from "next/cache";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { toPlain } from "@/lib/serialize";
import { countryFeatureAvailable } from "@/lib/modules-access";
import { integrationOffMessage, integrationSwitchedOn } from "@/lib/integrations/switches";
import { APPOINTMENT_HOURS, isUseShown } from "@/lib/whatsapp-uses/catalogue";
import { installedUseModules } from "@/lib/whatsapp-uses/server";
import { listTemplates, templateDetail, type Msg91Template, type Msg91TemplateDetail } from "@/lib/msg91/api";
import { isSmsUseKey, smsInSentence, smsTemplateProblem, smsUseDefinition, type SmsUseKey } from "@/lib/msg91/uses";
import { connectMsg91 as connect, disconnectMsg91 as disconnect, msg91Key, msg91Setup, noteMsg91, saveSmsUse, smsUseSettings, type Msg91Setup, type SmsUseSetting } from "@/lib/msg91/server";
import { setSmsProvider, smsProvider, twilioSetup } from "@/lib/twilio/server";
import { twilioWordsProblem } from "@/lib/twilio/words";
import type { SmsProvider } from "@prisma/client";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › SMS messages (owner, 4 Dec 2026 — src/lib/msg91): the company's MSG91 auth key, and what SMS is used for,
 * each with the DLT-approved template it goes as. `settings.manage`, as every connection's settings are; never while
 * viewing as somebody.
 *
 * And which account SMS goes through (owner, 4 Dec 2026 — src/lib/twilio): MSG91, or the company's Twilio — with each
 * use's words written here, since Twilio keeps no templates.
 */

const PATH = "/settings/sms-messages";
const SETTINGS_ONLY = "Only somebody who can change the workspace's settings can change SMS.";

async function mayManage(): Promise<{ userId: string } | { error: string }> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return { error: SETTINGS_ONLY };
  if (!(await countryFeatureAvailable("msg91"))) return { error: "SMS through MSG91 is for workspaces in India." };
  return { userId: user.id };
}

async function mayChange(): Promise<{ userId: string } | { error: string }> {
  const who = await mayManage();
  if ("error" in who) return who;
  const viewingAs = await refuseWhileViewingAs();
  return viewingAs ? { error: viewingAs } : who;
}

export type SmsSettingsView = {
  setup: Msg91Setup;
  switchedOn: boolean;
  /** Which account SMS goes through (src/lib/twilio): MSG91 unless the company chose Twilio. */
  provider: SmsProvider;
  /** The company's Twilio account, as far as this page needs it. */
  twilio: { connected: boolean; switchedOn: boolean; sender: string | null };
  /** The uses this workspace has: a customer message only where its module is installed. */
  uses: SmsUseSetting[];
  /** The account's templates, read from MSG91 now; null when it isn't connected or couldn't be read. */
  templates: Msg91Template[] | null;
  /** Why the templates couldn't be read. */
  templatesError: string | null;
};

export async function smsSettings(): Promise<ActionResult<SmsSettingsView>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const [setup, switchedOn, all, provider, twilio, twilioOn, installed] = await Promise.all([
    msg91Setup(),
    integrationSwitchedOn("msg91"),
    smsUseSettings(),
    smsProvider(),
    twilioSetup(),
    integrationSwitchedOn("twilio"),
    installedUseModules(),
  ]);
  if (!all) return { ok: false, error: "This workspace's database is being updated — try again shortly." };
  const uses = all.filter((u) => isUseShown(smsUseDefinition(u.key), installed));
  let templates: Msg91Template[] | null = null;
  let templatesError: string | null = null;
  const key = setup.connected ? await msg91Key() : null;
  if (key) {
    const list = await listTemplates(key);
    if (list.ok) templates = list.data;
    else {
      templatesError = list.error;
      if (list.unauthorised) await noteMsg91(list.error);
    }
  }
  const twilioView = { connected: twilio.connected, switchedOn: twilioOn, sender: twilio.messagingServiceSid ? (twilio.senderName ?? twilio.messagingServiceSid) : twilio.fromNumber };
  return { ok: true, data: toPlain({ setup: await msg91Setup(), switchedOn, provider, twilio: twilioView, uses, templates, templatesError }) };
}

export async function connectMsg91(authKey: string): Promise<ActionResult<{ templates: number }>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  if (!(await integrationSwitchedOn("msg91"))) return { ok: false, error: await integrationOffMessage("msg91") };
  const saved = await connect(String(authKey ?? ""), who.userId);
  if (!saved.ok) return saved;
  await recordAudit({ userId: who.userId, action: "UPDATE", entityType: "Msg91Connection", entityId: "default", entityLabel: "MSG91 connected" });
  revalidatePath(PATH);
  return { ok: true, data: { templates: saved.templates } };
}

export async function disconnectMsg91(): Promise<ActionResult<null>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  await disconnect();
  await recordAudit({ userId: who.userId, action: "DELETE", entityType: "Msg91Connection", entityId: "default", entityLabel: "MSG91 disconnected" });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

/** One template's words and variables, as MSG91 has them — shown before it's chosen. */
export async function previewSmsTemplate(templateId: string): Promise<ActionResult<Msg91TemplateDetail>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const id = String(templateId ?? "").trim();
  if (!id) return { ok: false, error: "Choose a template." };
  const key = await msg91Key();
  if (!key) return { ok: false, error: "Connect MSG91 first." };
  const detail = await templateDetail(key, id);
  return detail.ok ? { ok: true, data: detail.data } : { ok: false, error: detail.error };
}

/**
 * A use switched on or off, with its template. Switched on, the template is read from MSG91 again — its words, its
 * variables and that it's approved — and kept as it was then; switched off, whatever was chosen stays.
 */
export async function saveSmsUseAction(input: { key: string; enabled: boolean; templateId: string | null; hours?: number[]; twilioText?: string | null }): Promise<ActionResult<SmsSettingsView>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  if (!isSmsUseKey(input?.key)) return { ok: false, error: "That isn't something SMS is used for here." };
  const use = smsUseDefinition(input.key);
  // A customer message of a module that isn't installed here isn't offered, so it isn't switched on either.
  if (!isUseShown(use, await installedUseModules())) return { ok: false, error: "That isn't something SMS is used for here." };
  const enabled = input.enabled === true;
  const templateId = String(input.templateId ?? "").trim() || null;
  const saved = (await smsUseSettings())?.find((u) => u.key === input.key) ?? null;
  // Through Twilio (src/lib/twilio), a use goes as the words written for it here; its MSG91 template stays as it was.
  if ((await smsProvider()) === "TWILIO") return saveTwilioUse(who.userId, { key: input.key, enabled, hours: input.hours, twilioText: input.twilioText }, saved);

  let template: Msg91TemplateDetail | null = null;
  if (templateId && (enabled || templateId !== saved?.templateId)) {
    const key = await msg91Key();
    if (!key) return { ok: false, error: (await integrationSwitchedOn("msg91")) ? "Connect MSG91 first." : await integrationOffMessage("msg91") };
    const detail = await templateDetail(key, templateId);
    if (!detail.ok) return { ok: false, error: detail.error };
    template = detail.data;
  } else if (templateId && saved?.templateId === templateId && saved.text) {
    template = { id: templateId, name: saved.templateName ?? templateId, text: saved.text, variables: saved.variables, senderId: saved.senderId, dltTemplateId: saved.dltTemplateId, approved: true };
  }
  if (enabled) {
    if (!template) return { ok: false, error: `Choose the MSG91 template ${smsInSentence(use)} go as before switching it on.` };
    const problem = smsTemplateProblem(use, template);
    if (problem) return { ok: false, error: problem };
  }
  const hours = input.key === "remind.appointment" ? [...new Set((input.hours ?? []).filter((h) => (APPOINTMENT_HOURS as readonly number[]).includes(h)))] : undefined;
  if (input.key === "remind.appointment" && enabled && !hours?.length) return { ok: false, error: "Tick at least one time before the meeting." };

  await saveSmsUse(who.userId, input.key, { enabled, template, options: hours ? { hours } : {} });
  await recordAudit({
    userId: who.userId,
    action: "UPDATE",
    entityType: "SmsUse",
    entityId: input.key,
    entityLabel: `SMS for ${smsInSentence(use)} ${enabled ? `switched on, as "${template?.name}"` : "switched off"}`,
  });
  revalidatePath(PATH);
  const view = await smsSettings();
  return view.ok ? view : { ok: false, error: "Saved, but the settings couldn't be read back." };
}

/** A use saved while SMS goes through Twilio: switched on or off, with the words it goes as. */
async function saveTwilioUse(
  userId: string,
  input: { key: SmsUseKey; enabled: boolean; hours?: number[]; twilioText?: string | null },
  saved: SmsUseSetting | null,
): Promise<ActionResult<SmsSettingsView>> {
  const use = smsUseDefinition(input.key);
  const enabled = input.enabled === true;
  const words = input.twilioText === undefined ? (saved?.twilioText ?? null) : String(input.twilioText ?? "").trim() || null;
  // Words written are checked even for a use left off, so none are kept that couldn't go.
  if (enabled || words) {
    const problem = twilioWordsProblem(use, words);
    if (problem) return { ok: false, error: problem };
  }
  const hours = input.key === "remind.appointment" ? [...new Set((input.hours ?? []).filter((h) => (APPOINTMENT_HOURS as readonly number[]).includes(h)))] : undefined;
  if (input.key === "remind.appointment" && enabled && !hours?.length) return { ok: false, error: "Tick at least one time before the meeting." };
  const template: Msg91TemplateDetail | null =
    saved?.templateId && saved.text
      ? { id: saved.templateId, name: saved.templateName ?? saved.templateId, text: saved.text, variables: saved.variables, senderId: saved.senderId, dltTemplateId: saved.dltTemplateId, approved: true }
      : null;
  await saveSmsUse(userId, input.key, { enabled, template, options: hours ? { hours } : {}, twilioText: words });
  await recordAudit({
    userId,
    action: "UPDATE",
    entityType: "SmsUse",
    entityId: input.key,
    entityLabel: `SMS for ${smsInSentence(use)} ${enabled ? "switched on, through Twilio" : "switched off"}`,
  });
  revalidatePath(PATH);
  const view = await smsSettings();
  return view.ok ? view : { ok: false, error: "Saved, but the settings couldn't be read back." };
}

/**
 * Which account SMS goes through: MSG91, or the company's Twilio (src/lib/twilio) — which must be connected, and
 * switched on, to be chosen. Every use goes through the one chosen from the next SMS on.
 */
export async function chooseSmsProviderAction(provider: string): Promise<ActionResult<SmsSettingsView>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  if (provider !== "MSG91" && provider !== "TWILIO") return { ok: false, error: "Choose MSG91 or Twilio." };
  if (provider === "TWILIO") {
    if (!(await integrationSwitchedOn("twilio"))) return { ok: false, error: await integrationOffMessage("twilio") };
    if (!(await twilioSetup()).connected) return { ok: false, error: "Connect Twilio first, in Settings › Twilio." };
  }
  if ((await smsProvider()) !== provider) {
    await setSmsProvider(provider, who.userId);
    await recordAudit({ userId: who.userId, action: "UPDATE", entityType: "SmsSettings", entityId: "default", entityLabel: `SMS goes through ${provider === "TWILIO" ? "Twilio" : "MSG91"}` });
  }
  revalidatePath(PATH);
  revalidatePath("/settings/twilio");
  return smsSettings();
}
