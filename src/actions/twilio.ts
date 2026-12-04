"use server";

import { revalidatePath } from "next/cache";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { toPlain } from "@/lib/serialize";
import { countryFeatureAvailable } from "@/lib/modules-access";
import { integrationOffMessage, integrationSwitchedOn } from "@/lib/integrations/switches";
import {
  connectTwilio,
  disconnectTwilio,
  recentTwilioMessages,
  sendThroughTwilio,
  smsProvider,
  statusCallbackUrl,
  twilioAccount,
  twilioNumberHere,
  twilioSetup,
  type TwilioMessageLine,
  type TwilioSetup,
} from "@/lib/twilio/server";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › Twilio (owner, 4 Dec 2026 — src/lib/twilio): the company's Twilio account — its Account SID and Auth Token,
 * what SMS goes from — a test SMS, and the latest messages with where each is. Which provider SMS goes through is chosen
 * in Settings › SMS messages (src/actions/msg91.ts). `settings.manage`, as every connection's settings are; changes
 * never while viewing as somebody.
 */

const PATH = "/settings/twilio";
const SETTINGS_ONLY = "Only somebody who can change the workspace's settings can connect Twilio.";

async function mayManage(): Promise<{ userId: string } | { error: string }> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return { error: SETTINGS_ONLY };
  if (!(await countryFeatureAvailable("twilio"))) return { error: "SMS through Twilio is set up where SMS reminders are — for workspaces in India, for now." };
  return { userId: user.id };
}

async function mayChange(): Promise<{ userId: string } | { error: string }> {
  const who = await mayManage();
  if ("error" in who) return who;
  const viewingAs = await refuseWhileViewingAs();
  return viewingAs ? { error: viewingAs } : who;
}

export type TwilioSettingsView = {
  setup: TwilioSetup;
  switchedOn: boolean;
  /** SMS goes through Twilio, as chosen in Settings › SMS messages. */
  chosen: boolean;
  /** Where Twilio posts each message's statuses. */
  callbackUrl: string;
  recent: TwilioMessageLine[];
};

export async function twilioSettings(): Promise<ActionResult<TwilioSettingsView>> {
  const who = await mayManage();
  if ("error" in who) return { ok: false, error: who.error };
  const [setup, switchedOn, provider, callbackUrl, recent] = await Promise.all([twilioSetup(), integrationSwitchedOn("twilio"), smsProvider(), statusCallbackUrl(), recentTwilioMessages()]);
  return { ok: true, data: toPlain({ setup, switchedOn, chosen: provider === "TWILIO", callbackUrl, recent }) };
}

/** The account and sender, checked with Twilio and kept. A blank token keeps the one kept for the same account. */
export async function connectTwilioAction(input: { accountSid: string; authToken: string; sender: string }): Promise<ActionResult<TwilioSetup>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  if (!(await integrationSwitchedOn("twilio"))) return { ok: false, error: await integrationOffMessage("twilio") };
  const saved = await connectTwilio({ accountSid: String(input?.accountSid ?? ""), authToken: String(input?.authToken ?? ""), sender: String(input?.sender ?? "") }, who.userId);
  if (!saved.ok) return saved;
  const from = saved.setup.messagingServiceSid ? `Messaging Service ${saved.setup.senderName ?? saved.setup.messagingServiceSid}` : saved.setup.fromNumber;
  await recordAudit({ userId: who.userId, action: "UPDATE", entityType: "TwilioConnection", entityId: "default", entityLabel: `Twilio connected — SMS from ${from}` });
  revalidatePath(PATH);
  revalidatePath("/settings/sms-messages");
  return { ok: true, data: toPlain(saved.setup) };
}

export async function disconnectTwilioAction(): Promise<ActionResult<{ backToMsg91: boolean }>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  const { wasChosen } = await disconnectTwilio(who.userId);
  await recordAudit({
    userId: who.userId,
    action: "DELETE",
    entityType: "TwilioConnection",
    entityId: "default",
    entityLabel: wasChosen ? "Twilio disconnected — SMS goes through MSG91 again" : "Twilio disconnected",
  });
  revalidatePath(PATH);
  revalidatePath("/settings/sms-messages");
  return { ok: true, data: { backToMsg91: wasChosen } };
}

/**
 * A test SMS to a number the admin types, with the words they type — so a DLT-registered template's words can be tried
 * as they are. Goes through the chokepoint every send does, so a switched-off Twilio sends nothing.
 */
export async function sendTwilioTestAction(input: { to: string; words: string }): Promise<ActionResult<{ sid: string; to: string }>> {
  const who = await mayChange();
  if ("error" in who) return { ok: false, error: who.error };
  const to = await twilioNumberHere(String(input?.to ?? ""));
  if (!to) return { ok: false, error: "Enter the mobile number to send the test to." };
  const words = String(input?.words ?? "").trim() || "A test SMS from Deskzo, through your Twilio account.";
  if (words.length > 1000) return { ok: false, error: "Keep the test under 1,000 characters." };
  const account = await twilioAccount();
  if (!account) return { ok: false, error: (await integrationSwitchedOn("twilio")) ? "Connect Twilio first." : await integrationOffMessage("twilio") };
  const sent = await sendThroughTwilio(account, { to, body: words, useKey: "test" });
  if (!sent.ok) return { ok: false, error: sent.error };
  await recordAudit({ userId: who.userId, action: "CREATE", entityType: "TwilioMessage", entityId: sent.sid, entityLabel: `Twilio test SMS to ${to}` });
  revalidatePath(PATH);
  return { ok: true, data: { sid: sent.sid, to } };
}
