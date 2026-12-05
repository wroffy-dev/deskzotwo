"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireModuleUser } from "@/lib/modules-access";
import { can } from "@/lib/authz/resolve";
import { mayAccess } from "@/lib/authz/access";
import { refuseWhileViewingAs } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { documentWriteKey } from "@/lib/documents/write-permission";
import { applyCode, applyPoints, applyReward, billLoyalty, removeApplication, type BillLoyalty } from "@/lib/loyalty/bill";
import type { ActionResult } from "@/actions/company";

/**
 * Loyalty & offers on an invoice (Phase 0 C — src/lib/loyalty/bill.ts): the panel on a sales invoice's page, which is
 * Sales documents' page rather than the module's own — so these ask for the module in the plan (`requireModuleUser`),
 * and the page shows the panel only where the module is open (src/lib/module-actions.ts `SHARED_ACTIONS`).
 *
 * Taking points or an offer off a bill changes the bill, so it needs both `loyalty.redeem` and editing the invoice, on
 * an invoice the person may edit.
 */

async function mayRedeemOn(userId: string, documentId: string): Promise<string | null> {
  if (!(await can(userId, "loyalty.redeem"))) return "You can't take points or offers off a bill.";
  if (!(await can(userId, documentWriteKey("INVOICE", "edit")))) return "You can't edit invoices.";
  if (!(await mayAccess(userId, "documents", "edit", documentId))) return "That bill no longer exists.";
  return null;
}

export async function billLoyaltyView(documentId: string): Promise<ActionResult<BillLoyalty | null>> {
  const user = await requireModuleUser("loyalty");
  if (!(await can(user.id, "loyalty.view")) && !(await can(user.id, "loyalty.redeem"))) return { ok: true, data: null };
  if (!(await mayAccess(user.id, "documents", "view", documentId))) return { ok: false, error: "That bill no longer exists." };
  return { ok: true, data: await billLoyalty(documentId) };
}

const id = z.string().min(1).max(64);

async function done(userId: string, documentId: string, what: string, outcome: { ok: true; label: string; total: number } | { ok: false; error: string }): Promise<ActionResult<{ total: number }>> {
  if (!outcome.ok) return outcome;
  await recordAudit({ userId, action: "UPDATE", entityType: "TradeDocument", entityId: documentId, entityLabel: `Loyalty: ${what} ${outcome.label}` });
  revalidatePath(`/documents/${documentId}`, "layout");
  return { ok: true, data: { total: outcome.total } };
}

export async function redeemPointsOnBill(input: unknown): Promise<ActionResult<{ total: number }>> {
  const user = await requireModuleUser("loyalty");
  const parsed = z.object({ documentId: id, points: z.number().int("Whole points only.").positive("Give the points to redeem.") }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the points." };
  const refusal = (await refuseWhileViewingAs()) ?? (await mayRedeemOn(user.id, parsed.data.documentId));
  if (refusal) return { ok: false, error: refusal };
  return done(user.id, parsed.data.documentId, "redeemed", await applyPoints(parsed.data.documentId, parsed.data.points, user.id));
}

export async function applyCodeOnBill(input: unknown): Promise<ActionResult<{ total: number }>> {
  const user = await requireModuleUser("loyalty");
  const parsed = z.object({ documentId: id, code: z.string().trim().min(1, "Type the code.").max(40) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the code." };
  const refusal = (await refuseWhileViewingAs()) ?? (await mayRedeemOn(user.id, parsed.data.documentId));
  if (refusal) return { ok: false, error: refusal };
  return done(user.id, parsed.data.documentId, "applied", await applyCode(parsed.data.documentId, parsed.data.code, user.id));
}

export async function applyRewardOnBill(input: unknown): Promise<ActionResult<{ total: number }>> {
  const user = await requireModuleUser("loyalty");
  const parsed = z.object({ documentId: id, offerId: id }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick a reward." };
  const refusal = (await refuseWhileViewingAs()) ?? (await mayRedeemOn(user.id, parsed.data.documentId));
  if (refusal) return { ok: false, error: refusal };
  return done(user.id, parsed.data.documentId, "gave the reward", await applyReward(parsed.data.documentId, parsed.data.offerId, user.id));
}

export async function removeFromBill(input: unknown): Promise<ActionResult<{ total: number }>> {
  const user = await requireModuleUser("loyalty");
  const parsed = z.object({ documentId: id, applicationId: id }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "That's no longer on the bill." };
  const refusal = (await refuseWhileViewingAs()) ?? (await mayRedeemOn(user.id, parsed.data.documentId));
  if (refusal) return { ok: false, error: refusal };
  // Only from the bill the person may change.
  return done(user.id, parsed.data.documentId, "took off", await removeApplication(parsed.data.documentId, parsed.data.applicationId, user.id));
}
