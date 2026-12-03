import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { DEFAULT_CONFIG, type FollowUpConfig } from "@/lib/email-followups/rules";

/**
 * Email follow-ups' switches (owner, 27 Nov 2026 — src/lib/email-followups): Settings › Deskzo AI. Each off until an admin
 * turns it on; a workspace not migrated yet reads as all off.
 */

export async function followUpConfig(): Promise<FollowUpConfig & { migrated: boolean }> {
  try {
    const row = await db.emailFollowUpSettings.findUnique({ where: { id: "global" } });
    if (!row) return { ...DEFAULT_CONFIG, migrated: true };
    return {
      unansweredOn: row.unansweredOn,
      nudgeAfterHours: row.nudgeAfterHours,
      escalateAfterHours: row.escalateAfterHours,
      bouncesOn: row.bouncesOn,
      quotesOn: row.quotesOn,
      quoteFirstDays: row.quoteFirstDays,
      quoteSecondDays: row.quoteSecondDays,
      quoteExpiryDays: row.quoteExpiryDays,
      migrated: true,
    };
  } catch (err) {
    if (notMigratedYet(err)) return { ...DEFAULT_CONFIG, migrated: false };
    throw err;
  }
}

export async function saveFollowUpConfig(input: FollowUpConfig, userId: string): Promise<void> {
  await db.emailFollowUpSettings.upsert({
    where: { id: "global" },
    create: { id: "global", ...input, updatedById: userId },
    update: { ...input, updatedById: userId },
    select: { id: true },
  });
}

/**
 * The mailboxes the "Follow-ups" reader may read — none while mail reading is off for the workspace. Read here rather
 * than through src/lib/mail-reading/server.ts, which calls into this folder as it reads.
 */
export async function followUpMailboxes(): Promise<string[]> {
  try {
    const reading = await db.mailReadSettings.findUnique({ where: { id: "default" }, select: { enabled: true } });
    if (!reading?.enabled) return [];
    return (await db.mailReadGrant.findMany({ where: { agent: "followups", user: { active: true } }, select: { userId: true } })).map((g) => g.userId);
  } catch (err) {
    if (notMigratedYet(err)) return [];
    throw err;
  }
}
