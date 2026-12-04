"use server";

import { pageSlice } from "@/lib/pagination";
import { db } from "@/lib/db";
import { requireModuleAccess, requireModuleUser } from "@/lib/modules-access";
import { revalidatePath } from "next/cache";
import type { NotificationType } from "@prisma/client";
import { syncSystemNotifications } from "@/lib/notify";
import { NOTIFICATION_CATALOGUE, describeNotification, notificationLabel, wants } from "@/lib/notifications/catalogue";
import { canBeEmailed, emailChoices, emailedTypes, notificationFrame, notificationWordings, saveNotificationFrame, saveNotificationWording, setEmailed, type EmailChoice } from "@/lib/notifications/email-settings";
import { partProblem, type NotificationEmailFrame, type NotificationEmailWords } from "@/lib/notifications/email-template";
import { currentUser, refuseWhileViewingAs, requireUser } from "@/lib/session";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { forgetSubscription, parseSubscription, pushTestToBrowser, saveSubscription, webPushPublicKey } from "@/lib/notifications/web-push";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { notMigratedYet } from "@/lib/not-migrated";
import { workspaceClock } from "@/lib/time/workspace";
import type { ActionResult } from "@/actions/company";
import { SOUND_FOR_TYPE, chimes, parseReminderSounds, type ReminderSounds } from "@/lib/reminder-sounds";
import { z } from "zod";
import { desktopChoicesOf, desktopPopsFor, saveDesktopChoices, type DesktopPop } from "@/lib/notifications/desktop";
import { parseDesktopChoices, type DesktopChoices } from "@/lib/notifications/desktop-rules";
import { DONE_DAYS, NEEDS_YOU_DAYS, STILL_WAITING_MS, digestPicks, ensureMorningSummary, groupKeyOf, isMention, needsYou, snoozedIds } from "@/lib/notifications/triage";

export async function getNotifications(params?: { unreadOnly?: boolean; limit?: number }) {
  const user = await requireModuleUser("notifications");
  await syncSystemNotifications(user.id);
  return db.notification.findMany({
    where: { userId: user.id, ...(params?.unreadOnly ? { read: false } : {}) },
    orderBy: { createdAt: "desc" },
    take: params?.limit ?? 20,
  });
}

/** This person's reminder sounds (src/lib/reminder-sounds.ts) — all on where the column isn't there yet. */
async function soundsOf(userId: string): Promise<ReminderSounds> {
  try {
    const row = await db.user.findUnique({ where: { id: userId }, select: { reminderSounds: true } });
    return parseReminderSounds(row?.reminderSounds);
  } catch {
    return {};
  }
}

/**
 * What the bell asks every 45 seconds: the unread count, and the newest reminder that arrived since it
 * last asked, if it should chime (owner, 8 Oct 2026). `since` is when the bell asked before — on the
 * first ask, when the page opened — so a reminder from yesterday never chimes on today's first load.
 */
export async function notificationPulse(since?: string): Promise<{
  count: number;
  chime: { id: string; type: NotificationType } | null;
  /** What should pop up on the desktop, by the person's choices (src/lib/notifications/desktop.ts) — the browser decides whether it may. */
  desktop: { pops: DesktopPop[]; sound: boolean };
}> {
  const user = await requireModuleUser("notifications");
  await syncSystemNotifications(user.id);
  const after = since ? new Date(since) : null;
  // The count is what needs them (owner, 29 Nov 2026 — src/lib/notifications/triage.ts), not every unread update.
  const [open, snoozed, newest, sounds] = await Promise.all([
    db.notification.findMany({ where: { userId: user.id, archivedAt: null, createdAt: { gte: new Date(Date.now() - NEEDS_YOU_DAYS * 86_400_000) } }, select: { id: true, type: true, title: true }, take: 500 }),
    snoozedIds(user.id),
    after && !Number.isNaN(after.getTime())
      ? db.notification.findFirst({
          where: { userId: user.id, read: false, type: { in: Object.keys(SOUND_FOR_TYPE) as NotificationType[] }, createdAt: { gt: after } },
          orderBy: { createdAt: "desc" },
          select: { id: true, type: true },
        })
      : null,
    soundsOf(user.id),
  ]);
  const count = open.filter((n) => !snoozed.has(n.id) && needsYou(n.type, n.title)).length;
  const desktop = after && !Number.isNaN(after.getTime()) ? await desktopPopsFor(user.id, after) : { pops: [], sound: false };
  return { count, chime: newest && chimes(sounds, newest.type) ? newest : null, desktop };
}

/** The desktop notifications this person wants (owner, 2 Dec 2026): Notifications › Preferences, and the chat list's banner. */
export async function getDesktopChoices(): Promise<DesktopChoices> {
  const user = await requireModuleAccess("notifications");
  return desktopChoicesOf(user.id);
}

export async function saveMyDesktopChoices(input: unknown): Promise<ActionResult<DesktopChoices>> {
  const user = await requireModuleAccess("notifications");
  const refused = await refuseWhileViewingAs();
  if (refused) return { ok: false, error: refused };
  const choices = parseDesktopChoices(input);
  if (!choices) return { ok: false, error: "Those choices didn't come through. Try again." };
  await saveDesktopChoices(user.id, choices);
  revalidatePath("/notifications");
  return { ok: true, data: choices };
}

export async function getReminderSounds(): Promise<ReminderSounds> {
  const user = await requireModuleAccess("notifications");
  return soundsOf(user.id);
}

export async function saveReminderSounds(input: unknown): Promise<ActionResult<null>> {
  const user = await requireModuleAccess("notifications");
  const sounds = parseReminderSounds(input);
  await db.user.update({ where: { id: user.id }, data: { reminderSounds: sounds }, select: { id: true } });
  revalidatePath("/notifications");
  return { ok: true, data: null };
}

export async function markNotificationRead(id: string): Promise<ActionResult<null>> {
  const user = await requireModuleUser("notifications");
  const notification = await db.notification.findUnique({ where: { id } });
  if (!notification || notification.userId !== user.id) {
    return { ok: false, error: "Notification not found." };
  }
  await db.notification.update({ where: { id }, data: { read: true, readAt: new Date() } });
  return { ok: true, data: null };
}

/**
 * The bell (owner, 29 Nov 2026 — src/lib/notifications/triage.ts): Needs you, Updates and Done, each newest first, the
 * same notice again folded into one row with how many it holds. Snoozed ones wait out of sight; the morning summary is
 * made here once it's due.
 */
export type BellItem = {
  id: string;
  /** Every notification the row stands for — the newest first. Done or snoozed, they go together. */
  ids: string[];
  type: NotificationType;
  title: string;
  message: string | null;
  link: string | null;
  read: boolean;
  createdAt: string;
  /** How many the row folds together. */
  count: number;
  /** Older than two days and still waiting. */
  stillWaiting: boolean;
  mention: boolean;
};
export type BellPanel = { needs: BellItem[]; updates: BellItem[]; done: BellItem[]; count: number };

function fold(rows: { id: string; type: NotificationType; title: string; message: string | null; link: string | null; read: boolean; createdAt: Date }[], now: number): BellItem[] {
  const groups = new Map<string, BellItem>();
  for (const r of rows) {
    const key = groupKeyOf(r);
    const had = groups.get(key);
    if (had) {
      had.ids.push(r.id);
      had.count++;
      had.read = had.read && r.read;
      continue;
    }
    groups.set(key, {
      id: r.id,
      ids: [r.id],
      type: r.type,
      title: r.title,
      message: r.message,
      link: r.link,
      read: r.read,
      createdAt: r.createdAt.toISOString(),
      count: 1,
      stillWaiting: false,
      mention: isMention(r.type, r.title),
    });
  }
  return [...groups.values()].map((g) => ({ ...g, stillWaiting: now - new Date(g.createdAt).getTime() > STILL_WAITING_MS }));
}

export async function bellPanel(): Promise<BellPanel> {
  const user = await requireModuleUser("notifications");
  await syncSystemNotifications(user.id);
  await ensureMorningSummary(user.id).catch((err) => console.error("[notifications] morning summary", err));
  const now = Date.now();
  const select = { id: true, type: true, title: true, message: true, link: true, read: true, createdAt: true } as const;
  const [open, done, snoozed] = await Promise.all([
    db.notification.findMany({ where: { userId: user.id, archivedAt: null, createdAt: { gte: new Date(now - DONE_DAYS * 86_400_000) } }, orderBy: { createdAt: "desc" }, take: 300, select }),
    db.notification.findMany({ where: { userId: user.id, archivedAt: { gte: new Date(now - DONE_DAYS * 86_400_000) } }, orderBy: { archivedAt: "desc" }, take: 30, select }),
    snoozedIds(user.id),
  ]);
  const shown = open.filter((n) => !snoozed.has(n.id));
  const needsCutoff = now - NEEDS_YOU_DAYS * 86_400_000;
  const needRows = shown.filter((n) => needsYou(n.type, n.title) && n.createdAt.getTime() >= needsCutoff);
  const needIds = new Set(needRows.map((n) => n.id));
  const needs = fold(needRows, now);
  const updates = fold(shown.filter((n) => !needIds.has(n.id)), now)
    .map((u) => ({ ...u, stillWaiting: false }))
    .slice(0, 40);
  return { needs, updates, done: fold(done, now).map((d) => ({ ...d, stillWaiting: false })), count: needs.reduce((sum, n) => sum + n.count, 0) };
}

const idsSchema = z.array(z.string().min(1).max(100)).min(1).max(200);

/** Dealt with: out of Needs you and Updates, into Done — the archive, as the history page has it. */
export async function markNotificationsDone(input: { ids: string[] }): Promise<ActionResult<{ done: number }>> {
  const user = await requireModuleUser("notifications");
  const ids = idsSchema.safeParse(input?.ids);
  if (!ids.success) return { ok: false, error: "Nothing to mark done." };
  const at = new Date();
  const { count } = await db.notification.updateMany({ where: { userId: user.id, id: { in: ids.data } }, data: { archivedAt: at, read: true, readAt: at } });
  await db.notificationSnooze.deleteMany({ where: { userId: user.id, notificationId: { in: ids.data } } }).catch(() => undefined);
  return { ok: true, data: { done: count } };
}

/** Back from Done. */
export async function markNotificationsNotDone(input: { ids: string[] }): Promise<ActionResult<{ restored: number }>> {
  const user = await requireModuleUser("notifications");
  const ids = idsSchema.safeParse(input?.ids);
  if (!ids.success) return { ok: false, error: "Nothing to bring back." };
  const { count } = await db.notification.updateMany({ where: { userId: user.id, id: { in: ids.data } }, data: { archivedAt: null } });
  return { ok: true, data: { restored: count } };
}

/** Out of sight until later: an hour, tomorrow at nine, or next Monday at nine — on the workspace's clock. */
export async function snoozeNotifications(input: { ids: string[]; until: "hour" | "tomorrow" | "week" }): Promise<ActionResult<{ until: string }>> {
  const user = await requireModuleUser("notifications");
  const ids = idsSchema.safeParse(input?.ids);
  if (!ids.success || !["hour", "tomorrow", "week"].includes(input?.until)) return { ok: false, error: "Choose when to bring it back." };
  const clock = await workspaceClock();
  const now = new Date();
  const p = clock.parts(now);
  let until: Date;
  if (input.until === "hour") until = new Date(now.getTime() + 3_600_000);
  else {
    const weekday = new Date(Date.UTC(p.year, p.month, p.day)).getUTCDay();
    const add = input.until === "tomorrow" ? 1 : (8 - weekday) % 7 || 7;
    const d = new Date(Date.UTC(p.year, p.month, p.day + add));
    until = clock.at(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 9, 0);
  }
  const mine = await db.notification.findMany({ where: { userId: user.id, id: { in: ids.data } }, select: { id: true } });
  if (!mine.length) return { ok: false, error: "That notification isn't there any more." };
  await db.$transaction(async (tx) => {
    for (const n of mine) await tx.notificationSnooze.upsert({ where: { notificationId: n.id }, create: { notificationId: n.id, userId: user.id, until }, update: { until } });
  });
  return { ok: true, data: { until: until.toISOString() } };
}

export async function markAllNotificationsRead(): Promise<ActionResult<null>> {
  const user = await requireModuleUser("notifications");
  await db.notification.updateMany({ where: { userId: user.id, read: false }, data: { read: true, readAt: new Date() } });
  return { ok: true, data: null };
}

/**
 * The history page.
 *
 * Every query here is scoped by `user.id` taken from the session and never from an argument, which
 * is the property that makes the rest safe: a notification is addressed to one person, and there is
 * no parameter on any of these that could name somebody else's.
 */

export type NotificationRow = {
  id: string;
  type: NotificationType;
  title: string;
  message: string | null;
  link: string | null;
  read: boolean;
  createdAt: Date;
  archivedAt: Date | null;
};

export type NotificationPage = {
  rows: NotificationRow[];
  total: number;
  unread: number;
  archived: number;
  /** Types this person has actually received, for the filter — not all thirty-nine. */
  presentTypes: NotificationType[];
};

export async function listNotifications(params: {
  page: number;
  pageSize: number;
  /** "inbox" hides what has been archived; "archived" shows only that. */
  view?: "inbox" | "archived";
  unreadOnly?: boolean;
  type?: string;
  from?: string;
  to?: string;
}): Promise<NotificationPage> {
  const user = await requireModuleAccess("notifications");
  await syncSystemNotifications(user.id);

  const view = params.view === "archived" ? "archived" : "inbox";
  // On createdAt, in the workspace's days. It used to be spread straight into the query, naming no column at all.
  const created = (await workspaceClock()).dayRange(params.from, params.to);
  const where = {
    userId: user.id,
    ...(view === "archived" ? { archivedAt: { not: null } } : { archivedAt: null }),
    ...(params.unreadOnly ? { read: false } : {}),
    ...(params.type && params.type !== "all" ? { type: params.type as NotificationType } : {}),
    ...(created ? { createdAt: created } : {}),
  };

  const [rows, total, unread, archived, present] = await Promise.all([
    db.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      ...pageSlice(params.page, params.pageSize),
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        link: true,
        read: true,
        createdAt: true,
        archivedAt: true,
      },
    }),
    db.notification.count({ where }),
    db.notification.count({ where: { userId: user.id, archivedAt: null, read: false } }),
    db.notification.count({ where: { userId: user.id, archivedAt: { not: null } } }),
    // Offering all thirty-nine types in the filter, most of which this person will never have seen,
    // is a dropdown nobody can find anything in.
    db.notification.groupBy({ by: ["type"], where: { userId: user.id } }),
  ]);

  return { rows, total, unread, archived, presentTypes: present.map((p) => p.type) };
}

/** A hand-made call can name any number of ids (security audit, 11 Nov 2026 — SEC-30); the screen sends a page of them. */
const TOO_MANY_NOTIFICATIONS = "That's too many at once — 5,000 notifications at most.";

export async function archiveNotification(input: { ids: string[] }): Promise<ActionResult<{ archived: number }>> {
  const user = await requireModuleAccess("notifications");
  if (!Array.isArray(input?.ids) || input.ids.length > 5000) return { ok: false, error: TOO_MANY_NOTIFICATIONS };
  if (input.ids.length === 0) return { ok: true, data: { archived: 0 } };

  // Scoped by userId as well as by id, so an id from anywhere else matches nothing rather than
  // archiving somebody else's notification.
  const result = await db.notification.updateMany({
    where: { id: { in: input.ids }, userId: user.id },
    data: { archivedAt: new Date(), read: true, readAt: new Date() },
  });

  revalidatePath("/notifications");
  return { ok: true, data: { archived: result.count } };
}

export async function unarchiveNotification(input: { ids: string[] }): Promise<ActionResult<{ restored: number }>> {
  const user = await requireModuleAccess("notifications");
  if (!Array.isArray(input?.ids) || input.ids.length > 5000) return { ok: false, error: TOO_MANY_NOTIFICATIONS };
  if (input.ids.length === 0) return { ok: true, data: { restored: 0 } };

  const result = await db.notification.updateMany({
    where: { id: { in: input.ids }, userId: user.id },
    data: { archivedAt: null },
  });

  revalidatePath("/notifications");
  return { ok: true, data: { restored: result.count } };
}

/**
 * Deletes for good.
 *
 * Offered because an archive that only ever grows is a second list nobody reads. Nothing else in
 * the app depends on a notification row — it is a message, not a record — so this is a real delete
 * rather than another flag on top of a flag.
 */
export async function deleteNotifications(input: { ids: string[] }): Promise<ActionResult<{ deleted: number }>> {
  const user = await requireModuleAccess("notifications");
  if (!Array.isArray(input?.ids) || input.ids.length > 5000) return { ok: false, error: TOO_MANY_NOTIFICATIONS };
  if (input.ids.length === 0) return { ok: true, data: { deleted: 0 } };

  const result = await db.notification.deleteMany({ where: { id: { in: input.ids }, userId: user.id } });

  revalidatePath("/notifications");
  return { ok: true, data: { deleted: result.count } };
}

/** Empties the archive. The one bulk action worth asking about, so the UI confirms first. */
export async function emptyNotificationArchive(): Promise<ActionResult<{ deleted: number }>> {
  const user = await requireModuleAccess("notifications");
  const result = await db.notification.deleteMany({ where: { userId: user.id, archivedAt: { not: null } } });
  revalidatePath("/notifications");
  return { ok: true, data: { deleted: result.count } };
}

/** `emailed`: whether the workspace emails it — its admins' choice for everyone, shown, not changed, here. */
export type PreferenceRow = { type: NotificationType; inApp: boolean; emailed: boolean; alwaysOn: boolean; /** In the morning summary rather than as it happens. */ digest: boolean };

/**
 * What this person has chosen, merged over the defaults.
 *
 * Every catalogued type comes back whether or not a row exists, because the screen has to show all
 * of them — and "no row" means on, not missing.
 */
export async function notificationPreferences(): Promise<ActionResult<PreferenceRow[]>> {
  const user = await requireModuleAccess("notifications");
  const [stored, emailed, picks] = await Promise.all([
    db.notificationPreference.findMany({ where: { userId: user.id }, select: { type: true, inApp: true, email: true } }),
    emailedTypes(),
    digestPicks(user.id),
  ]);
  const byType = new Map(stored.map((s) => [s.type, s]));

  return {
    ok: true,
    data: NOTIFICATION_CATALOGUE.map((d) => ({
      type: d.type,
      inApp: wants(d.type, "inApp", byType.get(d.type)),
      emailed: emailed.has(d.type),
      alwaysOn: d.alwaysOn === true,
      digest: picks.has(d.type),
    })),
  };
}

/** A kind in the morning summary rather than as it happens (owner, 29 Nov 2026 — src/lib/notifications/triage.ts). */
export async function setNotificationDigest(input: { type: string; digest: boolean }): Promise<ActionResult<{ type: NotificationType; digest: boolean }>> {
  const user = await requireModuleAccess("notifications");
  const refused = await refuseWhileViewingAs();
  if (refused) return { ok: false, error: refused };
  const definition = NOTIFICATION_CATALOGUE.find((d) => d.type === input?.type);
  if (!definition || typeof input.digest !== "boolean") return { ok: false, error: "Unknown notification." };
  if (definition.alwaysOn || definition.type === "NOTIFICATION_DIGEST") return { ok: false, error: "That one always comes as it happens." };
  try {
    if (input.digest) await db.notificationDigestPick.upsert({ where: { userId_type: { userId: user.id, type: definition.type } }, create: { userId: user.id, type: definition.type }, update: {} });
    else await db.notificationDigestPick.deleteMany({ where: { userId: user.id, type: definition.type } });
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: "This workspace is still being updated. Try again in a minute." };
    throw err;
  }
  revalidatePath("/notifications");
  return { ok: true, data: { type: definition.type, digest: input.digest } };
}

/** The bell only: whether a kind is emailed is the workspace's choice (Settings › Email notifications). */
export async function setNotificationPreference(input: { type: string; inApp: boolean }): Promise<ActionResult<{ type: string }>> {
  const user = await requireModuleAccess("notifications");

  const definition = describeNotification(input.type as NotificationType);
  if (!definition) return { ok: false, error: "That isn't a notification we send." };

  /**
   * Refused rather than accepted and ignored.
   *
   * `wants` already forces these on whatever the row says, so storing a mute would be harmless —
   * and that is exactly the problem: the screen would show it as off while the notifications kept
   * arriving, which reads as a bug and takes the credibility of every other switch with it.
   */
  if (definition.alwaysOn) {
    return {
      ok: false,
      error: "This one can't be switched off — it exists so somebody is told whether or not they want to be.",
    };
  }

  await db.notificationPreference.upsert({
    where: { userId_type: { userId: user.id, type: definition.type } },
    create: { userId: user.id, type: definition.type, inApp: input.inApp === true },
    update: { inApp: input.inApp === true },
  });

  revalidatePath("/notifications");
  return { ok: true, data: { type: definition.type } };
}

/** Back to the defaults — every type on — by deleting the opinions rather than rewriting them. */
export async function resetNotificationPreferences(): Promise<ActionResult<{ cleared: number }>> {
  const user = await requireModuleAccess("notifications");
  const result = await db.notificationPreference.deleteMany({ where: { userId: user.id } });
  revalidatePath("/notifications");
  return { ok: true, data: { cleared: result.count } };
}

/**
 * Settings › Email notifications (owner, 18 Oct 2026): which kinds the workspace emails, chosen by
 * whoever changes its settings, for everyone (src/lib/notifications/email-settings.ts).
 */
const NOT_AN_ADMIN = "Only somebody who can change the workspace's settings can choose which notifications are emailed.";
const STILL_UPDATING = "This workspace is still being updated to offer this. Try again in a few minutes.";

/** Who may choose: the module, then settings.manage — and never while viewing as somebody else. */
async function emailAdmin(): Promise<{ id: string } | { error: string }> {
  const user = await requireModuleUser("notifications");
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { error: viewingAs };
  if (!(await can(user.id, "settings.manage"))) return { error: NOT_AN_ADMIN };
  return { id: user.id };
}

/** The admin's screen: every kind with what the workspace does with it. */
export async function notificationEmailChoices(): Promise<ActionResult<EmailChoice[]>> {
  const user = await requireModuleUser("notifications");
  if (!(await can(user.id, "settings.manage"))) return { ok: false, error: NOT_AN_ADMIN };
  return { ok: true, data: await emailChoices() };
}

export async function setNotificationEmail(input: { type: string; email: boolean }): Promise<ActionResult<{ type: NotificationType; email: boolean }>> {
  const admin = await emailAdmin();
  if ("error" in admin) return { ok: false, error: admin.error };
  const definition = describeNotification(input.type as NotificationType);
  if (!definition) return { ok: false, error: "That isn't a notification Deskzo sends." };
  if (!canBeEmailed(definition.type)) {
    return { ok: false, error: "This one goes to everyone in the company, so it stays in the bell rather than emailing every employee." };
  }
  const email = input.email === true;
  try {
    await setEmailed(definition.type, email, admin.id);
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: STILL_UPDATING };
    throw err;
  }
  await recordAudit({
    userId: admin.id,
    action: "UPDATE",
    entityType: "NotificationEmailType",
    entityId: definition.type,
    entityLabel: `"${notificationLabel(definition.type)}" ${email ? "is emailed" : "is no longer emailed"}`,
  });
  revalidatePath("/settings/notification-emails");
  revalidatePath("/notifications");
  return { ok: true, data: { type: definition.type, email } };
}

/** Back to how it came: the admins' choices forgotten, the two emailed from the start emailed again. */
export async function resetNotificationEmails(): Promise<ActionResult<{ cleared: number }>> {
  const admin = await emailAdmin();
  if ("error" in admin) return { ok: false, error: admin.error };
  let result: { count: number };
  try {
    result = await db.notificationEmailType.deleteMany({});
  } catch (err) {
    if (notMigratedYet(err)) return { ok: true, data: { cleared: 0 } };
    throw err;
  }
  if (result.count > 0) {
    await recordAudit({ userId: admin.id, action: "UPDATE", entityType: "NotificationEmailType", entityId: "all", entityLabel: "Email notifications back to the defaults" });
  }
  revalidatePath("/settings/notification-emails");
  revalidatePath("/notifications");
  return { ok: true, data: { cleared: result.count } };
}

// ─── The emails' wording (owner, 16 Nov 2026: "make notification emails editable template") ─────────────────────

export type NotificationEmailTemplates = {
  wordings: Partial<Record<NotificationType, NotificationEmailWords>>;
  frame: NotificationEmailFrame | null;
};

/** The admin's screen: each kind's own wording, and the frame. */
export async function notificationEmailTemplates(): Promise<ActionResult<NotificationEmailTemplates>> {
  const user = await requireModuleUser("notifications");
  if (!(await can(user.id, "settings.manage"))) return { ok: false, error: NOT_AN_ADMIN };
  const [wordings, frame] = await Promise.all([notificationWordings(), notificationFrame()]);
  return { ok: true, data: { wordings, frame } };
}

const textOf = (value: unknown): string => (typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "");

/** One kind's subject and body; both blank goes back to Deskzo's wording. */
export async function saveNotificationEmailWording(input: { type: string; subject?: string; body?: string }): Promise<ActionResult<NotificationEmailWords>> {
  const admin = await emailAdmin();
  if ("error" in admin) return { ok: false, error: admin.error };
  const definition = describeNotification(input.type as NotificationType);
  if (!definition || !canBeEmailed(definition.type)) return { ok: false, error: "That isn't a notification Deskzo emails." };
  const subject = textOf(input.subject);
  const body = textOf(input.body);
  const problem = (subject && partProblem("subject", subject)) || (body && partProblem("body", body));
  if (problem) return { ok: false, error: problem };
  try {
    await saveNotificationWording(definition.type, { subject, body }, admin.id);
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: STILL_UPDATING };
    throw err;
  }
  await recordAudit({
    userId: admin.id,
    action: "UPDATE",
    entityType: "NotificationEmailWording",
    entityId: definition.type,
    entityLabel: subject || body ? `"${notificationLabel(definition.type)}" email reworded` : `"${notificationLabel(definition.type)}" email back to Deskzo's wording`,
  });
  revalidatePath("/settings/notification-emails");
  return { ok: true, data: { subject: subject || null, body: body || null } };
}

/** Every notification email's subject, greeting, sign-off and footer; all blank goes back to Deskzo's. */
export async function saveNotificationEmailFrame(input: { subject?: string; body?: string; greeting?: string; signOff?: string; footer?: string }): Promise<ActionResult<NotificationEmailFrame>> {
  const admin = await emailAdmin();
  if ("error" in admin) return { ok: false, error: admin.error };
  const frame = { subject: textOf(input.subject), body: textOf(input.body), greeting: textOf(input.greeting), signOff: textOf(input.signOff), footer: textOf(input.footer) };
  const problem =
    (frame.subject && partProblem("subject", frame.subject)) ||
    (frame.body && partProblem("body", frame.body)) ||
    (frame.greeting && partProblem("greeting", frame.greeting)) ||
    (frame.signOff && partProblem("signOff", frame.signOff)) ||
    (frame.footer && partProblem("footer", frame.footer));
  if (problem) return { ok: false, error: problem };
  try {
    await saveNotificationFrame(frame, admin.id);
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: STILL_UPDATING };
    throw err;
  }
  await recordAudit({ userId: admin.id, action: "UPDATE", entityType: "NotificationEmailLayout", entityId: "global", entityLabel: "Notification emails' subject, message, greeting, sign-off and footer changed" });
  revalidatePath("/settings/notification-emails");
  return { ok: true, data: { subject: frame.subject || null, body: frame.body || null, greeting: frame.greeting || null, signOff: frame.signOff || null, footer: frame.footer || null } };
}

/**
 * Notifications with Deskzo closed, in this browser (owner, 4 Dec 2026 — src/lib/notifications/web-push.ts): the key
 * the browser subscribes with, or null while browser pushes aren't set up here.
 */
export async function webPushKey(): Promise<string | null> {
  const user = await currentUser();
  return user ? webPushPublicKey() : null;
}

/** This browser's subscription, kept for the person against the sign-in it was made in. */
export async function saveWebPush(input: unknown): Promise<ActionResult<null>> {
  const session = await auth();
  const user = await requireUser();
  const refused = await refuseWhileViewingAs();
  if (refused) return { ok: false, error: refused };
  const sid = session?.user.sid;
  if (!sid || session?.user.id !== user.id) return { ok: false, error: "Sign out and in again, then turn this on." };
  if (!webPushPublicKey()) return { ok: false, error: "Notifications with Deskzo closed aren't set up on this server yet." };
  const sub = parseSubscription(input);
  if (!sub) return { ok: false, error: "This browser's subscription didn't come through. Try again." };
  await saveSubscription(user.id, sid, sub, (await headers()).get("user-agent"));
  return { ok: true, data: null };
}

/** This browser stops getting them: its person turned them off here, or is signing out. */
export async function forgetWebPush(endpoint: unknown): Promise<ActionResult<null>> {
  const user = await requireUser();
  if (typeof endpoint !== "string" || !endpoint) return { ok: true, data: null };
  await forgetSubscription(user.id, endpoint.slice(0, 2048));
  return { ok: true, data: null };
}

/** A test through the push service, to this browser only. */
export async function testWebPush(endpoint: unknown): Promise<ActionResult<null>> {
  const user = await requireUser();
  const refused = await refuseWhileViewingAs();
  if (refused) return { ok: false, error: refused };
  if (typeof endpoint !== "string") return { ok: false, error: "Turn notifications on in this browser first." };
  const result = await pushTestToBrowser(user.id, endpoint);
  if (result === "sent") return { ok: true, data: null };
  if (result === "off") return { ok: false, error: "Notifications with Deskzo closed aren't set up on this server yet." };
  if (result === "none") return { ok: false, error: "This browser isn't subscribed. Turn notifications off and on again here." };
  return { ok: false, error: "The browser's push service didn't take it. Try again in a minute." };
}
