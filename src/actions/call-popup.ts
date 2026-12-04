"use server";

import { db } from "@/lib/db";
import { requireModuleUser } from "@/lib/modules-access";
import { isModuleEnabled } from "@/actions/module";
import { contactMasker } from "@/lib/contacts/masking";
import { callerCard, maskMatchNames, matchNumbers, numberKey, type CallerCard } from "@/lib/app/match";
import { mayHearCall } from "@/lib/telephony/live";

/**
 * Who is calling, for the pop-up a ringing call opens (owner, 3 Dec 2026 — src/components/calls/incoming-call.tsx;
 * src/lib/telephony/live.ts). Only for the people the call was shown to; the caller as they may see them — a contact
 * they can open, their name and number masked as their lists mask them — else just the number.
 */

export type IncomingCall = {
  id: string;
  state: "LIVE" | "ENDED";
  answered: boolean;
  startedAt: string;
  number: string;
  /** Who it is, when it is somebody this person may see. */
  card: CallerCard | null;
  /** Answered on this person's own phone. */
  mine: boolean;
  /**
   * Answered by somebody else, by name (owner, 4 Dec 2026): a call that rang several people at once tells the others who
   * took it, and their card stops ringing.
   */
  takenBy: string | null;
};

export async function incomingCall(callId: string): Promise<IncomingCall | null> {
  const user = await requireModuleUser("calls");
  if (!(await isModuleEnabled("calls")) || typeof callId !== "string") return null;
  const call = await db.telephonyCall.findUnique({
    where: { id: callId },
    select: {
      id: true,
      connectionId: true,
      direction: true,
      state: true,
      agentUserId: true,
      customerKey: true,
      customerNumber: true,
      virtualNumber: true,
      keyPressed: true,
      callGroup: true,
      startedAt: true,
      answeredAt: true,
      outcome: true,
      agentName: true,
      agentUser: { select: { name: true } },
    },
  });
  if (!call || call.direction !== "INBOUND" || call.state === "REQUESTED") return null;
  if (!(await mayHearCall(call, user.id))) return null;
  const answered = !!call.answeredAt || call.outcome === "CONNECTED";
  const mine = answered && call.agentUserId === user.id;

  const key = numberKey(call.customerNumber);
  const match = key ? (await maskMatchNames(user.id, await matchNumbers(user.id, [call.customerNumber]))).get(key) : undefined;
  let number = call.customerNumber;
  if (match) {
    const m = await contactMasker(user.id, "list", [match.contact.id]);
    number = m.present(match.contact.id, "phone", call.customerNumber) ?? "";
  }
  return {
    id: call.id,
    state: call.state === "ENDED" ? "ENDED" : "LIVE",
    answered,
    startedAt: call.startedAt.toISOString(),
    number,
    card: match ? await callerCard(user.id, match) : null,
    mine,
    takenBy: answered && !mine ? (call.agentUser?.name ?? call.agentName ?? "a colleague") : null,
  };
}
