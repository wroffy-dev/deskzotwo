"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/actions/company";
import { recordAudit } from "@/lib/audit";
import { can } from "@/lib/authz/resolve";
import { requireModuleUser } from "@/lib/modules-access";
import { refuseWhileViewingAs } from "@/lib/session";
import { saveStartSettings, startChat, startOptions, type StartFor, type StartInput, type StartOptions } from "@/lib/inbox/start-chat";
import type { StartSettings } from "@/lib/inbox/start-shared";

/**
 * Starting a WhatsApp chat from a lead or contact, and its switch (src/lib/inbox/start-chat.ts). The library asks who may
 * every time; these find the person and keep the record.
 */

/** What the dialog offers for this lead or contact. */
export async function whatsappStartOptions(ref: StartFor): Promise<ActionResult<StartOptions>> {
  const user = await requireModuleUser("inbox");
  const out = await startOptions(user.id, { contactId: ref?.contactId ?? null, leadId: ref?.leadId ?? null });
  return out.ok ? { ok: true, data: out.data } : out;
}

/** Sends the template — or opens the chat already open — and says which conversation to open. */
export async function startWhatsAppChat(input: StartInput): Promise<ActionResult<{ ref: string; existing: boolean }>> {
  const user = await requireModuleUser("inbox");
  const refused = await refuseWhileViewingAs();
  if (refused) return { ok: false, error: refused };
  const out = await startChat({ id: user.id, viewAll: await can(user.id, "inbox.viewAll") }, input);
  if (!out.ok) return out;
  if (!out.existing) {
    await recordAudit({ userId: user.id, action: "CREATE", entityType: "Conversation", entityId: out.ref, entityLabel: `Started a WhatsApp chat (${String(input?.template ?? "").slice(0, 80)})` });
  }
  revalidatePath("/inbox");
  return { ok: true, data: out };
}

/** The admin's switch: on or off, from which numbers, how many a day, with which templates. */
export async function saveWhatsAppStartSettings(input: unknown): Promise<ActionResult<StartSettings>> {
  const user = await requireModuleUser("inbox");
  const refused = await refuseWhileViewingAs();
  if (refused) return { ok: false, error: refused };
  if (!(await can(user.id, "settings.manage"))) return { ok: false, error: "Only somebody who manages settings can change this." };
  const out = await saveStartSettings(user.id, input);
  if (!out.ok) return out;
  const s = out.settings;
  await recordAudit({
    userId: user.id,
    action: "UPDATE",
    entityType: "InboxSettings",
    entityId: "whatsapp-start",
    entityLabel: `Starting WhatsApp chats ${s.enabled ? "on" : "off"}: ${[s.fromTeam && "team numbers", s.fromOwn && "reps' own"].filter(Boolean).join(" and ") || "no numbers"}, ${s.dailyCap === null ? "no daily limit" : `${s.dailyCap} a person a day`}, ${s.templates.length} template${s.templates.length === 1 ? "" : "s"}`,
  });
  revalidatePath("/settings/inbox");
  return { ok: true, data: s };
}
