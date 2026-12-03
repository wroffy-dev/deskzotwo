import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { notifyUser } from "@/lib/notify";
import { recordAudit } from "@/lib/audit";
import { mayAccess } from "@/lib/authz/access";
import { countedAs } from "@/lib/customer-mail-cap";
import { mailboxState } from "@/lib/mail/mailbox";
import { textToHtml } from "@/lib/pipeline/automation-rules";
import { getOrganisation } from "@/lib/organisation";
import { getBranding } from "@/actions/branding";
import { workspaceClock } from "@/lib/time/workspace";
import { formatCalendarDay } from "@/lib/time/zone";
import { sendTimeFor } from "@/lib/nurture/replies";
import { tradeDocumentLabels, tradeDocumentStatusLabels } from "@/lib/trade-documents";
import { recipientNames } from "@/lib/documents/email-template";
import { recipientsFor, recipientsShownTo, BODY_MAX, SUBJECT_MAX } from "@/lib/documents/send-email";
import { documentSender, sendDocumentMail } from "@/lib/documents/mail-route";
import { documentThread, headersFor, rememberSent, replySubject } from "@/lib/documents/mail-thread";
import { allowanceRefusal, deskzoAllowance, recordDeskzoSend } from "@/lib/documents/deskzo-mail-allowance";
import { QUOTE_STATUS_LABELS, QUOTE_STEP_LABELS, QUOTE_STEPS, dueStep, quoteFollowUpBody, type QuoteStep } from "@/lib/email-followups/rules";
import { followUpConfig } from "@/lib/email-followups/settings";
import { automatedReason, normalizeText, topMessage } from "@/lib/email-contacts/parse";

/**
 * Quote follow-ups (owner, 27 Nov 2026 — email follow-ups, #7: "drafts on day 3 and day 7 and near expiry for the
 * salesperson to approve"). Off until an admin switches it on in Settings › Deskzo AI.
 *
 *   · A quote that was emailed from Deskzo and is still open (issued, not accepted, rejected or expired) gets a follow-up
 *     drafted N days after it went, M days after, and a few days before its valid-until date — each from a template, no
 *     AI, written by the heartbeat in working hours. The latest one due wins; none comes after the last.
 *   · It waits for the quote's salesperson (who it goes from) on the quote's page, and they're told. They change anything,
 *     untick people, and send — or set it aside, or stop the quote's follow-ups altogether. Nothing goes by itself.
 *   · It goes as a reply in the quote's own email thread (src/lib/documents/mail-thread.ts), the way the quote went
 *     (Settings › Document emails), to the people it went to who can still receive it; it's on the quote's email log and
 *     counts toward the most a customer gets in a day.
 *   · No longer needed — the quote was accepted, rejected or cancelled, it expired, or they replied about it by email (in a
 *     mailbox Deskzo reads) — a waiting draft is set aside by itself, saying why.
 */

const DAY = 86_400_000;
const DRAFTS_PER_TICK = 20;
const LOOK_BACK_DAYS = 120;

export class QuoteFollowUpRefusal extends Error {}

const STEP_OF = (n: number): QuoteStep => (n === 2 || n === 3 ? n : 1);

async function loadQuote(id: string) {
  return db.tradeDocument.findUnique({
    where: { id },
    select: {
      id: true,
      docNumber: true,
      docType: true,
      direction: true,
      status: true,
      companyId: true,
      salespersonId: true,
      createdById: true,
      validUntil: true,
      lastEmailedAt: true,
      company: { select: { name: true, managedByResellerId: true } },
    },
  });
}
type Quote = NonNullable<Awaited<ReturnType<typeof loadQuote>>>;

const isQuote = (q: Pick<Quote, "docType" | "direction">) => q.docType === "PROPOSAL" && q.direction === "SALES";
const ownerOf = (q: Pick<Quote, "salespersonId" | "createdById">) => q.salespersonId ?? q.createdById;
const label = () => tradeDocumentLabels.PROPOSAL;

/** The people the quote went to, the last time it was emailed. */
async function quoteRecipients(q: Pick<Quote, "id" | "lastEmailedAt">): Promise<string[]> {
  const rows = await db.marketingMessage.findMany({ where: { tradeDocumentId: q.id, status: "SENT", contactId: { not: null } }, orderBy: { sentAt: "desc" }, take: 40, select: { contactId: true, sentAt: true } });
  const at = q.lastEmailedAt?.getTime() ?? rows[0]?.sentAt?.getTime() ?? 0;
  // The send the document's last-emailed time is from: its rows are written in the same moment.
  const last = rows.filter((r) => r.sentAt && Math.abs(r.sentAt.getTime() - at) < 5 * 60_000);
  return [...new Set((last.length ? last : rows).map((r) => r.contactId!))];
}

/** Whether they wrote back about it by email since it went — in a mailbox Deskzo reads. */
async function repliedSince(q: Pick<Quote, "id" | "companyId" | "docNumber" | "lastEmailedAt">): Promise<Date | null> {
  if (!q.lastEmailedAt) return null;
  const contacts = await db.contact.findMany({ where: { id: { in: await quoteRecipients(q) } }, select: { email: true } });
  const addresses = contacts.map((c) => c.email?.toLowerCase()).filter((e): e is string => !!e);
  const thread = await documentThread(q.id);
  const about = [
    ...(addresses.length ? [{ fromEmail: { in: addresses } }] : []),
    { subject: { contains: q.docNumber, mode: "insensitive" as const } },
    ...(thread ? [{ subject: { contains: thread.subject.slice(0, 120), mode: "insensitive" as const } }] : []),
  ];
  const replies = await db.mailMessage
    .findMany({ where: { companyId: q.companyId, direction: "IN", sentAt: { gt: q.lastEmailedAt }, OR: about }, orderBy: { sentAt: "asc" }, take: 10, select: { sentAt: true, fromEmail: true, subject: true, bodyText: true } })
    .catch(() => []);
  // Their out-of-office answering the quote's email isn't a reply.
  const real = replies.find((r) => !automatedReason(r.fromEmail, r.subject, topMessage(normalizeText(r.bodyText))));
  return real?.sentAt ?? null;
}

/** Why a follow-up isn't wanted now, or null. */
async function noLongerWanted(q: Quote, now: Date): Promise<string | null> {
  if (q.status !== "ISSUED") return `It's ${(tradeDocumentStatusLabels[q.status] ?? q.status).toLowerCase()} now.`;
  const clock = await workspaceClock();
  if (q.validUntil && q.validUntil.getTime() < clock.calendarDate(now).getTime()) return "It has expired.";
  const replied = await repliedSince(q);
  if (replied) return `They replied on ${clock.date(replied)}.`;
  return null;
}

// ─── Drafting ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Leaves a step decided without a draft, so it isn't tried again every heartbeat. */
async function passStep(q: Pick<Quote, "id" | "salespersonId" | "createdById">, step: QuoteStep, why: string) {
  await db.quoteFollowUp.create({ data: { documentId: q.id, step, ownerId: ownerOf(q), status: "SKIPPED", subject: "", body: "", error: why.slice(0, 300) } }).catch(() => undefined);
}

/** Drafts the quote's follow-up for this step, waiting for its salesperson. Null when it can't be — the step is passed. */
export async function draftQuoteFollowUp(documentId: string, step: QuoteStep, now = new Date()): Promise<{ id: string } | null> {
  const q = await loadQuote(documentId);
  if (!q || !isQuote(q) || !q.lastEmailedAt) return null;
  const owner = await db.user.findUnique({ where: { id: ownerOf(q) }, select: { id: true, name: true, active: true } });
  if (!owner?.active) {
    await passStep(q, step, "Its salesperson no longer works here.");
    return null;
  }
  const reachable = (await recipientsFor(q.companyId)).filter((c) => c.canReceive && c.email);
  const went = new Set(await quoteRecipients(q));
  const to = reachable.filter((c) => went.has(c.id));
  if (!to.length) {
    await passStep(q, step, "Nobody it went to can be emailed now.");
    return null;
  }
  const clock = await workspaceClock();
  const thread = await documentThread(q.id);
  const subject = replySubject(thread?.subject ?? `${label()} ${q.docNumber}`).slice(0, SUBJECT_MAX);
  const body = quoteFollowUpBody(step, {
    names: recipientNames(to.map((c) => c.name)),
    label: label(),
    number: q.docNumber,
    sentOn: clock.date(q.lastEmailedAt),
    validUntil: q.validUntil ? formatCalendarDay(q.validUntil) : null,
    senderName: owner.name,
  });
  let made: { id: string };
  try {
    made = await db.$transaction(async (tx) => {
      // One waiting at a time: an earlier one not sent yet gives way to this one.
      await tx.quoteFollowUp.updateMany({ where: { documentId: q.id, status: "WAITING", step: { lt: step } }, data: { status: "SKIPPED", error: "A later follow-up took its place." } });
      return tx.quoteFollowUp.create({ data: { documentId: q.id, step, ownerId: owner.id, subject, body, contactIds: to.map((c) => c.id), createdAt: now }, select: { id: true } });
    });
  } catch (err) {
    if (err instanceof Error && "code" in err && (err as { code?: string }).code === "P2002") return null;
    throw err;
  }
  await notifyUser({
    userId: owner.id,
    type: "QUOTE_FOLLOW_UP",
    title: `Follow up on ${label().toLowerCase()} ${q.docNumber} to ${q.company.name}?`,
    message: `The ${QUOTE_STEP_LABELS[step].toLowerCase()} is drafted — check it on the ${label().toLowerCase()} and send it. Nothing goes until you do.`,
    link: `/documents/${q.id}#follow-up`,
  });
  return made;
}

export type QuoteFollowUpRun = { drafted: number; setAside: number; reason?: string };

/**
 * The heartbeat's turn: waiting drafts no longer wanted set aside, then the follow-ups due drafted — in working hours.
 * `documentIds`: only these quotes — a check's own, in a database full of real ones.
 */
export async function runQuoteFollowUps(now = new Date(), opts: { documentIds?: string[] } = {}): Promise<QuoteFollowUpRun> {
  const out: QuoteFollowUpRun = { drafted: 0, setAside: 0 };
  const only = opts.documentIds ? { documentId: { in: opts.documentIds } } : {};
  try {
    const config = await followUpConfig();
    if (!config.quotesOn) return { ...out, reason: "off" };
    for (const w of await db.quoteFollowUp.findMany({ where: { status: "WAITING", ...only }, orderBy: { createdAt: "asc" }, take: 100, select: { id: true, documentId: true } })) {
      const q = await loadQuote(w.documentId);
      const why = q ? await noLongerWanted(q, now) : "The quote isn't there any more.";
      if (!why) continue;
      await db.quoteFollowUp.updateMany({ where: { id: w.id, status: "WAITING" }, data: { status: "SKIPPED", error: `Not needed — ${why.charAt(0).toLowerCase()}${why.slice(1)}` } });
      out.setAside += 1;
    }

    const clock = await workspaceClock();
    if (sendTimeFor(now, clock.zone).getTime() > now.getTime()) return { ...out, reason: "outside working hours" };
    const today = clock.calendarDate(now);
    const quotes = await db.tradeDocument.findMany({
      where: {
        ...(opts.documentIds ? { id: { in: opts.documentIds } } : {}),
        docType: "PROPOSAL",
        direction: "SALES",
        status: "ISSUED",
        lastEmailedAt: { gte: new Date(now.getTime() - LOOK_BACK_DAYS * DAY) },
        company: { managedByResellerId: null },
        OR: [{ validUntil: null }, { validUntil: { gte: today } }],
      },
      orderBy: { lastEmailedAt: "asc" },
      take: 400,
      select: { id: true, companyId: true, docNumber: true, salespersonId: true, createdById: true, validUntil: true, lastEmailedAt: true, quoteFollowUps: { select: { step: true } } },
    });
    for (const q of quotes) {
      if (out.drafted >= DRAFTS_PER_TICK) break;
      const step = dueStep({
        emailedAt: q.lastEmailedAt!,
        validUntil: q.validUntil,
        today,
        now,
        made: new Set(q.quoteFollowUps.map((f) => f.step)),
        firstDays: config.quoteFirstDays,
        secondDays: config.quoteSecondDays,
        expiryDays: config.quoteExpiryDays,
      });
      if (!step) continue;
      // They wrote back about it: this one isn't wanted — decided once, not asked again every heartbeat.
      const replied = await repliedSince(q);
      if (replied) {
        await passStep(q, step, `They replied on ${clock.date(replied)}.`);
        continue;
      }
      try {
        if (await draftQuoteFollowUp(q.id, step, now)) out.drafted += 1;
      } catch (err) {
        console.error("[follow-ups] a quote follow-up couldn't be drafted", err instanceof Error ? err.message : err);
      }
    }
    return out;
  } catch (err) {
    if (notMigratedYet(err)) return { ...out, reason: "not migrated" };
    throw err;
  }
}

// ─── Sending, setting aside, stopping ──────────────────────────────────────────────────────────────────────────────

async function loadFollowUp(id: string) {
  return db.quoteFollowUp.findUnique({ where: { id } });
}

/** Whether this person may stop or set aside a quote's follow-ups: its salesperson, or somebody who may change the quote. */
async function mayManage(userId: string, q: Quote): Promise<boolean> {
  return ownerOf(q) === userId || (await mayAccess(userId, "documents", "edit", q.id));
}

/** Sends a waiting follow-up as its salesperson, as they changed it, to the people they kept ticked. */
export async function sendQuoteFollowUp(id: string, userId: string, edited: { subject: string; body: string; contactIds: string[] }, now = new Date()): Promise<{ to: string[] }> {
  const f = await loadFollowUp(id);
  if (!f || f.status !== "WAITING") throw new QuoteFollowUpRefusal("That follow-up isn't waiting any more.");
  if (!(await followUpConfig()).quotesOn) throw new QuoteFollowUpRefusal("Quote follow-ups are switched off in Settings › Deskzo AI.");
  if (f.ownerId !== userId) throw new QuoteFollowUpRefusal("Only the quote's salesperson sends this — it goes from them.");
  const subject = String(edited.subject ?? "").trim().slice(0, SUBJECT_MAX);
  const body = String(edited.body ?? "").trim().slice(0, BODY_MAX);
  if (subject.length < 3 || body.length < 20) throw new QuoteFollowUpRefusal("The email needs a subject and a few sentences.");
  const q = await loadQuote(f.documentId);
  if (!q) throw new QuoteFollowUpRefusal("The quote isn't there any more.");
  const why = await noLongerWanted(q, now);
  if (why) {
    await db.quoteFollowUp.update({ where: { id: f.id }, data: { status: "SKIPPED", error: `Not needed — ${why.charAt(0).toLowerCase()}${why.slice(1)}` } });
    throw new QuoteFollowUpRefusal(`Not sent — ${why.charAt(0).toLowerCase()}${why.slice(1)}`);
  }

  // To the ticked people the sender may see, who can still receive it — as the quote's own Mail would send.
  const chosen = new Set(edited.contactIds.map(String));
  const to = (await recipientsFor(q.companyId, userId)).filter((c) => chosen.has(c.id) && c.canReceive && c.email).map((c) => ({ id: c.id, name: c.name, email: c.email! }));
  if (!to.length) throw new QuoteFollowUpRefusal("Tick somebody at the customer who can receive it.");

  const sender = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true } });
  if (!sender) throw new QuoteFollowUpRefusal("Your account wasn't found.");
  const route = await documentSender(await mailboxState(userId));
  if (route.choice === "CONNECT") throw new QuoteFollowUpRefusal("Connect your mailbox first (your profile) — follow-ups go from you, as the quote did.");
  if (route.choice === "DESKZO") {
    const over = allowanceRefusal(await deskzoAllowance(userId), to.length);
    if (over) throw new QuoteFollowUpRefusal(over);
  }
  const thread = await documentThread(q.id);
  const headers = headersFor(sender.email, thread);
  const [org, branding] = await Promise.all([getOrganisation(), getBranding()]);
  const html = textToHtml(body);
  const outcome = await countedAs("automation", () =>
    sendDocumentMail(route.choice as Exclude<typeof route.choice, "CONNECT">, {
      senderUserId: sender.id,
      senderName: sender.name,
      senderEmail: sender.email ?? "",
      companyName: org.tradeName || org.legalName || branding.appName,
      to: to.map((r) => ({ name: r.name, email: r.email })),
      subject,
      html,
      text: body,
      thread: headers,
    }),
  );
  if (!outcome.ok) {
    await db.quoteFollowUp.update({ where: { id: f.id }, data: { error: outcome.error.slice(0, 500) } });
    throw new QuoteFollowUpRefusal(`It didn't go: ${outcome.error}`);
  }
  if (outcome.via === "DESKZO") await recordDeskzoSend(userId, q.id, to.length);
  // On the quote's email log, one row a person — not its last-emailed time, which the follow-ups count from.
  await db.marketingMessage.createMany({
    data: to.map((r) => ({
      token: randomBytes(24).toString("base64url"),
      companyId: q.companyId,
      contactId: r.id,
      channel: "EMAIL" as const,
      messageClass: "TRANSACTIONAL" as const,
      subject,
      body: html,
      textBody: body,
      toEmail: r.email,
      status: "SENT" as const,
      scheduledFor: now,
      sentAt: now,
      attempts: 1,
      sentByUserId: userId,
      tradeDocumentId: q.id,
      fromEmail: outcome.from,
    })),
  });
  await rememberSent(q.id, thread?.subject ?? subject, headers.messageId);
  await db.quoteFollowUp.update({ where: { id: f.id }, data: { status: "SENT", subject, body, contactIds: to.map((r) => r.id), sentAt: now, sentTo: to.map((r) => r.email).join(", ").slice(0, 1000), error: null } });
  await recordAudit({
    userId,
    action: "UPDATE",
    entityType: "TradeDocument",
    entityId: q.id,
    entityLabel: `${QUOTE_STEP_LABELS[STEP_OF(f.step)]} to ${label().toLowerCase()} ${q.docNumber} emailed to ${to.map((r) => r.email).join(", ")} from ${outcome.from} (${outcome.label})`.slice(0, 500),
  });
  return { to: to.map((r) => r.name) };
}

/** "Don't send": this one set aside; the next is still drafted when its day comes. */
export async function skipQuoteFollowUp(id: string, userId: string): Promise<void> {
  const f = await loadFollowUp(id);
  if (!f || f.status !== "WAITING") throw new QuoteFollowUpRefusal("That follow-up isn't waiting any more.");
  const q = await loadQuote(f.documentId);
  if (!q || !(await mayManage(userId, q))) throw new QuoteFollowUpRefusal("Only its salesperson, or somebody who can change the quote, decides on this.");
  const who = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
  await db.quoteFollowUp.updateMany({ where: { id: f.id, status: "WAITING" }, data: { status: "SKIPPED", error: `Set aside by ${who?.name ?? "somebody"}.` } });
}

/** No more follow-ups for this quote: the one waiting set aside, and the rest never drafted. */
export async function stopQuoteFollowUps(documentId: string, userId: string, now = new Date()): Promise<void> {
  const q = await loadQuote(documentId);
  if (!q || !isQuote(q)) throw new QuoteFollowUpRefusal("That quote isn't there any more.");
  if (!(await mayManage(userId, q))) throw new QuoteFollowUpRefusal("Only its salesperson, or somebody who can change the quote, can stop its follow-ups.");
  const [who, clock] = await Promise.all([db.user.findUnique({ where: { id: userId }, select: { name: true } }), workspaceClock()]);
  const why = `Follow-ups stopped by ${who?.name ?? "somebody"} on ${clock.date(now)}.`;
  await db.quoteFollowUp.updateMany({ where: { documentId, status: "WAITING" }, data: { status: "SKIPPED", error: why } });
  await db.quoteFollowUp.createMany({ data: QUOTE_STEPS.map((step) => ({ documentId, step, ownerId: ownerOf(q), status: "SKIPPED", subject: "", body: "", error: why })), skipDuplicates: true });
  await recordAudit({ userId, action: "UPDATE", entityType: "TradeDocument", entityId: documentId, entityLabel: `Follow-ups to ${label().toLowerCase()} ${q.docNumber} stopped` });
}

// ─── The quote's card ──────────────────────────────────────────────────────────────────────────────────────────────

export type QuoteFollowUpCard = {
  documentId: string;
  on: boolean;
  isOwner: boolean;
  ownerName: string | null;
  mayManage: boolean;
  open: { id: string; step: number; label: string; subject: string; body: string; recipients: { id: string; name: string; email: string | null; canReceive: boolean; ticked: boolean }[]; error: string | null } | null;
  history: { id: string; label: string; status: string; statusLabel: string; at: string; note: string | null }[];
  /** What happens next, or why nothing will. */
  note: string | null;
  stopped: boolean;
};

/** The follow-up card on a quote's page — null for anything but a sales quote, or when it's off and there's nothing to show. */
export async function quoteFollowUpCardOf(documentId: string, userId: string, now = new Date()): Promise<QuoteFollowUpCard | null> {
  const config = await followUpConfig();
  if (!config.migrated) return null;
  const q = await loadQuote(documentId);
  if (!q || !isQuote(q) || q.company.managedByResellerId) return null;
  const rows = await db.quoteFollowUp.findMany({ where: { documentId }, orderBy: { step: "asc" } });
  if (!config.quotesOn && !rows.some((r) => r.status !== "SKIPPED" || r.subject)) return null;
  if (q.status === "DRAFT" && !rows.length) return null;
  const clock = await workspaceClock();
  const ownerId = ownerOf(q);
  const owner = await db.user.findUnique({ where: { id: ownerId }, select: { name: true } });
  const isOwner = ownerId === userId;
  const manage = await mayManage(userId, q);
  const waiting = rows.find((r) => r.status === "WAITING") ?? null;
  const stopped = rows.some((r) => r.error?.startsWith("Follow-ups stopped"));

  let open: QuoteFollowUpCard["open"] = null;
  if (waiting) {
    const ticked = new Set(waiting.contactIds);
    const shown = isOwner ? await recipientsShownTo(q.companyId, userId) : [];
    open = {
      id: waiting.id,
      step: waiting.step,
      label: QUOTE_STEP_LABELS[STEP_OF(waiting.step)],
      subject: waiting.subject,
      body: waiting.body,
      recipients: shown.filter((c) => c.email).map((c) => ({ id: c.id, name: c.name, email: c.email, canReceive: c.canReceive, ticked: ticked.has(c.id) && c.canReceive })),
      error: waiting.error,
    };
  }
  const history = rows
    .filter((r) => r.status !== "WAITING" && !(r.status === "SKIPPED" && !r.subject && r.error?.startsWith("Follow-ups stopped")))
    .map((r) => ({
      id: r.id,
      label: QUOTE_STEP_LABELS[STEP_OF(r.step)],
      status: r.status,
      statusLabel: QUOTE_STATUS_LABELS[r.status] ?? r.status,
      at: clock.dateTimeShort(r.sentAt ?? r.updatedAt),
      note: r.status === "SENT" ? (r.sentTo ? `To ${r.sentTo}` : null) : r.error,
    }));

  let note: string | null = null;
  if (!waiting) {
    if (stopped) note = "Follow-ups are stopped for this quote.";
    else if (!config.quotesOn) note = "Quote follow-ups are switched off in Settings › Deskzo AI.";
    else if (!q.lastEmailedAt) note = q.status === "ISSUED" ? "Follow-ups begin once it's emailed to the customer from here." : null;
    else {
      const why = await noLongerWanted(q, now);
      if (why) note = `No more follow-ups — ${why.charAt(0).toLowerCase()}${why.slice(1)}`;
      else {
        const made = new Set(rows.map((r) => r.step));
        const emailed = q.lastEmailedAt.getTime();
        const upcoming: { step: QuoteStep; at: number }[] = [];
        if (config.quoteFirstDays && !made.has(1) && !made.has(2) && !made.has(3)) upcoming.push({ step: 1, at: emailed + config.quoteFirstDays * DAY });
        if (config.quoteSecondDays && !made.has(2) && !made.has(3)) upcoming.push({ step: 2, at: emailed + config.quoteSecondDays * DAY });
        if (config.quoteExpiryDays && q.validUntil && !made.has(3)) upcoming.push({ step: 3, at: Math.max(emailed + DAY, q.validUntil.getTime() - config.quoteExpiryDays * DAY) });
        const next = upcoming.filter((u) => !q.validUntil || u.at <= q.validUntil.getTime() + DAY).sort((a, b) => a.at - b.at)[0];
        note = next
          ? `Next: the ${QUOTE_STEP_LABELS[next.step].toLowerCase()}, drafted for ${isOwner ? "you" : (owner?.name ?? "its salesperson")} ${next.at <= now.getTime() ? "in the next working hours" : `on ${clock.date(new Date(next.at))}`}. Nothing goes until it's sent.`
          : "No more follow-ups are due for this quote.";
      }
    }
  }
  return { documentId, on: config.quotesOn, isOwner, ownerName: owner?.name ?? null, mayManage: manage, open, history, note, stopped };
}

export type QuoteFollowUpReport = { drafted: number; sent: number; setAside: number; waitingNow: number };

/** The last 30 days, for Settings. */
export async function quoteFollowUpReport(now = new Date()): Promise<QuoteFollowUpReport> {
  const since = new Date(now.getTime() - 30 * DAY);
  try {
    const [drafted, sent, setAside, waitingNow] = await Promise.all([
      db.quoteFollowUp.count({ where: { createdAt: { gte: since }, NOT: { subject: "" } } }),
      db.quoteFollowUp.count({ where: { status: "SENT", sentAt: { gte: since } } }),
      db.quoteFollowUp.count({ where: { status: "SKIPPED", updatedAt: { gte: since }, NOT: { subject: "" } } }),
      db.quoteFollowUp.count({ where: { status: "WAITING" } }),
    ]);
    return { drafted, sent, setAside, waitingNow };
  } catch (err) {
    if (notMigratedYet(err)) return { drafted: 0, sent: 0, setAside: 0, waitingNow: 0 };
    throw err;
  }
}
