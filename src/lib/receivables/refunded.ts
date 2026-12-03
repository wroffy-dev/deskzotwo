import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";

/**
 * What has been paid back to customers out of their payments (owner, 29 Nov 2026 — src/lib/receivables/refunds.ts), for
 * every reader that works out what is left of a payment. Kept apart from refunds.ts so a reader takes no more than this.
 */

type Client = Pick<typeof db, "customerRefund">;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * What's been refunded out of each payment, in its own currency. With `to`, as it stood then — refunded before it and
 * not failed before it — for the readers that work balances out as of a day.
 */
export async function refundedFrom(paymentIds: readonly string[], client: Client = db, to?: Date): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (paymentIds.length === 0) return out;
  try {
    const rows = await client.customerRefund.findMany({
      where: {
        paymentId: { in: [...new Set(paymentIds)] },
        ...(to ? { refundedOn: { lt: to }, OR: [{ status: { not: "FAILED" } }, { failedAt: { gte: to } }] } : { status: { not: "FAILED" } }),
      },
      select: { paymentId: true, amount: true },
    });
    for (const r of rows) out.set(r.paymentId, round2((out.get(r.paymentId) ?? 0) + Number(r.amount)));
  } catch (err) {
    if (!notMigratedYet(err)) throw err;
  }
  return out;
}


export type RefundLine = { id: string; paymentId: string; amount: number; refundedOn: Date; reference: string | null; reason: string };

/** Each refund out of these payments that went through (not failed), for a statement's lines. */
export async function refundLinesFor(paymentIds: readonly string[]): Promise<RefundLine[]> {
  if (paymentIds.length === 0) return [];
  try {
    const rows = await db.customerRefund.findMany({
      where: { paymentId: { in: [...new Set(paymentIds)] }, status: { not: "FAILED" } },
      orderBy: { refundedOn: "asc" },
      select: { id: true, paymentId: true, amount: true, refundedOn: true, reference: true, reason: true },
    });
    return rows.map((r) => ({ id: r.id, paymentId: r.paymentId, amount: Number(r.amount), refundedOn: r.refundedOn, reference: r.reference, reason: r.reason }));
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
}
