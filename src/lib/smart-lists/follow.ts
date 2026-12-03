import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { companyScope } from "@/lib/authz/company-scope";
import { buildWhere, type WorkbookFilters } from "@/lib/workspace/filters";
import { workspaceClock } from "@/lib/time/workspace";
import { tenantKey } from "@/lib/tenancy/cache";
import { notifyUser } from "@/lib/notify";
import { recordAudit } from "@/lib/audit";
import { automationUserId } from "@/lib/automation-user";

/**
 * How a company Smart List keeps up with its filters (owner, 30 Nov 2026: "can smart list be auto updating? like any new
 * companies added in companies with particular tag, lead of a product, or brand … let the admin decide while creating
 * the smart list").
 *
 * A company list was always live — it keeps its filters, not its results, so a company that comes to match joins it the
 * next time it is opened. What the builder now decides, on the list's own screen:
 *
 *   · Live or fixed. Fixed keeps the companies that match when it is saved (pinned, as a company added by hand is —
 *     `WorkbookPinnedRow`); companies that match later don't join. Saving a fixed list again pins what matches then too;
 *     nothing is taken off by a save — a company comes off by hand. `listMembersWhere` reads it.
 *   · Tell me when companies join: each morning the builder is told which companies newly match (`WorkbookMemberSeen`
 *     holds what they were last told of; the first look only remembers, so switching it on tells nothing of the past).
 *   · A calling activity, started from a live list, can keep adding new matches: each hour, companies that newly match
 *     — within the account the activity's starter, the list's builder, may see, as when it started — join the callers'
 *     queues, each to whoever has the fewest left to call (their own account manager first, where the activity goes by
 *     account owner), and the callers are told.
 *
 * Server only. A workspace not migrated yet reads every list as live, telling nobody.
 */

export type ListFollow = { fixed: boolean; keepCalling: boolean; notifyNew: boolean; fixedAt: Date | null };
export const LIVE: ListFollow = { fixed: false, keepCalling: false, notifyNew: false, fixedAt: null };

/** The most companies a fixed list pins at a save — beyond it, narrow the filters. */
export const FIXED_MAX = 20_000;
/** The most companies a list is watched over for "tell me when companies join". */
const WATCH_MAX = 50_000;
/** How often a calling activity's queue is topped up. */
const CALL_EVERY_MS = 60 * 60_000;
/** The workspace hour the morning note goes from. */
const MORNING_HOUR = 9;

export async function followOf(workbookId: string): Promise<ListFollow> {
  try {
    const row = await db.workbookFollow.findUnique({ where: { workbookId }, select: { fixed: true, keepCalling: true, notifyNew: true, fixedAt: true } });
    return row ?? LIVE;
  } catch (err) {
    if (notMigratedYet(err)) return LIVE;
    // Asked on every read of a list (`listMembersWhere`): a process still holding a Prisma client generated before
    // 20261232800000_smart_list_follow — a dev server not yet restarted — has no such delegate (a TypeError from this one
    // query), and reads every list as live rather than failing every Smart List page.
    if (err instanceof TypeError) return LIVE;
    throw err;
  }
}

/** Whether a list is fixed — for `listMembersWhere`, on every read of a list. */
export async function isFixedList(workbookId: string): Promise<boolean> {
  return (await followOf(workbookId)).fixed;
}

/** The companies the filters bring for `userId` — within what they may see — as ids, at most `max` + 1. */
async function matching(userId: string, filters: WorkbookFilters, max: number): Promise<string[]> {
  const rows = await db.company.findMany({
    where: { AND: [await companyScope(userId), buildWhere(filters ?? {}, await workspaceClock())] },
    select: { id: true },
    orderBy: { id: "asc" },
    take: max + 1,
  });
  return rows.map((r) => r.id);
}

/**
 * Saves how a list follows its filters, after the list itself is saved. `fixed` pins what matches now for `userId` (the
 * one saving); switching "tell me" on remembers what is in it now, so only later arrivals are told. The caller has
 * checked who may change the list. A workspace not migrated yet keeps every list live, and is told so.
 */
export async function saveFollow(
  workbookId: string,
  wanted: { fixed: boolean; notifyNew: boolean },
  userId: string,
  filters: WorkbookFilters,
): Promise<{ ok: true; pinned: number } | { ok: false; error: string }> {
  let before: ListFollow;
  try {
    before = await followOf(workbookId);
    await db.workbookFollow.findFirst({ select: { workbookId: true } });
  } catch (err) {
    if (notMigratedYet(err)) return wanted.fixed || wanted.notifyNew ? { ok: false, error: "This workspace is still being updated for fixed lists. The list was saved as a live one; try again in a few minutes." } : { ok: true, pinned: 0 };
    throw err;
  }
  const workbook = await db.workbook.findUnique({ where: { id: workbookId }, select: { mode: true, ownerUserId: true } });
  if (!workbook) return { ok: false, error: "That list no longer exists." };
  // A list of rows of its own holds no companies, and a calling activity's companies are already its own.
  if (workbook.mode === "ROWS") return { ok: true, pinned: 0 };

  let pinned = 0;
  if (wanted.fixed && workbook.mode === "LIST") {
    const ids = await matching(userId, filters, FIXED_MAX);
    if (ids.length > FIXED_MAX) {
      return { ok: false, error: `A fixed list keeps up to ${FIXED_MAX.toLocaleString("en-IN")} companies, and these filters match more. Narrow them, or keep the list live.` };
    }
    const made = await db.workbookPinnedRow.createMany({ data: ids.map((companyId) => ({ workbookId, companyId, addedByUserId: userId })), skipDuplicates: true });
    pinned = made.count;
  }
  const fixed = wanted.fixed && workbook.mode === "LIST";
  const keepCalling = before.keepCalling;
  if (!fixed && !wanted.notifyNew && !keepCalling) {
    await db.workbookFollow.deleteMany({ where: { workbookId } });
  } else {
    await db.workbookFollow.upsert({
      where: { workbookId },
      create: { workbookId, fixed, fixedAt: fixed ? new Date() : null, notifyNew: wanted.notifyNew },
      update: { fixed, fixedAt: fixed ? (before.fixed ? before.fixedAt : new Date()) : null, notifyNew: wanted.notifyNew },
    });
  }
  // Switched on now: what is in it now is remembered, so the first note tells only of companies that join after.
  if (wanted.notifyNew && !before.notifyNew) await rememberMembers(workbookId, workbook.ownerUserId, { reset: true });
  if (!wanted.notifyNew && before.notifyNew) await db.workbookMemberSeen.deleteMany({ where: { workbookId } });
  return { ok: true, pinned };
}

/** Why a list can't be saved with this choice — asked before the list itself is saved, so a refusal leaves nothing half-done. */
export async function followRefusal(userId: string, wanted: { fixed: boolean; notifyNew: boolean }, filters: WorkbookFilters): Promise<string | null> {
  if (!wanted.fixed && !wanted.notifyNew) return null;
  try {
    await db.workbookFollow.findFirst({ select: { workbookId: true } });
  } catch (err) {
    if (notMigratedYet(err)) return "This workspace is still being updated for fixed lists and new-company notes. Save it as a live list, or try again in a few minutes.";
    throw err;
  }
  if (wanted.fixed && (await matching(userId, filters, FIXED_MAX)).length > FIXED_MAX) {
    return `A fixed list keeps up to ${FIXED_MAX.toLocaleString("en-IN")} companies, and these filters match more. Narrow them, or keep the list live.`;
  }
  return null;
}

/** Sets whether a calling activity keeps adding new matches. The caller has checked who may. */
export async function setKeepCalling(workbookId: string, on: boolean): Promise<void> {
  try {
    if (on) {
      await db.workbookFollow.upsert({ where: { workbookId }, create: { workbookId, keepCalling: true, calledAt: new Date() }, update: { keepCalling: true, calledAt: new Date() } });
    } else {
      await db.workbookFollow.updateMany({ where: { workbookId }, data: { keepCalling: false } });
    }
  } catch (err) {
    if (!notMigratedYet(err)) throw err;
  }
}

/** The companies in the list for its builder now, as ids — what "tell me" compares against. */
async function membersNow(workbookId: string, ownerUserId: string): Promise<string[] | null> {
  const { listMembersWhere } = await import("@/lib/smart-lists/membership");
  const wb = await db.workbook.findUnique({ where: { id: workbookId }, select: { filters: true } });
  if (!wb) return null;
  const where = await listMembersWhere(ownerUserId, workbookId, (wb.filters ?? {}) as WorkbookFilters);
  const rows = await db.company.findMany({ where, select: { id: true }, orderBy: { id: "asc" }, take: WATCH_MAX });
  return rows.map((r) => r.id);
}

/** Remembers who is in the list now; the companies new since the last time, unless `reset`. */
async function rememberMembers(workbookId: string, ownerUserId: string, opts: { reset?: boolean } = {}): Promise<string[]> {
  const now = await membersNow(workbookId, ownerUserId);
  if (!now) return [];
  const seen = new Set((await db.workbookMemberSeen.findMany({ where: { workbookId }, select: { companyId: true } })).map((r) => r.companyId));
  const current = new Set(now);
  const fresh = now.filter((id) => !seen.has(id));
  const gone = [...seen].filter((id) => !current.has(id));
  if (fresh.length) await db.workbookMemberSeen.createMany({ data: fresh.map((companyId) => ({ workbookId, companyId })), skipDuplicates: true });
  // A company that left and comes back is told again.
  if (gone.length) await db.workbookMemberSeen.deleteMany({ where: { workbookId, companyId: { in: gone } } });
  return opts.reset ? [] : fresh;
}

/** Each morning: the builder of each list that asked is told which companies newly joined. Returns how many lists told. */
export async function tellNewMatches(now: Date = new Date()): Promise<number> {
  const clock = await workspaceClock();
  const today = clock.dateKey(now);
  if (clock.parts(now).hour < MORNING_HOUR) return 0;
  const due = await db.workbookFollow.findMany({ where: { notifyNew: true, OR: [{ notifiedOn: null }, { notifiedOn: { not: today } }] }, select: { workbookId: true } });
  let told = 0;
  for (const { workbookId } of due) {
    // Claimed for the day first: two heartbeats never tell twice.
    const claimed = await db.workbookFollow.updateMany({ where: { workbookId, notifyNew: true, OR: [{ notifiedOn: null }, { notifiedOn: { not: today } }] }, data: { notifiedOn: today } });
    if (claimed.count !== 1) continue;
    const wb = await db.workbook.findUnique({ where: { id: workbookId }, select: { name: true, ownerUserId: true, mode: true } });
    if (!wb || wb.mode === "ROWS") continue;
    const fresh = await rememberMembers(workbookId, wb.ownerUserId);
    if (!fresh.length) continue;
    const names = await db.company.findMany({ where: { id: { in: fresh.slice(0, 5) } }, select: { name: true }, orderBy: { name: "asc" } });
    const more = fresh.length - names.length;
    await notifyUser({
      userId: wb.ownerUserId,
      type: "SMART_LIST_NEW_MATCHES",
      title: `${fresh.length} ${fresh.length === 1 ? "company" : "companies"} joined ${wb.name}`,
      message: `${names.map((n) => n.name).join(", ")}${more > 0 ? ` and ${more} more` : ""} now match the list's filters.`,
      link: `/smart-lists/${workbookId}`,
    });
    told += 1;
  }
  return told;
}

/**
 * Each hour: a calling activity that keeps adding takes the companies that newly match into its callers' queues. Returns
 * how many companies were added in all.
 */
export async function topUpCallingLists(now: Date = new Date()): Promise<number> {
  const due = await db.workbookFollow.findMany({
    where: { keepCalling: true, OR: [{ calledAt: null }, { calledAt: { lt: new Date(now.getTime() - CALL_EVERY_MS) } }] },
    select: { workbookId: true },
  });
  let added = 0;
  for (const { workbookId } of due) {
    await db.workbookFollow.update({ where: { workbookId }, data: { calledAt: now } });
    added += await topUpOne(workbookId, now);
  }
  return added;
}

/** One calling activity's top-up. Exported for the check. */
export async function topUpOne(workbookId: string, now: Date = new Date()): Promise<number> {
  const wb = await db.workbook.findUnique({
    where: { id: workbookId },
    select: { id: true, name: true, mode: true, filters: true, ownerUserId: true, allocationMethod: true, dueAt: true, assignees: { select: { userId: true, user: { select: { active: true } } } } },
  });
  if (!wb || wb.mode !== "COLD_CALLING") return 0;
  // A deadline that has passed: the activity is over, and nothing more joins it.
  if (wb.dueAt && wb.dueAt.getTime() < (await workspaceClock()).calendarDate(now).getTime()) return 0;
  const callers = wb.assignees.filter((a) => a.user.active).map((a) => a.userId);
  if (!callers.length) return 0;

  const ids = await matching(wb.ownerUserId, (wb.filters ?? {}) as WorkbookFilters, FIXED_MAX);
  const have = new Set((await db.workbookRecord.findMany({ where: { workbookId }, select: { companyId: true } })).map((r) => r.companyId));
  const fresh = ids.filter((id) => !have.has(id)).slice(0, 500);
  if (!fresh.length) return 0;
  const owners = new Map((await db.company.findMany({ where: { id: { in: fresh } }, select: { id: true, ownerUserId: true } })).map((c) => [c.id, c.ownerUserId]));

  // Who has the fewest left to call takes the next; each new one at the end of its caller's queue.
  const left = new Map<string, number>(callers.map((id) => [id, 0]));
  const last = new Map<string, number>(callers.map((id) => [id, -1]));
  for (const r of await db.workbookRecord.findMany({ where: { workbookId, assignedToUserId: { in: callers } }, select: { assignedToUserId: true, status: true, sortOrder: true } })) {
    const id = r.assignedToUserId!;
    if (r.status === "PENDING") left.set(id, (left.get(id) ?? 0) + 1);
    last.set(id, Math.max(last.get(id) ?? -1, r.sortOrder));
  }
  const given = new Map<string, number>();
  const rows = fresh.map((companyId) => {
    const owner = owners.get(companyId);
    const userId =
      wb.allocationMethod === "BY_ACCOUNT_OWNER" && owner && left.has(owner) ? owner : [...left.entries()].sort((a, b) => a[1] - b[1] || callers.indexOf(a[0]) - callers.indexOf(b[0]))[0]![0];
    left.set(userId, (left.get(userId) ?? 0) + 1);
    const sortOrder = (last.get(userId) ?? -1) + 1;
    last.set(userId, sortOrder);
    given.set(userId, (given.get(userId) ?? 0) + 1);
    return { workbookId, companyId, assignedToUserId: userId, sortOrder };
  });
  const made = await db.workbookRecord.createMany({ data: rows, skipDuplicates: true });
  if (!made.count) return 0;
  for (const [userId, count] of given) {
    await notifyUser({
      userId,
      type: "TASK_ASSIGNED",
      title: `${count} more to call in ${wb.name}`,
      message: `${count === 1 ? "A company" : `${count} companies`} newly matched the list and joined your calling queue.`,
      link: `/smart-lists/${workbookId}/call`,
    });
  }
  await recordAudit({
    userId: await automationUserId(),
    action: "UPDATE",
    entityType: "Workbook",
    entityId: workbookId,
    entityLabel: `${made.count} newly matching ${made.count === 1 ? "company" : "companies"} added to the calling activity ${wb.name}`,
  });
  return made.count;
}

const lastRun = new Map<string, number>();

/** The heartbeat's part (src/lib/marketing/heartbeat.ts): at most every ten minutes a workspace. Never throws. */
export async function runSmartListFollow(now: Date = new Date()): Promise<void> {
  try {
    const key = await tenantKey().catch(() => "default");
    if (now.getTime() - (lastRun.get(key) ?? 0) < 10 * 60_000) return;
    lastRun.set(key, now.getTime());
    await topUpCallingLists(now);
    await tellNewMatches(now);
  } catch (err) {
    if (!notMigratedYet(err)) console.error("[smart-lists] keeping lists up to date failed", err instanceof Error ? err.message : err);
  }
}
