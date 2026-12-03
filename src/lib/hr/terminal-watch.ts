import { db } from "@/lib/db";
import { can } from "@/lib/authz/resolve";
import { notifyUser } from "@/lib/notify";
import { notMigratedYet } from "@/lib/not-migrated";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { officeHours } from "@/lib/hr/office-hours";
import { workspaceClock } from "@/lib/time/workspace";
import { howLong, inOfficeHours, terminalStatus } from "@/lib/hr/terminal-status";

/**
 * Telling HR when a biometric terminal goes quiet (owner, 30 Nov 2026 — all four of Wroffy's terminals were silent for
 * three days and nobody knew; src/lib/hr/terminal-status.ts). On the five-minute heartbeat:
 *
 *   · a switched-on terminal silent for six hours or more, during office hours: HR and admins (hr.manage or
 *     settings.manage) are told once, in Deskzo and by email (BIOMETRIC_TERMINAL is emailed by default) — kept in
 *     biometric_device_alerts so it isn't told again;
 *   · once it calls in again — any time — they're told it's back, and the row goes;
 *   · a terminal that never called in, switched off or removed is not chased: HR knows about those.
 */

const LINK = "/people/devices";

/** Who hears of it: whoever may manage HR, and admins. */
async function whoToTell(): Promise<string[]> {
  const people = await db.user.findMany({ where: { active: true, kind: "MEMBER" }, select: { id: true } });
  const out: string[] = [];
  for (const p of people) if ((await can(p.id, "hr.manage")) || (await can(p.id, "settings.manage"))) out.push(p.id);
  return out;
}

export type TerminalWatchRun = { offline: number; back: number; skipped?: string };

export async function terminalWatch(now = new Date()): Promise<TerminalWatchRun> {
  const out: TerminalWatchRun = { offline: 0, back: 0 };
  if (!(await moduleAvailableForTenant("hr"))) return { ...out, skipped: "HR is off" };
  let devices: { id: string; name: string; location: string | null; active: boolean; lastSeenAt: Date | null; offlineAlert: { lastSeen: Date } | null }[];
  try {
    devices = await db.biometricDevice.findMany({
      where: { removedAt: null },
      select: { id: true, name: true, location: true, active: true, lastSeenAt: true, offlineAlert: { select: { lastSeen: true } } },
    });
  } catch (err) {
    if (notMigratedYet(err)) return { ...out, skipped: "not migrated yet" };
    throw err;
  }
  if (!devices.length) return out;
  const clock = await workspaceClock();
  const open = inOfficeHours(clock.parts(now), await officeHours());
  let people: string[] | null = null;
  const tell = async (title: string, message: string) => {
    people ??= await whoToTell();
    for (const userId of people) await notifyUser({ userId, type: "BIOMETRIC_TERMINAL", title, message, link: LINK });
  };

  for (const d of devices) {
    const status = terminalStatus({ lastSeenAt: d.lastSeenAt, active: d.active }, now);
    const where = d.location ? ` (${d.location})` : "";
    if (d.offlineAlert && d.lastSeenAt && !status.offline) {
      // Back: it has called in since it went quiet.
      const away = howLong(Math.max(0, d.lastSeenAt.getTime() - d.offlineAlert.lastSeen.getTime()));
      await db.biometricDeviceAlert.delete({ where: { deviceId: d.id } }).catch(() => null);
      await tell(`Biometric terminal ${d.name} is back online`, `${d.name}${where} is sending again after ${away} without contact. Punches it kept while offline arrive with it.`);
      out.back += 1;
      continue;
    }
    if (!d.offlineAlert && d.active && d.lastSeenAt && status.offline && open) {
      await db.biometricDeviceAlert.create({ data: { deviceId: d.id, lastSeen: d.lastSeenAt } });
      await tell(
        `Biometric terminal ${d.name} is offline`,
        `${d.name}${where} last checked in ${clock.dateTimeShort(d.lastSeenAt)} — ${howLong(now.getTime() - d.lastSeenAt.getTime())} ago. Punches made on it aren't reaching Deskzo; the terminal keeps them and sends them once it reconnects. Check the office internet and the terminal's Cloud Server setting.`,
      );
      out.offline += 1;
    }
  }
  return out;
}
