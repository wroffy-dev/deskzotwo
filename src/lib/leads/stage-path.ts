import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";

/**
 * The stage path under a lead's title (owner, 28 Nov 2026 — "path on"): shown unless an admin switches it off in
 * Settings › Pipeline. A workspace with no row, or not yet migrated, shows it.
 */
export async function showStagePath(): Promise<boolean> {
  try {
    const row = await db.leadStagePath.findUnique({ where: { id: "global" }, select: { showPath: true } });
    return row?.showPath ?? true;
  } catch (err) {
    if (notMigratedYet(err)) return true;
    throw err;
  }
}

export async function saveShowStagePath(userId: string, showPath: boolean): Promise<void> {
  await db.leadStagePath.upsert({ where: { id: "global" }, create: { id: "global", showPath, updatedById: userId }, update: { showPath, updatedById: userId } });
}
