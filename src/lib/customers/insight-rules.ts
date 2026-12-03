/**
 * The customer Insights tab's rules (owner, 30 Nov 2026 — "can we have insights for customer/companies", then remarks the
 * account manager adds, and the news): the health score and its reasons, and the signals. Pure — the figures come in
 * from src/lib/customers/insights.ts — so the check can try every rule, and no client component reads the database.
 *
 * The score is rules, not AI: every point has a reason a person can read and argue with. It starts at 70 — a customer
 * we know nothing bad about — and moves with what the records say.
 */

export const REMARK_KINDS = ["RELATIONSHIP", "RISK", "OPPORTUNITY", "NEXT_STEP"] as const;
export type RemarkKind = (typeof REMARK_KINDS)[number];
export const REMARK_WORDS: Record<RemarkKind, string> = { RELATIONSHIP: "Relationship", RISK: "Risk", OPPORTUNITY: "Opportunity", NEXT_STEP: "Next step" };
export const REMARK_MAX = 1000;

export type HealthFacts = {
  /** Invoiced in the last 12 months, and the 12 before, in the base currency. */
  last12: number;
  prev12: number;
  /** Past due today, and the oldest of it in days. */
  overdue: number;
  oldestOverdueDays: number;
  /** Share of bills paid by their due date; null with too few paid. */
  onTimeShare: number | null;
  renewalsRenewed: number;
  renewalsLostRecently: number;
  /** Days since we last spoke — a call, meeting, visit or email; null, never. */
  daysSinceContact: number | null;
  /** Risk remarks of the last 90 days. */
  riskRemarks: number;
  openTickets: number;
  /** Average feedback rating (1–5) of the last 12 months; null, none. */
  csat: number | null;
  /** Contacts who left in the last 90 days. */
  contactsLeft: number;
  /** Anything to go on at all — an order, an invoice, a subscription. */
  hasHistory: boolean;
};

export type HealthReason = { text: string; points: number };
export type Health = { score: number | null; label: "Healthy" | "Needs attention" | "At risk" | "Not enough history"; reasons: HealthReason[] };

const rupees = (n: number) => (n >= 100_000 ? `₹${(n / 100_000).toFixed(n >= 1_000_000 ? 0 : 1)} L` : `₹${Math.round(n).toLocaleString("en-IN")}`);

/** The account's health, out of 100, with the reasons — largest first. */
export function healthOf(f: HealthFacts): Health {
  if (!f.hasHistory) return { score: null, label: "Not enough history", reasons: [] };
  const reasons: HealthReason[] = [];
  const add = (points: number, text: string) => points !== 0 && reasons.push({ text, points });

  if (f.overdue > 0) {
    const when = f.oldestOverdueDays > 0 ? ` for ${f.oldestOverdueDays} days` : "";
    add(f.oldestOverdueDays > 60 ? -20 : f.oldestOverdueDays > 30 ? -15 : -5, `${rupees(f.overdue)} overdue${when}`);
  }
  if (f.prev12 > 0) {
    const change = Math.round(((f.last12 - f.prev12) / f.prev12) * 100);
    if (change <= -30) add(-10, `Spend down ${-change}% on the year before`);
    else if (change <= -10) add(-5, `Spend down ${-change}% on the year before`);
    else if (change >= 20) add(8, `Spend up ${change}% on the year before`);
  } else if (f.last12 > 0) add(5, "Buying again this year");
  if (f.renewalsLostRecently > 0) add(-12, `${f.renewalsLostRecently} renewal${f.renewalsLostRecently === 1 ? "" : "s"} lost recently`);
  else if (f.renewalsRenewed > 0) add(10, "Renewed what came up");
  if (f.onTimeShare !== null) {
    if (f.onTimeShare < 0.5) add(-5, `Pays on time ${Math.round(f.onTimeShare * 100)}% of the time`);
    else if (f.onTimeShare >= 0.9) add(5, "Pays on time");
  }
  if (f.daysSinceContact === null) add(-10, "No call, meeting or email on record");
  else if (f.daysSinceContact > 120) add(-15, `Not spoken to in ${f.daysSinceContact} days`);
  else if (f.daysSinceContact > 60) add(-10, `Not spoken to in ${f.daysSinceContact} days`);
  else if (f.daysSinceContact <= 14) add(5, f.daysSinceContact === 0 ? "Spoken to today" : `Spoken to ${f.daysSinceContact} day${f.daysSinceContact === 1 ? "" : "s"} ago`);
  if (f.riskRemarks > 0) add(-Math.min(10, 5 * f.riskRemarks), f.riskRemarks === 1 ? "A risk remark this quarter" : `${f.riskRemarks} risk remarks this quarter`);
  if (f.openTickets >= 3) add(-5, `${f.openTickets} support tickets open`);
  if (f.csat !== null) {
    if (f.csat < 3) add(-8, `Feedback averages ${f.csat.toFixed(1)} of 5`);
    else if (f.csat >= 4.5) add(4, `Feedback averages ${f.csat.toFixed(1)} of 5`);
  }
  if (f.contactsLeft > 0) add(-5, `${f.contactsLeft} contact${f.contactsLeft === 1 ? "" : "s"} left lately`);

  const score = Math.max(0, Math.min(100, 70 + reasons.reduce((s, r) => s + r.points, 0)));
  reasons.sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  return { score, label: score >= 75 ? "Healthy" : score >= 50 ? "Needs attention" : "At risk", reasons };
}

export type SignalFacts = {
  /** Renewals ending within 30 days without a quote. */
  renewalsSoonUnquoted: number;
  overdue: number;
  daysSinceContact: number | null;
  last12: number;
  prev12: number;
  contactsLeft: number;
  /** Contacts still there. */
  contacts: number;
  /** Days since the last remark; null, none ever. */
  daysSinceRemark: number | null;
};

export type Signal = { tone: "danger" | "warning"; text: string };

/** The few things to act on, worst first. */
export function signalsOf(f: SignalFacts): Signal[] {
  const out: Signal[] = [];
  if (f.renewalsSoonUnquoted > 0) out.push({ tone: "danger", text: `${f.renewalsSoonUnquoted === 1 ? "A renewal" : `${f.renewalsSoonUnquoted} renewals`} in 30 days, no quote` });
  if (f.overdue >= 100_000) out.push({ tone: "danger", text: `${rupees(f.overdue)} overdue` });
  if (f.prev12 > 0 && (f.last12 - f.prev12) / f.prev12 <= -0.3) out.push({ tone: "warning", text: `Spend down ${Math.round(((f.prev12 - f.last12) / f.prev12) * 100)}% on last year` });
  if (f.daysSinceContact === null || f.daysSinceContact > 60) out.push({ tone: "warning", text: f.daysSinceContact === null ? "Never contacted" : `No contact in ${f.daysSinceContact} days` });
  if (f.contactsLeft > 0) out.push({ tone: "warning", text: f.contactsLeft === 1 ? "A contact left lately" : `${f.contactsLeft} contacts left lately` });
  if (f.contacts === 1) out.push({ tone: "warning", text: "Only one contact on record" });
  if (f.daysSinceRemark === null || f.daysSinceRemark > 90) out.push({ tone: "warning", text: f.daysSinceRemark === null ? "No remark from the account manager yet" : `No remark in ${f.daysSinceRemark} days` });
  return out;
}

/** A remark as sent, checked: kind and words, or what to fix. */
export function checkRemark(input: unknown): { ok: true; kind: RemarkKind; body: string; pinned: boolean } | { ok: false; error: string } {
  const r = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const kind = String(r.kind ?? "RELATIONSHIP").toUpperCase();
  if (!(REMARK_KINDS as readonly string[]).includes(kind)) return { ok: false, error: "Choose what kind of remark it is." };
  const body = String(r.body ?? "").replace(/\r\n/g, "\n").trim();
  if (body.length < 2) return { ok: false, error: "Write the remark." };
  if (body.length > REMARK_MAX) return { ok: false, error: `Keep a remark to ${REMARK_MAX} characters.` };
  return { ok: true, kind: kind as RemarkKind, body, pinned: r.pinned === true };
}

// ─── News ─────────────────────────────────────────────────────────────────────────────────────────

export const NEWS_ACTIONS = ["LEAD", "TASK", "CONTACT", "RISK", "NONE"] as const;
export type NewsAction = (typeof NEWS_ACTIONS)[number];

export type NewsReading = { url: string; summary: string; suggestion: string; action: NewsAction };

/**
 * Deskzo AI's answer about the news, read leniently: one line each, for links it was given only — an answer naming a
 * link it wasn't given is left out, so a model can't put an address on the page.
 */
export function readNewsAnswer(text: string, given: readonly string[]): NewsReading[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const allowed = new Set(given);
  const out: NewsReading[] = [];
  for (const row of parsed) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const url = typeof r.url === "string" ? r.url : "";
    if (!allowed.has(url)) continue;
    const action = String(r.action ?? "NONE").toUpperCase();
    out.push({
      url,
      summary: String(r.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 240),
      suggestion: String(r.suggestion ?? "").replace(/\s+/g, " ").trim().slice(0, 240),
      action: (NEWS_ACTIONS as readonly string[]).includes(action) ? (action as NewsAction) : "NONE",
    });
  }
  return out;
}

/** Words a company's name shares with many others — "Hospitals", "Technologies" — never enough to say a story is theirs. */
const COMMON_NAME_WORDS = new Set([
  "the", "and", "of", "for", "pvt", "private", "ltd", "limited", "llp", "inc", "incorporated", "corp", "corporation", "co", "company", "plc", "opc",
  "india", "indian", "global", "international", "group", "industries", "industry", "enterprises", "enterprise", "solutions", "services", "systems",
  "technologies", "technology", "tech", "infotech", "software", "consulting", "consultants", "associates", "partners", "traders", "trading",
  "hospital", "hospitals", "healthcare", "health", "labs", "pharma", "foods", "motors", "power", "energy", "finance", "capital", "holdings",
]);

/**
 * Whether a headline names the company (owner's customer news, 30 Nov 2026): its distinctive words, each found whole —
 * "Northstar Hospitals LLP" needs "Northstar" (the first such word); a name of common words only needs them all. Google News also matches the
 * name in a story's body, and a common name finds other companies — a story that doesn't name it in the headline is
 * left out.
 */
export function namesCompany(title: string, companyName: string): boolean {
  const words = companyName.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  const distinctive = words.filter((w) => w.length >= 3 && !COMMON_NAME_WORDS.has(w));
  const need = distinctive.length ? distinctive.slice(0, 1) : words.filter((w) => !["pvt", "private", "ltd", "limited", "llp", "inc"].includes(w));
  if (!need.length) return false;
  const t = ` ${title.toLowerCase().replace(/[^a-z0-9\s]/g, " ")} `;
  return need.every((w) => t.includes(` ${w} `));
}
