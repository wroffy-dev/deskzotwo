import type { ContactDesignation, LeadSource, LeadStatus } from "@prisma/client";
import { bandForCount } from "@/lib/company-size";
import { baseLocale, basePrefix } from "@/lib/currency";

/**
 * How promising a lead is, out of 100 — and why.
 *
 * ## Additive, and every point explained
 *
 * A single opaque number gets ignored the first time it disagrees with a salesperson's instinct. So
 * the score is a sum of named parts, each with its reason — "Talking to a decision-maker +10",
 * "Gone quiet: 34 days since last contact −10" — and the lead page shows them. A number somebody can
 * argue with line by line is one they will use.
 *
 * Four parts, each held to its most so no one of them can carry a lead on its own (a part over its
 * most says so, as a line of its own, so the lines still add up to the score):
 *
 *   Fit         up to 30   is this the kind of customer who buys — size, existing relationship, who we talk to
 *   Intent      up to 35   are they actually asking — how they came, what it is worth, a quote, how soon it renews
 *   Engagement  up to 25   is the conversation alive — them writing back, calls that got through, meetings, our
 *                          email and website
 *   Stage       up to 15   how far along the pipeline it has got
 *
 * minus what turns a lead cold: silence (sooner the further along it is), a close date passed, a follow-up overdue,
 * calls nobody answers, and being told "not interested".
 *
 * ## Their interest, not our effort (owner, 28 Nov 2026 — "make lead scoring better and more perfect")
 *
 * Only calls that got through count as a touch; four unanswered calls are four tries, not four conversations. The
 * customer writing back — an email, a WhatsApp, the website chat — counts most of all.
 *
 * ## Learned from the workspace's own results
 *
 * Each workspace's won and lost leads adjust the points for where a lead came from, what it is worth, the company's
 * size and industry, and who we talk to (src/lib/leads/score-learn.ts): "Came in by referral · won 41% of 22 here +15". With
 * too little history the points stay as set here.
 *
 * ## Closed leads have no score
 *
 * Won and lost are outcomes, not predictions. They score null and grade CLOSED, and sort last.
 *
 * Pure: no database, no clock of its own — `now` is passed in, so every rule is checkable.
 */

export type LeadSignals = {
  status: LeadStatus;
  source: LeadSource;
  estimatedValue: number | null;
  expectedCloseDate: Date | null;
  createdAt: Date;
  employeeCount: number | null;
  /** The company already has at least one order with us. */
  isExistingCustomer: boolean;
  contactDesignation: ContactDesignation | null;
  requirementCount: number;
  /** The soonest renewal date among the lead's product lines, if any. */
  nearestRenewal: Date | null;
  /** Calls that got through, and activities logged against the lead, in the last 14 days. */
  touchesLast14Days: number;
  /** Meetings already held — not ones still to come. */
  meetingsHeld: number;
  /** The most recent activity, call that got through, or word from the customer — or null if there has never been one. */
  lastTouchAt: Date | null;
  /** The lead's contact's opens and clicks on our marketing email in the last 30 days (owner, 1 Nov 2026). */
  emailOpens30?: number;
  emailClicks30?: number;
  /** Their visits to the website in the last 30 days, and a key page opened in the last 14 (website activity, owner, 6 Nov 2026). */
  siteVisits30?: number;
  keyPage14?: string | null;
  /** Emails and messages from the customer in the last 14 days — read mail, WhatsApp, the website chat. */
  replies14?: number;
  /** Calls in a row since the last one that got through, none answered. */
  unansweredStreak?: number;
  /** The last call that got through said "not interested", in the last 60 days. */
  saidNotInterested?: boolean;
  /** A quote has gone to them; they opened one we emailed in the last 30 days. */
  quoteSent?: boolean;
  quoteOpened30?: boolean;
  /** Meetings booked and still to come. */
  meetingsBooked?: number;
  /** Open follow-up tasks on the lead past their due date. */
  overdueTasks?: number;
  /** The workspace's usual deal: the middle value of the leads it won — deal size is judged against it. */
  typicalDeal?: number | null;
  /** The company's industry, for what the workspace has learned about it. */
  industryId?: string | null;
  industryName?: string | null;
  /** What the workspace's own results say (src/lib/leads/score-learn.ts); null, the points as set here. */
  learned?: LearnedModel | null;
  /** Signals an admin switched off in Settings › Lead scoring. */
  off?: readonly SignalGroup[];
  now: Date;
};

/** The kinds of signal an admin can leave out (Settings › Lead scoring). */
export const SIGNAL_GROUPS = ["replies", "calls", "quotes", "meetings", "email", "website", "tasks", "learning"] as const;
export type SignalGroup = (typeof SIGNAL_GROUPS)[number];
export const SIGNAL_LABELS: Record<SignalGroup, string> = {
  replies: "The customer writing back (read mail, WhatsApp, website chat)",
  calls: "Calls — those that got through, unanswered runs, \"not interested\"",
  quotes: "Quotes sent and opened",
  meetings: "Meetings held and booked",
  email: "Opens and clicks on our marketing email",
  website: "Visits to the website",
  tasks: "Follow-ups left overdue",
  learning: "Learning from our own won and lost leads",
};

/** One attribute's lesson: its points moved by `delta`, from `n` closed leads of which `rate` were won. */
export type Lesson = { delta: number; rate: number; n: number };
/** Lessons by attribute: `source:REFERRAL`, `value:BIG`, `size:51-200`, `role:CEO`, `industry:<id>`. */
export type LearnedModel = { overall: number; closed: number; lessons: Record<string, Lesson> };

export type ScoreFactor = { label: string; points: number };
export type LeadGrade = "HOT" | "WARM" | "COLD" | "CLOSED";
export type LeadScore = { score: number | null; grade: LeadGrade; factors: ScoreFactor[] };

export const GRADE_LABELS: Record<LeadGrade, string> = { HOT: "Hot", WARM: "Warm", COLD: "Cold", CLOSED: "Closed" };

const DAY = 24 * 60 * 60 * 1000;
const CLOSED: LeadStatus[] = ["WON", "LOST", "DISQUALIFIED"];

export const PART_MOST = { fit: 30, intent: 35, engagement: 25, stage: 15 } as const;
const PART_WORDS: Record<keyof typeof PART_MOST, string> = { fit: "Fit", intent: "Intent", engagement: "Engagement", stage: "Stage" };

const SIZE_POINTS: Record<string, number> = {
  "1-10": 2,
  "11-50": 5,
  "51-200": 8,
  "201-500": 10,
};

/** No designation at all reads as OTHER (the column's default), so OTHER earns nothing and says nothing. */
const DESIGNATION_POINTS: Partial<Record<ContactDesignation, [number, string]>> = {
  CEO: [10, "Talking to a decision-maker"],
  CIO: [10, "Talking to a decision-maker"],
  DIRECTOR: [10, "Talking to a decision-maker"],
  IT_HEAD: [10, "Talking to a decision-maker"],
  IT_MANAGER: [6, "Talking to someone who influences the decision"],
  PURCHASE_MANAGER: [6, "Talking to someone who influences the decision"],
  HR: [2, "A contact, though not the buyer"],
};

/** How warm each channel tends to be. A referral or an existing customer asking is worth more than a cold call. */
export const SOURCE_POINTS: Record<LeadSource, number> = {
  REFERRAL: 12,
  EXISTING_CUSTOMER: 12,
  WEBSITE: 10,
  WALK_IN: 8,
  // Somebody who was handed a card and chose to send their details back: met, and interested.
  DIGITAL_CARD: 10,
  // They wrote to us first, on WhatsApp or the website's chat (the Customer inbox): as warm as the website.
  WHATSAPP: 10,
  LIVE_CHAT: 10,
  // A buyer who asked about a product on IndiaMART: an enquiry, as the website's are — though often sent to several sellers.
  INDIAMART: 8,
  // Somebody who found the listing on JustDial and asked: an enquiry, often sent to several listings at once.
  JUSTDIAL: 8,
  // Somebody who asked about a property on 99acres: an enquiry too — and as often sent to several brokers at once.
  NINETY_NINE_ACRES: 8,
  // The same on MagicBricks.
  MAGICBRICKS: 8,
  HOUSING: 8,
  // An existing customer told support what they need: as warm as asking directly.
  SUPPORT: 12,
  EVENT: 8,
  PARTNER: 8,
  EMAIL: 5,
  LINKEDIN: 5,
  ADVERTISEMENT: 5,
  CALLING: 3,
  OTHER: 3,
};

const STAGE_POINTS: Partial<Record<LeadStatus, number>> = {
  CONTACTED: 3,
  QUALIFYING: 5,
  QUALIFIED: 8,
  PROPOSAL_SENT: 12,
  NEGOTIATION: 15,
};

/** Days of silence before a lead at this stage starts going cold: sooner the closer it is to a decision. */
const QUIET_AFTER: Partial<Record<LeadStatus, number>> = { NEW: 21, CONTACTED: 21, QUALIFYING: 14, QUALIFIED: 14, PROPOSAL_SENT: 10, NEGOTIATION: 10 };

const inr = (n: number) => `${basePrefix()}${Math.round(n).toLocaleString(baseLocale())}`;

export function gradeFor(score: number | null): LeadGrade {
  if (score === null) return "CLOSED";
  if (score >= 70) return "HOT";
  if (score >= 40) return "WARM";
  return "COLD";
}

/** A deal's size against the workspace's usual one — the band the learning reads too. */
export type ValueBand = "HUGE" | "BIG" | "USUAL" | "SMALL";
export function valueBand(value: number | null, typical: number | null | undefined): ValueBand | null {
  if (!value || value <= 0) return null;
  if (typical && typical > 0) {
    const x = value / typical;
    return x >= 3 ? "HUGE" : x >= 1 ? "BIG" : x >= 0.4 ? "USUAL" : "SMALL";
  }
  // No history to judge by: plain amounts, as before.
  return value >= 1_000_000 ? "HUGE" : value >= 200_000 ? "BIG" : value >= 50_000 ? "USUAL" : "SMALL";
}
const VALUE_POINTS: Record<ValueBand, number> = { HUGE: 12, BIG: 9, USUAL: 6, SMALL: 3 };
const VALUE_WORDS: Record<ValueBand, string> = { HUGE: "well above your usual deal", BIG: "above your usual deal", USUAL: "about your usual deal", SMALL: "below your usual deal" };

/** The attribute keys the learning knows a lead by. */
export function lessonKeys(s: Pick<LeadSignals, "source" | "estimatedValue" | "typicalDeal" | "employeeCount" | "contactDesignation" | "industryId">): Record<"source" | "value" | "size" | "role" | "industry", string | null> {
  const band = valueBand(s.estimatedValue, s.typicalDeal);
  const size = bandForCount(s.employeeCount);
  return {
    source: `source:${s.source}`,
    value: band ? `value:${band}` : null,
    size: size ? `size:${size.key}` : null,
    role: s.contactDesignation && s.contactDesignation !== "OTHER" ? `role:${s.contactDesignation}` : null,
    industry: s.industryId ? `industry:${s.industryId}` : null,
  };
}

const pct = (r: number) => `${Math.round(r * 100)}%`;

export function scoreLead(s: LeadSignals): LeadScore {
  if (CLOSED.includes(s.status)) return { score: null, grade: "CLOSED", factors: [] };
  const off = new Set(s.off ?? []);
  const on = (g: SignalGroup) => !off.has(g);
  const lessons = on("learning") ? (s.learned?.lessons ?? {}) : {};
  const keys = lessonKeys(s);

  const factors: ScoreFactor[] = [];
  const parts: Record<keyof typeof PART_MOST, number> = { fit: 0, intent: 0, engagement: 0, stage: 0 };
  const add = (part: keyof typeof PART_MOST | null, points: number, label: string) => {
    if (points === 0) return;
    factors.push({ label, points });
    if (part) parts[part] += points;
  };
  /** Points for an attribute, moved by what the workspace learned about it, with the learning in the words. */
  const taught = (part: keyof typeof PART_MOST, key: string | null, points: number, label: string) => {
    const lesson = key ? lessons[key] : undefined;
    if (!lesson) return add(part, points, label);
    add(part, Math.max(0, points + lesson.delta), `${label} · won ${pct(lesson.rate)} of ${lesson.n} here`);
  };

  // ── Fit ────────────────────────────────────────────────────────────────────────────────────
  const band = bandForCount(s.employeeCount);
  if (band) taught("fit", keys.size, SIZE_POINTS[band.key] ?? 12, `${band.label} employees`);
  if (s.isExistingCustomer) add("fit", 8, "Already a customer");
  const designation = s.contactDesignation ? DESIGNATION_POINTS[s.contactDesignation] : undefined;
  if (designation) taught("fit", keys.role, designation[0], designation[1]);
  const industryLesson = keys.industry ? lessons[keys.industry] : undefined;
  if (industryLesson && industryLesson.delta !== 0) add("fit", industryLesson.delta, `${s.industryName ?? "Their industry"}: won ${pct(industryLesson.rate)} of ${industryLesson.n} here`);

  // ── Intent ─────────────────────────────────────────────────────────────────────────────────
  taught("intent", keys.source, SOURCE_POINTS[s.source], `Came in by ${sourceWords(s.source)}`);
  const value = s.estimatedValue ?? 0;
  const vBand = valueBand(value, s.typicalDeal);
  if (vBand) taught("intent", keys.value, VALUE_POINTS[vBand], `Worth ${inr(value)}${s.typicalDeal ? ` — ${VALUE_WORDS[vBand]}` : ""}`);
  if (s.requirementCount > 0) add("intent", 5, `${s.requirementCount} product${s.requirementCount === 1 ? "" : "s"} named`);
  if (on("quotes") && s.quoteSent) add("intent", 6, "A quote has gone to them");
  if (s.nearestRenewal) {
    const days = Math.ceil((s.nearestRenewal.getTime() - s.now.getTime()) / DAY);
    if (days >= 0 && days <= 90) add("intent", 6, `Renewal due in ${days} day${days === 1 ? "" : "s"}`);
  }

  // ── Engagement ─────────────────────────────────────────────────────────────────────────────
  const replies = on("replies") ? (s.replies14 ?? 0) : 0;
  if (replies >= 3) add("engagement", 15, `Wrote back to us ${replies} times in the last two weeks`);
  else if (replies > 0) add("engagement", 12, replies === 1 ? "Wrote back to us in the last two weeks" : `Wrote back to us ${replies} times in the last two weeks`);
  if (s.touchesLast14Days >= 4) add("engagement", 10, `${s.touchesLast14Days} conversations in the last two weeks`);
  else if (s.touchesLast14Days >= 2) add("engagement", 7, `${s.touchesLast14Days} conversations in the last two weeks`);
  else if (s.touchesLast14Days === 1) add("engagement", 4, "A conversation in the last two weeks");
  if (on("meetings") && (s.meetingsBooked ?? 0) > 0) add("engagement", 8, s.meetingsBooked === 1 ? "A meeting is booked" : `${s.meetingsBooked} meetings are booked`);
  if (on("meetings") && s.meetingsHeld > 0) add("engagement", 6, "A meeting has been held");
  if (on("quotes") && s.quoteOpened30) add("engagement", 6, "Opened the quote we emailed");
  // Our marketing email (owner, 1 Nov 2026): a click is somebody reading closely; opens alone, a little.
  if (on("email")) {
    if ((s.emailClicks30 ?? 0) >= 2) add("engagement", 10, `Clicked our email ${s.emailClicks30} times this month`);
    else if ((s.emailClicks30 ?? 0) === 1) add("engagement", 8, "Clicked our email this month");
    else if ((s.emailOpens30 ?? 0) >= 2) add("engagement", 4, `Opened our email ${s.emailOpens30} times this month`);
  }
  // The website (owner, 6 Nov 2026): somebody back on it is warm; on the pricing page, warmer.
  if (on("website")) {
    if (s.keyPage14) add("engagement", 8, `Opened ${s.keyPage14} on the website`);
    if ((s.siteVisits30 ?? 0) >= 3) add("engagement", 6, `${s.siteVisits30} visits to the website this month`);
    else if ((s.siteVisits30 ?? 0) > 0) add("engagement", 3, "Visited the website this month");
  }

  // ── Stage ──────────────────────────────────────────────────────────────────────────────────
  const stage = STAGE_POINTS[s.status];
  if (stage) add("stage", stage, `At ${s.status.replaceAll("_", " ").toLowerCase()}`);

  // ── Each part held to its most ─────────────────────────────────────────────────────────────
  for (const part of Object.keys(PART_MOST) as (keyof typeof PART_MOST)[]) {
    const over = parts[part] - PART_MOST[part];
    if (over > 0) add(null, -over, `${PART_WORDS[part]} counts ${PART_MOST[part]} at most`);
  }

  // ── Going cold ─────────────────────────────────────────────────────────────────────────────
  // Silence is measured from the last touch, or from creation for a lead nobody has touched — a
  // brand-new lead is not "quiet", but one a month old with no call logged certainly is. Sooner the
  // closer it is to a decision: ten quiet days in negotiation is a warning, in a new lead it isn't.
  const since = s.lastTouchAt ?? s.createdAt;
  const quietDays = Math.floor((s.now.getTime() - since.getTime()) / DAY);
  const limit = QUIET_AFTER[s.status] ?? 21;
  const quiet = quietDays >= limit * 4 ? -15 : quietDays >= limit * 2 ? -10 : quietDays >= limit ? -5 : 0;
  if (quiet) add(null, quiet, `Gone quiet: ${quietDays} days since ${s.lastTouchAt ? "the last contact" : "it came in"}`);
  if (s.expectedCloseDate && s.expectedCloseDate.getTime() < s.now.getTime() - DAY) add(null, -8, "Expected close date has passed");
  if (on("calls") && s.saidNotInterested) add(null, -15, "Said on a call they're not interested");
  if (on("calls") && (s.unansweredStreak ?? 0) >= 3) add(null, -5, `${s.unansweredStreak} calls in a row unanswered`);
  if (on("tasks") && (s.overdueTasks ?? 0) > 0) add(null, -5, s.overdueTasks === 1 ? "A follow-up is overdue" : `${s.overdueTasks} follow-ups are overdue`);

  const total = factors.reduce((sum, f) => sum + f.points, 0);
  // Never below nothing or above 100 — and the lines still add up to it.
  if (total > 100) add(null, 100 - total, "Out of 100 at most");
  if (total < 0) add(null, -total, "Nothing below none");
  const score = Math.max(0, Math.min(100, factors.reduce((sum, f) => sum + f.points, 0)));
  return { score, grade: gradeFor(score), factors };
}

export function sourceWords(source: LeadSource): string {
  return (
    {
      WEBSITE: "the website",
      REFERRAL: "referral",
      LINKEDIN: "LinkedIn",
      CALLING: "a call we made",
      EMAIL: "email",
      EVENT: "an event",
      PARTNER: "a partner",
      ADVERTISEMENT: "an advert",
      EXISTING_CUSTOMER: "an existing customer",
      WALK_IN: "walking in",
      DIGITAL_CARD: "sharing back from a digital card",
      WHATSAPP: "WhatsApp",
      LIVE_CHAT: "the website chat",
      INDIAMART: "IndiaMART",
      JUSTDIAL: "JustDial",
      NINETY_NINE_ACRES: "99acres",
      MAGICBRICKS: "MagicBricks",
      HOUSING: "Housing.com",
      OTHER: "another route",
      SUPPORT: "the support team",
    } satisfies Record<LeadSource, string>
  )[source];
}
