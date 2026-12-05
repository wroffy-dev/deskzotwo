"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireModuleAccess } from "@/lib/modules-access";
import { can } from "@/lib/authz/resolve";
import { mayAccess } from "@/lib/authz/access";
import { refuseWhileViewingAs } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { program } from "@/lib/loyalty/ledger";
import { adjustPoints, customerMatches, giveCode, memberRows, memberView, offerRows, programTotals, saveDates, setReferrer, type MemberRow, type MemberView, type OfferRow, type Totals } from "@/lib/loyalty/members";
import { CODE_PATTERN, DEFAULT_PROGRAM, PROGRAM_BOUNDS, PROGRAM_LABELS, normaliseCode, type ProgramRules } from "@/lib/loyalty/rules";
import type { ActionResult } from "@/actions/company";

/**
 * Loyalty & offers' own pages (Phase 0 C — src/lib/loyalty): customers' points, coupons and rewards, and the programme's
 * settings. Every action asks for the module open to the person (`requireModuleAccess`) and then the permission:
 * `loyalty.view` to read, `loyalty.redeem` for the counter's notes (a birthday, a referrer), `loyalty.manage` for the
 * rest. Changes are audited.
 */

const CANT_MANAGE = "Only somebody who runs the loyalty programme can do that.";

async function viewer() {
  const user = await requireModuleAccess("loyalty");
  return (await can(user.id, "loyalty.view")) ? user : null;
}

/** A writer: the module open, the permission held, and not viewing as somebody else. */
async function writer(permission: "loyalty.manage" | "loyalty.redeem"): Promise<{ id: string } | string> {
  const user = await requireModuleAccess("loyalty");
  if (!(await can(user.id, permission))) return permission === "loyalty.manage" ? CANT_MANAGE : "You can't change customers' loyalty details.";
  return (await refuseWhileViewingAs()) ?? user;
}

const revalidate = (companyId?: string) => {
  revalidatePath("/loyalty");
  if (companyId) revalidatePath(`/loyalty/members/${companyId}`);
};

/** A customer the person may see, by id. */
async function seesCompany(userId: string, companyId: string) {
  return mayAccess(userId, "companies", "view", companyId);
}

// ─── Overview and members ───────────────────────────────────────────────────────────────────────────────

export async function loyaltyOverview(search = ""): Promise<ActionResult<{ totals: Totals; members: MemberRow[] }>> {
  const user = await viewer();
  if (!user) return { ok: false, error: "You can't see loyalty points." };
  const [totals, members] = await Promise.all([programTotals(), memberRows(String(search).slice(0, 80))]);
  return { ok: true, data: { totals, members } };
}

export async function findLoyaltyCustomers(search: string): Promise<ActionResult<{ companyId: string; name: string; phone: string | null; member: boolean }[]>> {
  const user = await viewer();
  if (!user) return { ok: false, error: "You can't see loyalty points." };
  const found = await customerMatches(String(search).slice(0, 80));
  const seen = [];
  for (const f of found) if (await seesCompany(user.id, f.companyId)) seen.push(f);
  return { ok: true, data: seen };
}

export async function loyaltyMember(companyId: string): Promise<ActionResult<MemberView>> {
  const user = await viewer();
  if (!user) return { ok: false, error: "You can't see loyalty points." };
  if (typeof companyId !== "string" || !(await seesCompany(user.id, companyId))) return { ok: false, error: "That customer no longer exists." };
  const view = await memberView(companyId);
  return view ? { ok: true, data: view } : { ok: false, error: "That customer no longer exists." };
}

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.")
  .nullable()
  .or(z.literal("").transform(() => null));

export async function saveMemberDates(input: unknown): Promise<ActionResult<null>> {
  const user = await writer("loyalty.redeem");
  if (typeof user === "string") return { ok: false, error: user };
  const parsed = z.object({ companyId: z.string().min(1), birthday: day, anniversary: day }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the dates." };
  const { companyId, birthday, anniversary } = parsed.data;
  if (!(await seesCompany(user.id, companyId))) return { ok: false, error: "That customer no longer exists." };
  await saveDates(companyId, birthday, anniversary);
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "LoyaltyMember", entityId: companyId, entityLabel: `Loyalty: birthday ${birthday ?? "—"}, anniversary ${anniversary ?? "—"}`, subject: { companyId } });
  revalidate(companyId);
  return { ok: true, data: null };
}

export async function saveMemberReferrer(input: unknown): Promise<ActionResult<null>> {
  const user = await writer("loyalty.redeem");
  if (typeof user === "string") return { ok: false, error: user };
  const parsed = z.object({ companyId: z.string().min(1), code: z.string().max(40) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Type the referral code." };
  if (!(await seesCompany(user.id, parsed.data.companyId))) return { ok: false, error: "That customer no longer exists." };
  const refusal = await setReferrer(parsed.data.companyId, parsed.data.code);
  if (refusal) return { ok: false, error: refusal };
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "LoyaltyMember", entityId: parsed.data.companyId, entityLabel: `Loyalty: referred by ${normaliseCode(parsed.data.code) || "nobody"}`, subject: { companyId: parsed.data.companyId } });
  revalidate(parsed.data.companyId);
  return { ok: true, data: null };
}

export async function adjustMemberPoints(input: unknown): Promise<ActionResult<null>> {
  const user = await writer("loyalty.manage");
  if (typeof user === "string") return { ok: false, error: user };
  const parsed = z
    .object({
      companyId: z.string().min(1),
      points: z.number().int("Whole points only.").refine((n) => n !== 0 && Math.abs(n) <= 1_000_000, "Give the points to add or take away."),
      note: z.string().trim().min(3, "Say why.").max(200),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the points." };
  const { companyId, points, note } = parsed.data;
  if (!(await seesCompany(user.id, companyId))) return { ok: false, error: "That customer no longer exists." };
  const refusal = await adjustPoints(companyId, points, note, user.id);
  if (refusal) return { ok: false, error: refusal };
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "LoyaltyMember", entityId: companyId, entityLabel: `Loyalty: ${points > 0 ? "gave" : "took"} ${Math.abs(points)} points — ${note}`, subject: { companyId } });
  revalidate(companyId);
  return { ok: true, data: null };
}

export async function giveMemberCode(input: unknown): Promise<ActionResult<{ code: string }>> {
  const user = await writer("loyalty.manage");
  if (typeof user === "string") return { ok: false, error: user };
  const parsed = z.object({ companyId: z.string().min(1), offerId: z.string().min(1) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick an offer." };
  if (!(await seesCompany(user.id, parsed.data.companyId))) return { ok: false, error: "That customer no longer exists." };
  const given = await giveCode(parsed.data.companyId, parsed.data.offerId, user.id);
  if ("error" in given) return { ok: false, error: given.error };
  await recordAudit({ userId: user.id, action: "CREATE", entityType: "LoyaltyCode", entityId: given.code, entityLabel: `Loyalty: gave the code ${given.code}`, subject: { companyId: parsed.data.companyId } });
  revalidate(parsed.data.companyId);
  return { ok: true, data: given };
}

// ─── Coupons and rewards ────────────────────────────────────────────────────────────────────────────────

export async function listLoyaltyOffers(): Promise<ActionResult<{ offers: OfferRow[]; manage: boolean }>> {
  const user = await viewer();
  if (!user) return { ok: false, error: "You can't see loyalty offers." };
  return { ok: true, data: { offers: await offerRows(), manage: await can(user.id, "loyalty.manage") } };
}

const money = z.number().nonnegative().max(10_000_000);
const offerSchema = z
  .object({
    id: z.string().optional(),
    kind: z.enum(["COUPON", "REWARD"]),
    name: z.string().trim().min(2, "Give it a name.").max(80),
    description: z.string().trim().max(300).optional().default(""),
    code: z.string().max(40).optional().default(""),
    discountKind: z.enum(["PERCENT", "AMOUNT"]),
    discountValue: z.number().positive("Say what it takes off.").max(10_000_000),
    maxDiscount: money.nullable().default(null),
    minBill: money.nullable().default(null),
    pointsCost: z.number().int().positive().max(10_000_000).nullable().default(null),
    validFrom: day.default(null),
    validUntil: day.default(null),
    usageLimit: z.number().int().positive().max(10_000_000).nullable().default(null),
    perCustomerLimit: z.number().int().positive().max(10_000).nullable().default(null),
    codeValidDays: z.number().int().min(1).max(3650).default(30),
    active: z.boolean().default(true),
  })
  .superRefine((o, ctx) => {
    if (o.discountKind === "PERCENT" && o.discountValue > 100) ctx.addIssue({ code: "custom", message: "A percent off is at most 100." });
    if (o.kind === "REWARD" && !o.pointsCost) ctx.addIssue({ code: "custom", message: "Say how many points the reward costs." });
    const code = normaliseCode(o.code);
    if (code && !CODE_PATTERN.test(code)) ctx.addIssue({ code: "custom", message: "A code is 3 to 24 letters, digits or dashes." });
    if (o.validFrom && o.validUntil && o.validUntil < o.validFrom) ctx.addIssue({ code: "custom", message: "It has to end after it starts." });
  });

export async function saveLoyaltyOffer(input: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await writer("loyalty.manage");
  if (typeof user === "string") return { ok: false, error: user };
  const parsed = offerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the offer." };
  const o = parsed.data;
  // A reward is picked from the list, never quoted.
  const code = o.kind === "REWARD" ? null : normaliseCode(o.code) || null;
  const d = (v: number | null) => (v == null ? null : new Prisma.Decimal(v));
  const data = {
    kind: o.kind,
    name: o.name,
    description: o.description || null,
    code,
    discountKind: o.discountKind,
    discountValue: new Prisma.Decimal(o.discountValue),
    maxDiscount: o.discountKind === "PERCENT" ? d(o.maxDiscount) : null,
    minBill: d(o.minBill),
    pointsCost: o.kind === "REWARD" ? o.pointsCost : null,
    validFrom: o.validFrom ? new Date(`${o.validFrom}T00:00:00Z`) : null,
    // To the end of its last day.
    validUntil: o.validUntil ? new Date(`${o.validUntil}T23:59:59.999Z`) : null,
    usageLimit: o.usageLimit,
    perCustomerLimit: o.perCustomerLimit,
    codeValidDays: o.codeValidDays,
    active: o.active,
  };
  if (code) {
    const clash = (await db.loyaltyOffer.findUnique({ where: { code }, select: { id: true } })) ?? (await db.loyaltyCode.findUnique({ where: { code }, select: { id: true } }));
    if (clash && clash.id !== o.id) return { ok: false, error: `The code ${code} is taken.` };
  }
  const saved = o.id
    ? await db.loyaltyOffer.update({ where: { id: o.id }, data, select: { id: true } }).catch(() => null)
    : await db.loyaltyOffer.create({ data: { ...data, createdById: user.id }, select: { id: true } });
  if (!saved) return { ok: false, error: "That offer no longer exists." };
  await recordAudit({ userId: user.id, action: o.id ? "UPDATE" : "CREATE", entityType: "LoyaltyOffer", entityId: saved.id, entityLabel: `${o.kind === "REWARD" ? "Reward" : "Coupon"} ${o.name}${code ? ` (${code})` : ""}${o.active ? "" : " — switched off"}` });
  revalidatePath("/loyalty/offers");
  return { ok: true, data: saved };
}

// ─── Settings ───────────────────────────────────────────────────────────────────────────────────────────

export type ProgramSettingsView = { rules: ProgramRules; birthdayOfferId: string | null; anniversaryOfferId: string | null; startedAt: string; offers: { id: string; name: string }[] };

export async function loyaltyProgramSettings(): Promise<ActionResult<ProgramSettingsView>> {
  const user = await requireModuleAccess("loyalty");
  if (!(await can(user.id, "loyalty.manage"))) return { ok: false, error: CANT_MANAGE };
  const p = await program();
  const offers = await db.loyaltyOffer.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 200 });
  const rules = Object.fromEntries((Object.keys(DEFAULT_PROGRAM) as (keyof ProgramRules)[]).map((k) => [k, p[k]])) as ProgramRules;
  return { ok: true, data: { rules, birthdayOfferId: p.birthdayOfferId, anniversaryOfferId: p.anniversaryOfferId, startedAt: p.startedAt.toISOString(), offers } };
}

const programSchema = z.object({
  ...(Object.fromEntries((Object.keys(DEFAULT_PROGRAM) as (keyof ProgramRules)[]).map((k) => [k, z.number().min(PROGRAM_BOUNDS[k].min).max(PROGRAM_BOUNDS[k].max)])) as Record<keyof ProgramRules, z.ZodNumber>),
  birthdayOfferId: z.string().nullable(),
  anniversaryOfferId: z.string().nullable(),
});

const WHOLE: readonly (keyof ProgramRules)[] = ["minRedeemPoints", "maxRedeemPercent", "expiryDays", "referrerPoints", "referredPoints"];

export async function saveLoyaltyProgram(input: unknown): Promise<ActionResult<null>> {
  const user = await writer("loyalty.manage");
  if (typeof user === "string") return { ok: false, error: user };
  const parsed = programSchema.safeParse(input);
  if (!parsed.success) {
    const key = parsed.error.issues[0]?.path[0] as keyof ProgramRules | undefined;
    const bounds = key ? PROGRAM_BOUNDS[key] : undefined;
    return { ok: false, error: key && bounds ? `"${PROGRAM_LABELS[key]}" must be between ${bounds.min} and ${bounds.max}.` : "Check the settings." };
  }
  const p = parsed.data;
  const fraction = WHOLE.find((k) => !Number.isInteger(p[k]));
  if (fraction) return { ok: false, error: `"${PROGRAM_LABELS[fraction]}" is a whole number.` };
  for (const offerId of [p.birthdayOfferId, p.anniversaryOfferId]) {
    if (offerId && !(await db.loyaltyOffer.findUnique({ where: { id: offerId }, select: { id: true } }))) return { ok: false, error: "That offer no longer exists." };
  }
  await program();
  const data = {
    pointsPer100: new Prisma.Decimal(p.pointsPer100),
    pointValue: new Prisma.Decimal(p.pointValue),
    minRedeemPoints: p.minRedeemPoints,
    maxRedeemPercent: p.maxRedeemPercent,
    expiryDays: p.expiryDays,
    referrerPoints: p.referrerPoints,
    referredPoints: p.referredPoints,
    birthdayOfferId: p.birthdayOfferId,
    anniversaryOfferId: p.anniversaryOfferId,
    updatedById: user.id,
  };
  await db.loyaltyProgram.update({ where: { id: "default" }, data });
  await recordAudit({
    userId: user.id,
    action: "UPDATE",
    entityType: "LoyaltyProgram",
    entityId: "default",
    entityLabel: `Loyalty: ${p.pointsPer100} points per ₹100, ₹${p.pointValue} a point, lasting ${p.expiryDays || "for ever"}${p.expiryDays ? " days" : ""}`,
  });
  revalidatePath("/loyalty/settings");
  return { ok: true, data: null };
}
