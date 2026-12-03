import type { NotificationType } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { notificationLabel } from "@/lib/notifications/catalogue";
import { workspaceClock } from "@/lib/time/workspace";

/**
 * Notifications that need you, apart from those that only tell you something (owner, 29 Nov 2026 — "so many
 * notifications which gets lost"). The bell shows them as Needs you, Updates and Done:
 *
 *   · **Needs you** — something waits on this person: a request to answer, an approval, a mention, work given to them,
 *     a draft to send, a booking. It stays until it is done (archived) or snoozed, and only these ring the bell's count.
 *     Kept to the last 14 days, so a backlog from before this doesn't bury today.
 *   · **Updates** — everything else: read once, and they fade.
 *   · **Done** — archived in the last 30 days.
 *
 * A kind someone chose for the **morning summary** arrives already read, and each morning from nine (the workspace's
 * clock) one summary says how many of each came in the day before.
 */

/** Kinds that always wait on somebody. */
const NEEDS_YOU_TYPES = new Set<NotificationType>([
  "CALLBACK_DUE",
  "TASK_ASSIGNED",
  "TASK_OVERDUE",
  "LEAD_ASSIGNED",
  "TICKET_ASSIGNED",
  "TICKET_SLA_OVERDUE",
  "PORTAL_REQUEST",
  "FORM_RESPONSE",
  "EXPENSE_SUBMITTED",
  "LEAVE_REQUESTED",
  "RESIGNATION_SUBMITTED",
  "REVIEW_STARTED",
  "REVIEW_SELF_SUBMITTED",
  "COURSE_ASSIGNED",
  "LOAN_REQUESTED",
  "REGULARISATION_REQUESTED",
  "ATTENDANCE_EXCEPTION_REQUESTED",
  "SURVEY_ASSIGNED",
  "VISITOR_ARRIVED",
  "DOCUMENT_APPROVAL_REQUESTED",
  "PAYMENT_PROMISE_BROKEN",
  "PAYMENT_FOLLOW_UP_DUE",
  "CHAT_MENTION",
  "WORKFLOW_PAUSED",
  "REPORT_ACCESS_REQUESTED",
  "SMART_LIST_SUBMISSION",
  "DESK_REQUEST_NEW",
  "DESK_REQUEST_OVERDUE",
  "DESK_REQUEST_APPROVAL",
  "EMAIL_UNANSWERED",
  "QUOTE_FOLLOW_UP",
] as NotificationType[]);

/**
 * Words that make a broad kind (a lead's activity, which carries both "Tara drafted an email — have a look?" and "a
 * stage changed") one that waits on somebody.
 */
const NEEDS_YOU_WORDS = /mentioned you|have a look|is yours|yours to|waits? for you|asked for|asks for|needs your|for your approval|to review|to send|ready —|booked/i;

/**
 * News even when it comes as one of those kinds — a guest's comment on a shared Smart List goes out as TASK_ASSIGNED
 * (src/lib/connect/working.ts) — unless it mentions them.
 */
const ONLY_NEWS_WORDS = /\bcommented on\b|\bmoved (?:their|the|it)\b/i;

export function needsYou(type: NotificationType, title: string): boolean {
  if (ONLY_NEWS_WORDS.test(title) && !/mentioned you/i.test(title)) return false;
  return NEEDS_YOU_TYPES.has(type) || NEEDS_YOU_WORDS.test(title);
}

export function isMention(type: NotificationType, title: string): boolean {
  return type === "CHAT_MENTION" || /mentioned you/i.test(title);
}

/**
 * What groups notifications as one row: the same kind, about the same place, saying the same thing but for its
 * numbers — "drafted email 2 of 4" and "3 of 4" for one company are one row of two.
 */
export function groupKeyOf(n: { type: NotificationType; link: string | null; title: string }): string {
  return `${n.type}|${n.link ?? ""}|${n.title.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase()}`;
}

export const NEEDS_YOU_DAYS = 14;
export const DONE_DAYS = 30;
/** Older than this and still waiting: marked so it doesn't sink. */
export const STILL_WAITING_MS = 2 * 86_400_000;

/** The kinds this person chose for the morning summary — none where the table isn't there yet. */
export async function digestPicks(userId: string): Promise<Set<NotificationType>> {
  try {
    return new Set((await db.notificationDigestPick.findMany({ where: { userId }, select: { type: true } })).map((p) => p.type));
  } catch (err) {
    if (notMigratedYet(err)) return new Set();
    throw err;
  }
}

/** Ids snoozed for this person now. */
export async function snoozedIds(userId: string, now = new Date()): Promise<Set<string>> {
  try {
    return new Set((await db.notificationSnooze.findMany({ where: { userId, until: { gt: now } }, select: { notificationId: true } })).map((s) => s.notificationId));
  } catch (err) {
    if (notMigratedYet(err)) return new Set();
    throw err;
  }
}

/**
 * The morning summary, once a day from nine on the workspace's clock: how many of each chosen kind came in the day
 * before. Made when the bell first asks after nine — no job to run — and once only (its dedupe key is the day).
 */
export async function ensureMorningSummary(userId: string, now = new Date()): Promise<void> {
  const picks = await digestPicks(userId);
  if (!picks.size) return;
  const clock = await workspaceClock();
  const today = clock.dateKey(now);
  if (clock.parts(now).hour < 9) return;
  const key = `digest:${today}`;
  try {
    if (await db.notification.findUnique({ where: { userId_dedupeKey: { userId, dedupeKey: key } }, select: { id: true } })) return;
    const from = clock.startOfDay(clock.dateKey(new Date(now.getTime() - 86_400_000)))!;
    const to = clock.startOfDay(today)!;
    const rows = await db.notification.groupBy({ by: ["type"], where: { userId, type: { in: [...picks] }, createdAt: { gte: from, lt: to } }, _count: { _all: true } });
    const parts = rows.filter((r) => r._count._all > 0).map((r) => `${r._count._all} × ${notificationLabel(r.type).toLowerCase()}`);
    await db.notification.create({
      data: {
        userId,
        type: "NOTIFICATION_DIGEST",
        dedupeKey: key,
        title: "Your morning summary",
        message: parts.length ? `Yesterday: ${parts.join(" · ")}` : "Nothing came in yesterday of the kinds in your summary.",
        link: "/notifications",
      },
    });
  } catch (err) {
    // Two bells asking at once: the second finds the first's row by its key. Not migrated: no summary yet.
    if (notMigratedYet(err) || (err as { code?: string }).code === "P2002") return;
    throw err;
  }
}
