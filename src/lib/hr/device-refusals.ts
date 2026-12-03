import { db } from "@/lib/db";
import { notMigratedYet } from "@/lib/not-migrated";
import { isCloudflare } from "@/lib/client-ip";
import { parseIp } from "@/lib/access/ip";

/**
 * Why a terminal's calls are refused, kept where HR can see it (owner, 30 Nov 2026: Wroffy's four terminals went silent
 * on 27 Nov and the only record of why was a line in the server's log). The iclock endpoint
 * (src/app/api/biometric/iclock/[[...path]]/route.ts) notes each refusal of a terminal it knows; Biometric shows the
 * last one while it is newer than the terminal's last good call — the reason in words, and the address it came from,
 * which is what goes in "Accepted from".
 *
 * Written at most once a minute a terminal per process: a terminal calls every half minute, and a refusal is a fact
 * about the setup, not an event to log each time. Never throws — a refusal is answered whatever happens here.
 */

export const REFUSAL_REASONS = ["ADDRESS", "NO_ADDRESS", "KEY_MISSING", "KEY_WRONG", "LOCKED_OUT", "UPLOAD_NOT_ALLOWED"] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

const EVERY_MS = 60_000;
const written = new Map<string, number>();

/** Notes a refused call of a terminal it knows. */
export async function noteRefusal(deviceId: string, reason: RefusalReason, fromAddress: string | null, now: Date = new Date()): Promise<void> {
  const key = `${deviceId}|${reason}|${fromAddress ?? ""}`;
  const last = written.get(key) ?? 0;
  if (now.getTime() - last < EVERY_MS) return;
  written.set(key, now.getTime());
  if (written.size > 5_000) written.clear();
  try {
    await db.biometricDeviceRefusal.upsert({
      where: { deviceId },
      create: { deviceId, reason, fromAddress, at: now },
      update: { reason, fromAddress, at: now, count: { increment: 1 } },
    });
  } catch (err) {
    if (!notMigratedYet(err) && !(err instanceof TypeError)) console.error("[biometric] couldn't note a refusal", err instanceof Error ? err.message : err);
  }
}

/** A terminal got through: its refusal count starts again. */
export async function clearRefusal(deviceId: string): Promise<void> {
  for (const key of written.keys()) if (key.startsWith(`${deviceId}|`)) written.delete(key);
  try {
    await db.biometricDeviceRefusal.deleteMany({ where: { deviceId } });
  } catch (err) {
    if (!notMigratedYet(err) && !(err instanceof TypeError)) console.error("[biometric] couldn't clear a refusal", err instanceof Error ? err.message : err);
  }
}

/** `suggest`: the address to offer for "Accepted from" — where it came from, unless that is Cloudflare's and so not the office's. */
export type ShownRefusal = { reason: RefusalReason; fromAddress: string | null; at: Date; count: number; words: string; hint: string | null; suggest: string | null };

/** What Biometric says about a refusal. */
export function refusalWords(r: { reason: string; fromAddress: string | null }): { words: string; hint: string | null } {
  const from = r.fromAddress ? ` from ${r.fromAddress}` : "";
  const ip = parseIp(r.fromAddress);
  const cloudflare = !!ip && isCloudflare(r.fromAddress!);
  const cloudflareHint = cloudflare
    ? "That address is Cloudflare's, not your office's: the server needs TRUST_PROXY_CLOUDFLARE=1 to see where calls really come from (docs/deploy-coolify.md)."
    : null;
  switch (r.reason) {
    case "ADDRESS":
      return { words: `Refused: it called${from}, which isn't in its "Accepted from" list`, hint: cloudflareHint ?? (r.fromAddress ? `If that is your office's address, add ${r.fromAddress} to "Accepted from".` : null) };
    case "NO_ADDRESS":
      return { words: "Refused: the server can't see the address it calls from, so its address list matches nothing", hint: "The server needs TRUST_PROXY=1 (and TRUST_PROXY_CLOUDFLARE=1 behind Cloudflare) — docs/deploy-coolify.md." };
    case "KEY_MISSING":
      return { words: `Refused: it called${from} at the plain address, but it has a secret address`, hint: "Set the secret address in the terminal's server settings, or remove the secret address here." };
    case "KEY_WRONG":
      return { words: `Refused: it called${from} with a secret address that isn't its own`, hint: "Copy its secret address again into the terminal's server settings." };
    case "LOCKED_OUT":
      return { words: `Refused for a while: too many unknown terminals called${from}`, hint: cloudflareHint ?? "Give it an address list or a secret address — a terminal that proves itself gets through anyway." };
    default:
      return { words: `Seen${from}, but its punches are refused: it has no address list, secret address or "accept from any address"`, hint: 'Add its address under "Accepted from".' };
  }
}

/** The refusals newer than each terminal's last good call, by terminal. Empty where the table isn't there yet. */
export async function refusalsFor(devices: { id: string; lastSeenAt: Date | null }[]): Promise<Map<string, ShownRefusal>> {
  if (!devices.length) return new Map();
  let rows: { deviceId: string; reason: string; fromAddress: string | null; at: Date; count: number }[];
  try {
    rows = await db.biometricDeviceRefusal.findMany({ where: { deviceId: { in: devices.map((d) => d.id) } } });
  } catch (err) {
    if (notMigratedYet(err) || err instanceof TypeError) return new Map();
    throw err;
  }
  const seen = new Map(devices.map((d) => [d.id, d.lastSeenAt]));
  const out = new Map<string, ShownRefusal>();
  for (const r of rows) {
    const last = seen.get(r.deviceId);
    // An upload refused is still a terminal seen (it is stamped first): shown whenever it is the latest word on it.
    if (r.reason !== "UPLOAD_NOT_ALLOWED" && last && last.getTime() >= r.at.getTime()) continue;
    const suggest = r.fromAddress && parseIp(r.fromAddress) && !isCloudflare(r.fromAddress) && ["ADDRESS", "UPLOAD_NOT_ALLOWED", "LOCKED_OUT"].includes(r.reason) ? r.fromAddress : null;
    out.set(r.deviceId, { reason: r.reason as RefusalReason, fromAddress: r.fromAddress, at: r.at, count: r.count, suggest, ...refusalWords(r) });
  }
  return out;
}
