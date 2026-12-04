import type { TelephonyProvider } from "@prisma/client";
import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { notMigratedYet } from "@/lib/not-migrated";
import { integrationSwitchedOn } from "@/lib/integrations/switches";
import { lineFor, type Line } from "@/lib/telephony/lines";
import { isKnowlarityChannel, type KnowlarityKeys } from "@/lib/telephony/knowlarity";
import { PROVIDER_INTEGRATION } from "@/lib/telephony/types";

/**
 * The cloud telephony account a workspace has connected (owner, 26 Oct 2026 — src/lib/telephony): at most one a
 * provider, its key kept encrypted with the workspace's own key and decrypted only for the call about to be made.
 * One account is in use at a time — CallerDesk or, since 4 Dec 2026, Knowlarity — and each is as good as none while
 * its card is switched off in Settings › Integrations.
 */

export type LiveConnection = { id: string; provider: TelephonyProvider; deskphone: string; missedCallsUserId: string | null; syncedThrough: Date | null; connectedAt: Date };

const SELECT = { id: true, provider: true, deskphone: true, missedCallsUserId: true, syncedThrough: true, connectedAt: true } as const;

/** Whether a provider's card is switched on in Settings › Integrations. */
export const providerSwitchedOn = (provider: TelephonyProvider) => integrationSwitchedOn(PROVIDER_INTEGRATION[provider]);

/** The connected account, switched on — null where there's none, or the workspace isn't migrated yet. */
export async function activeConnection(): Promise<LiveConnection | null> {
  try {
    const row = await db.telephonyConnection.findFirst({ where: { active: true }, orderBy: { connectedAt: "asc" }, select: SELECT });
    // Switched off in Settings › Integrations: as good as none — no Call button dials, nothing syncs.
    if (!row || !(await providerSwitchedOn(row.provider))) return null;
    return row;
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

/**
 * Whether the workspace has ever connected one — Calls › Business line is shown, its history kept after a
 * disconnect. Asked by the Calls page itself, so any failure here is only a missing tab, never a broken page.
 */
export async function hasTelephony(): Promise<boolean> {
  try {
    return (await db.telephonyConnection.count()) > 0;
  } catch (err) {
    if (!notMigratedYet(err)) console.error("telephony: couldn't tell whether cloud calling is connected", err);
    return false;
  }
}

const SECRETS = { authCodeEnc: true, appKeyEnc: true, channel: true, active: true, provider: true } as const;

/** Its key (CallerDesk's authcode, Knowlarity's SR API key), for the call about to be made — never kept. */
export async function connectionKey(connectionId: string): Promise<string | null> {
  const row = await db.telephonyConnection.findUnique({ where: { id: connectionId }, select: SECRETS });
  if (!row?.active || !row.authCodeEnc) return null;
  if (!(await providerSwitchedOn(row.provider))) return null;
  return decryptSecret(row.authCodeEnc);
}

/** Knowlarity's two keys and channel, for the call about to be made — null for any other connection. */
export async function knowlarityKeys(connectionId: string): Promise<KnowlarityKeys | null> {
  const row = await db.telephonyConnection.findUnique({ where: { id: connectionId }, select: SECRETS });
  if (!row?.active || row.provider !== "KNOWLARITY" || !row.authCodeEnc || !row.appKeyEnc || !isKnowlarityChannel(row.channel)) return null;
  if (!(await providerSwitchedOn(row.provider))) return null;
  return { srKey: await decryptSecret(row.authCodeEnc), appKey: await decryptSecret(row.appKeyEnc), channel: row.channel };
}

/** Its call list, keys in hand — null where it isn't connected, or is switched off. */
export async function connectionLine(connectionId: string): Promise<Line | null> {
  const row = await db.telephonyConnection.findUnique({ where: { id: connectionId }, select: SECRETS });
  if (!row?.active || !row.authCodeEnc) return null;
  if (!(await providerSwitchedOn(row.provider))) return null;
  return lineFor(row.provider, { key: await decryptSecret(row.authCodeEnc), appKey: row.appKeyEnc ? await decryptSecret(row.appKeyEnc) : null, channel: row.channel });
}
