import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { takenFromPayment } from "@/lib/ledger/posting";
import { refundedFrom } from "@/lib/receivables/refunded";

/**
 * A deposit as other modules read it (owner, 5 Dec 2026 — Phase 0 A, src/lib/deposits/server.ts). What's settled, refunded
 * and left is worked out from its payment every time — never stored — so a deposit applied or refunded from the
 * Payments screens by hand reads the same as one done here.
 */

export type DepositTerms = {
  /** Cancelled at least this many hours before `forAt`: all of it back. */
  freeCancelHours: number;
  /** Cancelled later than that: the business keeps this %. */
  lateCancelKeepPercent: number;
  /** Not turned up, or cancelled after `forAt`: the business keeps this %. */
  noShowKeepPercent: number;
};

export const DEFAULT_TERMS: DepositTerms = { freeCancelHours: 24, lateCancelKeepPercent: 50, noShowKeepPercent: 100 };

export type DepositState = "requested" | "paid" | "part-settled" | "settled" | "cancelled" | "refunded";

export type DepositView = {
  id: string;
  /** "DEP-12". */
  ref: string;
  companyId: string;
  contactId: string | null;
  amount: number;
  currency: string;
  purpose: string;
  source: { type: string; id: string } | null;
  forAt: string | null;
  terms: DepositTerms;
  status: "REQUESTED" | "PAID" | "CANCELLED";
  state: DepositState;
  paymentId: string | null;
  paidAt: string | null;
  /** What was paid in, which a gateway may say differs from what was asked. 0 until paid. */
  paid: number;
  settled: number;
  refunded: number;
  kept: number;
  /** Still on the customer's account from it: to settle against an invoice, or refund. */
  left: number;
  /** Its payment came in by a Razorpay link that's still connected, so a refund can be sent back through Razorpay. */
  refundsOnline: boolean;
  cancelledAt: string | null;
  cancelReason: string | null;
  link: { url: string; expiresAt: string | null; provider: string } | null;
  createdAt: string;
};

export const depositRef = (seq: number) => `DEP-${seq}`;

const round2 = (n: number) => Math.round(n * 100) / 100;

const SELECT = {
  id: true,
  depositSeq: true,
  companyId: true,
  contactId: true,
  amount: true,
  currency: true,
  purpose: true,
  status: true,
  sourceType: true,
  sourceId: true,
  forAt: true,
  freeCancelHours: true,
  lateCancelKeepPercent: true,
  noShowKeepPercent: true,
  paymentId: true,
  paidAt: true,
  cancelledAt: true,
  cancelReason: true,
  keptAmount: true,
  createdAt: true,
  payment: {
    select: {
      amount: true,
      allocations: { select: { amount: true, paymentAmount: true } },
      paymentLink: { select: { providerPaymentId: true, gateway: { select: { provider: true, active: true } } } },
    },
  },
  links: {
    where: { status: "ACTIVE" },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { url: true, expiresAt: true, gateway: { select: { provider: true } } },
  },
} satisfies Prisma.CustomerDepositSelect;

/** The deposits matching, as views, in the order asked. */
export async function depositViews(where: Prisma.CustomerDepositWhereInput, orderBy: Prisma.CustomerDepositOrderByWithRelationInput = { createdAt: "desc" }): Promise<DepositView[]> {
  const rows = await db.customerDeposit.findMany({ where, orderBy, select: SELECT, take: 500 });
  const paymentIds = rows.map((r) => r.paymentId).filter((id): id is string => !!id);
  const refunds = paymentIds.length ? await refundedFrom(paymentIds) : new Map<string, number>();
  return rows.map((r) => {
    const paid = r.payment ? Number(r.payment.amount) : 0;
    const settled = r.payment ? round2(r.payment.allocations.reduce((t, a) => t + takenFromPayment(a), 0)) : 0;
    const refunded = r.paymentId ? round2(refunds.get(r.paymentId) ?? 0) : 0;
    const left = r.payment ? Math.max(0, round2(paid - settled - refunded)) : 0;
    let state: DepositState;
    if (r.status === "REQUESTED") state = "requested";
    else if (r.status === "CANCELLED") state = r.payment && refunded >= paid - 0.005 ? "refunded" : "cancelled";
    else if (r.payment && left < 0.01) state = settled > 0.005 ? "settled" : "refunded";
    else state = settled > 0.005 ? "part-settled" : "paid";
    const link = r.links[0];
    const online = r.payment?.paymentLink;
    return {
      id: r.id,
      ref: depositRef(r.depositSeq),
      companyId: r.companyId,
      contactId: r.contactId,
      amount: Number(r.amount),
      currency: r.currency,
      purpose: r.purpose,
      source: r.sourceType && r.sourceId ? { type: r.sourceType, id: r.sourceId } : null,
      forAt: r.forAt?.toISOString() ?? null,
      terms: { freeCancelHours: r.freeCancelHours, lateCancelKeepPercent: r.lateCancelKeepPercent, noShowKeepPercent: r.noShowKeepPercent },
      status: r.status,
      state,
      paymentId: r.paymentId,
      paidAt: r.paidAt?.toISOString() ?? null,
      paid,
      settled,
      refunded,
      kept: r.keptAmount ? Number(r.keptAmount) : 0,
      left,
      refundsOnline: !!online?.providerPaymentId && online.gateway.provider === "RAZORPAY" && online.gateway.active,
      cancelledAt: r.cancelledAt?.toISOString() ?? null,
      cancelReason: r.cancelReason,
      link: link ? { url: link.url, expiresAt: link.expiresAt?.toISOString() ?? null, provider: link.gateway.provider } : null,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

export async function depositView(id: string): Promise<DepositView | null> {
  return (await depositViews({ id }))[0] ?? null;
}
