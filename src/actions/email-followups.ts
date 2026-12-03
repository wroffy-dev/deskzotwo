"use server";

import { revalidatePath } from "next/cache";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { mayAccess } from "@/lib/authz/access";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { mailReadingEnabled } from "@/lib/mail-reading/server";
import { configRefusal, type FollowUpConfig } from "@/lib/email-followups/rules";
import { followUpConfig, saveFollowUpConfig } from "@/lib/email-followups/settings";
import { unansweredReport, type UnansweredReport } from "@/lib/email-followups/unanswered";
import { QuoteFollowUpRefusal, quoteFollowUpReport, sendQuoteFollowUp, skipQuoteFollowUp, stopQuoteFollowUps, type QuoteFollowUpReport } from "@/lib/email-followups/quotes";
import type { ActionResult } from "@/actions/company";

/**
 * Email follow-ups (owner, 27 Nov 2026 — src/lib/email-followups): the switches, for somebody who may change the
 * workspace's settings; and a quote's follow-up — sent by its salesperson alone, from them; set aside or stopped by them
 * or by somebody who may change the quote. Never while viewing as somebody.
 */

const DAY = 86_400_000;

function refusal(err: unknown): { ok: false; error: string } {
  if (err instanceof QuoteFollowUpRefusal) return { ok: false, error: err.message };
  throw err;
}

export type EmailFollowUpSettingsView = FollowUpConfig & {
  migrated: boolean;
  /** Mail reading is on for the workspace — waiting replies and bounces need it. */
  readingOn: boolean;
  /** Mailboxes the "Follow-ups" reader may read. */
  readers: number;
  unanswered: UnansweredReport;
  quotes: QuoteFollowUpReport;
  /** The last 30 days: contacts' addresses marked not working from a bounce, and auto-replies saying somebody left. */
  bounced: number;
  left: number;
};

async function noticesReport(now = new Date()): Promise<{ bounced: number; left: number }> {
  const since = new Date(now.getTime() - 30 * DAY);
  try {
    const [bounced, left] = await Promise.all([
      db.contact.count({ where: { emailCheckMethod: "REPORTED", emailCheckedAt: { gte: since }, emailCheckDetail: { startsWith: "Bounced: an email to it from" } } }),
      db.contactLeftHint.count({ where: { createdAt: { gte: since } } }),
    ]);
    return { bounced, left };
  } catch (err) {
    if (notMigratedYet(err)) return { bounced: 0, left: 0 };
    throw err;
  }
}

export async function getEmailFollowUpSettings(): Promise<EmailFollowUpSettingsView | null> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return null;
  const { migrated, ...config } = await followUpConfig();
  if (!migrated) return null;
  const [readingOn, readers, unanswered, quotes, notices] = await Promise.all([
    mailReadingEnabled(),
    db.mailReadGrant.count({ where: { agent: "followups", user: { active: true } } }),
    unansweredReport(),
    quoteFollowUpReport(),
    noticesReport(),
  ]);
  return { ...config, migrated, readingOn, readers, unanswered, quotes, ...notices };
}

export async function saveEmailFollowUpSettings(input: FollowUpConfig): Promise<ActionResult<EmailFollowUpSettingsView>> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return { ok: false, error: "Only somebody who can change the workspace's settings can change this." };
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  const next: FollowUpConfig = {
    unansweredOn: input?.unansweredOn === true,
    nudgeAfterHours: Number(input?.nudgeAfterHours),
    escalateAfterHours: Number(input?.escalateAfterHours),
    bouncesOn: input?.bouncesOn === true,
    quotesOn: input?.quotesOn === true,
    quoteFirstDays: Number(input?.quoteFirstDays),
    quoteSecondDays: Number(input?.quoteSecondDays),
    quoteExpiryDays: Number(input?.quoteExpiryDays),
  };
  const why = configRefusal(next);
  if (why) return { ok: false, error: why };
  const { migrated, ...before } = await followUpConfig();
  if (!migrated) return { ok: false, error: "This workspace is still being updated. Try again in a few minutes." };
  await saveFollowUpConfig(next, user.id);
  const changed = (Object.keys(next) as (keyof FollowUpConfig)[]).filter((k) => next[k] !== before[k]);
  if (changed.length) {
    const on = [next.unansweredOn && "waiting replies", next.bouncesOn && "bounces and people who've left", next.quotesOn && "quote follow-ups"].filter(Boolean);
    await recordAudit({
      userId: user.id,
      action: "UPDATE",
      entityType: "EmailFollowUpSettings",
      entityId: "global",
      entityLabel: on.length
        ? `Email follow-ups on for ${on.join(", ")} — reminded after ${next.nudgeAfterHours} h, manager told ${next.escalateAfterHours ? `after ${next.escalateAfterHours} h` : "never"}; quotes followed up on day ${next.quoteFirstDays || "–"} and ${next.quoteSecondDays || "–"}, ${next.quoteExpiryDays || "no"} days before expiry`
        : "Email follow-ups all off",
    });
  }
  const view = await getEmailFollowUpSettings();
  return view ? { ok: true, data: view } : { ok: false, error: "Saved, but couldn't be read back." };
}

/** The quote a follow-up belongs to, when this person can see it. */
async function quoteOfFollowUp(id: string, userId: string): Promise<string | null> {
  const f = await db.quoteFollowUp.findUnique({ where: { id }, select: { documentId: true } }).catch(() => null);
  if (!f) return null;
  return (await mayAccess(userId, "documents", "view", f.documentId)) ? f.documentId : null;
}

export async function sendQuoteFollowUpNow(input: { id: string; subject: string; body: string; contactIds: string[] }): Promise<ActionResult<{ to: string[] }>> {
  const user = await requireUser();
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  if (!(await can(user.id, "documents.send"))) return { ok: false, error: "Sending documents' emails takes the “Send documents” permission." };
  const id = String(input?.id ?? "");
  const documentId = await quoteOfFollowUp(id, user.id);
  if (!documentId) return { ok: false, error: "That follow-up isn't there any more." };
  try {
    const sent = await sendQuoteFollowUp(id, user.id, {
      subject: String(input?.subject ?? ""),
      body: String(input?.body ?? ""),
      contactIds: Array.isArray(input?.contactIds) ? input.contactIds.map(String).slice(0, 20) : [],
    });
    revalidatePath(`/documents/${documentId}`);
    return { ok: true, data: sent };
  } catch (err) {
    return refusal(err);
  }
}

export async function skipQuoteFollowUpNow(id: string): Promise<ActionResult<null>> {
  const user = await requireUser();
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  const documentId = await quoteOfFollowUp(String(id ?? ""), user.id);
  if (!documentId) return { ok: false, error: "That follow-up isn't there any more." };
  try {
    await skipQuoteFollowUp(String(id), user.id);
    revalidatePath(`/documents/${documentId}`);
    return { ok: true, data: null };
  } catch (err) {
    return refusal(err);
  }
}

export async function stopQuoteFollowUpsNow(documentId: string): Promise<ActionResult<null>> {
  const user = await requireUser();
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  const id = String(documentId ?? "");
  if (!(await mayAccess(user.id, "documents", "view", id))) return { ok: false, error: "That quote isn't there any more." };
  try {
    await stopQuoteFollowUps(id, user.id);
    revalidatePath(`/documents/${id}`);
    return { ok: true, data: null };
  } catch (err) {
    return refusal(err);
  }
}
