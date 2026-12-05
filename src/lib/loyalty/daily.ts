import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { workspaceClock } from "@/lib/time/workspace";
import { earnMissed, expireDue } from "@/lib/loyalty/ledger";
import { releaseStale } from "@/lib/loyalty/bill";

/**
 * Loyalty & offers' daily round (Phase 0 C), on the heartbeat where the module is installed (src/lib/marketing/heartbeat.ts):
 *
 *   · points past their day expire;
 *   · a bill paid in the last week that earned nothing — its payment came by a webhook retried, say — earns now;
 *   · points and offers on bills cancelled, deleted or moved to another customer go back.
 *
 * Claimed once a day through `DailyJobRun`, so two ticks never both run it.
 */

const JOB = "loyalty-daily";

export async function runLoyaltyDaily(now: Date = new Date()): Promise<{ expired: number; earned: number; released: number } | null> {
  const day = (await workspaceClock()).calendarDate(now);
  try {
    await db.dailyJobRun.create({ data: { job: JOB, day } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return null;
    throw err;
  }
  try {
    const expired = await expireDue(now);
    const earned = await earnMissed(now);
    const released = await releaseStale();
    await db.dailyJobRun.update({ where: { job_day: { job: JOB, day } }, data: { ok: true } });
    return { expired, earned, released };
  } catch (err) {
    await db.dailyJobRun.update({ where: { job_day: { job: JOB, day } }, data: { ok: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 500) } }).catch(() => undefined);
    throw err;
  }
}
