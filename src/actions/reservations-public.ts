"use server";

import { headers } from "next/headers";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { clientIpFrom } from "@/lib/client-ip";
import { publicReservationPage, reserve, type PublicReservationPage, type ReserveInput, type Reserved } from "@/lib/reservations/server";
import { cancelReservationByGuest, managedReservation, moveReservation, type ManagedReservation } from "@/lib/reservations/manage";
import type { ActionResult } from "@/actions/company";

/**
 * A reservation page's own actions, for a guest with no account here (src/lib/reservations): the times free for their
 * party, and reserving one — then their own link to see, move or cancel it. Open while the workspace has the
 * Reservations module installed. As booking pages: no CAPTCHA; a field a person never sees, and a page answered faster
 * than anybody reads it, are thanked and dropped; how many one address, one page and one phone may make is counted.
 */

const CLOSED = "This page isn't taking reservations.";

export async function reservationTimes(slug: string, party?: number, nights?: number): Promise<PublicReservationPage | null> {
  if (!(await moduleAvailableForTenant("reservations"))) return null;
  return publicReservationPage(String(slug ?? ""), party, nights);
}

export async function makeReservation(slug: string, input: ReserveInput & { website?: string; elapsedMs?: number }): Promise<ActionResult<Reserved>> {
  if (!(await moduleAvailableForTenant("reservations"))) return { ok: false, error: CLOSED };
  const given = input && typeof input === "object" ? input : ({} as typeof input);
  if (given.website || (typeof given.elapsedMs === "number" && given.elapsedMs < 2000)) {
    return { ok: true, data: { ref: "", status: "BOOKED", when: "", party: 0, resource: null, manage: "", payUrl: null, deposit: null } };
  }
  const source = clientIpFrom(await headers());
  const made = await reserve(String(slug ?? ""), given, source);
  if (!made.ok) return made;
  const { ok: _ok, ...data } = made;
  void _ok;
  return { ok: true, data };
}

export async function myReservation(token: string): Promise<ManagedReservation | null> {
  if (!(await moduleAvailableForTenant("reservations"))) return null;
  return managedReservation(String(token ?? ""));
}

export async function changeMyReservation(token: string, input: { start?: string; day?: string; nights?: number; party?: number }): Promise<ActionResult<{ when: string }>> {
  if (!(await moduleAvailableForTenant("reservations"))) return { ok: false, error: CLOSED };
  const moved = await moveReservation(String(token ?? ""), input ?? {});
  return moved.ok ? { ok: true, data: { when: moved.when } } : moved;
}

export async function cancelMyReservation(token: string, reason?: string): Promise<ActionResult<null>> {
  if (!(await moduleAvailableForTenant("reservations"))) return { ok: false, error: CLOSED };
  const done = await cancelReservationByGuest(String(token ?? ""), String(reason ?? ""));
  return done.ok ? { ok: true, data: null } : done;
}
