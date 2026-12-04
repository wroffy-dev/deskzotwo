"use server";

import { revalidatePath } from "next/cache";
import type { PaymentMethod } from "@prisma/client";
import { db } from "@/lib/db";
import { requireModuleUser } from "@/lib/modules-access";
import { can } from "@/lib/authz/resolve";
import { mayAccess } from "@/lib/authz/access";
import { refuseWhileViewingAs } from "@/lib/session";
import { plainError } from "@/lib/plain-error";
import { workspaceClock } from "@/lib/time/workspace";
import { isModuleEnabled } from "@/actions/module";
import { leftOnPayment, makeRefund, razorpayRoute, refundsOfPayment, type RefundOutcome, type RefundRow } from "@/lib/receivables/refunds";
import type { ActionResult } from "@/actions/company";
import { GATEWAY_NAMES } from "@/lib/collect/gateway-names";

/**
 * Refunding a customer out of what's left of their payment (owner, 29 Nov 2026 — src/lib/receivables/refunds.ts). Money
 * going out, so it has its own permission (`payments.refund`, "Refund customers" — owner, 29 Nov 2026), and the right to
 * change that payment.
 */

const NO_RIGHT = "Refunding customers needs the “Refund customers” permission.";
const METHODS: PaymentMethod[] = ["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "CARD", "OTHER"];
const day = (v: unknown): Date | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? new Date(`${v}T00:00:00Z`) : null);

async function financeUser(paymentId: unknown, edit: boolean): Promise<{ id: string } | string> {
  const user = await requireModuleUser("payments");
  if (edit) {
    const viewingAs = await refuseWhileViewingAs();
    if (viewingAs) return viewingAs;
  }
  if (!(await can(user.id, "payments.refund"))) return NO_RIGHT;
  if (typeof paymentId !== "string" || !(await mayAccess(user.id, "payments", edit ? "edit" : "view", paymentId))) return "Payment not found.";
  return user;
}

export type RefundSetup = {
  paymentSeq: number;
  companyName: string;
  currency: string;
  amount: number;
  left: number;
  /** Through Razorpay: the payment came in by a Razorpay pay-now link that's still connected. */
  razorpay: boolean;
  /** Paid in by a gateway this can't ask (Cashfree, Stripe): refund it there, record it here. */
  otherGateway: string | null;
  today: string;
  refunds: RefundRow[];
};

/** What the refund dialog needs: what's left to refund, whether Razorpay can send it, and the refunds so far. */
export async function refundSetup(paymentId: string): Promise<ActionResult<RefundSetup>> {
  const user = await financeUser(paymentId, false);
  if (typeof user === "string") return { ok: false, error: user };
  const payment = await db.payment.findUnique({ where: { id: paymentId }, select: { paymentSeq: true, direction: true, amount: true, currency: true, company: { select: { name: true } }, paymentLink: { select: { gateway: { select: { provider: true } } } } } });
  if (!payment || payment.direction !== "RECEIVED") return { ok: false, error: "Payment not found." };
  const [left, route, refunds, clock] = await Promise.all([leftOnPayment(db, paymentId), razorpayRoute(paymentId), refundsOfPayment(paymentId), workspaceClock()]);
  const provider = payment.paymentLink?.gateway.provider ?? null;
  return {
    ok: true,
    data: {
      paymentSeq: payment.paymentSeq,
      companyName: payment.company.name,
      currency: payment.currency,
      amount: Number(payment.amount),
      left: Math.max(left?.left ?? 0, 0),
      razorpay: !!route,
      otherGateway: !route && provider ? GATEWAY_NAMES[provider] : null,
      today: clock.today(),
      refunds,
    },
  };
}

export async function refundPayment(input: {
  paymentId: string;
  amount: number;
  refundedOn: string;
  method: string;
  reference?: string | null;
  reason: string;
  throughRazorpay: boolean;
}): Promise<ActionResult<RefundOutcome>> {
  const user = await financeUser(input?.paymentId, true);
  if (typeof user === "string") return { ok: false, error: user };
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Give the amount to refund." };
  const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 300) : "";
  if (reason.length < 3) return { ok: false, error: "Say why it's refunded — paid twice, order cancelled, overpaid." };
  const clock = await workspaceClock();
  const throughRazorpay = input.throughRazorpay === true;
  // Through Razorpay it goes today; by hand, on the day it was paid back.
  const on = throughRazorpay ? new Date(`${clock.today()}T00:00:00Z`) : day(input.refundedOn);
  if (!on) return { ok: false, error: "Pick the day it was paid back." };
  if (on.toISOString().slice(0, 10) > clock.today()) return { ok: false, error: "A refund can't be dated ahead of today." };
  const method = METHODS.includes(input.method as PaymentMethod) ? (input.method as PaymentMethod) : null;
  if (!throughRazorpay && !method) return { ok: false, error: "Say how it was paid back." };
  const reference = typeof input.reference === "string" && input.reference.trim() ? input.reference.trim().slice(0, 120) : null;

  const payment = await db.payment.findUnique({ where: { id: input.paymentId }, select: { companyId: true } });
  if (!payment) return { ok: false, error: "Payment not found." };
  let result: Awaited<ReturnType<typeof makeRefund>>;
  try {
    result = await makeRefund({
      paymentId: input.paymentId,
      amount,
      refundedOn: on,
      method: method ?? "OTHER",
      reference,
      reason,
      throughGateway: throughRazorpay,
      books: await isModuleEnabled("accounting"),
      userId: user.id,
    });
  } catch (error) {
    return { ok: false, error: plainError(error, "It couldn't be refunded.") };
  }
  revalidatePath("/payments");
  revalidatePath(`/companies/${payment.companyId}`);
  revalidatePath("/receivables");
  revalidatePath("/accounting/journal");
  return result;
}
