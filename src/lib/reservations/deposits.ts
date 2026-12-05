import { db } from "@/lib/db";
import { workspaceClock } from "@/lib/time/workspace";
import { KIND_WORDS } from "@/lib/reservations/rules";
import { RESERVATION_HOOKS, type DepositSeen } from "@/lib/reservations/hooks";

/**
 * A reservation's deposit (owner, 5 Dec 2026 — "take a table booking with a deposit from its website"): asked through
 * Phase 0 A's deposits — money asked before there's an invoice, paid by a gateway link, refunded on its terms
 * (src/lib/reservations/hooks.ts). Asked only of a guest linked to a customer, once A's code is here; until then a page's
 * deposit is simply not asked. Nothing here fails the booking it's for.
 */

/** "Table for 4, Fri 12 Dec 2026, 8:00 pm" — what the gateway's page says the money is for. */
async function purposeOf(r: { partySize: number; startsAt: Date; resource: { kind: keyof typeof KIND_WORDS } | null; mode: "SLOT" | "NIGHTS"; nights: number | null }): Promise<string> {
  const clock = await workspaceClock();
  const what = r.resource ? KIND_WORDS[r.resource.kind].one : r.mode === "NIGHTS" ? "Room" : "Table";
  return r.mode === "NIGHTS" ? `${what} for ${r.partySize}, ${r.nights ?? 1} night${r.nights === 1 ? "" : "s"} from ${clock.date(r.startsAt)}` : `${what} for ${r.partySize}, ${clock.dateTime(r.startsAt)}`;
}

/** Asks a reservation's deposit: made on its guest's customer, with a link to pay it. Null when it can't be asked. */
export async function askDeposit(reservationId: string, amount: number, byUserId: string | null): Promise<{ amount: number; payUrl: string | null } | null> {
  const { createDeposit, depositPayLink } = RESERVATION_HOOKS;
  if (!createDeposit || !depositPayLink || !(amount > 0)) return null;
  const r = await db.reservation.findUnique({
    where: { id: reservationId },
    select: { id: true, companyId: true, contactId: true, partySize: true, startsAt: true, mode: true, nights: true, depositRef: true, resource: { select: { kind: true } } },
  });
  if (!r?.companyId || r.depositRef) return null;
  const made = await createDeposit({ companyId: r.companyId, contactId: r.contactId, amount, purpose: await purposeOf(r), source: { type: "reservation", id: r.id }, forAt: r.startsAt, byUserId });
  if (!made.ok) {
    console.warn(`[reservations] ${reservationId}: the deposit couldn't be asked — ${made.error}`);
    return null;
  }
  await db.reservation.update({ where: { id: r.id }, data: { depositDue: amount, depositRef: made.deposit.id } });
  const link = await depositPayLink(made.deposit.id, byUserId);
  return { amount, payUrl: link.ok ? link.link.url : null };
}

/** The link to pay a reservation's deposit now, when it's still owed. */
export async function depositLinkFor(reservationId: string): Promise<string | null> {
  const r = await db.reservation.findUnique({ where: { id: reservationId }, select: { depositRef: true, depositPaidAt: true } });
  if (!r?.depositRef || r.depositPaidAt || !RESERVATION_HOOKS.depositPayLink) return null;
  const link = await RESERVATION_HOOKS.depositPayLink(r.depositRef, null);
  return link.ok ? link.link.url : null;
}

/** For A's DEPOSIT_PAID (`reservation`): the deposit is paid, so the booking says so. Once, whichever way it was paid. */
export async function onDepositPaid(d: Pick<DepositSeen, "id" | "source" | "paidAt">): Promise<void> {
  if (d.source?.type !== "reservation") return;
  await db.reservation.updateMany({ where: { id: d.source.id, depositRef: d.id, depositPaidAt: null }, data: { depositPaidAt: d.paidAt ? new Date(d.paidAt) : new Date() } });
}

/** Asks the gateway now — the guest has come back from paying. */
export async function refreshDeposit(reservationId: string): Promise<void> {
  const r = await db.reservation.findUnique({ where: { id: reservationId }, select: { depositRef: true, depositPaidAt: true } });
  if (!r?.depositRef || r.depositPaidAt || !RESERVATION_HOOKS.confirmDeposit) return;
  const d = await RESERVATION_HOOKS.confirmDeposit(r.depositRef);
  if (d && d.state !== "requested" && d.state !== "cancelled" && d.paidAt) await onDepositPaid(d);
}

/** A cancelled reservation or a no-show: its deposit cancelled, and refunded as its terms say (through the gateway it came by). */
export async function dropDeposit(reservationId: string, reason: string, noShow: boolean, userId: string): Promise<{ refunded: number; kept: number } | null> {
  const r = await db.reservation.findUnique({ where: { id: reservationId }, select: { depositRef: true } });
  if (!r?.depositRef || !RESERVATION_HOOKS.cancelDeposit) return null;
  const done = await RESERVATION_HOOKS.cancelDeposit({ depositId: r.depositRef, reason, noShow, refund: { throughGateway: true }, userId });
  if (!done.ok) {
    console.warn(`[reservations] ${reservationId}: the deposit couldn't be cancelled — ${done.error}`);
    return null;
  }
  return { refunded: done.refunded, kept: done.kept };
}
