import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { notifyUser } from "@/lib/notify";
import { notMigratedYet } from "@/lib/not-migrated";
import { tokenHash } from "@/lib/portal/link-token";
import { dataUrlOrNull } from "@/lib/storage/files";
import { workspaceClock } from "@/lib/time/workspace";

/**
 * A visitor signing themselves out (owner, 30 Nov 2026: "Leaving? Sign out" on the reception tablet, and "the welcome
 * email with the sign-out link"; reception still signs anybody out from the visitor cards, src/actions/visitor.ts).
 *
 *   · At the tablet: their badge number, or the phone they signed in with, finds today's visit — only a visit from
 *     today, still in the building, and only when exactly one matches. What comes back is the least that says "is this
 *     you?": the photo they were taken with, first name and initial, badge, time in, who they came to see (first name
 *     and initial). Never the phone, email, company or note — the tablet is in a lobby. Wrong numbers count against the
 *     desk's lock (src/lib/visitors/invite-code.ts `lookupThrottle`), so badge numbers can't be stepped through.
 *   · By the link: the welcome email at sign-in carries a one-time link, kept only as its hash, good for that visit on
 *     the day it began and spent when used.
 *
 * Either way the visit is closed as reception's "Sign out" closes it — with nobody's name on it — and marked as
 * signed out at the tablet or by the link (VisitorExit.via). The person they came to see is told they've left.
 *
 * VisitorExit is its own table; a workspace not migrated yet has no link and no self sign-out, and nothing else changes.
 */

export type LeaveVia = "TABLET" | "LINK";

/** What "is this you?" shows. */
export type LeavingView = { entryId: string; shortName: string; firstName: string; badgeNo: number | null; checkedInAt: Date; hostShort: string | null; photo: string | null };

/** "Rohit Bhardwaj" → "Rohit B." */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? "";
  return `${parts[0]} ${parts[parts.length - 1]![0]!.toUpperCase()}.`;
}

/** The start of today on the workspace's clock. */
async function startOfToday(now = new Date()): Promise<Date> {
  const clock = await workspaceClock();
  return clock.startOfDay(clock.today(now)) ?? new Date(now.getTime() - 86_400_000);
}

/**
 * Today's visit, still in the building, that the typed number names: a badge number (1–4 digits) or the phone signed in
 * with (7 digits or more, compared by its last ten). One match, its id; several, "many"; none, null.
 */
export async function matchLeaving(query: string, now = new Date()): Promise<string | "many" | null> {
  const digits = String(query ?? "").replace(/\D/g, "").slice(0, 20);
  if (!digits) return null;
  const since = await startOfToday(now);
  const inside = await db.visitorEntry.findMany({ where: { status: "IN", checkedInAt: { gte: since } }, select: { id: true, badgeNo: true, phone: true }, take: 500 });
  let found: { id: string }[] = [];
  if (digits.length <= 4) found = inside.filter((e) => e.badgeNo !== null && e.badgeNo === Number(digits));
  else if (digits.length >= 7) {
    const tail = digits.slice(-10);
    found = inside.filter((e) => e.phone.replace(/\D/g, "").slice(-10) === tail);
  }
  if (found.length === 1) return found[0]!.id;
  return found.length > 1 ? "many" : null;
}

/** The "is this you?" card for a visit. */
export async function leavingView(entryId: string): Promise<LeavingView | null> {
  const e = await db.visitorEntry.findUnique({
    where: { id: entryId },
    select: { id: true, name: true, badgeNo: true, checkedInAt: true, photoDataUrl: true, host: { select: { name: true } }, department: { select: { name: true } } },
  });
  if (!e) return null;
  return {
    entryId: e.id,
    shortName: shortName(e.name),
    firstName: e.name.trim().split(/\s+/)[0] ?? e.name,
    badgeNo: e.badgeNo,
    checkedInAt: e.checkedInAt,
    hostShort: e.host ? shortName(e.host.name) : e.department?.name ?? null,
    photo: await dataUrlOrNull(e.photoDataUrl).catch(() => null),
  };
}

export type SignedOut = { ok: true; firstName: string; at: Date; hostShort: string | null } | { ok: false; error: string };

/**
 * The visit closed by the visitor themselves — once: a second press, or reception closing it first, is told so. The
 * host is told they've left.
 */
export async function signVisitOut(entryId: string, via: LeaveVia, now = new Date()): Promise<SignedOut> {
  const closed = await db.visitorEntry.updateMany({ where: { id: entryId, status: "IN" }, data: { status: "OUT", checkedOutAt: now, closedById: null } });
  const entry = await db.visitorEntry.findUnique({ where: { id: entryId }, select: { name: true, hostUserId: true, host: { select: { name: true } }, kiosk: { select: { name: true } } } });
  if (!entry) return { ok: false, error: "That visit isn't there any more. Please ask at the desk." };
  if (closed.count === 0) return { ok: false, error: "You're already signed out. Thank you for visiting." };
  await db.visitorExit
    .upsert({ where: { entryId }, create: { entryId, via }, update: { via } })
    .catch((err: unknown) => {
      if (!notMigratedYet(err)) throw err;
    });
  if (entry.hostUserId) {
    await notifyUser({
      userId: entry.hostUserId,
      type: "VISITOR_ARRIVED",
      title: `${entry.name} has left`,
      message: via === "TABLET" ? `Signed out at ${entry.kiosk?.name ?? "reception"}` : "Signed out from the link in their welcome email",
      link: "/visitors",
    }).catch(() => undefined);
  }
  return { ok: true, firstName: entry.name.trim().split(/\s+/)[0] ?? entry.name, at: now, hostShort: entry.host ? shortName(entry.host.name) : null };
}

// ─── The link ─────────────────────────────────────────────────────────────────────────────────────

/** A one-time sign-out link's token for a visit, kept only as its hash; null where the workspace isn't migrated yet. */
export async function issueLeaveLink(entryId: string): Promise<string | null> {
  const token = randomBytes(24).toString("base64url");
  try {
    await db.visitorExit.upsert({ where: { entryId }, create: { entryId, tokenHash: tokenHash(token) }, update: { tokenHash: tokenHash(token) } });
    return token;
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

export type LinkVisit = { state: "open"; view: LeavingView } | { state: "done"; firstName: string } | { state: "gone" };

/**
 * What a sign-out link opens to: the visit, while it is today's and still in the building; "done" once it has been
 * closed; "gone" for a link that isn't one, or a visit from an earlier day. Nothing says which of those a wrong token is.
 */
export async function visitForLink(token: string, now = new Date()): Promise<LinkVisit & { entryId?: string }> {
  if (!token || token.length < 20 || token.length > 100) return { state: "gone" };
  const exit = await db.visitorExit
    .findUnique({ where: { tokenHash: tokenHash(token) }, select: { entryId: true, entry: { select: { status: true, checkedInAt: true, name: true } } } })
    .catch(() => null);
  if (!exit) return { state: "gone" };
  if (exit.entry.status !== "IN") return { state: "done", firstName: exit.entry.name.trim().split(/\s+/)[0] ?? "" };
  if (exit.entry.checkedInAt < (await startOfToday(now))) return { state: "gone" };
  const view = await leavingView(exit.entryId);
  return view ? { state: "open", view, entryId: exit.entryId } : { state: "gone" };
}

/** The link used: the visit signed out, and the link spent. */
export async function signOutByLink(token: string, now = new Date()): Promise<SignedOut> {
  const found = await visitForLink(token, now);
  if (found.state === "done") return { ok: false, error: "You're already signed out. Thank you for visiting." };
  if (found.state !== "open" || !found.entryId) return { ok: false, error: "This link has run out. Please sign out at reception." };
  return signVisitOut(found.entryId, "LINK", now);
}

/** How each of these visits was signed out by the visitor, for the visitor book; none before the migration. */
export async function exitsOf(entryIds: string[]): Promise<Map<string, LeaveVia>> {
  if (!entryIds.length) return new Map();
  const rows = await db.visitorExit.findMany({ where: { entryId: { in: entryIds }, via: { not: null } }, select: { entryId: true, via: true } }).catch(() => []);
  return new Map(rows.filter((r) => r.via === "TABLET" || r.via === "LINK").map((r) => [r.entryId, r.via as LeaveVia]));
}
