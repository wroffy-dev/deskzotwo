import type { Prisma, TicketPriority, TicketType } from "@prisma/client";
import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { keywordsOf, ticketText } from "@/lib/tickets/similar";

/**
 * Kabir's triage (owner, 29 Nov 2026 — Kabir on tickets, phase 3): what a ticket's priority and type look like from its
 * words, and who should take it — from who solved tickets like it and how many each has open. Rules and the workspace's
 * own history, no AI: nothing leaves Deskzo and nothing is charged. A suggestion only — an agent accepts it or waves it
 * away; nothing changes by itself.
 */

type Rule<T> = { value: T; words: RegExp; why: string };

const PRIORITY: Rule<TicketPriority>[] = [
  { value: "URGENT", words: /\b(urgent|asap|immediately|emergency|critical|outage|is down|went down|all (users|staff|employees)|whole (team|office)|production|nobody can|can'?t work|business (stopped|halted))\b/i, why: "it says it's urgent or that everyone is stopped" },
  { value: "HIGH", words: /\b(not working|stopped working|doesn'?t work|error|failed|failing|unable to|can'?t (log|sign|access|open|send|receive)|cannot (log|sign|access|open|send|receive)|blocked|locked out|deadline|crash(ed|es|ing)?)\b/i, why: "something has stopped working for them" },
  { value: "LOW", words: /\b(question|how (do|can|to)|request(ing)?|whenever|no rush|when (you|convenient)|suggestion|feature|nice to have|just (wanted|checking))\b/i, why: "it's a question or a request, nothing broken" },
];

const TYPE: Rule<TicketType>[] = [
  { value: "INSTALLATION", words: /\b(install(ation|ing|ed)?|set ?up|setup|deploy(ment)?|configur(e|ation)|activat(e|ion)|licen[cs]e key|onboard(ing)?|migrat(e|ion))\b/i, why: "it's about installing or setting something up" },
  { value: "TRAINING", words: /\b(training|train (us|our|the)|teach|walk ?through|how (do|can|to) (i|we|you)|session for|tutorial)\b/i, why: "they want to learn how to use it" },
  { value: "DEMO", words: /\b(demo|demonstration|presentation|trial|show (us|me) (how|the))\b/i, why: "they've asked for a demo" },
  { value: "PRODUCT_SUPPORT", words: /\b(not working|error|failed|issue|problem|bug|broken|unable|can'?t|cannot|crash)\b/i, why: "something isn't working" },
];

/** The first rule a ticket's words match, by order — most serious priority first. */
export function priorityFrom(text: string): { value: TicketPriority; why: string } | null {
  const hit = PRIORITY.find((r) => r.words.test(text));
  return hit ? { value: hit.value, why: hit.why } : null;
}

export function typeFrom(text: string): { value: TicketType; why: string } | null {
  const hit = TYPE.find((r) => r.words.test(text));
  return hit ? { value: hit.value, why: hit.why } : null;
}

const RANK: Record<TicketPriority, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, URGENT: 3 };

/** Whether to suggest a priority: higher than it has, or Low over the Medium every ticket starts with — never lower than one somebody set. */
export function worthRaising(now: TicketPriority, suggested: TicketPriority): boolean {
  return RANK[suggested] > RANK[now] || (now === "MEDIUM" && suggested === "LOW");
}

export type AgentScore = { id: string; name: string; solvedLikeThis: number; solvedForCustomer: number; open: number };

/** Who should take it: most like-tickets solved, then this customer's, then the fewest open — "solved 3 like this, 2 open". */
export function pickAgent(agents: AgentScore[]): AgentScore | null {
  const scored = agents.map((a) => ({ a, score: a.solvedLikeThis * 3 + a.solvedForCustomer * 2 - a.open }));
  scored.sort((x, y) => y.score - x.score || x.a.open - y.a.open || x.a.name.localeCompare(y.a.name));
  return scored[0]?.a ?? null;
}

export type Triage = {
  priority: { value: TicketPriority; why: string } | null;
  type: { value: TicketType; why: string } | null;
  agent: { id: string; name: string; why: string } | null;
};

/**
 * What Kabir suggests for a ticket — only what differs from what it has now; null when nothing does, the ticket is closed,
 * or the suggestion was waved away. `access` is the ticket rule of the person looking, for the past tickets it reads.
 */
export async function triageFor(ticketId: string, access: Prisma.TicketWhereInput): Promise<Triage | null> {
  const t = await db.ticket.findUnique({ where: { id: ticketId }, select: { id: true, status: true, priority: true, ticketType: true, assignedToUserId: true, companyId: true } });
  if (!t || t.status === "RESOLVED" || t.status === "CLOSED") return null;
  try {
    if (await db.ticketAiNote.count({ where: { ticketId, kind: "TRIAGE", dismissedAt: { not: null } } })) return null;
  } catch (err) {
    if (!notMigratedYet(err)) throw err;
  }
  const about = await ticketText(ticketId);
  if (!about) return null;
  const priority = priorityFrom(about.text);
  const type = typeFrom(about.text);

  // Who should take it: only somebody on the support team, and only while nobody has it.
  let agent: Triage["agent"] = null;
  if (!t.assignedToUserId) {
    const people = await db.user.findMany({ where: { active: true, department: { isSupportTeam: true } }, select: { id: true, name: true } });
    if (people.length) {
      const ids = people.map((p) => p.id);
      const words = keywordsOf(about.text);
      const like = words.length
        ? await db.$queryRaw<{ who: string; n: bigint }[]>`
            SELECT t."assignedToUserId" AS who, count(*) AS n FROM "tickets" t
            WHERE t."status"::text IN ('RESOLVED', 'CLOSED') AND t."assignedToUserId" IS NOT NULL AND t."id" <> ${ticketId}
              AND to_tsvector('simple', t."title" || ' ' || coalesce(t."description", '')) @@ to_tsquery('simple', ${words.join(" | ")})
            GROUP BY t."assignedToUserId"`
        : [];
      const [forCustomer, open] = await Promise.all([
        db.ticket.groupBy({ by: ["assignedToUserId"], where: { AND: [access, { companyId: t.companyId, status: { in: ["RESOLVED", "CLOSED"] }, assignedToUserId: { in: ids } }] }, _count: { _all: true } }),
        db.ticket.groupBy({ by: ["assignedToUserId"], where: { status: { in: ["OPEN", "IN_PROGRESS", "ON_HOLD"] }, assignedToUserId: { in: ids } }, _count: { _all: true } }),
      ]);
      const n = (rows: { assignedToUserId: string | null; _count: { _all: number } }[], id: string) => rows.find((r) => r.assignedToUserId === id)?._count._all ?? 0;
      const best = pickAgent(
        people.map((p) => ({
          id: p.id,
          name: p.name,
          solvedLikeThis: Number(like.find((l) => l.who === p.id)?.n ?? 0),
          solvedForCustomer: n(forCustomer, p.id),
          open: n(open, p.id),
        })),
      );
      if (best) {
        const parts = [
          best.solvedLikeThis ? `solved ${best.solvedLikeThis} like this` : null,
          best.solvedForCustomer ? `${best.solvedForCustomer} for this customer` : null,
          `${best.open} open now`,
        ].filter(Boolean);
        agent = { id: best.id, name: best.name, why: parts.join(", ") };
      }
    }
  }

  const out: Triage = {
    priority: priority && worthRaising(t.priority, priority.value) ? priority : null,
    // A type only while it still has the one a ticket starts with — never over one somebody chose.
    type: type && type.value !== t.ticketType && (t.ticketType === "PRODUCT_SUPPORT" || t.ticketType === "OTHER") ? type : null,
    agent,
  };
  return out.priority || out.type || out.agent ? out : null;
}
