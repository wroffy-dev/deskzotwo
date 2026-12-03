import { db } from "@/lib/db";
import { STILL_THERE } from "@/lib/contacts/left";
import { contactIdsByKey } from "@/lib/app/match";
import { publish } from "@/lib/chat/bus";

/**
 * A customer's call ringing on the business line, shown in Deskzo as it rings (owner, 3 Dec 2026 — "build the callerdesk
 * incoming call popup"; src/components/calls/incoming-call.tsx). CallerDesk's Live Call webhook says a call has started
 * and which member's phone it is ringing (src/app/api/telephony/callerdesk/[token]); its Call Report says it is over.
 *
 * Who is told: the member it rings, as Settings › Cloud calling links members to people; failing that — a group ringing,
 * a member nobody is linked to — the caller's account manager; failing that, whoever the line's missed calls go to.
 * Only people still active. The event carries the call's id alone and rides chat's live connection (src/lib/chat/bus.ts,
 * as the Customer inbox does): each screen asks who is calling as its own person (src/actions/call-popup.ts), so nobody
 * is shown a customer they couldn't open.
 */

type LiveCall = { id: string; connectionId: string; direction: string; state: string; agentUserId: string | null; customerKey: string | null };

/** The people a ringing call is shown to. */
export async function whoHearsCall(call: Omit<LiveCall, "id" | "state">): Promise<string[]> {
  if (call.direction !== "INBOUND") return [];
  const active = async (ids: (string | null | undefined)[]) => {
    const wanted = [...new Set(ids.filter((x): x is string => !!x))];
    if (!wanted.length) return [];
    return (await db.user.findMany({ where: { id: { in: wanted }, active: true }, select: { id: true } })).map((u) => u.id);
  };
  const agent = await active([call.agentUserId]);
  if (agent.length) return agent;
  if (call.customerKey) {
    const hits = await contactIdsByKey([call.customerKey]);
    if (hits.length) {
      const owners = await db.contact.findMany({
        where: { AND: [{ id: { in: hits.map((h) => h.id) } }, STILL_THERE, { company: { managedByResellerId: null } }] },
        select: { company: { select: { ownerUserId: true } } },
      });
      const managers = await active(owners.map((o) => o.company.ownerUserId));
      if (managers.length) return managers.slice(0, 3);
    }
  }
  const connection = await db.telephonyConnection.findUnique({ where: { id: call.connectionId }, select: { missedCallsUserId: true } });
  return active([connection?.missedCallsUserId]);
}

/** Tells the people a call concerns that it is ringing, or that it is over — its id only. Never throws. */
export async function announceCall(callId: string): Promise<string[]> {
  try {
    const call = await db.telephonyCall.findUnique({
      where: { id: callId },
      select: { id: true, connectionId: true, direction: true, state: true, agentUserId: true, customerKey: true },
    });
    if (!call) return [];
    const people = await whoHearsCall(call);
    if (people.length) await publish(people, { type: "call", callId: call.id, ...(call.state === "ENDED" ? { ended: true } : {}) });
    return people;
  } catch (err) {
    console.error("couldn't announce a call", err instanceof Error ? err.message : err);
    return [];
  }
}
