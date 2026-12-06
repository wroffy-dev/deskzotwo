import { db } from "@/lib/db";

/**
 * Who looked after a company, customer or lead, and when that changed (owner, 6 Dec 2026: "show change trail history
 * somewhere of account manager changes on company/customer/lead etc").
 *
 * The rows are written by the database (migration 20261236200000_assignment_history, `assignment_changes`), so every
 * way an assignment changes is there: by hand, in bulk, an import, a merge, an automation, a person leaving. The
 * database does not know who was signed in; that is matched here from the audit log entry the app writes for the same
 * record at the same moment. A change with no such entry was made by Deskzo itself (an import, a rule, a clean-up), and
 * says so.
 */

export type AssignmentRole = "ACCOUNT_MANAGER" | "RENEWAL_MANAGER" | "CALLER" | "SIDE_MANAGER" | "DEAL_OWNER";

export const ASSIGNMENT_ROLE_LABELS: Record<AssignmentRole, string> = {
  ACCOUNT_MANAGER: "Account manager",
  RENEWAL_MANAGER: "Renewal manager",
  CALLER: "Caller",
  SIDE_MANAGER: "Second-side manager",
  DEAL_OWNER: "Deal owner",
};

type Person = { id: string; name: string };

export type AssignmentEntry = {
  id: string;
  role: AssignmentRole;
  roleLabel: string;
  /** For a lead's history: an account manager change made on its company, named here. */
  companyName: string | null;
  /** Null: nobody before (added, or the place was empty). */
  from: Person | null;
  /** Null: nobody now. */
  to: Person | null;
  /** The first assignment, as the record was added. */
  initial: boolean;
  at: string;
  /** Who made the change; null when Deskzo did (an import, a rule, a merge). */
  by: Person | null;
  /** Someone viewing as `by` at the time (src/lib/impersonation.ts). */
  impersonatedBy: Person | null;
  /** What the audit log said, when it says more than the names (a workflow, a rule, the API). */
  note: string | null;
};

/** How far apart the database's row and the audit entry may be: the app writes its entry just after the change. */
const BEFORE_MS = 5_000;
const AFTER_MS = 60_000;

/** Words an audit entry for each kind of change uses (src/actions/company.ts, lead.ts, renewal.ts, automations). */
const ROLE_WORDS: Record<AssignmentRole, RegExp> = {
  ACCOUNT_MANAGER: /account manager|reassign|owner/i,
  RENEWAL_MANAGER: /renewal manager/i,
  CALLER: /caller|calling/i,
  SIDE_MANAGER: /vendor manager|account manager|manager/i,
  DEAL_OWNER: /owner|assign/i,
};

type AuditRow = { id: string; userId: string; action: string; entityLabel: string; impersonatedByUserId: string | null; createdAt: Date; entityType: string; entityId: string };

export type ChangeToMatch = { id: string; role: AssignmentRole; changedAt: Date; initial: boolean; fromName: string | null; toName: string | null };

/**
 * How well an audit entry fits a change, lower better; null when it is not this change's. An entry naming the change's
 * people ("… → Ravi Kumar") fits best; then the entry that added the record, for the assignment it was added with; then
 * one naming this kind of change without names ("owner changed by workflow …"). An entry naming other people is another
 * change's.
 */
export function fitOf(change: ChangeToMatch, entry: AuditRow): number | null {
  const t = change.changedAt.getTime();
  const at = entry.createdAt.getTime();
  if (at < t - BEFORE_MS || at > t + AFTER_MS) return null;
  const label = entry.entityLabel;
  if (change.toName && label.includes(`→ ${change.toName}`) && (!change.fromName || label.includes(change.fromName))) return 0;
  if (!change.toName && /→ (—|nobody|unassigned|the account manager)/i.test(label) && (!change.fromName || label.includes(change.fromName))) return 0;
  if (change.initial && entry.action === "CREATE") return 1;
  if (label.includes("→")) return null;
  return ROLE_WORDS[change.role].test(label) ? 2 : null;
}

/**
 * Which audit entry is behind which change: every fitting pair, best fit then nearest in time first, each change and each
 * entry used once — so two changes saved together, or a record added and changed a moment later, each get their own.
 */
export function matchChanges(changes: ChangeToMatch[], entries: AuditRow[]): Map<string, AuditRow> {
  const pairs: { change: string; entry: AuditRow; fit: number; gap: number }[] = [];
  for (const c of changes) {
    for (const e of entries) {
      const fit = fitOf(c, e);
      if (fit !== null) pairs.push({ change: c.id, entry: e, fit, gap: Math.abs(e.createdAt.getTime() - c.changedAt.getTime()) });
    }
  }
  pairs.sort((a, b) => a.fit - b.fit || a.gap - b.gap);
  const out = new Map<string, AuditRow>();
  const used = new Set<string>();
  for (const p of pairs) {
    if (out.has(p.change) || used.has(p.entry.id)) continue;
    out.set(p.change, p.entry);
    used.add(p.entry.id);
  }
  return out;
}

/** What an entry adds beyond the names: "via API key …", "(no response in 4 hours)", "by workflow …". */
export function noteOf(label: string): string | null {
  const via = label.match(/ — via (.+)$/);
  if (via) return `Via ${via[1]}`;
  const paren = label.match(/\(([^()]+)\)\s*$/);
  if (paren && !/→/.test(paren[1])) return paren[1].charAt(0).toUpperCase() + paren[1].slice(1);
  const workflow = label.match(/(by (?:the )?(?:workflow|automation|rule)[^—]*)$/i);
  if (workflow) return workflow[1].charAt(0).toUpperCase() + workflow[1].slice(1).trim();
  return null;
}

/** The history of a company (its own people) or a lead (its deal owner, and its company's account manager), newest first. */
export async function assignmentHistory(record: { kind: "company" | "lead"; id: string }, take = 200): Promise<AssignmentEntry[]> {
  const companyOfLead =
    record.kind === "lead" ? await db.lead.findUnique({ where: { id: record.id }, select: { companyId: true, company: { select: { name: true } } } }) : null;
  const sources: { entityType: "COMPANY" | "LEAD"; entityId: string; roles?: AssignmentRole[] }[] =
    record.kind === "company"
      ? [{ entityType: "COMPANY", entityId: record.id }]
      : [{ entityType: "LEAD", entityId: record.id }, ...(companyOfLead?.companyId ? [{ entityType: "COMPANY" as const, entityId: companyOfLead.companyId, roles: ["ACCOUNT_MANAGER" as const] }] : [])];

  const rows = await db.assignmentChange.findMany({
    where: { OR: sources.map((s) => ({ entityType: s.entityType, entityId: s.entityId, ...(s.roles ? { role: { in: s.roles } } : {}) })) },
    orderBy: { changedAt: "desc" },
    take,
  });
  if (!rows.length) return [];

  // The audit log of the same records over the same span — one read.
  const oldest = rows[rows.length - 1].changedAt;
  const newest = rows[0].changedAt;
  const audit = (await db.auditLog
    .findMany({
      where: {
        OR: sources.map((s) => ({ entityType: s.entityType === "COMPANY" ? "Company" : "Lead", entityId: s.entityId })),
        createdAt: { gte: new Date(oldest.getTime() - BEFORE_MS), lte: new Date(newest.getTime() + AFTER_MS) },
      },
      select: { id: true, userId: true, action: true, entityLabel: true, impersonatedByUserId: true, createdAt: true, entityType: true, entityId: true },
      orderBy: { createdAt: "asc" },
    })
    .catch(() => [])) as AuditRow[];

  // Names first: the audit entries name the people.
  const ids = new Set<string>();
  for (const r of rows) for (const id of [r.fromUserId, r.toUserId]) if (id) ids.add(id);
  for (const a of audit) for (const id of [a.userId, a.impersonatedByUserId]) if (id) ids.add(id);
  const people = new Map((await db.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true } })).map((u) => [u.id, u]));
  const person = (id: string | null): Person | null => (id ? (people.get(id) ?? { id, name: "A former user" }) : null);

  const matched = new Map<string, AuditRow>();
  for (const s of sources) {
    const auditType = s.entityType === "COMPANY" ? "Company" : "Lead";
    const mine = rows.filter((r) => r.entityType === s.entityType && r.entityId === s.entityId);
    const changes = mine.map((r) => ({ id: r.id, role: r.role as AssignmentRole, changedAt: r.changedAt, initial: r.fromUserId === null && isFirst(r, rows), fromName: person(r.fromUserId)?.name ?? null, toName: person(r.toUserId)?.name ?? null }));
    for (const [k, v] of matchChanges(changes, audit.filter((a) => a.entityType === auditType && a.entityId === s.entityId))) matched.set(k, v);
  }

  return rows.map((r) => {
    const role = r.role as AssignmentRole;
    const hit = matched.get(r.id) ?? null;
    const viaCompany = record.kind === "lead" && r.entityType === "COMPANY";
    return {
      id: r.id,
      role,
      roleLabel: ASSIGNMENT_ROLE_LABELS[role] ?? role,
      companyName: viaCompany ? (companyOfLead?.company?.name ?? null) : null,
      from: person(r.fromUserId),
      to: person(r.toUserId),
      initial: r.fromUserId === null && isFirst(r, rows),
      at: r.changedAt.toISOString(),
      by: hit ? person(hit.userId) : null,
      impersonatedBy: hit?.impersonatedByUserId ? person(hit.impersonatedByUserId) : null,
      note: hit ? noteOf(hit.entityLabel) : null,
    };
  });
}

/** The earliest row for its record and role: the assignment it was added with (when it had nobody before). */
function isFirst(r: { id: string; entityId: string; role: string; changedAt: Date }, rows: { id: string; entityId: string; role: string; changedAt: Date }[]): boolean {
  return !rows.some((o) => o.id !== r.id && o.entityId === r.entityId && o.role === r.role && o.changedAt < r.changedAt);
}
