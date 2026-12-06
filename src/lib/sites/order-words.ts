/**
 * Website › Orders and Bookings (roadmap Phase 1, 6 Dec 2026 — src/lib/sites/site-orders-admin.ts): what each state of
 * a website's order or appointment request is called, and where it can go next. Plain values, client-safe: the lists
 * show them and the server checks against them.
 */

export const ORDER_STATUSES = ["new", "confirmed", "ready", "completed", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const isOrderStatus = (v: unknown): v is OrderStatus => typeof v === "string" && (ORDER_STATUSES as readonly string[]).includes(v);

export const ORDER_STATUS_WORDS: Record<OrderStatus, string> = { new: "New", confirmed: "Confirmed", ready: "Ready", completed: "Completed", cancelled: "Cancelled" };

/** Where an order can go from each state. Ready is for an order to collect; a delivery goes from confirmed to completed. */
export const ORDER_NEXT: Record<OrderStatus, readonly OrderStatus[]> = {
  new: ["confirmed", "cancelled"],
  confirmed: ["ready", "completed", "cancelled"],
  ready: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

/** The buttons' words for a move. */
export const ORDER_MOVE_WORDS: Record<OrderStatus, string> = { new: "New", confirmed: "Confirm", ready: "Mark ready", completed: "Mark completed", cancelled: "Cancel" };

export function orderMoves(status: string, kind: string): OrderStatus[] {
  if (!isOrderStatus(status)) return [];
  return ORDER_NEXT[status].filter((s) => s !== "ready" || kind === "pickup");
}

export const PAY_STATUS_WORDS: Record<string, string> = { later: "Pays later", awaiting: "Waiting for payment", paid: "Paid online", none: "No payment link" };

export const PAY_WORDS: Record<string, string> = { online: "Online", cod: "Cash on delivery", counter: "At the counter" };

export const BOOKING_STATUSES = ["requested", "confirmed", "declined", "cancelled"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const isBookingStatus = (v: unknown): v is BookingStatus => typeof v === "string" && (BOOKING_STATUSES as readonly string[]).includes(v);

export const BOOKING_STATUS_WORDS: Record<BookingStatus, string> = { requested: "To confirm", confirmed: "Confirmed", declined: "Declined", cancelled: "Cancelled" };

export const BOOKING_NEXT: Record<BookingStatus, readonly BookingStatus[]> = {
  requested: ["confirmed", "declined"],
  confirmed: ["cancelled"],
  declined: [],
  cancelled: [],
};

export const BOOKING_MOVE_WORDS: Record<BookingStatus, string> = { requested: "Requested", confirmed: "Confirm", declined: "Decline", cancelled: "Cancel" };

export const bookingMoves = (status: string): BookingStatus[] => (isBookingStatus(status) ? [...BOOKING_NEXT[status]] : []);
