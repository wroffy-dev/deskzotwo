import type { NotificationType } from "@prisma/client";
import { NOTIFICATION_CATALOGUE, type NotificationGroupKey } from "@/lib/notifications/catalogue";

/**
 * Desktop notifications (owner, 2 Dec 2026): pop-ups from the browser while Deskzo is open in a tab but not in front.
 * Each person chooses which groups they want; the groups are the bell's own (src/lib/notifications/catalogue.ts),
 * with chat in a group of its own. A pop-up says who and where, never what was written. No database here: the
 * server reads and saves the choices in src/lib/notifications/desktop.ts.
 */

export type DesktopGroupKey = "chat" | NotificationGroupKey;

export const DESKTOP_GROUPS: { key: DesktopGroupKey; label: string; blurb: string }[] = [
  { key: "chat", label: "Chat messages", blurb: "One-to-one chats, and groups when you're @mentioned." },
  { key: "work", label: "My work", blurb: "Tasks, callbacks, reminders, meetings and visitors for you." },
  { key: "sales", label: "Sales", blurb: "Leads given to you, orders and renewals." },
  { key: "support", label: "Support", blurb: "Tickets given to you, customer replies and SLAs running out." },
  { key: "money", label: "Money", blurb: "Expenses, and the payments clients promised." },
  { key: "people", label: "People and approvals", blurb: "Leave, attendance and letters, and requests waiting on you." },
  { key: "customers", label: "Customers", blurb: "Customer inbox messages, feedback and forms." },
  { key: "security", label: "Security", blurb: "Who opened what you share." },
];

const KEYS = new Set<string>(DESKTOP_GROUPS.map((g) => g.key));

/** A person's choices: the groups they turned off, a sound or none, only in office hours or any time. */
export type DesktopChoices = { off: DesktopGroupKey[]; sound: boolean; officeHoursOnly: boolean };

/** Until somebody chooses: everything on, with a sound, at any time. */
export const DEFAULT_DESKTOP_CHOICES: DesktopChoices = { off: [], sound: true, officeHoursOnly: false };

const GROUP_OF = new Map<NotificationType, NotificationGroupKey>(NOTIFICATION_CATALOGUE.map((d) => [d.type, d.group]));

/** The desktop group a notification belongs to: a chat mention is chat's, the rest are the bell's groups. */
export function desktopGroupOf(type: NotificationType): DesktopGroupKey | null {
  if (type === "CHAT_MENTION") return "chat";
  if (type === "NOTIFICATION_DIGEST") return null; // The morning summary is a list, not news to pop up.
  return GROUP_OF.get(type) ?? null;
}

/** The notification types that pop up for these choices. */
export function desktopTypesFor(choices: DesktopChoices): NotificationType[] {
  const off = new Set<string>(choices.off);
  return NOTIFICATION_CATALOGUE.map((d) => d.type).filter((t) => {
    const group = desktopGroupOf(t);
    return group !== null && !off.has(group);
  });
}

/** Whatever arrives, a sound choice: only known group keys survive, each once. */
export function parseDesktopChoices(input: unknown): DesktopChoices | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as { off?: unknown; sound?: unknown; officeHoursOnly?: unknown };
  if (!Array.isArray(raw.off) || typeof raw.sound !== "boolean" || typeof raw.officeHoursOnly !== "boolean") return null;
  const off = [...new Set(raw.off.filter((k): k is DesktopGroupKey => typeof k === "string" && KEYS.has(k)))];
  return { off, sound: raw.sound, officeHoursOnly: raw.officeHoursOnly };
}

/** A stored row as choices: keys no longer known are dropped, so a group added later is on. */
export function choicesOfRow(row: { off: string[]; sound: boolean; officeHoursOnly: boolean } | null): DesktopChoices {
  if (!row) return DEFAULT_DESKTOP_CHOICES;
  return { off: row.off.filter((k): k is DesktopGroupKey => KEYS.has(k)), sound: row.sound, officeHoursOnly: row.officeHoursOnly };
}

/** Within the office's hours, as minutes from midnight in the workspace's clock; no hours set means always. */
export function withinOfficeHours(minuteNow: number, hours: { startMinute: number; endMinute: number } | null): boolean {
  if (!hours) return true;
  return hours.startMinute <= hours.endMinute ? minuteNow >= hours.startMinute && minuteNow < hours.endMinute : minuteNow >= hours.startMinute || minuteNow < hours.endMinute;
}
