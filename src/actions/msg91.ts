"use server";

import { revalidatePath } from "next/cache";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { toPlain } from "@/lib/serialize";
import { countryFeatureAvailable } from "@/lib/modules-access";
import { integrationOffMessage, integrationSwitchedOn } from "@/lib/integrations/switches";
import { APPOINTMENT_HOURS } from "@/lib/whatsapp-uses/catalogue";
import { listTemplates, templateDetail, type Msg91Template, type Msg91TemplateDetail } from "@/lib/msg91/api";
import { isSmsUseKey, smsInSentence, smsTemplateProblem, smsUseDefinition } from "@/lib/msg91/uses";
import { connectMsg91 as connect, disconnectMsg91 as disconnect, msg91Key, msg91Setup, noteMsg91, saveSmsUse, smsUseSettings, type Msg91Setup, type SmsUseSetting } from "@/lib/msg91/server";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › SMS messages (owner, 4 Dec 2026 — src/lib/msg91): the company's MSG91 auth key, and what SMS is used for,
 * each with the DLT-approved template it goes as. `settings.manage`, as every connection's settings are; never while
 * viewing as somebody.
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
  uses: SmsUseSetting[];
  /** The account's templates, read from MSG91 now; null when it isn't connected or couldn't be read. */
  templates: Msg91Template[] | null;
  /** Why the templates couldn't be read. */
  templatesError: string | null;
};

export async function smsSettings(): Promise<ActionResult<SmsSettingsView>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const [setup, switchedOn, uses] = await Promise.all([msg91Setup(), integrationSwitchedOn("msg91"), smsUseSettings()]);
  if (!uses) return { ok: false, error: "This workspace's database is being updated — try again shortly." };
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
  return { ok: true, data: toPlain({ setup: await msg91Setup(), switchedOn, uses, templates, templatesError }) };
}

export async function connectMsg91(authKey: string): Promise<ActionResult<{ templates: number }>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  if (!(await integrationSwitchedOn("msg91"))) return { ok: false, error: integrationOffMessage("msg91") };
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
export async function saveSmsUseAction(input: { key: string; enabled: boolean; templateId: string | null; hours?: number[] }): Promise<ActionResult<SmsSettingsView>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  if (!isSmsUseKey(input?.key)) return { ok: false, error: "That isn't something SMS is used for here." };
  const use = smsUseDefinition(input.key);
  const enabled = input.enabled === true;
  const templateId = String(input.templateId ?? "").trim() || null;
  const saved = (await smsUseSettings())?.find((u) => u.key === input.key) ?? null;

  let template: Msg91TemplateDetail | null = null;
  if (templateId && (enabled || templateId !== saved?.templateId)) {
    const key = await msg91Key();
    if (!key) return { ok: false, error: (await integrationSwitchedOn("msg91")) ? "Connect MSG91 first." : integrationOffMessage("msg91") };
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
