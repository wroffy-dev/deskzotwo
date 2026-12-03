"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/actions/company";
import { recordAudit } from "@/lib/audit";
import { can } from "@/lib/authz/resolve";
import { isModuleEnabled } from "@/actions/module";
import { requireModuleUser } from "@/lib/modules-access";
import { refuseWhileViewingAs, requireUser } from "@/lib/session";
import { approvedTemplates, deleteTemplate, listTemplateViews, saveOwnAccount, submitTemplate, syncTemplates } from "@/lib/inbox/templates";
import type { ApprovedTemplate, TemplateView } from "@/lib/inbox/templates-shared";

/**
 * WhatsApp message templates (src/lib/inbox/templates.ts): made, changed, synced and deleted by somebody who manages the
 * workspace's settings, in Settings › Customer inbox; the approved ones listed for anybody who sends one. Each change is
 * in the audit trail.
 */

async function admin(): Promise<{ id: string } | string> {
  const user = await requireModuleUser("inbox");
  const refused = await refuseWhileViewingAs();
  if (refused) return refused;
  if (!(await can(user.id, "settings.manage"))) return "Only somebody who manages settings can change WhatsApp templates.";
  return user;
}

function refresh() {
  revalidatePath("/settings/inbox");
}

export async function sendTemplateToMeta(input: { id?: string | null; wabaId: string; draft: unknown }): Promise<ActionResult<TemplateView>> {
  const user = await admin();
  if (typeof user === "string") return { ok: false, error: user };
  const out = await submitTemplate(user.id, input);
  if (!out.ok) return out;
  await recordAudit({
    userId: user.id,
    action: input?.id ? "UPDATE" : "CREATE",
    entityType: "WhatsAppTemplate",
    entityId: out.template.id,
    entityLabel: `${input?.id ? "Changed" : "Sent"} WhatsApp template ${out.template.name} (${out.template.language}) to Meta for approval`,
  });
  refresh();
  return { ok: true, data: out.template };
}

export async function syncWhatsAppTemplates(): Promise<ActionResult<{ templates: TemplateView[]; added: number; updated: number; removed: number; failed: string[] }>> {
  const user = await admin();
  if (typeof user === "string") return { ok: false, error: user };
  const out = await syncTemplates();
  if (!out.ok) return out;
  if (out.added || out.removed) {
    await recordAudit({ userId: user.id, action: "UPDATE", entityType: "WhatsAppTemplate", entityId: "sync", entityLabel: `Synced WhatsApp templates from Meta: ${out.added} new, ${out.removed} gone` });
  }
  refresh();
  return { ok: true, data: { templates: await listTemplateViews(), added: out.added, updated: out.updated, removed: out.removed, failed: out.failed } };
}

export async function deleteWhatsAppTemplate(id: string): Promise<ActionResult<{ name: string }>> {
  const user = await admin();
  if (typeof user === "string") return { ok: false, error: user };
  const out = await deleteTemplate(id);
  if (!out.ok) return out;
  await recordAudit({ userId: user.id, action: "DELETE", entityType: "WhatsAppTemplate", entityId: String(id), entityLabel: `Deleted WhatsApp template ${out.name} at Meta` });
  refresh();
  return { ok: true, data: { name: out.name } };
}

export async function saveTemplateAccount(wabaId: string | null): Promise<ActionResult<null>> {
  const user = await admin();
  if (typeof user === "string") return { ok: false, error: user };
  const out = await saveOwnAccount(user.id, wabaId);
  if (!out.ok) return out;
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "InboxSettings", entityId: "whatsapp-account", entityLabel: wabaId?.trim() ? `WhatsApp Business account for templates set to ${wabaId.trim()}` : "WhatsApp Business account for templates cleared" });
  refresh();
  return { ok: true, data: null };
}

/**
 * The approved templates, for a picker wherever a template is sent (the inbox after 24 hours, starting a chat, campaigns,
 * quick messages, payment reminders, workflows). Names and words only — what Meta shows anybody who gets one.
 */
export async function listApprovedTemplates(): Promise<ApprovedTemplate[]> {
  await requireUser();
  if (!(await isModuleEnabled("inbox"))) return [];
  return approvedTemplates();
}
