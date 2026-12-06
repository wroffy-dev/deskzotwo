"use server";

import { requireModuleAccess } from "@/lib/modules-access";
import { can } from "@/lib/authz/resolve";
import { refuseWhileViewingAs } from "@/lib/session";
import { documentWriteKey, documentWriteRefusal } from "@/lib/documents/write-permission";
import { findOrCreateWalkIn, findWalkInByPhone, type WalkInConsent } from "@/lib/walk-ins/server";
import type { ActionResult } from "@/actions/company";

/**
 * The "Walk-in" option on a new invoice (owner, 5 Dec 2026 — Phase 0 A, src/lib/walk-ins/server.ts): the customer at the
 * counter, found or added by their phone number, with what they agreed to. Shown only where walk-ins are offered
 * (`walkInsOffered`), and only to somebody who may raise the invoice.
 */

export type WalkInPick = { companyId: string; name: string; phone: string; created: boolean; consent: WalkInConsent };

async function invoiceUser(): Promise<{ id: string } | string> {
  const user = await requireModuleAccess("sales_documents");
  if (!(await can(user.id, documentWriteKey("INVOICE", "create")))) return documentWriteRefusal("INVOICE", "create");
  return user;
}

/** Who a number is, before anything is added — so the counter can see a returning customer and what they agreed to. */
export async function lookUpWalkIn(phone: string): Promise<ActionResult<WalkInPick | null>> {
  const user = await invoiceUser();
  if (typeof user === "string") return { ok: false, error: user };
  const found = await findWalkInByPhone(String(phone ?? ""));
  return { ok: true, data: found ? { companyId: found.companyId, name: found.name, phone: found.phone, created: false, consent: found.consent } : null };
}

/** The walk-in with this number, added if there's none, their consent as they told the counter. */
export async function pickWalkIn(input: { phone: string; name?: string; email?: string; marketing: boolean; whatsapp: boolean }): Promise<ActionResult<WalkInPick>> {
  const user = await invoiceUser();
  if (typeof user === "string") return { ok: false, error: user };
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  const phone = String(input?.phone ?? "");
  const marketing = input?.marketing === true;
  const whatsapp = input?.whatsapp === true;
  // A returning customer whose boxes weren't changed: what they said before stands, with its own date.
  const known = await findWalkInByPhone(phone);
  const same = (state: { status: string }, given: boolean) => state.status !== "NOT_ASKED" && (state.status === "GIVEN") === given;
  const unchanged = known && same(known.consent.marketing, marketing) && same(known.consent.whatsapp, whatsapp);
  const result = await findOrCreateWalkIn({
    phone,
    name: typeof input?.name === "string" ? input.name : null,
    email: typeof input?.email === "string" ? input.email : null,
    via: "COUNTER",
    consent: unchanged ? undefined : { marketing, whatsapp, how: "VERBAL" },
    byUserId: user.id,
  });
  if (!result.ok) return result;
  const w = result.walkIn;
  return { ok: true, data: { companyId: w.companyId, name: w.name, phone: w.phone, created: w.created, consent: w.consent } };
}
