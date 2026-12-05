/**
 * Where reservations meet Phase 0 A's walk-in customers and deposits (owner, 5 Dec 2026 — the interface in
 * phase0-a-interface.md: src/lib/walk-ins/server.ts and src/lib/deposits/server.ts). Typed here as that interface
 * publishes them, and empty until A's code is on this branch: then each is filled with a one-line dynamic import —
 *
 *   findOrCreateWalkIn: (input) => import("@/lib/walk-ins/server").then((m) => m.findOrCreateWalkIn(input)),
 *   createDeposit:      (input) => import("@/lib/deposits/server").then((m) => m.createDeposit(input)),
 *   depositPayLink:     (id, by) => import("@/lib/deposits/server").then((m) => m.depositPayLink(id, by)),
 *   confirmDeposit:     (id) => import("@/lib/deposits/server").then((m) => m.confirmDeposit(id)),
 *   cancelDeposit:      (input) => import("@/lib/deposits/server").then((m) => m.cancelDeposit(input)),
 *   refundDue:          (d, at, noShow) => …the pure one, imported the same way,
 *
 * and A's DEPOSIT_PAID (src/lib/deposits/hooks.ts) gains
 *   reservation: async (d) => (await import("@/lib/reservations/deposits")).onDepositPaid(d).
 *
 * Until then a reservation keeps its guest's name and phone (and the consent they gave) and is linked to a customer
 * afterwards (`linkWaitingGuests`, src/lib/reservations/guests.ts); a page's deposit is not asked. check:reservations
 * fills them with stand-ins to prove this side.
 */

export type WalkInConsentInput = { marketing: boolean; whatsapp: boolean; how: "VERBAL" | "FORM"; evidence?: string };

export type FoundWalkIn = { companyId: string; contactId: string; name: string; phone: string; created: boolean };

export type FindOrCreateWalkIn = (input: {
  phone: string;
  name?: string | null;
  email?: string | null;
  via: "BOOKING";
  consent?: WalkInConsentInput;
  byUserId: string | null;
}) => Promise<{ ok: true; walkIn: FoundWalkIn } | { ok: false; error: string }>;

/** A deposit as A's `DepositView` gives it — the parts reservations read. */
export type DepositSeen = {
  id: string;
  ref: string;
  amount: number;
  source: { type: string; id: string } | null;
  state: "requested" | "paid" | "part-settled" | "settled" | "cancelled" | "refunded";
  paidAt: string | null;
  link: { url: string; expiresAt: string | null; provider: string } | null;
};

export type ReservationHooks = {
  findOrCreateWalkIn: FindOrCreateWalkIn | null;
  createDeposit:
    | ((input: {
        companyId: string;
        contactId?: string | null;
        amount: number;
        purpose: string;
        source: { type: string; id: string };
        forAt: Date | null;
        byUserId: string | null;
      }) => Promise<{ ok: true; deposit: DepositSeen } | { ok: false; error: string }>)
    | null;
  depositPayLink: ((depositId: string, byUserId: string | null) => Promise<{ ok: true; link: { url: string; amount: number } } | { ok: false; error: string }>) | null;
  confirmDeposit: ((depositId: string) => Promise<DepositSeen | null>) | null;
  cancelDeposit:
    | ((input: { depositId: string; reason: string; noShow?: boolean; refund?: { throughGateway?: boolean }; userId: string }) => Promise<{ ok: true; refunded: number; kept: number } | { ok: false; error: string }>)
    | null;
};

/**
 * Filled now that session A's code is on this branch (6 Dec 2026 — Phase 0 A's walk-ins and deposits, imported when
 * called so neither side pulls the other in). Each part on its own: a missing one is simply not used.
 */
export const RESERVATION_HOOKS: ReservationHooks = {
  findOrCreateWalkIn: (input) => import("@/lib/walk-ins/server").then((m) => m.findOrCreateWalkIn(input)),
  createDeposit: (input) => import("@/lib/deposits/server").then((m) => m.createDeposit(input)),
  depositPayLink: (id, by) => import("@/lib/deposits/server").then((m) => m.depositPayLink(id, by)),
  confirmDeposit: (id) => import("@/lib/deposits/server").then((m) => m.confirmDeposit(id)),
  cancelDeposit: (input) => import("@/lib/deposits/server").then((m) => m.cancelDeposit(input)),
};

/** Deposits can be asked: a deposit can be made and paid by a link. */
export const depositsReady = () => !!(RESERVATION_HOOKS.createDeposit && RESERVATION_HOOKS.depositPayLink);
