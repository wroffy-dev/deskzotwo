import type { TelephonyProvider } from "@prisma/client";
import { CALL_PAGE as CALLERDESK_PAGE, callerdesk } from "@/lib/telephony/callerdesk";
import { CALL_PAGE as KNOWLARITY_PAGE, isKnowlarityChannel, knowlarity } from "@/lib/telephony/knowlarity";
import { PROVIDER_NAMES, TelephonyError, type ReportedCall, type TelephonyBalance } from "@/lib/telephony/types";

/**
 * A connected account's call list, whichever provider it's at (owner, 4 Dec 2026 — Knowlarity beside CallerDesk): what
 * reading calls in (src/lib/telephony/sync.ts) asks of it, with its keys already in hand.
 */

export type CallPage = { calls: ReportedCall[]; total: number; rows: number; said: string | null; fields?: string[] };

export type Line = {
  provider: TelephonyProvider;
  name: string;
  /** A full page of the call list; a shorter one is the last. */
  pageSize: number;
  /** One page of an Indian calendar day's calls ("yyyy-mm-dd"), and how many the day holds where the provider counts them. */
  callsOn(day: string, page: number, filter?: { customerNumber?: string }): Promise<CallPage>;
  /** The recent calls asked with the key alone, where the provider has such a list (CallerDesk), for when the dated one brings nothing. */
  recentCalls: (() => Promise<{ calls: ReportedCall[]; rows: number; fields: string[] }>) | null;
  /** What's left on the account, where the provider says (CallerDesk). */
  balance: (() => Promise<TelephonyBalance>) | null;
};

export type LineSecrets = { key: string; appKey: string | null; channel: string | null };

export function lineFor(provider: TelephonyProvider, secrets: LineSecrets): Line {
  if (provider === "KNOWLARITY") {
    if (!secrets.appKey || !isKnowlarityChannel(secrets.channel)) throw new TelephonyError("Knowlarity's access key or plan channel is missing — connect it again in Settings › Cloud calling.");
    const keys = { srKey: secrets.key, appKey: secrets.appKey, channel: secrets.channel };
    return {
      provider,
      name: PROVIDER_NAMES.KNOWLARITY,
      pageSize: KNOWLARITY_PAGE,
      callsOn: (day, page, filter = {}) => knowlarity.callsOn(keys, day, page, filter),
      recentCalls: null,
      balance: null,
    };
  }
  return {
    provider,
    name: PROVIDER_NAMES.CALLERDESK,
    pageSize: CALLERDESK_PAGE,
    callsOn: (day, page, filter = {}) => callerdesk.callsOn(secrets.key, day, page, filter.customerNumber ? { callerNumber: filter.customerNumber } : {}),
    recentCalls: () => callerdesk.recentCalls(secrets.key),
    balance: () => callerdesk.balance(secrets.key),
  };
}
