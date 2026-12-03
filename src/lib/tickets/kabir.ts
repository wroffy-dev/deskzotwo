import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { currentTenant } from "@/lib/tenancy/resolve";
import { automationUserId } from "@/lib/automation-user";
import { styled } from "@/lib/ai/house-style";
import { AiRefusal, aiTurn, aiUnavailable } from "@/lib/ai/gateway";
import { searchKnowledge } from "@/lib/ai-knowledge/search";
import { visiblePart } from "@/lib/support-mail/rules";

/**
 * Kabir on every ticket (owner, 29 Nov 2026 — "build phase 1 and 2"): whichever way a ticket came in — the helpdesk
 * address, the portal, a person's mailbox, by hand — he drafts an answer to the customer's last message for the agent to
 * check and send, and once a thread is long, sums it up for whoever picks it up.
 *
 *   · Never sent to anybody by himself: a draft waits beside the reply box, "Insert into reply" puts it there.
 *   · A draft reads the customer's messages and the answers already sent them, and the workspace's AI Knowledge files
 *     shared with customers — never the team's internal comments, which aren't the customer's to see. A summary reads
 *     everything on the ticket, comments included: it is the team's.
 *   · Written when there's something new: a draft for each new customer message the team hasn't answered, a summary at
 *     five messages and again every two more. Charged to whoever the ticket is assigned to (nobody assigned, nothing by
 *     himself); a person who asks pays for what they ask. Kabir switched off, Deskzo AI off or out of credits: nothing.
 *   · The heartbeat's sweep looks at open tickets touched in the last week, a few at a time.
 */

export const SUMMARY_FROM = 5;
const SUMMARY_EVERY = 2;
const DRAFT_MAX = 1800;
const SUMMARY_MAX = 1200;
const PER_SWEEP = 8;
const DAY = 86_400_000;
const OPEN = ["OPEN", "IN_PROGRESS", "ON_HOLD"] as const;

type Speaker = "CUSTOMER" | "US" | "TEAM";
export type ThreadLine = { speaker: Speaker; who: string; at: Date; text: string; key: string };
export type Thread = { id: string; seq: number; title: string; company: string; lines: ThreadLine[]; assignee: string | null };

type Writer = (input: { kind: "DRAFT" | "SUMMARY" | "GUIDE"; system: string; question: string; chargedTo: string }) => Promise<string | null>;
let testWriter: Writer | null = null;
/** For the checks: Kabir's words come from here instead of a model. Null puts the gateway back. */
export function setTestTicketWriter(writer: Writer | null) {
  testWriter = writer;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const KABIR_COMMENT = /^Kabir's draft answer — not sent/;

/** A ticket's conversation, oldest first: what the customer wrote, what we sent, and (for the team) the comments. */
export async function threadOf(ticketId: string): Promise<Thread | null> {
  const t = await db.ticket.findUnique({
    where: { id: ticketId },
    select: {
      id: true,
      ticketSeq: true,
      title: true,
      description: true,
      createdAt: true,
      assignedToUserId: true,
      company: { select: { name: true } },
      contact: { select: { name: true } },
      createdBy: { select: { name: true } },
      emails: { where: { state: { not: "FAILED" } }, orderBy: { createdAt: "asc" }, select: { id: true, direction: true, fromName: true, fromAddress: true, body: true, createdAt: true, sentBy: { select: { name: true } } } },
      comments: { orderBy: { createdAt: "asc" }, select: { id: true, body: true, createdAt: true, user: { select: { name: true } } } },
    },
  });
  if (!t) return null;
  const lines: ThreadLine[] = [];
  if (t.description?.trim()) lines.push({ speaker: "CUSTOMER", who: t.contact?.name ?? t.createdBy.name, at: t.createdAt, text: t.description.trim(), key: "description" });
  for (const e of t.emails) {
    const text = visiblePart(e.body).visible.trim();
    if (!text) continue;
    lines.push(e.direction === "INBOUND" ? { speaker: "CUSTOMER", who: e.fromName ?? e.fromAddress, at: e.createdAt, text, key: `email:${e.id}` } : { speaker: "US", who: e.sentBy?.name ?? "Support", at: e.createdAt, text, key: `email:${e.id}` });
  }
  for (const c of t.comments) {
    // His own older drafts (a mailbox's ticket, before 29 Nov 2026) aren't the team talking.
    if (KABIR_COMMENT.test(c.body)) continue;
    lines.push({ speaker: "TEAM", who: c.user.name, at: c.createdAt, text: c.body.trim(), key: `comment:${c.id}` });
  }
  lines.sort((a, b) => a.at.getTime() - b.at.getTime());
  return { id: t.id, seq: t.ticketSeq, title: t.title, company: t.company.name, lines, assignee: t.assignedToUserId };
}

/** The customer's message still waiting for our answer — the last thing said to or by the customer, when it was theirs. */
export function waitingMessage(thread: Thread): ThreadLine | null {
  const outward = thread.lines.filter((l) => l.speaker !== "TEAM");
  const last = outward.at(-1);
  return last && last.speaker === "CUSTOMER" ? last : null;
}

/** How many messages the thread has, comments included — what a summary is measured by. */
export const threadLength = (thread: Thread) => thread.lines.length;

/** Whether a summary is due: five messages or more, and none yet, or two more since the last. */
export function summaryDue(length: number, lastSummaryAt: number | null): boolean {
  if (length < SUMMARY_FROM) return false;
  return lastSummaryAt === null || length >= lastSummaryAt + SUMMARY_EVERY;
}

function draftSystem(business: string, knowledge: { file: string; heading: string; text: string }[]): string {
  return [
    `You are Kabir, on the support desk of ${business}. Draft the answer to the customer's latest message on this ticket. A support agent will check it, change it if need be, and send it.`,
    "Use only the conversation and the knowledge below. Never promise a date, a refund, a price, a replacement or anything about the customer's own account or order — the agent decides those. Don't repeat what we already told them.",
    "When the knowledge doesn't answer it, write a short, kind reply saying it's being looked into and asking for exactly what would help (a screenshot, the error's wording, when it started).",
    "Plain text, under 170 words, no subject line, no sign-off.",
    "",
    knowledge.length ? "Knowledge:" : "Knowledge: none.",
    ...knowledge.map((k) => `— ${k.file}${k.heading ? ` › ${k.heading}` : ""}:\n${k.text}`),
  ].join("\n");
}

const SUMMARY_SYSTEM = [
  "You are Kabir, on a support desk. Sum up this ticket for the colleague picking it up, from the conversation below.",
  "Say, in this order and in plain words: what the customer needs; what has been tried or told them so far; where it stands now and what is waiting (on us or on them).",
  "Three to five short lines, no headings, no greeting. Name people as the conversation names them. Don't invent anything that isn't in it.",
].join("\n");

function transcript(thread: Thread, withTeam: boolean): string {
  const said = thread.lines
    .filter((l) => withTeam || l.speaker !== "TEAM")
    .slice(-14)
    .map((l) => `[${l.speaker === "CUSTOMER" ? "Customer" : l.speaker === "US" ? "We replied" : "Team note"} — ${l.who}]\n${clip(l.text, 1500)}`)
    .join("\n\n");
  return `Ticket TCK-${thread.seq}: ${thread.title}\nCustomer: ${thread.company}\n\n${said}`;
}

/** Kabir's words for a ticket — the test writer in the checks, else the gateway, as the feature `kind` names. Null when he can't. */
export async function kabirWrite(kind: "DRAFT" | "SUMMARY" | "GUIDE", system: string, question: string, chargedTo: string): Promise<string | null> {
  if (testWriter) return testWriter({ kind, system, question, chargedTo });
  const feature = kind === "DRAFT" ? "tickets.draft" : kind === "GUIDE" ? "tickets.guide" : "tickets.summary";
  if (await aiUnavailable(chargedTo, feature)) return null;
  const outcome = await aiTurn({ userId: chargedTo, feature, system, history: [{ role: "user", text: question }], tools: [] });
  return outcome.stop === "done" ? outcome.text : null;
}

export type NoteOutcome = { ok: true; text: string } | { ok: false; why: string };

/** Kabir's draft answer to the customer's waiting message, kept for the ticket. */
export async function draftAnswer(ticketId: string, chargedTo: string): Promise<NoteOutcome> {
  try {
    const thread = await threadOf(ticketId);
    if (!thread) return { ok: false, why: "That ticket isn't there any more." };
    const waiting = waitingMessage(thread);
    if (!waiting) return { ok: false, why: "The customer hasn't written since the last answer — there's nothing to answer yet." };
    const knowledge = testWriter ? [] : await searchKnowledge(`${thread.title}\n${waiting.text.slice(0, 1000)}`, 3, { forCustomers: true });
    const business = testWriter ? "the business" : (await currentTenant()).name || "the business";
    const system = testWriter ? draftSystem(business, knowledge) : await styled(draftSystem(business, knowledge), { signOff: false });
    const text = (await kabirWrite("DRAFT", system, transcript(thread, false), chargedTo))?.trim() ?? "";
    if (!text) return { ok: false, why: "Kabir couldn't write a draft just now — Deskzo AI may be off, out of credits, or Kabir switched off." };
    await db.ticketAiNote.create({ data: { ticketId, kind: "DRAFT", text: text.slice(0, DRAFT_MAX), basedOn: waiting.key, messageCount: threadLength(thread), chargedToId: chargedTo } });
    return { ok: true, text };
  } catch (err) {
    if (err instanceof AiRefusal) return { ok: false, why: err.message };
    if (notMigratedYet(err)) return { ok: false, why: "This works once your workspace has the latest update." };
    throw err;
  }
}

/** Kabir's summary of the thread so far, kept for the ticket. */
export async function summarise(ticketId: string, chargedTo: string): Promise<NoteOutcome> {
  try {
    const thread = await threadOf(ticketId);
    if (!thread) return { ok: false, why: "That ticket isn't there any more." };
    if (thread.lines.length < 2) return { ok: false, why: "There's hardly anything to sum up yet." };
    const text = (await kabirWrite("SUMMARY", SUMMARY_SYSTEM, transcript(thread, true), chargedTo))?.trim() ?? "";
    if (!text) return { ok: false, why: "Kabir couldn't sum it up just now — Deskzo AI may be off, out of credits, or Kabir switched off." };
    await db.ticketAiNote.create({ data: { ticketId, kind: "SUMMARY", text: text.slice(0, SUMMARY_MAX), basedOn: `length:${threadLength(thread)}`, messageCount: threadLength(thread), chargedToId: chargedTo } });
    return { ok: true, text };
  } catch (err) {
    if (err instanceof AiRefusal) return { ok: false, why: err.message };
    if (notMigratedYet(err)) return { ok: false, why: "This works once your workspace has the latest update." };
    throw err;
  }
}

export type KabirNotes = {
  draft: { id: string; text: string; at: string; forMessage: string; current: boolean } | null;
  summary: { id: string; text: string; at: string; length: number; behind: number } | null;
  waiting: boolean;
  length: number;
};

/** What Kabir has for a ticket now: its latest draft (still for the waiting message, or not), its latest summary. */
export async function kabirNotes(ticketId: string): Promise<KabirNotes> {
  const thread = await threadOf(ticketId);
  const empty: KabirNotes = { draft: null, summary: null, waiting: false, length: 0 };
  if (!thread) return empty;
  let rows: { id: string; kind: string; text: string; basedOn: string; messageCount: number; createdAt: Date; usedAt: Date | null; dismissedAt: Date | null }[];
  try {
    rows = await db.ticketAiNote.findMany({ where: { ticketId }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, kind: true, text: true, basedOn: true, messageCount: true, createdAt: true, usedAt: true, dismissedAt: true } });
  } catch (err) {
    if (notMigratedYet(err)) return empty;
    throw err;
  }
  const waiting = waitingMessage(thread);
  // Only his latest draft: once it is put in the reply or waved away, an older one is never offered instead.
  const latest = rows.find((r) => r.kind === "DRAFT");
  const draft = latest && !latest.usedAt && !latest.dismissedAt ? latest : undefined;
  const summary = rows.find((r) => r.kind === "SUMMARY" && !r.dismissedAt);
  const length = threadLength(thread);
  return {
    waiting: !!waiting,
    length,
    draft: draft ? { id: draft.id, text: draft.text, at: draft.createdAt.toISOString(), forMessage: draft.basedOn, current: !!waiting && waiting.key === draft.basedOn } : null,
    summary: summary ? { id: summary.id, text: summary.text, at: summary.createdAt.toISOString(), length: summary.messageCount, behind: Math.max(0, length - summary.messageCount) } : null,
  };
}

/**
 * The heartbeat's look (owner, 29 Nov 2026): open, assigned tickets touched in the last week — a draft for a customer's
 * message the team hasn't answered and Kabir hasn't drafted for, a summary when one's due. A few a tick.
 */
export async function kabirSweep(now = new Date()): Promise<{ drafts: number; summaries: number }> {
  const out = { drafts: 0, summaries: 0 };
  let tickets: { id: string; assignedToUserId: string | null }[];
  try {
    tickets = await db.ticket.findMany({
      where: { status: { in: [...OPEN] }, assignedToUserId: { not: null }, updatedAt: { gte: new Date(now.getTime() - 7 * DAY) } },
      orderBy: { updatedAt: "desc" },
      take: 60,
      select: { id: true, assignedToUserId: true },
    });
    if (!tickets.length) return out;
    await db.ticketAiNote.count({ where: { ticketId: tickets[0]!.id } });
  } catch (err) {
    if (notMigratedYet(err)) return out;
    throw err;
  }
  const kabir = await automationUserId();
  let work = 0;
  for (const t of tickets) {
    if (work >= PER_SWEEP) break;
    const thread = await threadOf(t.id);
    if (!thread || !t.assignedToUserId || t.assignedToUserId === kabir) continue;
    const notes = await db.ticketAiNote.findMany({ where: { ticketId: t.id }, orderBy: { createdAt: "desc" }, select: { kind: true, basedOn: true, messageCount: true } });
    const waiting = waitingMessage(thread);
    if (waiting && !notes.some((n) => n.kind === "DRAFT" && n.basedOn === waiting.key)) {
      work += 1;
      if ((await draftAnswer(t.id, t.assignedToUserId)).ok) out.drafts += 1;
    }
    const lastSummary = notes.find((n) => n.kind === "SUMMARY");
    if (summaryDue(threadLength(thread), lastSummary ? lastSummary.messageCount : null)) {
      work += 1;
      if ((await summarise(t.id, t.assignedToUserId)).ok) out.summaries += 1;
    }
  }
  return out;
}
