/**
 * A biometric terminal's connection, at a glance (owner, 30 Nov 2026 — "shouldn't there be a green and red dot for live
 * connection status"; green within six hours): a terminal is told to call in every ten seconds (src/lib/hr/iclock.ts),
 * so its last call says whether it is reaching Deskzo.
 *
 *   · green — heard from within the last six hours;
 *   · amber — six hours to a day;
 *   · red — more than a day, or never;
 *   · off — switched off here, so whatever it sends is refused.
 *
 * Pure: the terminals page, the Attendance page's warning, the alerts and the checks share it.
 */

export const ONLINE_HOURS = 6;
export const AMBER_HOURS = 24;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type TerminalTone = "green" | "amber" | "red" | "off";
export type TerminalStatus = { tone: TerminalTone; words: string; offline: boolean };

/** "3 days", "5 hours", "12 minutes", "a minute" — how long, in the largest whole unit. */
export function howLong(ms: number): string {
  const n = (unit: number, one: string, many: string) => {
    const k = Math.floor(ms / unit);
    return k <= 1 ? one : `${k} ${many}`;
  };
  if (ms >= DAY) return n(DAY, "a day", "days");
  if (ms >= HOUR) return n(HOUR, "an hour", "hours");
  return n(MINUTE, "a minute", "minutes");
}

/** Where a terminal stands now: its dot and the plain line beside it. */
export function terminalStatus(input: { lastSeenAt: Date | string | null; active: boolean }, now: Date = new Date()): TerminalStatus {
  if (!input.active) return { tone: "off", words: "Switched off — its uploads are refused", offline: false };
  if (!input.lastSeenAt) return { tone: "red", words: "Never connected", offline: true };
  const since = Math.max(0, now.getTime() - new Date(input.lastSeenAt).getTime());
  if (since < 2 * MINUTE) return { tone: "green", words: "Online — checked in just now", offline: false };
  if (since < ONLINE_HOURS * HOUR) return { tone: "green", words: `Online — checked in ${howLong(since)} ago`, offline: false };
  if (since < AMBER_HOURS * HOUR) return { tone: "amber", words: `Quiet for ${howLong(since)}`, offline: true };
  return { tone: "red", words: `Offline ${howLong(since)}`, offline: true };
}

/** Whether `minute` of the day (on the workspace's clock) falls in office hours, on a working day (not Sunday). */
export function inOfficeHours(at: { hour: number; minute: number; weekday: number }, hours: { startMinute: number; endMinute: number } | null): boolean {
  if (at.weekday === 0) return false;
  const { startMinute, endMinute } = hours ?? { startMinute: 9 * 60, endMinute: 18 * 60 };
  const m = at.hour * 60 + at.minute;
  return m >= startMinute && m < endMinute;
}
