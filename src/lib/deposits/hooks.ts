import type { DepositView } from "@/lib/deposits/view";

/**
 * What happens when a deposit is paid, by the module that asked for it (Phase 0 A — src/lib/deposits/record.ts): keyed by
 * the deposit's `source.type`, run once after its payment is recorded — by link (the gateway's notice, the sweep, or
 * `confirmDeposit`) or by hand. A hook that throws is logged; the payment stands.
 *
 * Each entry imports its module when called, so this file never pulls a module in, nor makes an import cycle.
 */
export const DEPOSIT_PAID: Record<string, (deposit: DepositView) => Promise<void>> = {
  // A table or room booking's deposit (Phase 0 B): the reservation marked paid.
  reservation: async (d) => (await import("@/lib/reservations/deposits")).onDepositPaid(d),
  // A website order paid online (roadmap Phase 1 — src/lib/sites/site-orders.ts): the order marked paid.
  site_order: async (d) => (await import("@/lib/sites/site-orders")).onSiteOrderDepositPaid(d),
};
