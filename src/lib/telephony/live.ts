import { db } from "@/lib/db";
import { STILL_THERE } from "@/lib/contacts/left";
import { contactIdsByKey } from "@/lib/app/match";
import { publish } from "@/lib/chat/bus";
import { notMigratedYet } from "@/lib/not-migrated";
import { routeFor, routeTeam, type CallFacts } from "@/lib/telephony/routes";

/**
 * A customer's call ringing on the business line, shown in Deskzo as it rings (owner, 3 Dec 2026 — "build the callerdesk
 * incoming call popup"; src/components/calls/incoming-call.tsx). CallerDesk's Live Call webhook says a call has started
 * and which member's phone it is ringing (src/app/api/telephony/callerdesk/[token]); its Call Report says it is over.
 *
 * Who is told:
 *   1. the member it rings, as Settings › Cloud calling links members to people;
 *   2. failing that — a group ringing, a member nobody is linked to — by the rule for the number dialled, the IVR key
 *      or the call group (owner, 4 Dec 2026; src/lib/telephony/routes.ts): the caller's account manager where the rule
 *      allows it (where no rule matches, as before), else the rule's team;
 *   3. failing that, the rule's missed-calls person, else the line's.
 * Only people still active.
 *
 * Everybody told is kept on the call (`shownTo`, owner, 4 Dec 2026): when several are rung at once — one webhook per
 * member, the call's member changing each time — every one of them hears when it is answered or over, not only the last.
 *
 * The event carries the call's id alone and rides chat's live connection (src/lib/chat/bus.ts, as the Customer inbox
 * does): each screen asks who is calling as its own person (src/actions/call-popup.ts), so nobody is shown a customer
 * they couldn't open.
 */

type HeardCall = { connectionId: string; direction: string; agentUserId: string | null; customerKey: string | null } & CallFacts;

const active = async (ids: (string | null | undefined)[]) => {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return [];
  const found = new Set((await db.user.findMany({ where: { id: { in: wanted }, active: true }, select: { id: true } })).map((u) => u.id));
  return wanted.filter((id) => found.has(id));
};

/** The caller's account managers — at most three. */
async function accountManagers(customerKey: string): Promise<string[]> {
  const hits = await contactIdsByKey([customerKey]);
  if (!hits.length) return [];
  const owners = await db.contact.findMany({
    where: { AND: [{ id: { in: hits.map((h) => h.id) } }, STILL_THERE, { company: { managedByResellerId: null } }] },
    select: { company: { select: { ownerUserId: true } } },
  });
  return (await active(owners.map((o) => o.company.ownerUserId))).slice(0, 3);
}

/** The people a ringing call is shown to now. */
export async function whoHearsCall(call: HeardCall): Promise<string[]> {
  if (call.direction !== "INBOUND") return [];
  const agent = await active([call.agentUserId]);
  if (agent.length) return agent;
  const route = await routeFor(call.connectionId, call);
  if (call.customerKey && (route?.accountManager ?? true)) {
    const managers = await accountManagers(call.customerKey);
    if (managers.length) return managers;
  }
  if (route) {
    const team = await active(await routeTeam(route));
    if (team.length) return team;
  }
  if (route?.missedCallsUserId) {
    const person = await active([route.missedCallsUserId]);
    if (person.length) return person;
  }
  const connection = await db.telephonyConnection.findUnique({ where: { id: call.connectionId }, select: { missedCallsUserId: true } });
  return active([connection?.missedCallsUserId]);
}

/** Everybody the call has been shown to — empty where the workspace hasn't the column yet. */
async function shownSoFar(callId: string): Promise<string[]> {
  const row = await db.telephonyCall.findUnique({ where: { id: callId }, select: { shownTo: true } }).catch((err) => {
    if (notMigratedYet(err)) return null;
    throw err;
  });
  return row?.shownTo ?? [];
}

/** Whether this person may see the call's card: it was shown to them, or would be now. */
export async function mayHearCall(call: HeardCall & { id: string }, userId: string): Promise<boolean> {
  if ((await shownSoFar(call.id)).includes(userId)) return true;
  return (await whoHearsCall(call)).includes(userId);
}

/** Tells the people a call concerns that it is ringing, answered, or over — its id only. Never throws. */
export async function announceCall(callId: string): Promise<string[]> {
  try {
    const call = await db.telephonyCall.findUnique({
      where: { id: callId },
      select: { id: true, connectionId: true, direction: true, state: true, agentUserId: true, customerKey: true, virtualNumber: true, keyPressed: true, callGroup: true },
    });
    if (!call) return [];
    const before = await shownSoFar(call.id);
    const people = [...new Set([...before, ...(await whoHearsCall(call))])];
    if (people.length > before.length) {
      await db.telephonyCall.update({ where: { id: call.id }, data: { shownTo: people }, select: { id: true } }).catch((err) => {
        if (!notMigratedYet(err)) throw err;
      });
    }
    if (people.length) await publish(people, { type: "call", callId: call.id, ...(call.state === "ENDED" ? { ended: true } : {}) });
    return people;
  } catch (err) {
    console.error("couldn't announce a call", err instanceof Error ? err.message : err);
    return [];
  }
}
