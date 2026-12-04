import { db } from "@/lib/db";
import { officeHours } from "@/lib/hr/office-hours";
import { workspaceClock } from "@/lib/time/workspace";
import { notMigratedYet } from "@/lib/not-migrated";
import { choicesOfRow, desktopTypesFor, withinOfficeHours, type DesktopChoices } from "@/lib/notifications/desktop-rules";

/**
 * Desktop notifications, server side (owner, 2 Dec 2026): a person's choices, and what of theirs should pop up. The
 * rules are src/lib/notifications/desktop-rules.ts; the bell asks through notificationPulse and shows them.
 */

/** A person's choices, or the defaults until they make some (or before the table is there). */
export async function desktopChoicesOf(userId: string): Promise<DesktopChoices> {
  try {
    return choicesOfRow(await db.desktopAlertChoice.findUnique({ where: { userId }, select: { off: true, sound: true, officeHoursOnly: true } }));
  } catch (err) {
    if (notMigratedYet(err)) return choicesOfRow(null);
    throw err;
  }
}

export async function saveDesktopChoices(userId: string, choices: DesktopChoices): Promise<void> {
  await db.desktopAlertChoice.upsert({
    where: { userId },
    create: { userId, off: choices.off, sound: choices.sound, officeHoursOnly: choices.officeHoursOnly },
    update: { off: choices.off, sound: choices.sound, officeHoursOnly: choices.officeHoursOnly },
  });
}

/** Whether it's outside office hours for somebody who asked for notifications only then — true means stay quiet. */
export async function outsideChosenHours(choices: DesktopChoices): Promise<boolean> {
  if (!choices.officeHoursOnly) return false;
  const [hours, clock] = await Promise.all([officeHours(), workspaceClock()]);
  const now = clock.parts(new Date());
  return !withinOfficeHours(now.hour * 60 + now.minute, hours);
}

export type DesktopPop = { id: string; title: string; link: string | null };

/**
 * The person's unread notifications since `after` that should pop up: in a group they keep on, and in office hours
 * if they asked for that. At most five, newest first — a burst becomes a few, not a wall.
 */
export async function desktopPopsFor(userId: string, after: Date): Promise<{ pops: DesktopPop[]; sound: boolean }> {
  const choices = await desktopChoicesOf(userId);
  // A chat mention pops up from chat's own live line (src/components/chat/chat-live.tsx), so not twice.
  const types = desktopTypesFor(choices).filter((t) => t !== "CHAT_MENTION");
  if (types.length === 0) return { pops: [], sound: choices.sound };
  if (await outsideChosenHours(choices)) return { pops: [], sound: choices.sound };
  const rows = await db.notification.findMany({
    where: { userId, read: false, archivedAt: null, type: { in: types }, createdAt: { gt: after } },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { id: true, title: true, link: true },
  });
  return { pops: rows, sound: choices.sound };
}
