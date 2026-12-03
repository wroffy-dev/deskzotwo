/**
 * check:biometric-status — a biometric terminal's connection at a glance, and HR told when one goes quiet (owner, 30 Nov
 * 2026 — src/lib/hr/terminal-status.ts, src/lib/hr/terminal-watch.ts).
 *
 *   1. The dot: green within six hours, amber to a day, red past a day or never, grey when switched off — with the plain
 *      line beside it ("Offline 3 days").
 *   2. Office hours: inside them on a working day, never on a Sunday.
 *   3. The watch: a terminal silent six hours in office hours — HR and admins told once, in Deskzo and by email; not
 *      outside office hours; not again; told it's back when it calls in, any time; a switched-off one not chased.
 *
 * Against the local database: its own terminal, mail caught by a test mailer; what it made is removed.
 *
 *   npm run check:biometric-status
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);
const HOUR = 3_600_000;

async function main() {
  const s = await import("../src/lib/hr/terminal-status");
  const now = new Date("2026-12-02T06:00:00.000Z");
  const ago = (h: number) => new Date(now.getTime() - h * HOUR);

  section("1. The dot");
  ok("just now: green", s.terminalStatus({ lastSeenAt: ago(0.001), active: true }, now).tone === "green" && s.terminalStatus({ lastSeenAt: ago(0.001), active: true }, now).words === "Online — checked in just now");
  ok("5 hours: still green — \"checked in 5 hours ago\"", s.terminalStatus({ lastSeenAt: ago(5), active: true }, now).words === "Online — checked in 5 hours ago");
  ok("7 hours: amber — \"Quiet for 7 hours\"", same(s.terminalStatus({ lastSeenAt: ago(7), active: true }, now), { tone: "amber", words: "Quiet for 7 hours", offline: true }));
  ok("3 days: red — \"Offline 3 days\"", same(s.terminalStatus({ lastSeenAt: ago(74), active: true }, now), { tone: "red", words: "Offline 3 days", offline: true }));
  ok("never: red — \"Never connected\"", s.terminalStatus({ lastSeenAt: null, active: true }, now).words === "Never connected");
  ok("switched off: grey, not counted as offline", same(s.terminalStatus({ lastSeenAt: ago(74), active: false }, now), { tone: "off", words: "Switched off — its uploads are refused", offline: false }));

  section("2. Office hours");
  const hours = { startMinute: 9 * 60 + 30, endMinute: 18 * 60 };
  ok("11:00 on a Wednesday: in", s.inOfficeHours({ hour: 11, minute: 0, weekday: 3 }, hours));
  ok("9:00, before 9:30: out; 18:00: out", !s.inOfficeHours({ hour: 9, minute: 0, weekday: 3 }, hours) && !s.inOfficeHours({ hour: 18, minute: 0, weekday: 3 }, hours));
  ok("Sunday: out", !s.inOfficeHours({ hour: 11, minute: 0, weekday: 0 }, hours));
  ok("no hours set: 9 to 6", s.inOfficeHours({ hour: 9, minute: 0, weekday: 1 }, null) && !s.inOfficeHours({ hour: 18, minute: 30, weekday: 1 }, null));

  section("3. The watch");
  const db = directClient();
  const mailer = await import("../src/lib/platform/mailer");
  const mail: { to: string; subject: string }[] = [];
  mailer.setTestPlatformMailer(async (m) => void mail.push({ to: String((m as { to?: unknown }).to ?? ""), subject: String((m as { subject?: unknown }).subject ?? "") }));
  const watch = await import("../src/lib/hr/terminal-watch");
  const { workspaceClock } = await import("../src/lib/time/workspace");
  const { officeHours } = await import("../src/lib/hr/office-hours");
  const clock = await workspaceClock();
  const set = await officeHours();
  // A weekday at the middle of the office day, on the workspace's clock; and the same day at 3 am.
  const mid = Math.floor(((set?.startMinute ?? 540) + (set?.endMinute ?? 1080)) / 2);
  const p = clock.parts(new Date());
  let open = clock.at(p.year, p.month, p.day + ((10 - p.weekday) % 7 || 7), Math.floor(mid / 60), mid % 60);
  if (clock.parts(open).weekday === 0) open = new Date(open.getTime() + 24 * HOUR);
  const night = clock.at(clock.parts(open).year, clock.parts(open).month, clock.parts(open).day, 3, 0);
  const started = new Date();
  const run = Date.now().toString(36);
  const device = await db.biometricDevice.create({ data: { serialNumber: `ZZWATCH${run}`.toUpperCase(), name: `Zz Watch ${run}`, location: "Test bench", lastSeenAt: new Date(night.getTime() - 7 * HOUR) } });
  const off = await db.biometricDevice.create({ data: { serialNumber: `ZZOFF${run}`.toUpperCase(), name: `Zz Off ${run}`, active: false, lastSeenAt: new Date(night.getTime() - 80 * HOUR) } });
  const told = (title: string) => db.notification.count({ where: { type: "BIOMETRIC_TERMINAL", title: { contains: title }, createdAt: { gte: started } } });
  try {
    await watch.terminalWatch(night);
    ok("quiet 7 hours at 3 am: nobody woken — not in office hours", (await told(device.name)) === 0 && !(await db.biometricDeviceAlert.findUnique({ where: { deviceId: device.id } })));
    await db.biometricDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date(open.getTime() - 7 * HOUR) } });
    await watch.terminalWatch(open);
    const offline = await told(`${device.name} is offline`);
    ok("quiet 7 hours in office hours: HR and admins told it's offline", offline >= 1 && !!(await db.biometricDeviceAlert.findUnique({ where: { deviceId: device.id } })), offline);
    ok("  and emailed — on by default", mail.some((m) => m.subject.includes(`${device.name} is offline`)), mail.map((m) => m.subject));
    const after = mail.length;
    await watch.terminalWatch(new Date(open.getTime() + 15 * 60_000));
    ok("  not told again on the next heartbeat", (await told(`${device.name} is offline`)) === offline && mail.length === after);
    ok("a switched-off terminal isn't chased", (await told(off.name)) === 0);
    await db.biometricDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date(open.getTime() + 30 * 60_000) } });
    await watch.terminalWatch(new Date(open.getTime() + 31 * 60_000));
    ok("it calls in again: told it's back, and the alert forgotten", (await told(`${device.name} is back online`)) === offline && !(await db.biometricDeviceAlert.findUnique({ where: { deviceId: device.id } })));
  } finally {
    mailer.setTestPlatformMailer(null);
    await db.notification.deleteMany({ where: { type: "BIOMETRIC_TERMINAL", createdAt: { gte: started } } });
    // What the watch noted about the database's other terminals on the way — not this check's to keep.
    await db.biometricDeviceAlert.deleteMany({ where: { alertedAt: { gte: started } } });
    await db.biometricDevice.deleteMany({ where: { id: { in: [device.id, off.id] } } });
  }
  await db.$disconnect();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

void main();
