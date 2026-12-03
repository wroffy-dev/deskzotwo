"use server";

import { revalidatePath } from "next/cache";
import type { ContactDesignation, LeadSource } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser, refuseWhileViewingAs } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { recordAudit } from "@/lib/audit";
import { notMigratedYet } from "@/lib/not-migrated";
import { EMPLOYEE_BANDS } from "@/lib/company-size";
import { contactDesignationLabels } from "@/lib/validation/company";
import { SIGNAL_GROUPS, sourceWords, type SignalGroup } from "@/lib/leads/score";
import { computeScoreModel, MIN_CLOSED, scoreModel, scoreSignalsOff } from "@/lib/leads/score-learn";
import type { ActionResult } from "@/actions/company";

/**
 * Settings › Lead scoring (owner, 28 Nov 2026 — src/lib/leads/score.ts): which signals count, what the workspace's own
 * won and lost leads taught the score, and how often hot, warm and cold leads ended up won. For somebody who may change
 * the workspace's settings; never while viewing as somebody.
 */

const DAY = 86_400_000;
const VALUE_WORDS: Record<string, string> = { HUGE: "Deals well above your usual one", BIG: "Deals above your usual one", USUAL: "Deals about your usual size", SMALL: "Deals below your usual one" };

export type LessonView = { label: string; rate: number; leads: number; points: number };
export type GradeOutcome = { grade: "HOT" | "WARM" | "COLD"; closed: number; won: number };

export type LeadScoringView = {
  off: SignalGroup[];
  learning: { closed: number; overall: number; typical: number | null; computedAt: string | null; needs: number; lessons: LessonView[] } | null;
  /** The last year's closed leads by the grade they had last. */
  outcomes: GradeOutcome[];
  /** Open leads by grade now. */
  open: Record<"HOT" | "WARM" | "COLD", number>;
};

async function lessonLabel(key: string, industries: Map<string, string>): Promise<string> {
  const [kind, value] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  if (kind === "source") return `Came in by ${sourceWords(value as LeadSource)}`;
  if (kind === "value") return VALUE_WORDS[value] ?? value;
  if (kind === "size") return `${EMPLOYEE_BANDS.find((b) => b.key === value)?.label ?? value} employees`;
  if (kind === "role") return `Talking to the ${contactDesignationLabels[value as ContactDesignation] ?? value}`;
  if (kind === "industry") return industries.get(value) ?? "An industry";
  return key;
}

async function view(): Promise<LeadScoringView | null> {
  try {
    const [off, model] = await Promise.all([scoreSignalsOff(), scoreModel()]);
    const since = new Date(Date.now() - 365 * DAY);
    const [outcomes, open] = await Promise.all([
      db.leadScoreOutcome.groupBy({ by: ["grade", "outcome"], where: { closedAt: { gte: since } }, _count: true }),
      db.lead.findMany({ where: { score: { not: null }, status: { notIn: ["WON", "LOST", "DISQUALIFIED"] } }, select: { score: true } }),
    ]);
    const grades = (["HOT", "WARM", "COLD"] as const).map((grade) => {
      const rows = outcomes.filter((o) => o.grade === grade);
      return { grade, closed: rows.reduce((s, r) => s + r._count, 0), won: rows.filter((r) => r.outcome === "WON").reduce((s, r) => s + r._count, 0) };
    });
    const counts = { HOT: 0, WARM: 0, COLD: 0 };
    for (const l of open) counts[l.score! >= 70 ? "HOT" : l.score! >= 40 ? "WARM" : "COLD"] += 1;
    let learning: LeadScoringView["learning"] = null;
    if (model) {
      const ids = Object.keys(model.lessons).filter((k) => k.startsWith("industry:")).map((k) => k.slice(9));
      const industries = new Map((ids.length ? await db.industry.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((i) => [i.id, i.name]));
      const lessons = await Promise.all(
        Object.entries(model.lessons)
          .filter(([, l]) => l.delta !== 0)
          .sort(([, a], [, b]) => Math.abs(b.delta) - Math.abs(a.delta) || b.n - a.n)
          .slice(0, 16)
          .map(async ([key, l]) => ({ label: await lessonLabel(key, industries), rate: l.rate, leads: l.n, points: l.delta })),
      );
      learning = { closed: model.closed, overall: model.overall, typical: model.typical, computedAt: model.computedAt, needs: Math.max(0, MIN_CLOSED - model.closed), lessons };
    }
    return { off, learning, outcomes: grades, open: counts };
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

export async function getLeadScoring(): Promise<LeadScoringView | null> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return null;
  return view();
}

async function admin(): Promise<{ id: string } | { error: string }> {
  const user = await requireUser();
  if (!(await can(user.id, "settings.manage"))) return { error: "Only somebody who can change the workspace's settings can change this." };
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { error: viewingAs };
  return user;
}

/** Every open lead scored again on the next sweeps, a few hundred at a time. */
async function rescoreOpenLeads(): Promise<void> {
  await db.lead.updateMany({ where: { status: { notIn: ["WON", "LOST", "DISQUALIFIED"] } }, data: { scoreUpdatedAt: null } });
}

export async function saveLeadScoring(input: { off: string[] }): Promise<ActionResult<LeadScoringView>> {
  const user = await admin();
  if ("error" in user) return { ok: false, error: user.error };
  const off = [...new Set((input?.off ?? []).filter((g): g is SignalGroup => (SIGNAL_GROUPS as readonly string[]).includes(g)))];
  await db.leadScoreSettings.upsert({ where: { id: "global" }, create: { id: "global", off, updatedById: user.id }, update: { off, updatedById: user.id }, select: { id: true } });
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "LeadScoreSettings", entityId: "global", entityLabel: off.length ? `Lead scoring leaves out: ${off.join(", ")}` : "Lead scoring counts every signal" });
  await rescoreOpenLeads();
  revalidatePath("/settings/lead-scoring");
  const next = await view();
  return next ? { ok: true, data: next } : { ok: false, error: "Saved, but the settings couldn't be read back." };
}

/** Learns again from the closed leads now, rather than at the day's turn. */
export async function relearnLeadScoring(): Promise<ActionResult<LeadScoringView>> {
  const user = await admin();
  if ("error" in user) return { ok: false, error: user.error };
  await computeScoreModel();
  await rescoreOpenLeads();
  revalidatePath("/settings/lead-scoring");
  const next = await view();
  return next ? { ok: true, data: next } : { ok: false, error: "Learned, but the settings couldn't be read back." };
}
