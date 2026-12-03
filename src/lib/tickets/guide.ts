import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { AiRefusal } from "@/lib/ai/gateway";
import { searchKnowledge, type KnowledgeHit } from "@/lib/ai-knowledge/search";
import { kabirWrite, threadOf } from "@/lib/tickets/kabir";
import { keywordsOf } from "@/lib/tickets/similar";

/**
 * Guides from solved tickets (owner, 29 Nov 2026 — Kabir on tickets, phase 5). A fix the team worked out once, written
 * down so the next agent — and, when somebody says so, the website chat — finds it without opening an old ticket.
 *
 *   · Kabir writes it from a resolved or closed ticket when somebody asks: the problem in the customer's words, symptoms,
 *     cause, the fix as steps, what it applies to. The customer's details — names, email addresses, phone numbers,
 *     amounts, GSTINs, PANs — are taken out BEFORE anything goes to the model. The team's comments go too (they usually
 *     hold the real fix), marked internal and never to be quoted.
 *   · Never saved by himself. The draft is kept on the ticket (ticket_ai_notes, kind GUIDE); a person checks and edits
 *     it, and whoever may manage AI Knowledge (settings.manage) saves it there — as a team-only file, "Website chat may
 *     use this" off. Anybody else sends it to them for approval.
 *   · "Worth writing": problems solved three times or more that no guide covers yet — found by the words their titles
 *     share, like "Solved before", with no AI.
 *
 * A guide note's `basedOn` says where it stands: "draft:<name>" (written, only its writer has seen it), "waiting:<name>"
 * (sent for approval), "file:<id>" (saved to AI Knowledge — `usedAt` set). Discarded: `dismissedAt`.
 */

export const GUIDE_MAX = 6000;
const FROM_DAYS = 180;
const DAY = 86_400_000;

// ─── Taking the customer out ────────────────────────────────────────────────────────────────────────────

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const GSTIN = /\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]\b/g;
const PAN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const AMOUNT = /(₹|\bRs\.?|\bINR|\$|€|£)\s?\d[\d,]*(\.\d+)?(\s?(lakh|lakhs|crore|cr|k)\b)?/gi;
const PHONE = /(\+?\d[\d\s-]{8,}\d)/g;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A ticket's words with the people and the money taken out: every name in `names` (whole words, any case; the longest
 * first so "Everest Chemicals Limited" goes before "Everest"), email addresses, GSTINs, PANs, amounts and phone numbers.
 */
export function redact(text: string, names: { name: string; as: string }[]): string {
  let out = text.replace(EMAIL, "[email]").replace(GSTIN, "[GSTIN]").replace(PAN, "[PAN]").replace(AMOUNT, "[amount]").replace(PHONE, (m) => (m.replace(/\D/g, "").length >= 8 ? "[phone]" : m));
  const parts = new Map<string, string>();
  for (const { name, as } of names) {
    const whole = name.trim();
    if (whole.length < 3) continue;
    parts.set(whole, as);
    // A person's first name alone ("Hi Vivaan") goes too — not a company's first word ("Everest" may be a product).
    if (as === "[person]") for (const p of whole.split(/\s+/)) if (p.length >= 3) parts.set(p, as);
  }
  for (const [name, as] of [...parts.entries()].sort((a, b) => b[0].length - a[0].length)) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name)}(?![\\p{L}\\p{N}])`, "giu"), as);
  }
  return out;
}

/** The names on a ticket: the customer company, its contact, whoever wrote in, and the team who answered. */
async function namesOn(ticketId: string): Promise<{ name: string; as: string }[]> {
  const t = await db.ticket.findUnique({
    where: { id: ticketId },
    select: {
      company: { select: { name: true } },
      contact: { select: { name: true } },
      createdBy: { select: { name: true } },
      assignedTo: { select: { name: true } },
      emails: { select: { fromName: true, sentBy: { select: { name: true } } } },
      comments: { select: { user: { select: { name: true } } } },
    },
  });
  if (!t) return [];
  const people = [t.contact?.name, t.createdBy.name, t.assignedTo?.name, ...t.emails.flatMap((e) => [e.fromName, e.sentBy?.name]), ...t.comments.map((c) => c.user.name)];
  return [{ name: t.company.name, as: "[customer]" }, ...people.filter((n): n is string => !!n).map((name) => ({ name, as: "[person]" }))];
}

const GUIDE_SYSTEM = [
  "You are Kabir, on a support desk. From the solved ticket below, write a short how-to guide for the team's knowledge base, so the next person with this problem is helped without opening the ticket.",
  "Markdown, exactly these parts:",
  "# <the problem, as a customer would put it — a short line>",
  "## Symptoms — what the customer sees, as bullet points.",
  "## Cause — one or two lines, only when the conversation shows it; otherwise leave this part out.",
  "## Fix — numbered steps, the ones that actually solved it.",
  "## Applies to — the product, feature or set-up it concerns, when the conversation says.",
  "Rules: general, not about this customer — no names, companies, dates, ticket numbers, amounts or anything in [brackets]. Team notes are internal: use what they show about the fix, in your own words, but never quote them or mention who wrote them. Don't invent steps that aren't in the conversation. Under 300 words.",
  "When the conversation doesn't show what fixed it, reply with exactly NO_FIX and nothing else.",
].join("\n");

/** A suggested file name for a guide: "guides/" and its first line, made a slug. */
export function guideName(markdown: string): string {
  const first = markdown.split("\n").find((l) => l.trim())?.replace(/^#+\s*/, "") ?? "guide";
  const slug = first
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return `guides/${slug || "guide"}.md`;
}

export type GuideOutcome = { ok: true; noteId: string; markdown: string; name: string } | { ok: false; why: string };

/** Kabir's guide from a solved ticket, kept on it as a draft for `chargedTo` — who asked, and pays for it. */
export async function writeGuide(ticketId: string, chargedTo: string): Promise<GuideOutcome> {
  try {
    const t = await db.ticket.findUnique({ where: { id: ticketId }, select: { status: true } });
    if (!t) return { ok: false, why: "That ticket isn't there any more." };
    if (t.status !== "RESOLVED" && t.status !== "CLOSED") return { ok: false, why: "A guide is written once the ticket is resolved — when its fix is known." };
    const thread = await threadOf(ticketId);
    if (!thread || thread.lines.length < 2) return { ok: false, why: "There's too little on this ticket to write a guide from." };
    const names = await namesOn(ticketId);
    const said = thread.lines
      .slice(-16)
      .map((l) => `[${l.speaker === "CUSTOMER" ? "Customer" : l.speaker === "US" ? "We replied" : "Team note — internal"}]\n${redact(l.text, names).slice(0, 1500)}`)
      .join("\n\n");
    const question = `Problem: ${redact(thread.title, names)}\n\n${said}`;
    const text = (await kabirWrite("GUIDE", GUIDE_SYSTEM, question, chargedTo))?.trim() ?? "";
    if (!text) return { ok: false, why: "Kabir couldn't write it just now — Deskzo AI may be off, out of credits, or Kabir switched off." };
    if (/^NO_FIX\b/.test(text)) return { ok: false, why: "Kabir couldn't tell from this ticket what fixed it. Add a comment saying what solved it, then ask again." };
    // Whatever the model echoes back of the customer is taken out again.
    const markdown = redact(text, names).slice(0, GUIDE_MAX);
    const name = guideName(markdown);
    const note = await db.ticketAiNote.create({ data: { ticketId, kind: "GUIDE", text: markdown, basedOn: `draft:${name}`, messageCount: thread.lines.length, chargedToId: chargedTo }, select: { id: true } });
    return { ok: true, noteId: note.id, markdown, name };
  } catch (err) {
    if (err instanceof AiRefusal) return { ok: false, why: err.message };
    if (notMigratedYet(err)) return { ok: false, why: "This works once your workspace has the latest update." };
    throw err;
  }
}

// ─── Where a guide stands ───────────────────────────────────────────────────────────────────────────────

export type GuideState = "draft" | "waiting" | "saved";
export type GuideNote = { id: string; ticketId: string; state: GuideState; name: string; fileId: string | null; markdown: string; by: string; byId: string; at: string };

export function stateOf(basedOn: string): { state: GuideState; name: string; fileId: string | null } {
  if (basedOn.startsWith("file:")) return { state: "saved", name: "", fileId: basedOn.slice(5) };
  if (basedOn.startsWith("waiting:")) return { state: "waiting", name: basedOn.slice(8), fileId: null };
  return { state: "draft", name: basedOn.replace(/^draft:/, ""), fileId: null };
}

const NOTE_SELECT = { id: true, ticketId: true, text: true, basedOn: true, chargedToId: true, createdAt: true } as const;

async function withWriters(rows: { id: string; ticketId: string; text: string; basedOn: string; chargedToId: string; createdAt: Date }[]): Promise<GuideNote[]> {
  const people = await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.chargedToId))] } }, select: { id: true, name: true } });
  return rows.map((r) => ({ id: r.id, ticketId: r.ticketId, ...stateOf(r.basedOn), markdown: r.text, by: people.find((p) => p.id === r.chargedToId)?.name ?? "Somebody", byId: r.chargedToId, at: r.createdAt.toISOString() }));
}

/** A ticket's latest guide, not discarded — null when it has none (or before the migration). */
export async function guideOfTicket(ticketId: string): Promise<GuideNote | null> {
  try {
    const row = await db.ticketAiNote.findFirst({ where: { ticketId, kind: "GUIDE", dismissedAt: null }, orderBy: { createdAt: "desc" }, select: NOTE_SELECT });
    return row ? ((await withWriters([row]))[0] ?? null) : null;
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

export async function guideNote(id: string): Promise<GuideNote | null> {
  const row = await db.ticketAiNote.findFirst({ where: { id, kind: "GUIDE", dismissedAt: null }, select: NOTE_SELECT });
  return row ? ((await withWriters([row]))[0] ?? null) : null;
}

/** Guides to check, oldest first — for AI Knowledge's "From tickets": those sent for approval, and `userId`'s own drafts. */
export async function guidesWaiting(userId: string): Promise<GuideNote[]> {
  try {
    const rows = await db.ticketAiNote.findMany({ where: { kind: "GUIDE", dismissedAt: null, OR: [{ basedOn: { startsWith: "waiting:" } }, { basedOn: { startsWith: "draft:" }, chargedToId: userId }] }, orderBy: { createdAt: "asc" }, take: 50, select: NOTE_SELECT });
    return withWriters(rows);
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
}

// ─── A guide like this ticket, and the guides worth writing ───────────────────────────────────────────

/** Whether a knowledge passage is about these words: two of them at least (one, when there are fewer than three). */
function covers(hit: KnowledgeHit, words: string[]): boolean {
  const theirs = new Set(keywordsOf(`${hit.file.replace(/[-_/.]/g, " ")}\n${hit.heading}\n${hit.text}`, 80));
  const shared = words.filter((w) => theirs.has(w)).length;
  return shared >= (words.length < 3 ? 1 : 2);
}

/** The AI Knowledge passage that best covers a ticket's problem — shown above "Solved before"; null when none does. */
export async function guideLike(title: string): Promise<KnowledgeHit | null> {
  const words = keywordsOf(title, 8);
  if (!words.length) return null;
  const hits = await searchKnowledge(words.join(" "), 3);
  return hits.find((h) => covers(h, words)) ?? null;
}

export type WorthWriting = { words: string[]; count: number; tickets: { id: string; seq: number; title: string }[] };

/**
 * Problems solved three times or more in the last six months with no guide yet: resolved and closed tickets that
 * `access` lets the person open, grouped by two title words in common, a group dropped when a guide on AI Knowledge
 * covers its words or one of its tickets already has a guide. The biggest first, at most `limit`.
 */
export async function worthWriting(access: Prisma.TicketWhereInput, now = new Date(), limit = 8): Promise<WorthWriting[]> {
  const since = new Date(now.getTime() - FROM_DAYS * DAY);
  const rows = await db.ticket.findMany({
    where: { AND: [access, { status: { in: ["RESOLVED", "CLOSED"] }, OR: [{ resolvedAt: { gte: since } }, { closedAt: { gte: since } }] }] },
    orderBy: { updatedAt: "desc" },
    take: 400,
    select: { id: true, ticketSeq: true, title: true },
  });
  let guided = new Set<string>();
  try {
    guided = new Set((await db.ticketAiNote.findMany({ where: { kind: "GUIDE", dismissedAt: null, ticketId: { in: rows.map((r) => r.id) } }, select: { ticketId: true } })).map((n) => n.ticketId));
  } catch (err) {
    if (!notMigratedYet(err)) throw err;
  }
  const items = rows.map((r) => ({ ...r, words: new Set(keywordsOf(r.title, 6)) }));
  const alike = (a: (typeof items)[number], b: (typeof items)[number]) => [...a.words].filter((w) => b.words.has(w)).length >= 2;
  const near = items.map((a) => items.filter((b) => b !== a && alike(a, b)));
  const order = items.map((_, i) => i).sort((x, y) => near[y]!.length - near[x]!.length);
  const taken = new Set<string>();
  const groups: WorthWriting[] = [];
  for (const i of order) {
    const seed = items[i]!;
    if (taken.has(seed.id) || near[i]!.length < 2) continue;
    const members = [seed, ...near[i]!.filter((b) => !taken.has(b.id))];
    if (members.length < 3) continue;
    members.forEach((m) => taken.add(m.id));
    if (members.some((m) => guided.has(m.id))) continue;
    // The words most of them share — what the problem is.
    const counts = new Map<string, number>();
    for (const m of members) for (const w of m.words) counts.set(w, (counts.get(w) ?? 0) + 1);
    const words = [...counts.entries()].filter(([, n]) => n * 2 >= members.length).sort((a, b) => b[1] - a[1]).map(([w]) => w).slice(0, 4);
    if (words.length < 2) continue;
    const hits = await searchKnowledge(words.join(" "), 3);
    if (hits.some((h) => covers(h, words))) continue;
    groups.push({ words, count: members.length, tickets: members.slice(0, 5).map((m) => ({ id: m.id, seq: m.ticketSeq, title: m.title })) });
    if (groups.length >= limit) break;
  }
  return groups;
}
