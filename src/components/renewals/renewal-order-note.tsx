import { renewalFulfilled, renewalOrderNote, type RenewalOrderNote } from "@/lib/renewals";

const TONE: Record<RenewalOrderNote["tone"], string> = { success: "text-success", warning: "text-warning", info: "text-info" };

/**
 * The line under a subscription's status about its renewal order (owner, 6 Dec 2026): "Renewed — O-123" only once the
 * order is fulfilled; before that "Awaiting approval — O-123" or "Approved, not fulfilled — O-123".
 */
export function RenewalOrderLine({ order }: { order: { orderSeq: number; orderStatus: string } }) {
  const note = renewalOrderNote(order);
  return <span className={`mt-0.5 block text-[11px] ${TONE[note.tone]}`}>{note.text}</span>;
}

/** The short pill on a renewal's card: "Renewed" once fulfilled, else where the order is. */
export function renewalOrderPill(order: { orderStatus: string }): { text: string; className: string } {
  if (renewalFulfilled(order.orderStatus)) return { text: "Renewed", className: "bg-success-bg text-success" };
  if (order.orderStatus === "PENDING_APPROVAL") return { text: "Awaiting approval", className: "bg-warning-bg text-warning" };
  return { text: "Not fulfilled", className: "bg-info-bg text-info" };
}
