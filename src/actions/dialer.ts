"use server";

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireModuleUser } from "@/lib/modules-access";
import { isModuleEnabled } from "@/actions/module";
import { STILL_THERE } from "@/lib/contacts/left";
import { contactMasker, maskedInLists } from "@/lib/contacts/masking";
import { callAccess, contactAccess, throughAccount } from "@/lib/authz/access";
import { can } from "@/lib/authz/resolve";
import { callerCard, maskMatchNames, matchNumbers, numberKey, type CallerCard, type PhoneMatch } from "@/lib/app/match";
import { noteUnmatched, probeBudgetSpent } from "@/lib/app/probe-cap";
import { workspaceClock } from "@/lib/time/workspace";

/**
 * The dialer on the rail (owner, 3 Dec 2026 — "phone dialer on workspace itself"; src/components/calls/rail-dialer.tsx):
 * who a typed number or name is, the calls owed today, and the calls missed — for whoever may log calls. The call itself
 * is placed and logged by the Call button's own dialog (src/components/calls/call-button.tsx `CallDialog`): through the
 * business line, by ringing the person's phone, or dialled by hand — the same rules, nothing new to place a call.
 *
 * Who a number is reads only the contacts this person may open (src/lib/app/match.ts, the Deskzo app's caller ID), with
 * the same guard against guessing masked numbers: somebody who sees phones masked gets no answers once a day's misses
 * pass the cap (src/lib/app/probe-cap.ts) — counted per person here, beside the app's per phone.
 */

async function dialerUser() {
  const user = await requireModuleUser("calls");
  if (!(await isModuleEnabled("calls"))) return null;
  return user;
}

export type DialerHit = {
  contact: { id: string; name: string; designation: string; phone: string | null };
  company: { id: string; name: string };
};

export type DialerLookup =
  | { kind: "number"; number: string; card: (CallerCard & { phone: string | null }) | null; capped?: boolean }
  | { kind: "names"; hits: DialerHit[] }
  | { kind: "none" };

/** The card for one match: the caller card, and the contact's number as this person may see it. */
async function cardFor(userId: string, match: PhoneMatch): Promise<CallerCard & { phone: string | null }> {
  const [card, contact, m] = await Promise.all([
    callerCard(userId, match),
    db.contact.findUnique({ where: { id: match.contact.id }, select: { phone: true } }),
    contactMasker(userId, "list", [match.contact.id]),
  ]);
  return { ...card, phone: m.present(match.contact.id, "phone", contact?.phone ?? null) };
}

/**
 * What was typed: ten digits or more is a number — who it is, or nobody; anything else of two letters or more is a name —
 * the contacts and companies' people it may be, those with a number first.
 */
export async function dialerLookup(query: string): Promise<DialerLookup> {
  const user = await dialerUser();
  if (!user) return { kind: "none" };
  const typed = String(query ?? "").trim().slice(0, 80);
  const key = numberKey(typed);
  if (key && /^[\d\s()+-]+$/.test(typed)) {
    const masked = (await maskedInLists(user.id)).phone;
    const budget = `web:${user.id}`;
    if (masked && probeBudgetSpent(budget)) return { kind: "number", number: typed, card: null, capped: true };
    const matches = await matchNumbers(user.id, [typed]);
    if (masked && !matches.has(key)) noteUnmatched(budget, [key]);
    const match = (await maskMatchNames(user.id, matches)).get(key);
    return { kind: "number", number: typed, card: match ? await cardFor(user.id, match) : null };
  }
  if (typed.length < 2 || !(await can(user.id, "contacts.view"))) return { kind: "none" };
  const where: Prisma.ContactWhereInput = {
      AND: [
        STILL_THERE,
        { company: { managedByResellerId: null } },
        { OR: [{ name: { contains: typed, mode: "insensitive" } }, { company: { name: { contains: typed, mode: "insensitive" } } }] },
        await throughAccount(user.id, "view"),
        await contactAccess(user.id, "view"),
      ],
  };
  const rows = await db.contact.findMany({
    where,
    orderBy: [{ isPrimary: "desc" }, { name: "asc" }],
    take: 12,
    select: { id: true, name: true, designation: true, phone: true, company: { select: { id: true, name: true } } },
  });
  const m = await contactMasker(user.id, "list", rows.map((r) => r.id));
  const hits = rows
    .map((r) => ({
      contact: { id: r.id, name: m.present(r.id, "name", r.name) ?? "", designation: r.designation, phone: m.present(r.id, "phone", r.phone) },
      company: r.company,
    }))
    // Somebody who can be called first.
    .sort((a, b) => Number(!a.contact.phone) - Number(!b.contact.phone))
    .slice(0, 8);
  return { kind: "names", hits };
}

/** One contact's card — picked from the names, so the panel shows who before the call. */
export async function dialerCard(contactId: string): Promise<(CallerCard & { phone: string | null }) | null> {
  const user = await dialerUser();
  if (!user || typeof contactId !== "string") return null;
  const c = await db.contact.findFirst({
    where: { AND: [{ id: contactId }, STILL_THERE, await throughAccount(user.id, "view"), await contactAccess(user.id, "view")] },
    select: { id: true, name: true, designation: true, contactSeq: true, company: { select: { id: true, name: true, companySeq: true, ownerUserId: true } } },
  });
  if (!c) return null;
  const match: PhoneMatch = {
    key: "",
    contact: { id: c.id, ref: null, name: c.name, designation: c.designation },
    company: { id: c.company.id, ref: null, name: c.company.name, ownerUserId: c.company.ownerUserId },
    alsoOn: 0,
  };
  return cardFor(user.id, (await maskMatchNames(user.id, new Map([["k", match]]))).get("k") ?? match);
}

export type DialerCallback = {
  id: string;
  dueAt: string;
  overdue: boolean;
  missed: boolean;
  notes: string | null;
  company: { id: string; name: string };
  contact: { id: string; name: string; phone: string | null } | null;
  number: string | null;
  leadId: string | null;
};

export type DialerQueue = {
  /** Callbacks owed by today's end, oldest first — the next call at the top. */
  callbacks: DialerCallback[];
  /** Calling activities with records waiting for this person. */
  activities: { id: string; name: string; waiting: number }[];
  /** Calls in that nobody took, the last three days. */
  missed: { id: string; at: string; number: string; who: string | null; company: { id: string; name: string } }[];
};

const DAY = 86_400_000;

export async function dialerQueue(): Promise<DialerQueue | null> {
  const user = await dialerUser();
  if (!user) return null;
  const clock = await workspaceClock();
  const end = clock.endOfDay(clock.today()) ?? new Date(Date.now() + DAY);
  const now = new Date();
  const scope = { AND: [await throughAccount(user.id, "view"), await callAccess(user.id, "view")] };
  const [owed, waiting, missedRows] = await Promise.all([
    db.callLog.findMany({
      where: { AND: [scope, { userId: user.id, followUpAt: { not: null, lte: end }, followUpDone: false }] },
      orderBy: { followUpAt: "asc" },
      take: 30,
      select: { id: true, followUpAt: true, notes: true, phoneNumber: true, direction: true, outcome: true, leadId: true, company: { select: { id: true, name: true } }, contact: { select: { id: true, name: true, phone: true } } },
    }),
    db.workbookRecord.groupBy({ by: ["workbookId"], where: { assignedToUserId: user.id, status: "PENDING" }, _count: { _all: true } }),
    db.callLog.findMany({
      where: { AND: [scope, { userId: user.id, direction: "INBOUND", outcome: { not: "CONNECTED" }, startedAt: { gte: new Date(now.getTime() - 3 * DAY) } }] },
      orderBy: { startedAt: "desc" },
      take: 10,
      select: { id: true, startedAt: true, phoneNumber: true, company: { select: { id: true, name: true } }, contact: { select: { id: true, name: true } } },
    }),
  ]);
  const books = waiting.length ? await db.workbook.findMany({ where: { id: { in: waiting.map((w) => w.workbookId) } }, select: { id: true, name: true } }) : [];
  const ids = [...owed.flatMap((r) => (r.contact ? [r.contact.id] : [])), ...missedRows.flatMap((r) => (r.contact ? [r.contact.id] : []))];
  const m = await contactMasker(user.id, "list", ids);
  const show = (id: string | undefined, field: "name" | "phone", value: string | null) => (id ? m.present(id, field, value) : value);
  return {
    callbacks: owed.map((r) => ({
      id: r.id,
      dueAt: r.followUpAt!.toISOString(),
      overdue: r.followUpAt! < now,
      missed: r.direction === "INBOUND" && r.outcome !== "CONNECTED",
      notes: r.notes,
      company: r.company,
      contact: r.contact ? { id: r.contact.id, name: show(r.contact.id, "name", r.contact.name) ?? "", phone: show(r.contact.id, "phone", r.contact.phone ?? r.phoneNumber) } : null,
      number: r.contact ? null : r.phoneNumber,
      leadId: r.leadId,
    })),
    activities: waiting
      .map((w) => ({ id: w.workbookId, name: books.find((b) => b.id === w.workbookId)?.name ?? "Calling activity", waiting: w._count._all }))
      .sort((a, b) => b.waiting - a.waiting),
    missed: missedRows.map((r) => ({
      id: r.id,
      at: r.startedAt.toISOString(),
      number: (r.contact ? show(r.contact.id, "phone", r.phoneNumber) : r.phoneNumber) ?? "",
      who: r.contact ? show(r.contact.id, "name", r.contact.name) : null,
      company: r.company,
    })),
  };
}
