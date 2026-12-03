import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { notifyUser } from "@/lib/notify";
import { workspaceClock } from "@/lib/time/workspace";
import { peopleHolding } from "@/lib/orders/handoff";
import { can } from "@/lib/authz/resolve";
import { windowStart } from "@/lib/ai/team-daily";
import type { FilledField } from "@/lib/email-contacts/server";

/**
 * The morning note of "Contacts from email" (owner, 29 Nov 2026): each working morning after nine, once — what was filled
 * from email signatures since the last working day, and the new senders waiting to be added. To whoever would see them
 * on Contacts › Suggested from email: the people in whose mailboxes they were read, their own; whoever manages the
 * workspace's settings, everybody's. Nobody with nothing to hear about is told anything. Never throws for a person.
 */

const JOB = "contacts-from-email-daily";
const SEND_HOUR = 9;
const DAY = 86_400_000;
const LABEL: Record<FilledField["field"], string> = { phone: "phone", linkedinUrl: "LinkedIn", designationId: "designation" };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export type MorningFacts = { contacts: number; byField: Record<string, number>; newSenders: number; waiting: number };

/** The note in words, or null when there is nothing to say. */
export function morningWords(f: MorningFacts, since: string): string | null {
  if (f.contacts === 0 && f.newSenders === 0) return null;
  const parts: string[] = [];
  if (f.contacts > 0) {
    const fields = Object.entries(f.byField)
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k} ${n}`)
      .join(", ");
    parts.push(`${plural(f.contacts, "contact was", "contacts were")} filled from email signatures${fields ? ` (${fields})` : ""}`);
  }
  if (f.newSenders > 0) parts.push(`${plural(f.newSenders, "new sender is", "new senders are")} waiting to be added${f.waiting > f.newSenders ? ` — ${f.waiting} in all` : ""}`);
  return `${since}, ${parts.join(", and ")}.`;
}

export type MorningRun = { told: number; reason?: string };

export async function runContactsFromEmailMorning(now = new Date()): Promise<MorningRun> {
  try {
    const clock = await workspaceClock();
    const p = clock.parts(now);
    if (p.weekday === 0 || p.weekday === 6) return { told: 0, reason: "weekend" };
    if (p.hour < SEND_HOUR) return { told: 0, reason: "before nine" };
    const today = clock.today(now);
    const fromKey = windowStart(today, p.weekday);
    const from = clock.startOfDay(fromKey) ?? new Date(now.getTime() - DAY);
    const to = clock.startOfDay(today) ?? now;
    // Nothing read since: no claim taken, so a mailbox switched on later in the morning is still told about today.
    const [fills, fresh] = await Promise.all([
      db.emailContactFill.findMany({ where: { filledAt: { gte: from, lt: to }, undoneAt: null }, select: { contactId: true, mailboxUserId: true, fields: true } }),
      db.emailContactSuggestion.findMany({ where: { status: "OPEN", createdAt: { gte: from, lt: to } }, select: { seenBy: true } }),
    ]);
    if (fills.length === 0 && fresh.length === 0) return { told: 0, reason: "nothing to say" };
    try {
      await db.dailyJobRun.create({ data: { job: JOB, day: clock.calendarDate(now), ranAt: now } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { told: 0, reason: "already sent" };
      throw err;
    }

    const admins = new Set(await peopleHolding("settings.manage"));
    const people = new Set<string>([...admins, ...fills.map((f) => f.mailboxUserId), ...fresh.flatMap((s) => s.seenBy)]);
    const since = p.weekday === 1 ? "Since Friday" : "Yesterday";
    const day = fromKey;
    let told = 0;
    for (const userId of people) {
      try {
        // The resolver, not the session's question (canViewContacts): this runs with nobody signed in.
        if (!(await can(userId, "contacts.view"))) continue;
        const all = admins.has(userId);
        const mine = all ? fills : fills.filter((f) => f.mailboxUserId === userId);
        const byField: Record<string, number> = {};
        for (const f of mine) {
          for (const field of Array.isArray(f.fields) ? (f.fields as FilledField[]) : []) {
            const label = LABEL[field.field];
            if (label) byField[label] = (byField[label] ?? 0) + 1;
          }
        }
        const seen = (s: { seenBy: string[] }) => all || s.seenBy.includes(userId);
        const words = morningWords(
          {
            contacts: new Set(mine.map((f) => f.contactId)).size,
            byField,
            newSenders: fresh.filter(seen).length,
            waiting: await db.emailContactSuggestion.count({ where: { status: "OPEN", ...(all ? {} : { seenBy: { has: userId } }) } }),
          },
          since,
        );
        if (!words) continue;
        await notifyUser({
          userId,
          type: "CONTACTS_FROM_EMAIL",
          title: "Contacts from email",
          message: words,
          link: mine.length ? `/contacts/suggested?view=updated&day=${day}` : "/contacts/suggested",
        });
        told += 1;
      } catch (err) {
        console.error("[contacts-from-email-daily] a note failed", err instanceof Error ? err.message : err);
      }
    }
    return { told };
  } catch (err) {
    if (notMigratedYet(err)) return { told: 0, reason: "not ready" };
    throw err;
  }
}
