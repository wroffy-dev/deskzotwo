import type { TelephonyCall } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { phoneKey } from "@/lib/companies/duplicates";
import { PEOPLE_ONLY } from "@/lib/people";

/**
 * Who a customer's call to the business line is for (owner, 4 Dec 2026: "technical person receives the call card for
 * people calling on the tech number and sales people for the sales number" — separate numbers, and an IVR on one).
 * Settings › Cloud calling keeps the rules (`TelephonyRoute`): each names any of the number dialled, the IVR key
 * pressed and CallerDesk's call group, and a team. A call matches a rule when everything the rule names matches; the
 * rule naming the most wins, then the one listed first. No rule matching is as before: the account manager, then the
 * connection's missed-calls person.
 */

/** How many people one call's card may go to: a whole department rings, not a whole company. */
export const MAX_TEAM = 25;

export type RouteCriteria = { numberKey: string | null; keyPressed: string | null; callGroup: string | null; position: number };
export type CallFacts = Partial<Pick<TelephonyCall, "virtualNumber" | "keyPressed" | "callGroup">>;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The rule a call falls under, of those given — pure, for the check suite too. */
export function matchRoute<T extends RouteCriteria>(routes: T[], call: CallFacts): T | null {
  const dialled = call.virtualNumber ? phoneKey(call.virtualNumber) : null;
  let best: { route: T; score: number } | null = null;
  for (const route of routes) {
    let score = 0;
    if (route.numberKey) {
      if (route.numberKey !== dialled) continue;
      score += 1;
    }
    if (route.keyPressed) {
      if (!call.keyPressed || !same(route.keyPressed, call.keyPressed)) continue;
      score += 1;
    }
    if (route.callGroup) {
      if (!call.callGroup || !same(route.callGroup, call.callGroup)) continue;
      score += 1;
    }
    // A rule naming nothing matches nothing: it would take every call from the account managers.
    if (score === 0) continue;
    if (!best || score > best.score || (score === best.score && route.position < best.route.position)) best = { route, score };
  }
  return best?.route ?? null;
}

const routeSelect = {
  id: true,
  label: true,
  numberKey: true,
  keyPressed: true,
  callGroup: true,
  departmentId: true,
  userIds: true,
  accountManager: true,
  missedCallsUserId: true,
  position: true,
} as const;

export type CallRoute = { id: string; label: string; departmentId: string | null; userIds: string[]; accountManager: boolean; missedCallsUserId: string | null } & RouteCriteria;

/** The rule a call to this connection falls under — null where none does, or the workspace hasn't the rules yet. */
export async function routeFor(connectionId: string, call: CallFacts): Promise<CallRoute | null> {
  const routes = await db.telephonyRoute.findMany({ where: { connectionId }, select: routeSelect }).catch((err) => {
    if (notMigratedYet(err)) return [];
    throw err;
  });
  return matchRoute(routes, call);
}

/** The rule's team — its department's members and its people — still on the team, at most MAX_TEAM. */
export async function routeTeam(route: Pick<CallRoute, "departmentId" | "userIds">): Promise<string[]> {
  const or = [...(route.userIds.length ? [{ id: { in: route.userIds } }] : []), ...(route.departmentId ? [{ departmentId: route.departmentId }] : [])];
  if (!or.length) return [];
  const people = await db.user.findMany({ where: { active: true, ...PEOPLE_ONLY, OR: or }, select: { id: true }, orderBy: { name: "asc" }, take: MAX_TEAM });
  return people.map((p) => p.id);
}
