import { db } from "@/lib/db";
import { clockFor } from "@/lib/time/zone";
import { workspaceZone } from "@/lib/time/workspace";
import { appointmentHours, firstName } from "@/lib/whatsapp-uses/catalogue";
import { sendUse, whatsappUseSetting } from "@/lib/whatsapp-uses/server";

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

/**
 * Appointment reminders by WhatsApp (owner, 28 Nov 2026 — src/lib/whatsapp-uses): before a meeting booked from a booking
 * page, to the number its guest gave, at the hours an admin chose in Settings › WhatsApp messages; off until switched on.
 * Not for a meeting booked after the reminder's time had come — they've just booked it. Each step once, by its key; a
 * meeting moved to another time is reminded again for the new one. On the heartbeat.
 */
export async function runAppointmentReminders(now = new Date()): Promise<{ sent: number; reason?: string }> {
  const setting = await whatsappUseSetting("remind.appointment");
  if (!setting?.enabled) return { sent: 0, reason: "off" };
  const hours = appointmentHours(setting.options);
  const furthest = Math.max(...hours);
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
  for (const b of bookings) {
    if (b.detail?.cancelledAt) continue;
    const step = appointmentStep(b.startsAt.getTime() - now.getTime(), hours);
    if (step === null) continue;
    if (b.createdAt.getTime() > b.startsAt.getTime() - step * HOUR) continue;
    const phone = b.phone?.trim() || b.contact?.phone || null;
    if (!phone) continue;
    const clock = clockFor(b.detail?.zone || zone);
    const out = await sendUse({
      key: "remind.appointment",
      companyId: b.companyId,
      contactId: null,
      phone,
      values: [firstName(b.name), b.page.title, clock.dateTime(b.startsAt), b.host.name ?? "our team"],
      label: `${b.page.title} on ${clock.dateTime(b.startsAt)}`,
      claim: `appt:${b.id}:${step}:${b.startsAt.toISOString()}`,
    }).catch((err) => {
      console.error("appointment reminder: WhatsApp failed", err);
      return null;
    });
    if (out?.ok) sent += 1;
  }
  return { sent };
}
