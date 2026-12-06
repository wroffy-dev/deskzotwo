import { db } from "@/lib/db";
import { clockFor } from "@/lib/time/zone";
import { workspaceZone } from "@/lib/time/workspace";
import { appointmentHours, firstName } from "@/lib/whatsapp-uses/catalogue";
import { sendUse, whatsappUseSetting } from "@/lib/whatsapp-uses/server";
import { smsCode } from "@/lib/sms/lazy";

const HOUR = 3_600_000;

/**
 * Which of the reminder hours a meeting `msLeft` away is at: the nearest one it's within — so a heartbeat that missed the
 * 24-hour one sends the 2-hour one alone, not both. Null when it's further than the furthest, or past. Pure.
 */
export function appointmentStep(msLeft: number, hours: number[]): number | null {
  if (msLeft <= 0) return null;
  const within = hours.filter((h) => msLeft <= h * HOUR);
  return within.length ? Math.min(...within) : null;
}

type Way = {
  name: "WhatsApp" | "SMS";
  hours: number[];
  send: (about: { companyId: string | null; phone: string; values: string[]; label: string; claim: string }) => Promise<{ ok: boolean }>;
};

/**
 * Appointment reminders by WhatsApp (owner, 28 Nov 2026 — src/lib/whatsapp-uses) and by SMS (owner, 4 Dec 2026 —
 * src/lib/msg91): before a meeting booked from a booking page, to the number its guest gave, at the hours an admin chose
 * for each in Settings › WhatsApp messages and Settings › SMS messages; each off until switched on. Not for a meeting
 * booked after the reminder's time had come — they've just booked it. Each step once a way, by its key; a meeting moved
 * to another time is reminded again for the new one. On the heartbeat. `sent` counts WhatsApps, `texted` SMS.
 */
export async function runAppointmentReminders(now = new Date()): Promise<{ sent: number; texted: number; reason?: string }> {
  // SMS's code is loaded only when MSG91 or Twilio is on (src/lib/sms/lazy.ts); trouble reading it never stops the WhatsApp.
  const smsLib = await smsCode().catch(() => null);
  const [whatsapp, sms] = await Promise.all([whatsappUseSetting("remind.appointment"), smsLib ? smsLib.smsUseSetting("remind.appointment").catch(() => null) : null]);
  const ways: Way[] = [];
  if (whatsapp?.enabled) ways.push({ name: "WhatsApp", hours: appointmentHours(whatsapp.options), send: (about) => sendUse({ key: "remind.appointment", contactId: null, ...about }) });
  if (smsLib && sms?.enabled) ways.push({ name: "SMS", hours: appointmentHours(sms.options), send: (about) => smsLib.sendSmsUse({ key: "remind.appointment", contactId: null, ...about }) });
  if (!ways.length) return { sent: 0, texted: 0, reason: "off" };
  const furthest = Math.max(...ways.flatMap((w) => w.hours));
  const bookings = await db.booking.findMany({
    where: { status: "CONFIRMED", startsAt: { gt: now, lte: new Date(now.getTime() + furthest * HOUR) } },
    orderBy: { startsAt: "asc" },
    take: 200,
    select: {
      id: true,
      startsAt: true,
      createdAt: true,
      name: true,
      phone: true,
      companyId: true,
      contactId: true,
      contact: { select: { phone: true } },
      page: { select: { title: true } },
      host: { select: { name: true } },
      detail: { select: { zone: true, cancelledAt: true } },
    },
  });
  const zone = await workspaceZone();
  let sent = 0;
  let texted = 0;
  for (const b of bookings) {
    if (b.detail?.cancelledAt) continue;
    const phone = b.phone?.trim() || b.contact?.phone || null;
    if (!phone) continue;
    const clock = clockFor(b.detail?.zone || zone);
    for (const way of ways) {
      const step = appointmentStep(b.startsAt.getTime() - now.getTime(), way.hours);
      if (step === null) continue;
      if (b.createdAt.getTime() > b.startsAt.getTime() - step * HOUR) continue;
      const out = await way
        .send({
          companyId: b.companyId,
          phone,
          values: [firstName(b.name), b.page.title, clock.dateTime(b.startsAt), b.host.name ?? "our team"],
          label: `${b.page.title} on ${clock.dateTime(b.startsAt)}`,
          claim: `appt:${b.id}:${step}:${b.startsAt.toISOString()}`,
        })
        .catch((err) => {
          console.error(`appointment reminder: ${way.name} failed`, err);
          return null;
        });
      if (out?.ok && way.name === "WhatsApp") sent += 1;
      if (out?.ok && way.name === "SMS") texted += 1;
    }
  }
  return { sent, texted };
}
