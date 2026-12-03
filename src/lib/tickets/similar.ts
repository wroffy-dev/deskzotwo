import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { visiblePart } from "@/lib/support-mail/rules";

/**
 * "Solved before" (owner, 29 Nov 2026 — Kabir on tickets, phase 4): the resolved and closed tickets most like this one, and
 * how each was answered — found by the words they share, in the database, with no AI and nothing leaving Deskzo. Read
 * within what the person may open (the caller passes the ticket rule).
 */

const STOP = new Set(
  "the and for are but not you your our with have has had this that from they them their there what when where which who will would could should about into than then also been being just only very some more most other such here able please thanks thank regards dear hello team sir madam kindly issue issues problem problems help need needs since today yesterday morning evening getting gets cannot cant dont doesnt didnt isnt wont work working works customer customers client called call calls calling logged ticket tickets support reported reports raised checked confirm confirmed update updated still again".split(
    " ",
  ),
);

/** The words a ticket is about: four letters or more, not the common ones, the most frequent first, at most `max`. */
export function keywordsOf(text: string, max = 10): string[] {
  const counts = new Map<string, number>();
  for (const raw of text.toLowerCase().match(/[a-z][a-z0-9]{3,}/g) ?? []) {
    if (STOP.has(raw)) continue;
    counts.set(raw, (counts.get(raw) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, max)
    .map(([w]) => w);
}

export type SolvedBefore = {
  id: string;
  seq: number;
  title: string;
  company: string;
  status: string;
  resolvedAt: string | null;
  by: string | null;
  /** What closed it: our last answer to the customer, else the team's last word — the start of it. */
  answer: string | null;
  shared: string[];
};

/** What a ticket is about, as words: its title, description and the customer's first email. */
export async function ticketText(ticketId: string): Promise<{ text: string; title: string; companyId: string } | null> {
  const t = await db.ticket.findUnique({
    where: { id: ticketId },
    select: { title: true, description: true, companyId: true, emails: { where: { direction: "INBOUND" }, orderBy: { createdAt: "asc" }, take: 1, select: { body: true } } },
  });
  if (!t) return null;
  return { text: [t.title, t.title, t.description ?? "", visiblePart(t.emails[0]?.body ?? "").visible].join("\n"), title: t.title, companyId: t.companyId };
}

/** The resolved or closed tickets most like this one that `access` lets the person open — at most `limit`. */
export async function solvedBefore(ticketId: string, access: Prisma.TicketWhereInput, limit = 3): Promise<SolvedBefore[]> {
  const about = await ticketText(ticketId);
  if (!about) return [];
  const words = keywordsOf(about.text);
  if (words.length === 0) return [];
  const query = words.join(" | ");
  const ranked = await db.$queryRaw<{ id: string; rank: number }[]>`
    SELECT t."id", ts_rank(to_tsvector('simple', t."title" || ' ' || t."title" || ' ' || coalesce(t."description", '')), to_tsquery('simple', ${query})) AS rank
    FROM "tickets" t
    WHERE t."status"::text IN ('RESOLVED', 'CLOSED') AND t."id" <> ${ticketId}
      AND to_tsvector('simple', t."title" || ' ' || coalesce(t."description", '')) @@ to_tsquery('simple', ${query})
    ORDER BY rank DESC, t."resolvedAt" DESC NULLS LAST
    LIMIT 25`;
  if (!ranked.length) return [];
  const rankOf = new Map(ranked.map((r) => [r.id, Number(r.rank)]));
  const rows = await db.ticket.findMany({
    where: { AND: [{ id: { in: ranked.map((r) => r.id) } }, access] },
    select: {
      id: true,
      ticketSeq: true,
      title: true,
      description: true,
      status: true,
      resolvedAt: true,
      closedAt: true,
      company: { select: { name: true } },
      assignedTo: { select: { name: true } },
      emails: { where: { direction: "OUTBOUND", state: "SENT" }, orderBy: { createdAt: "desc" }, take: 1, select: { body: true } },
      comments: { orderBy: { createdAt: "desc" }, take: 3, select: { body: true } },
    },
  });
  const wordSet = new Set(words);
  // Two words in common at least (one, for a ticket with fewer than three): one shared word — "laptop" — isn't a likeness.
  const least = words.length < 3 ? 1 : 2;
  const sharedOf = (r: { title: string; description: string | null }) => {
    const theirs = new Set(keywordsOf(`${r.title}\n${r.description ?? ""}`, 40));
    return [...wordSet].filter((w) => theirs.has(w));
  };
  // And one of them from this ticket's title — what it's about, not how it was logged.
  const titleWords = new Set(keywordsOf(about.title, 20));
  const alike = (r: { title: string; description: string | null }) => {
    const shared = sharedOf(r);
    return shared.length >= least && (titleWords.size === 0 || shared.some((w) => titleWords.has(w)));
  };
  return rows
    .filter(alike)
    .sort((a, b) => (rankOf.get(b.id) ?? 0) - (rankOf.get(a.id) ?? 0))
    .slice(0, limit)
    .map((r) => {
      const reply = r.emails[0] ? visiblePart(r.emails[0].body).visible.trim() : "";
      const note = r.comments.find((c) => !/^Kabir's draft answer/.test(c.body))?.body.trim() ?? "";
      const answer = reply || note;
      return {
        id: r.id,
        seq: r.ticketSeq,
        title: r.title,
        company: r.company.name,
        status: r.status,
        resolvedAt: (r.resolvedAt ?? r.closedAt)?.toISOString() ?? null,
        by: r.assignedTo?.name ?? null,
        answer: answer ? (answer.length > 280 ? `${answer.slice(0, 280)}…` : answer) : null,
        shared: sharedOf(r).slice(0, 4),
      };
    });
}
