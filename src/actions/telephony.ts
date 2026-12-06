"use server";

import { randomBytes } from "node:crypto";
import { plainError } from "@/lib/plain-error";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { CallOutcome, TelephonyCallState, TelephonyProvider } from "@prisma/client";
import { db } from "@/lib/db";
import { moduleAccessFor, requireModuleAccess, requireModuleUser } from "@/lib/modules-access";
import { isModuleEnabled } from "@/actions/module";
import { refuseWhileViewingAs, viewAsContext } from "@/lib/session";
import { can } from "@/lib/authz/resolve";
import { peopleReached } from "@/lib/authz/access";
import { canSeeCompany } from "@/lib/authz/company-scope";
import { recordAudit } from "@/lib/audit";
import { decryptSecret, digestSecret, encryptSecret } from "@/lib/crypto";
import { notMigratedYet } from "@/lib/not-migrated";
import { tenantOrigin } from "@/lib/tenancy/resolve";
import { PEOPLE_ONLY } from "@/lib/people";
import { phoneKey } from "@/lib/companies/duplicates";
import { callOutcomeLabels, callOutcomeValues, hasDialableNumber } from "@/lib/calls";
import { REVIEW_DAYS } from "@/lib/telephony/access";
import { workspaceClock } from "@/lib/time/workspace";
import { callerdesk, callerdeskDay } from "@/lib/telephony/callerdesk";
import { KNOWLARITY_CHANNELS, knowlarity, knowlarityNumber, type KnowlarityChannel } from "@/lib/telephony/knowlarity";
import { activeConnection, connectionKey, connectionLine, knowlarityKeys, providerSwitchedOn } from "@/lib/telephony/connection";
import { integrationOffMessage } from "@/lib/integrations/switches";
import { syncConnection } from "@/lib/telephony/sync";
import { buildLineReport, type LaterCall, type LineReport } from "@/lib/telephony/report";
import { balanceWarning, PROVIDER_INTEGRATION, PROVIDER_NAMES, TelephonyError, type TelephonyBalance, type TelephonyMember } from "@/lib/telephony/types";
import { dialledNumber } from "@/lib/contacts/masking";
import type { ActionResult } from "@/actions/company";

/**
 * Cloud calling (owner, 26 Oct 2026 — src/lib/telephony): the business's CallerDesk account — or, since 4 Dec 2026, its
 * Knowlarity one (src/lib/telephony/knowlarity.ts). One at a time: the other is connected once this one is disconnected.
 *
 *   · Settings › Cloud calling — connecting it, who on the team is which CallerDesk member, who missed calls
 *     go to, the webhook's address — is `settings.manage`, as the catalogue gates the page, where Calls is on.
 *   · "Call through CallerDesk" in a call dialog: whoever is a member, for a customer they can see, never as
 *     somebody else nor to a reseller's customer — as "Ring my phone" (src/actions/phone-calls.ts).
 *   · Calls › Business line: the line's figures within the viewer's reach — every call where their reach is
 *     everybody's, else the calls of the people they reach.
 */

const SETTINGS_DENIED = "Only somebody who manages settings can change cloud calling.";
const NOT_CALLS = "You can't use Calls here.";
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const REPORT_MAX_DAYS = 92;

async function settingsUser() {
  const user = await requireModuleUser("calls");
  if (!(await isModuleEnabled("calls"))) return { user, error: NOT_CALLS };
  if (!(await can(user.id, "settings.manage"))) return { user, error: SETTINGS_DENIED };
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { user, error: viewingAs };
  return { user, error: null };
}

const WEBHOOK_PATHS: Record<TelephonyProvider, string> = { CALLERDESK: "callerdesk", KNOWLARITY: "knowlarity" };
const webhookAddress = async (token: string, provider: TelephonyProvider = "CALLERDESK") => `${await tenantOrigin()}/api/telephony/${WEBHOOK_PATHS[provider]}/${token}`;
const NOT_CONNECTED = "Connect CallerDesk or Knowlarity first.";

/** The other provider's account, connected — one cloud calling account at a time. */
async function otherConnected(provider: TelephonyProvider): Promise<string | null> {
  const other = await db.telephonyConnection.findFirst({ where: { active: true, provider: { not: provider } }, select: { provider: true } });
  return other ? `${PROVIDER_NAMES[other.provider]} is connected — disconnect it first: cloud calling goes through one account at a time.` : null;
}
const newToken = () => randomBytes(24).toString("base64url");
const failure = (err: unknown) => (err instanceof TelephonyError ? err.message : plainError(err, "no reason given"));

// ─── Settings ────────────────────────────────────────────────────────────────────────────────

export type TelephonyAgentView = { userId: string; name: string; memberId: string; memberName: string; memberNumber: string };

export type TelephonyView = {
  migrated: boolean;
  connection: {
    provider: TelephonyProvider;
    name: string;
    deskphone: string;
    accountName: string | null;
    /** Knowlarity's plan channel; null for CallerDesk. */
    channel: string | null;
    /** Its card on Settings › Integrations is on: off, nothing rings through it and no calls come in. */
    switchedOn: boolean;
    webhookUrl: string;
    connectedAt: Date;
    lastSyncAt: Date | null;
    syncedThrough: Date | null;
    lastError: string | null;
    missedCallsUserId: string | null;
    /** Incoming: a customer's missed call becomes a callback. Outgoing is `deskphone` — empty, none. */
    incomingCallbacks: boolean;
    callsKept: number;
    /** Asked of CallerDesk as the page opens — null when it didn't answer. */
    balance: (TelephonyBalance & { warning: string | null }) | null;
  } | null;
  agents: TelephonyAgentView[];
  people: { id: string; name: string; phone: string | null }[];
  /** Who sees which calls (owner, 4 Dec 2026 — src/lib/telephony/routes.ts). */
  routes: TelephonyRouteView[];
  departments: { id: string; name: string }[];
  /** Each provider's card switched on in Settings › Integrations — the ones that may be connected. */
  switchedOn: Record<TelephonyProvider, boolean>;
  /** Knowlarity: the agents' numbers its calls came through lately — to pick from when saying whose phone is whose. */
  seenAgents: { number: string; name: string | null }[];
};

export type TelephonyRouteView = {
  id: string;
  label: string;
  number: string | null;
  keyPressed: string | null;
  callGroup: string | null;
  departmentId: string | null;
  userIds: string[];
  accountManager: boolean;
  missedCallsUserId: string | null;
};

export async function telephonyView(): Promise<ActionResult<TelephonyView>> {
  const { error } = await settingsUser();
  if (error) return { ok: false, error };
  const people = await db.user.findMany({ where: { active: true, ...PEOPLE_ONLY }, orderBy: { name: "asc" }, select: { id: true, name: true, phone: true } });
  const departments = await db.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  const switchedOn = { CALLERDESK: await providerSwitchedOn("CALLERDESK"), KNOWLARITY: await providerSwitchedOn("KNOWLARITY") };
  const none = { agents: [], people, switchedOn, seenAgents: [], routes: [], departments };
  let row;
  try {
    row = await db.telephonyConnection.findFirst({
      where: { active: true },
      select: {
        id: true,
        provider: true,
        deskphone: true,
        accountName: true,
        channel: true,
        webhookTokenEnc: true,
        connectedAt: true,
        lastSyncAt: true,
        syncedThrough: true,
        lastError: true,
        missedCallsUserId: true,
        incomingCallbacks: true,
        agents: { select: { userId: true, memberId: true, memberName: true, memberNumber: true, user: { select: { name: true } } }, orderBy: { memberName: "asc" } },
        _count: { select: { calls: true } },
      },
    });
  } catch (err) {
    if (notMigratedYet(err)) return { ok: true, data: { migrated: false, connection: null, ...none } };
    throw err;
  }
  if (!row) return { ok: true, data: { migrated: true, connection: null, ...none } };
  const routes = await db.telephonyRoute
    .findMany({
      where: { connectionId: row.id },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: { id: true, label: true, number: true, keyPressed: true, callGroup: true, departmentId: true, userIds: true, accountManager: true, missedCallsUserId: true },
    })
    .catch((err) => {
      if (notMigratedYet(err)) return [];
      throw err;
    });
  // The balance as the page opens, where the provider tells it (CallerDesk); not answering is no balance shown, never a page that fails.
  const line = await connectionLine(row.id).catch(() => null);
  const balance = line?.balance
    ? await line
        .balance()
        .then((b) => ({ ...b, warning: balanceWarning(b, new Date(), line.name) }))
        .catch(() => null)
    : null;
  const seenAgents =
    row.provider === "KNOWLARITY"
      ? (
          await db.telephonyCall.findMany({
            where: { connectionId: row.id, agentNumber: { not: null }, startedAt: { gte: new Date(Date.now() - 90 * 86_400_000) } },
            distinct: ["agentNumber"],
            orderBy: { startedAt: "desc" },
            take: 50,
            select: { agentNumber: true, agentName: true },
          })
        ).map((c) => ({ number: c.agentNumber!, name: c.agentName }))
      : [];
  return {
    ok: true,
    data: {
      migrated: true,
      connection: {
        provider: row.provider,
        name: PROVIDER_NAMES[row.provider],
        deskphone: row.deskphone,
        accountName: row.accountName,
        channel: row.channel,
        switchedOn: switchedOn[row.provider],
        webhookUrl: await webhookAddress(await decryptSecret(row.webhookTokenEnc), row.provider),
        connectedAt: row.connectedAt,
        lastSyncAt: row.lastSyncAt,
        syncedThrough: row.syncedThrough,
        lastError: row.lastError,
        missedCallsUserId: row.missedCallsUserId,
        incomingCallbacks: row.incomingCallbacks,
        callsKept: row._count.calls,
        balance,
      },
      agents: row.agents.map((a) => ({ userId: a.userId, name: a.user.name, memberId: a.memberId, memberName: a.memberName, memberNumber: a.memberNumber })),
      people,
      routes,
      departments,
      switchedOn,
      seenAgents,
    },
  };
}

const connectSchema = z.object({
  authCode: z.string().trim().max(200).default(""),
  deskphone: z.string().trim().max(30).default(""),
  /**
   * What it does here (owner, 30 Oct 2026: "all options… incoming, outgoing, only reports"). Calls and recordings
   * always come in. Outgoing: Call buttons ring through it — off, no business number is kept. Incoming: a
   * customer's missed call becomes a callback. Both off is reports only.
   */
  outgoing: z.boolean().default(true),
  incomingCallbacks: z.boolean().default(true),
});

/** What CallerDesk's refusal means, in words that point at the right fix. */
function keyRefused(err: unknown): string {
  const why = failure(err);
  if (/inactive|deactivat|suspend|expired/i.test(why)) {
    return `CallerDesk says this account isn't active (${why}). The key was found — ask CallerDesk to activate the account and its API access, then connect again.`;
  }
  return `CallerDesk didn't accept that key (${why}). Check you copied it whole.`;
}

/**
 * Connects CallerDesk, or changes its key or number: the key is tried, and the number has to be one of the
 * account's, before anything is kept — so a typo shows here, not on the first call.
 *
 * Without outgoing, the key is tried on the call list — all bringing calls in needs — and no business number is kept
 * (`deskphone` empty), so nothing rings through it: Call buttons stay as they were, and every call on the account,
 * its recording with it, still comes in.
 */
export async function connectCallerdesk(input: unknown): Promise<ActionResult<{ numbers: string[] }>> {
  const { user, error } = await settingsUser();
  if (error) return { ok: false, error };
  const parsed = connectSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the details." };
  if (!(await providerSwitchedOn("CALLERDESK"))) return { ok: false, error: await integrationOffMessage(PROVIDER_INTEGRATION.CALLERDESK) };
  const busy = await otherConnected("CALLERDESK");
  if (busy) return { ok: false, error: busy };
  const existing = await db.telephonyConnection.findUnique({ where: { provider: "CALLERDESK" } });
  const authCode = parsed.data.authCode || (existing?.active && existing.authCodeEnc ? await decryptSecret(existing.authCodeEnc) : "");
  if (authCode.length < 8) return { ok: false, error: "Enter the API key from CallerDesk (API & Integration › API key)." };

  let accountName: string | null;
  let numbers: string[];
  const { outgoing, incomingCallbacks } = parsed.data;
  if (!outgoing) {
    try {
      await callerdesk.callsOn(authCode, callerdeskDay(new Date()), 1);
    } catch (err) {
      return { ok: false, error: keyRefused(err) };
    }
    // Its name, where CallerDesk tells it; nothing is refused for want of it.
    accountName = await callerdesk
      .account(authCode)
      .then((a) => a.name)
      .catch(() => null);
    numbers = [];
  } else {
    try {
      accountName = (await callerdesk.account(authCode)).name;
      numbers = await callerdesk.numbers(authCode);
    } catch (err) {
      return { ok: false, error: keyRefused(err) };
    }
  }
  const typed = parsed.data.deskphone.replace(/\s+/g, "");
  const deskphone = !outgoing ? "" : typed ? (numbers.find((n) => n === typed || phoneKey(n) === phoneKey(typed)) ?? null) : (numbers[0] ?? null);
  if (deskphone === null) {
    return {
      ok: false,
      error: numbers.length
        ? `${typed} isn't one of this account's numbers — it has ${numbers.join(", ")}.`
        : "This CallerDesk account has no virtual number yet. Add one in CallerDesk first.",
    };
  }

  const token = existing?.active && existing.webhookTokenEnc ? null : newToken();
  const data = {
    authCodeEnc: await encryptSecret(authCode),
    deskphone,
    accountName,
    active: true,
    checkedAt: new Date(),
    lastError: null,
    ...(token ? { webhookTokenHash: await digestSecret(token), webhookTokenEnc: await encryptSecret(token) } : {}),
  };
  const saved = existing
    ? await db.telephonyConnection.update({ where: { id: existing.id }, data, select: { id: true } })
    : await db.telephonyConnection.create({
        data: { provider: "CALLERDESK", connectedByUserId: user.id, ...data, webhookTokenHash: data.webhookTokenHash!, webhookTokenEnc: data.webhookTokenEnc! },
        select: { id: true },
      });
  // Named on its own, so the key and number save even where the column is still to come.
  await db.telephonyConnection.update({ where: { id: saved.id }, data: { incomingCallbacks }, select: { id: true } }).catch((err) => {
    if (!notMigratedYet(err)) throw err;
  });
  const does = [deskphone ? `outgoing from ${deskphone}` : null, incomingCallbacks ? "missed calls as callbacks" : null, "calls and recordings"].filter(Boolean).join(", ");
  await recordAudit({
    userId: user.id,
    action: existing?.active ? "UPDATE" : "CREATE",
    entityType: "TelephonyConnection",
    entityId: "CALLERDESK",
    entityLabel: `CallerDesk ${existing?.active ? "updated" : "connected"} for cloud calling — ${does}${accountName ? ` (${accountName})` : ""}`,
  });
  revalidatePath("/settings/telephony");
  return { ok: true, data: { numbers } };
}

const knowlaritySchema = z.object({
  /** Knowlarity's SR API key — sent as `Authorization`. Empty keeps the one kept. */
  srKey: z.string().trim().max(200).default(""),
  /** The application access key — sent as `x-api-key`. Empty keeps the one kept. */
  appKey: z.string().trim().max(200).default(""),
  channel: z.enum(KNOWLARITY_CHANNELS).default("Basic"),
  /** The Knowlarity number Call buttons ring through ("k_number"); empty, the account's first. */
  number: z.string().trim().max(30).default(""),
  outgoing: z.boolean().default(true),
  incomingCallbacks: z.boolean().default(true),
});

/** What Knowlarity's refusal means, in words that point at the right fix. */
function knowlarityRefused(err: unknown, channel: KnowlarityChannel): string {
  const why = failure(err);
  if (/sr api key/i.test(why)) return `Knowlarity didn't accept the SR API key (${why}). Check you copied it whole.`;
  if (/forbidden|x-api-key|access key/i.test(why)) return `Knowlarity didn't accept the application access key (${why}). Check you copied it whole.`;
  if (err instanceof TelephonyError && (err.status === 403 || err.status === 404)) return `Knowlarity refused it on the ${channel} channel (${why}) — check which plan the account is on.`;
  return `Knowlarity didn't accept those keys (${why}).`;
}

/**
 * Connects Knowlarity, or changes its keys, channel or number: the keys are tried on the account's numbers, and the
 * number Call buttons ring through has to be one of them, before anything is kept. That number is registered for
 * Knowlarity's notifications, as its click-to-call needs; Knowlarity not registering it is said, not refused — calls
 * still come in.
 */
export async function connectKnowlarity(input: unknown): Promise<ActionResult<{ numbers: string[]; warning: string | null }>> {
  const { user, error } = await settingsUser();
  if (error) return { ok: false, error };
  if (!(await providerSwitchedOn("KNOWLARITY"))) return { ok: false, error: await integrationOffMessage(PROVIDER_INTEGRATION.KNOWLARITY) };
  const parsed = knowlaritySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the details." };
  const busy = await otherConnected("KNOWLARITY");
  if (busy) return { ok: false, error: busy };
  const existing = await db.telephonyConnection.findUnique({ where: { provider: "KNOWLARITY" } });
  const kept = !!existing?.active;
  const srKey = parsed.data.srKey || (kept && existing?.authCodeEnc ? await decryptSecret(existing.authCodeEnc) : "");
  const appKey = parsed.data.appKey || (kept && existing?.appKeyEnc ? await decryptSecret(existing.appKeyEnc) : "");
  if (srKey.length < 8) return { ok: false, error: "Enter the SR API key from your Knowlarity SuperReceptionist account." };
  if (appKey.length < 8) return { ok: false, error: "Enter the application access key from Knowlarity's developer portal — it goes as x-api-key." };
  const { channel, outgoing, incomingCallbacks } = parsed.data;
  const keys = { srKey, appKey, channel };

  let numbers: string[];
  try {
    numbers = await knowlarity.numbers(keys);
  } catch (err) {
    return { ok: false, error: knowlarityRefused(err, channel) };
  }
  const typed = parsed.data.number.replace(/\s+/g, "");
  const deskphone = !outgoing ? "" : typed ? (numbers.find((n) => n === typed || phoneKey(n) === phoneKey(typed)) ?? null) : (numbers[0] ?? null);
  if (deskphone === null) {
    return {
      ok: false,
      error: numbers.length ? `${typed} isn't one of this account's Knowlarity numbers — it has ${numbers.join(", ")}.` : "This Knowlarity account has no number yet. Add one in Knowlarity first.",
    };
  }
  let warning: string | null = null;
  if (deskphone) {
    await knowlarity.registerNumber(keys, deskphone).catch((err) => {
      warning = `Knowlarity didn't register ${deskphone} for calls placed from here (${failure(err)}) — Call buttons may not ring through it until it does. Calls still come in.`;
    });
  }

  const token = kept && existing?.webhookTokenEnc ? null : newToken();
  const data = {
    authCodeEnc: await encryptSecret(srKey),
    appKeyEnc: await encryptSecret(appKey),
    channel,
    deskphone,
    accountName: null,
    active: true,
    incomingCallbacks,
    checkedAt: new Date(),
    lastError: null,
    ...(token ? { webhookTokenHash: await digestSecret(token), webhookTokenEnc: await encryptSecret(token) } : {}),
  };
  if (existing) await db.telephonyConnection.update({ where: { id: existing.id }, data, select: { id: true } });
  else {
    await db.telephonyConnection.create({
      data: { provider: "KNOWLARITY", connectedByUserId: user.id, ...data, webhookTokenHash: data.webhookTokenHash!, webhookTokenEnc: data.webhookTokenEnc! },
      select: { id: true },
    });
  }
  const does = [deskphone ? `outgoing from ${deskphone}` : null, incomingCallbacks ? "missed calls as callbacks" : null, "calls and recordings"].filter(Boolean).join(", ");
  await recordAudit({
    userId: user.id,
    action: kept ? "UPDATE" : "CREATE",
    entityType: "TelephonyConnection",
    entityId: "KNOWLARITY",
    entityLabel: `Knowlarity ${kept ? "updated" : "connected"} for cloud calling (${channel} channel) — ${does}`,
  });
  revalidatePath("/settings/telephony");
  return { ok: true, data: { numbers, warning } };
}

/** Disconnects it: the key is wiped and calls stop coming in. The calls already kept stay, for the line's history. */
export async function disconnectTelephony(): Promise<ActionResult<null>> {
  const { user, error } = await settingsUser();
  if (error) return { ok: false, error };
  const existing = await db.telephonyConnection.findFirst({ where: { active: true }, select: { id: true, provider: true } });
  if (!existing) return { ok: false, error: "It isn't connected." };
  const name = PROVIDER_NAMES[existing.provider];
  const retired = await digestSecret(newToken());
  await db.$transaction(async (tx) => {
    await tx.telephonyAgent.deleteMany({ where: { connectionId: existing.id } });
    // A new address on reconnecting, so an old one left at the provider can't be used.
    await tx.telephonyConnection.update({ where: { id: existing.id }, data: { active: false, authCodeEnc: "", appKeyEnc: null, webhookTokenHash: retired, webhookTokenEnc: "" } });
  });
  await recordAudit({ userId: user.id, action: "DELETE", entityType: "TelephonyConnection", entityId: existing.provider, entityLabel: `${name} disconnected from cloud calling — its key wiped` });
  revalidatePath("/settings/telephony");
  return { ok: true, data: null };
}

/** A new webhook address — the old one stops working at once. */
export async function newWebhookAddress(): Promise<ActionResult<{ url: string }>> {
  const { user, error } = await settingsUser();
  if (error) return { ok: false, error };
  const connection = await activeConnection();
  if (!connection) return { ok: false, error: NOT_CONNECTED };
  const token = newToken();
  await db.telephonyConnection.update({ where: { id: connection.id }, data: { webhookTokenHash: await digestSecret(token), webhookTokenEnc: await encryptSecret(token) } });
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "TelephonyConnection", entityId: connection.provider, entityLabel: `${PROVIDER_NAMES[connection.provider]} webhook address changed — the old one no longer works` });
  revalidatePath("/settings/telephony");
  return { ok: true, data: { url: await webhookAddress(token, connection.provider) } };
}

/** The account's members, read from CallerDesk now — for matching to the team. */
export async function telephonyMembers(): Promise<ActionResult<TelephonyMember[]>> {
  const { error } = await settingsUser();
  if (error) return { ok: false, error };
  const connection = await activeConnection();
  const key = connection ? await connectionKey(connection.id) : null;
  if (!connection || !key) return { ok: false, error: NOT_CONNECTED };
  if (connection.provider !== "CALLERDESK") return { ok: false, error: "Knowlarity doesn't give its agents' numbers — type each person's number instead." };
  try {
    return { ok: true, data: await callerdesk.members(key) };
  } catch (err) {
    return { ok: false, error: `CallerDesk didn't list its members (${failure(err)}).` };
  }
}

/**
 * Which CallerDesk member a person is — or nobody (`memberId` empty). Read back from CallerDesk, so the number is its own.
 * Knowlarity gives no agent's number, so there it's the person's phone as an agent on the account (`number`; empty, none).
 */
export async function saveTelephonyAgent(input: { userId: string; memberId: string; number?: string }): Promise<ActionResult<null>> {
  const { user, error } = await settingsUser();
  if (error) return { ok: false, error };
  const connection = await activeConnection();
  const key = connection ? await connectionKey(connection.id) : null;
  if (!connection || !key) return { ok: false, error: NOT_CONNECTED };
  const person = await db.user.findFirst({ where: { id: input.userId, active: true, ...PEOPLE_ONLY }, select: { id: true, name: true } });
  if (!person) return { ok: false, error: "That person isn't on the team any more." };
  if (connection.provider === "KNOWLARITY") return saveKnowlarityAgent(user.id, connection.id, person, String(input.number ?? ""));

  if (!input.memberId) {
    await db.telephonyAgent.deleteMany({ where: { connectionId: connection.id, userId: person.id } });
    await recordAudit({ userId: user.id, action: "UPDATE", entityType: "TelephonyConnection", entityId: "CALLERDESK", entityLabel: `${person.name} is no longer a CallerDesk member here` });
    revalidatePath("/settings/telephony");
    return { ok: true, data: null };
  }
  let member: TelephonyMember | undefined;
  try {
    member = (await callerdesk.members(key)).find((m) => m.memberId === input.memberId);
  } catch (err) {
    return { ok: false, error: `CallerDesk didn't list its members (${failure(err)}).` };
  }
  if (!member) return { ok: false, error: "That member isn't on the CallerDesk account any more." };
  const numberKey = phoneKey(member.number);
  if (!numberKey) return { ok: false, error: `CallerDesk has no usable number for ${member.name}.` };
  const taken = await db.telephonyAgent.findFirst({ where: { connectionId: connection.id, memberId: member.memberId, userId: { not: person.id } }, select: { user: { select: { name: true } } } });
  if (taken) return { ok: false, error: `${member.name} is already ${taken.user.name} here.` };

  await db.telephonyAgent.upsert({
    where: { connectionId_userId: { connectionId: connection.id, userId: person.id } },
    create: { connectionId: connection.id, userId: person.id, memberId: member.memberId, memberName: member.name, memberNumber: member.number, numberKey },
    update: { memberId: member.memberId, memberName: member.name, memberNumber: member.number, numberKey },
  });
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "TelephonyConnection", entityId: "CALLERDESK", entityLabel: `${person.name} is CallerDesk member ${member.name} (${member.number})` });
  revalidatePath("/settings/telephony");
  return { ok: true, data: null };
}

/** A person's phone as a Knowlarity agent: their calls are theirs, and Call buttons ring it first. */
async function saveKnowlarityAgent(actorId: string, connectionId: string, person: { id: string; name: string }, raw: string): Promise<ActionResult<null>> {
  const typed = raw.trim();
  if (!typed) {
    await db.telephonyAgent.deleteMany({ where: { connectionId, userId: person.id } });
    await recordAudit({ userId: actorId, action: "UPDATE", entityType: "TelephonyConnection", entityId: "KNOWLARITY", entityLabel: `${person.name} is no longer a Knowlarity agent here` });
    revalidatePath("/settings/telephony");
    return { ok: true, data: null };
  }
  const numberKey = phoneKey(typed);
  if (!numberKey || typed.replace(/\D/g, "").length > 13) return { ok: false, error: `${typed} isn't a phone number.` };
  const memberNumber = knowlarityNumber(typed);
  const taken = await db.telephonyAgent.findFirst({ where: { connectionId, numberKey, userId: { not: person.id } }, select: { user: { select: { name: true } } } });
  if (taken) return { ok: false, error: `${memberNumber} is already ${taken.user.name}'s here.` };
  await db.telephonyAgent.upsert({
    where: { connectionId_userId: { connectionId, userId: person.id } },
    create: { connectionId, userId: person.id, memberId: memberNumber, memberName: person.name, memberNumber, numberKey },
    update: { memberId: memberNumber, memberName: person.name, memberNumber, numberKey },
  });
  await recordAudit({ userId: actorId, action: "UPDATE", entityType: "TelephonyConnection", entityId: "KNOWLARITY", entityLabel: `${person.name} is Knowlarity agent ${memberNumber}` });
  revalidatePath("/settings/telephony");
  return { ok: true, data: null };
}

/** Who missed calls go to when nobody took them and the company has no owner — or nobody. */
export async function saveMissedCallsPerson(userId: string | null): Promise<ActionResult<null>> {
  const { user, error } = await settingsUser();
  if (error) return { ok: false, error };
  const connection = await activeConnection();
  if (!connection) return { ok: false, error: NOT_CONNECTED };
  const person = userId ? await db.user.findFirst({ where: { id: userId, active: true, ...PEOPLE_ONLY }, select: { id: true, name: true } }) : null;
  if (userId && !person) return { ok: false, error: "That person isn't on the team any more." };
  await db.telephonyConnection.update({ where: { id: connection.id }, data: { missedCallsUserId: person?.id ?? null } });
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "TelephonyConnection", entityId: connection.provider, entityLabel: person ? `Missed calls nobody else owns go to ${person.name}` : "Missed calls nobody owns stay on the business line's list" });
  revalidatePath("/settings/telephony");
  return { ok: true, data: null };
}

// ─── Who sees which calls ───────────────────────────────────────────────────────────────────

const routeSchema = z.object({
  id: z.string().max(40).optional(),
  label: z.string().trim().min(1, "Give the rule a name, e.g. Tech support.").max(60),
  number: z.string().trim().max(30).default(""),
  keyPressed: z.string().trim().max(10).default(""),
  callGroup: z.string().trim().max(80).default(""),
  departmentId: z.string().max(40).default(""),
  userIds: z.array(z.string().max(40)).max(50).default([]),
  accountManager: z.boolean().default(true),
  missedCallsUserId: z.string().max(40).default(""),
});

/**
 * Adds or changes a rule for who sees which calls (owner, 4 Dec 2026 — src/lib/telephony/routes.ts): the number dialled,
 * the IVR key and the call group it is for, and the team, people and missed-calls person it goes to.
 */
export async function saveTelephonyRoute(input: unknown): Promise<ActionResult<{ id: string }>> {
  const { user, error } = await settingsUser();
  if (error) return { ok: false, error };
  const connection = await activeConnection();
  if (!connection) return { ok: false, error: "Connect a calling service first." };
  const parsed = routeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details." };
  const r = parsed.data;
  const numberKey = r.number ? phoneKey(r.number) : null;
  if (r.number && !numberKey) return { ok: false, error: `${r.number} isn't a phone number Deskzo can match.` };
  if (!numberKey && !r.keyPressed && !r.callGroup) return { ok: false, error: "Say which calls it's for: the number dialled, the IVR key, or the call group." };

  const department = r.departmentId ? await db.department.findUnique({ where: { id: r.departmentId }, select: { id: true, name: true } }) : null;
  if (r.departmentId && !department) return { ok: false, error: "That department isn't there any more." };
  const people = r.userIds.length ? await db.user.findMany({ where: { id: { in: r.userIds }, active: true, ...PEOPLE_ONLY }, select: { id: true } }) : [];
  if (people.length !== new Set(r.userIds).size) return { ok: false, error: "Somebody picked isn't on the team any more." };
  const missed = r.missedCallsUserId ? await db.user.findFirst({ where: { id: r.missedCallsUserId, active: true, ...PEOPLE_ONLY }, select: { id: true, name: true } }) : null;
  if (r.missedCallsUserId && !missed) return { ok: false, error: "The missed-calls person isn't on the team any more." };
  if (!department && !people.length && !missed) return { ok: false, error: "Pick who sees these calls: a department, people, or a missed-calls person." };

  const data = {
    label: r.label,
    number: r.number || null,
    numberKey,
    keyPressed: r.keyPressed || null,
    callGroup: r.callGroup || null,
    departmentId: department?.id ?? null,
    userIds: people.map((p) => p.id),
    accountManager: r.accountManager,
    missedCallsUserId: missed?.id ?? null,
  };
  let id: string;
  try {
    if (r.id) {
      const existing = await db.telephonyRoute.findFirst({ where: { id: r.id, connectionId: connection.id }, select: { id: true } });
      if (!existing) return { ok: false, error: "That rule isn't there any more." };
      id = (await db.telephonyRoute.update({ where: { id: existing.id }, data, select: { id: true } })).id;
    } else {
      const last = await db.telephonyRoute.aggregate({ where: { connectionId: connection.id }, _max: { position: true } });
      id = (await db.telephonyRoute.create({ data: { connectionId: connection.id, position: (last._max.position ?? -1) + 1, ...data }, select: { id: true } })).id;
    }
  } catch (err) {
    if (notMigratedYet(err)) return { ok: false, error: "This workspace is still being updated for this. Try again in a few minutes." };
    throw err;
  }
  const what = [numberKey ? `number ${r.number}` : null, r.keyPressed ? `IVR key ${r.keyPressed}` : null, r.callGroup ? `call group ${r.callGroup}` : null].filter(Boolean).join(", ");
  const to = [department ? `the ${department.name} department` : null, people.length ? `${people.length} ${people.length === 1 ? "person" : "people"}` : null].filter(Boolean).join(" and ");
  await recordAudit({
    userId: user.id,
    action: r.id ? "UPDATE" : "CREATE",
    entityType: "TelephonyConnection",
    entityId: connection.provider,
    entityLabel: `Calls rule "${r.label}" (${what}): shown to ${to || "nobody"}${r.accountManager ? ", the account manager first" : ""}${missed ? `; missed calls to ${missed.name}` : ""}`,
  });
  revalidatePath("/settings/telephony");
  return { ok: true, data: { id } };
}

/** Removes a rule: its calls go as if it were never there. */
export async function deleteTelephonyRoute(id: string): Promise<ActionResult<null>> {
  const { user, error } = await settingsUser();
  if (error) return { ok: false, error };
  const connection = await activeConnection();
  if (!connection || typeof id !== "string") return { ok: false, error: "Connect a calling service first." };
  const existing = await db.telephonyRoute.findFirst({ where: { id, connectionId: connection.id }, select: { id: true, label: true } });
  if (!existing) return { ok: false, error: "That rule isn't there any more." };
  await db.telephonyRoute.delete({ where: { id: existing.id } });
  await recordAudit({ userId: user.id, action: "DELETE", entityType: "TelephonyConnection", entityId: connection.provider, entityLabel: `Calls rule "${existing.label}" removed` });
  revalidatePath("/settings/telephony");
  return { ok: true, data: null };
}

/** Reads the provider's call list now, rather than on the next beat. */
export async function syncTelephonyNow(): Promise<ActionResult<{ calls: number; logged: number; done: boolean; note: string | null }>> {
  const { error } = await settingsUser();
  if (error) return { ok: false, error };
  const connection = await activeConnection();
  if (!connection) return { ok: false, error: NOT_CONNECTED };
  const result = await syncConnection(connection.id, { budgetMs: 25_000 });
  revalidatePath("/settings/telephony");
  revalidatePath("/calls");
  if (result.error) return { ok: false, error: `${PROVIDER_NAMES[connection.provider]}: ${result.error}` };
  return { ok: true, data: { calls: result.calls, logged: result.logged, done: result.done, note: result.note } };
}

/** How long after a read another can be asked for from the Calls pages — the heartbeat reads every five minutes anyway. */
const READ_AGAIN_AFTER_MS = 60_000;

/** When the calls were last read from the provider — for the Calls pages' button. Null without a connection. */
export async function callsLastRead(): Promise<{ at: Date | null } | null> {
  await requireModuleAccess("calls");
  const connection = await activeConnection();
  if (!connection) return null;
  const row = await db.telephonyConnection.findUnique({ where: { id: connection.id }, select: { lastSyncAt: true } });
  return { at: row?.lastSyncAt ?? null };
}

/**
 * "Read calls now" on the Calls pages (owner, 31 Oct 2026): anyone who works calls may ask for the provider's calls
 * without waiting for the next five-minute read — it only reads what CallerDesk already has, as the heartbeat does.
 * Once a minute at most, whoever asks; never while viewing as somebody else.
 */
export async function readCallsNow(): Promise<ActionResult<{ calls: number; logged: number; done: boolean; note: string | null }>> {
  await requireModuleAccess("calls");
  if (!(await isModuleEnabled("calls"))) return { ok: false, error: NOT_CALLS };
  const viewingAs = await refuseWhileViewingAs();
  if (viewingAs) return { ok: false, error: viewingAs };
  const connection = await activeConnection();
  if (!connection) return { ok: false, error: "Cloud calling isn't connected — whoever manages settings can connect CallerDesk or Knowlarity in Settings › Cloud calling." };
  const row = await db.telephonyConnection.findUnique({ where: { id: connection.id }, select: { lastSyncAt: true } });
  const since = row?.lastSyncAt ? Date.now() - row.lastSyncAt.getTime() : Infinity;
  const seconds = Math.max(1, Math.round(since / 1000));
  if (since < READ_AGAIN_AFTER_MS) return { ok: false, error: `Calls were read ${seconds} second${seconds === 1 ? "" : "s"} ago — try again in a minute.` };
  const result = await syncConnection(connection.id, { budgetMs: 25_000 });
  revalidatePath("/calls");
  revalidatePath("/calls/line");
  if (result.error) return { ok: false, error: `${PROVIDER_NAMES[connection.provider]}: ${result.error}` };
  return { ok: true, data: { calls: result.calls, logged: result.logged, done: result.done, note: result.note } };
}

// ─── A call dialog ──────────────────────────────────────────────────────────────────────────

/** The business line this person can call through — connected, and they're a member on it — or null. */
export async function myLine(): Promise<{ name: string; deskphone: string } | null> {
  const user = await requireModuleUser("calls");
  if (!(await isModuleEnabled("calls")) || (await viewAsContext())) return null;
  const connection = await activeConnection();
  if (!connection) return null;
  const agent = await db.telephonyAgent.findUnique({ where: { connectionId_userId: { connectionId: connection.id, userId: user.id } }, select: { id: true } });
  // Calls and recordings only: no business number, so nothing to call through.
  return agent && connection.deskphone ? { name: PROVIDER_NAMES[connection.provider], deskphone: connection.deskphone } : null;
}

/**
 * "Call through CallerDesk": CallerDesk rings the caller's own phone, then the customer, from the business's
 * number. The call comes back in its report and is logged with what the dialog was about.
 */
export async function callThroughLine(input: {
  companyId: string;
  contactId?: string;
  phoneNumber: string;
  leadId?: string;
  ticketId?: string;
  companyProductId?: string;
}): Promise<ActionResult<{ id: string }>> {
  const user = await requireModuleUser("calls");
  if (!(await isModuleEnabled("calls"))) return { ok: false, error: NOT_CALLS };
  if (await viewAsContext()) return { ok: false, error: "You're viewing Deskzo as somebody else — calls aren't placed as them." };
  // A masked number is the contact's own, looked up here (src/lib/contacts/masking.ts) — never sent to the browser.
  const phoneNumber = (await dialledNumber(user.id, input)).number;
  if (!hasDialableNumber(phoneNumber)) return { ok: false, error: "That number can't be dialled." };
  const connection = await activeConnection();
  const key = connection ? await connectionKey(connection.id) : null;
  if (!connection || !key) return { ok: false, error: "Cloud calling isn't connected." };
  const name = PROVIDER_NAMES[connection.provider];
  if (!connection.deskphone) return { ok: false, error: `${name} is connected for calls and recordings only — calls aren't placed through it.` };
  const agent = await db.telephonyAgent.findUnique({ where: { connectionId_userId: { connectionId: connection.id, userId: user.id } }, select: { memberId: true, memberNumber: true } });
  if (!agent) {
    return {
      ok: false,
      error:
        connection.provider === "KNOWLARITY"
          ? "Your phone isn't a Knowlarity agent here — ask whoever manages settings to add your number in Settings › Cloud calling."
          : "You aren't a CallerDesk member here — ask whoever manages settings to match you in Settings › Cloud calling.",
    };
  }

  const company = await db.company.findUnique({ where: { id: input.companyId }, select: { id: true, name: true, ownerUserId: true, relationshipType: true, managedByResellerId: true } });
  if (!company || !(await canSeeCompany(user.id, company))) return { ok: false, error: "That company no longer exists." };
  if (company.managedByResellerId) return { ok: false, error: "This customer is looked after by a reseller — they're not called directly from here." };
  const belongs = (found: { companyId: string } | null) => !!found && found.companyId === company.id;
  if (input.contactId && !belongs(await db.contact.findUnique({ where: { id: input.contactId }, select: { companyId: true } }))) return { ok: false, error: "That contact doesn't belong to this company." };
  if (input.leadId && !belongs(await db.lead.findUnique({ where: { id: input.leadId }, select: { companyId: true } }))) return { ok: false, error: "That lead isn't this company's." };
  if (input.ticketId && !belongs(await db.ticket.findUnique({ where: { id: input.ticketId }, select: { companyId: true } }))) return { ok: false, error: "That ticket isn't this company's." };
  if (input.companyProductId && !belongs(await db.companyProduct.findUnique({ where: { id: input.companyProductId }, select: { companyId: true } }))) {
    return { ok: false, error: "That order isn't this company's." };
  }

  let campaignId: string | null = null;
  try {
    if (connection.provider === "KNOWLARITY") {
      // Knowlarity rings the agent's own phone, then the customer; its report is found by the customer's number.
      const keys = await knowlarityKeys(connection.id);
      if (!keys) return { ok: false, error: "Cloud calling isn't connected." };
      await knowlarity.makeCall(keys, { kNumber: connection.deskphone, agentNumber: agent.memberNumber, customerNumber: phoneNumber });
    } else {
      campaignId = (await callerdesk.clickToCall(key, { memberId: agent.memberId, customerNumber: phoneNumber, deskphone: connection.deskphone })).campaignId;
    }
  } catch (err) {
    const why = failure(err);
    const hint = connection.provider === "KNOWLARITY" && /agent/i.test(why) && /regist/i.test(why) ? ` — add ${agent.memberNumber} as an agent on the Knowlarity account` : "";
    return { ok: false, error: `${name} didn't place the call (${why})${hint}.` };
  }
  const call = await db.telephonyCall.create({
    data: {
      connectionId: connection.id,
      campaignId,
      state: "REQUESTED",
      direction: "OUTBOUND",
      customerNumber: phoneNumber,
      customerKey: phoneKey(phoneNumber),
      virtualNumber: connection.deskphone,
      agentUserId: user.id,
      requestedByUserId: user.id,
      startedAt: new Date(),
      companyId: company.id,
      contactId: input.contactId || null,
      leadId: input.leadId || null,
      ticketId: input.ticketId || null,
      companyProductId: input.companyProductId || null,
    },
    select: { id: true },
  });
  return { ok: true, data: call };
}

/** How a call placed from a dialog is getting on — the caller's own only. */
export async function lineCallState(id: string): Promise<{ state: TelephonyCallState; logged: boolean; callLogId: string | null; outcome: string | null } | null> {
  const user = await requireModuleUser("calls");
  const call = await db.telephonyCall.findFirst({ where: { id, requestedByUserId: user.id }, select: { state: true, callLogId: true, outcome: true } });
  return call ? { state: call.state, logged: !!call.callLogId, callLogId: call.callLogId, outcome: call.outcome } : null;
}

const reviewSchema = z.object({
  outcome: z.enum(callOutcomeValues as [CallOutcome, ...CallOutcome[]]),
  notes: z.string().trim().max(4000).default(""),
  /** A `datetime-local` value, in the workspace's time; empty for none. */
  followUpAt: z.string().trim().max(40).default(""),
});

/**
 * How a call through the business line went — what was said, and a callback if one was promised — for the
 * person's own, within a fortnight. Like the Deskzo app's after-call card (src/lib/app/calls.ts): the call
 * logged itself with its length; this is the word on it.
 */
export async function reviewCloudCall(callLogId: string, input: unknown): Promise<ActionResult<null>> {
  const user = await requireModuleUser("calls");
  if (!(await isModuleEnabled("calls"))) return { ok: false, error: NOT_CALLS };
  if (await viewAsContext()) return { ok: false, error: "You're viewing Deskzo as somebody else — their calls aren't yours to write up." };
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check how it went." };
  const call = await db.callLog.findFirst({
    where: { id: callLogId, userId: user.id, source: "CLOUD", startedAt: { gte: new Date(Date.now() - REVIEW_DAYS * 86_400_000) } },
    select: { id: true, companyId: true, leadId: true, startedAt: true, phoneNumber: true, followUpTaskId: true, company: { select: { name: true } }, contact: { select: { name: true } } },
  });
  if (!call) return { ok: false, error: "That isn't one of your calls through the business line from the last fortnight." };
  const d = parsed.data;
  const clock = await workspaceClock();
  const followUpAt = d.followUpAt ? clock.parseInput(d.followUpAt) : null;
  if (d.followUpAt && !followUpAt) return { ok: false, error: "That callback time isn't a date." };
  if (d.outcome === "CALLBACK_REQUESTED" && !followUpAt) return { ok: false, error: "They asked to be called back — say when." };
  const notes = d.notes || null;
  const name = call.contact?.name ?? call.company.name;

  await db.$transaction(async (tx) => {
    await tx.callLog.update({ where: { id: call.id }, data: { outcome: d.outcome, notes, reviewedAt: new Date(), ...(followUpAt ? { followUpAt, followUpDone: false } : {}) } });
    if (followUpAt && call.followUpTaskId) {
      await tx.task.update({ where: { id: call.followUpTaskId }, data: { dueDate: followUpAt, done: false, doneAt: null } });
    } else if (followUpAt) {
      const task = await tx.task.create({
        data: {
          title: `Call back ${name}${call.contact ? ` at ${call.company.name}` : ""}`,
          description: notes ? `Promised on the call: ${notes}` : `Promised during a call to ${call.phoneNumber}.`,
          dueDate: followUpAt,
          assignedToUserId: user.id,
          createdByUserId: user.id,
          companyId: call.companyId,
          leadId: call.leadId,
        },
        select: { id: true },
      });
      await tx.callLog.update({ where: { id: call.id }, data: { followUpTaskId: task.id } });
    }
  });
  // The lead's timeline: the entry made when the call was logged, now with how it went.
  if (call.leadId) {
    const text = `${callOutcomeLabels[d.outcome].toLowerCase()}${notes ? ` — ${notes}` : ""}`;
    const updated = await db.activity.updateMany({ where: { leadId: call.leadId, userId: user.id, type: "CALL", occurredAt: call.startedAt }, data: { notes: text } });
    if (updated.count === 0) await db.activity.create({ data: { leadId: call.leadId, userId: user.id, type: "CALL", notes: text, occurredAt: call.startedAt } }).catch(() => null);
  }
  await recordAudit({ userId: user.id, action: "UPDATE", entityType: "CallLog", entityId: call.id, entityLabel: `Call with ${call.company.name} — ${callOutcomeLabels[d.outcome].toLowerCase()}` });
  revalidatePath("/calls");
  revalidatePath(`/companies/${call.companyId}`);
  if (followUpAt) revalidatePath("/tasks");
  return { ok: true, data: null };
}

// ─── Calls › Business line ──────────────────────────────────────────────────────────────────

const shift = (key: string, days: number) => new Date(Date.parse(`${key}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export type LineReportView = LineReport & {
  from: string;
  to: string;
  today: string;
  connected: boolean;
  /** The provider the line is with — the one connected, else the last that was. */
  provider: string | null;
  everyone: boolean;
  clamped: boolean;
  mayMakeLeads: boolean;
};

export async function businessLineReport(params: { from?: string; to?: string }): Promise<LineReportView | null> {
  const user = await requireModuleAccess("calls");
  if (!(await isModuleEnabled("calls"))) return null;
  const clock = await workspaceClock();
  const today = clock.today();
  let to = params.to && DAY.test(params.to) ? params.to : today;
  let from = params.from && DAY.test(params.from) ? params.from : shift(to, -6);
  if (from > to) [from, to] = [to, from];
  const clamped = shift(from, REPORT_MAX_DAYS - 1) < to;
  if (clamped) from = shift(to, -(REPORT_MAX_DAYS - 1));
  const range = clock.dayRange(from, to)!;

  // Every account the line has been with — CallerDesk's calls stay in its figures after a move to Knowlarity.
  let connectionIds: string[] = [];
  let provider: string | null = null;
  try {
    const all = await db.telephonyConnection.findMany({ orderBy: [{ active: "desc" }, { connectedAt: "desc" }], select: { id: true, provider: true } });
    connectionIds = all.map((c) => c.id);
    provider = all[0] ? PROVIDER_NAMES[all[0].provider] : null;
  } catch (err) {
    if (!notMigratedYet(err)) throw err;
  }
  const reached = await peopleReached(user.id, "activities", "view");
  // A number on nobody can become a lead, for whoever may open leads (src/app/(dashboard)/leads/new).
  const mayMakeLeads = (await moduleAccessFor(user.id, "leads")) === "available" && (await can(user.id, "leads.view")) && (await can(user.id, "leads.create"));
  const empty = buildLineReport({ clock, calls: [], later: [], names: new Map() });
  if (!connectionIds.length) return { ...empty, from, to, today, connected: false, provider, everyone: reached === null, clamped, mayMakeLeads };
  const connectionId = { in: connectionIds };

  // Somebody who sees everybody's calls sees the whole line; anybody else, the calls of the people they reach.
  const whose = reached === null ? {} : { OR: [{ agentUserId: { in: reached } }, { requestedByUserId: { in: reached } }] };
  const rows = await db.telephonyCall.findMany({
    where: { AND: [{ connectionId, confirmedAt: { not: null }, state: "ENDED", startedAt: range }, whose] },
    orderBy: { startedAt: "asc" },
    take: 20_000,
    select: { id: true, direction: true, outcome: true, startedAt: true, talkSeconds: true, ringSeconds: true, customerKey: true, customerNumber: true, virtualNumber: true, agentUserId: true, agentName: true, callLogId: true },
  });

  // A missed call answered after the period: calls out to the number in the week after, from the line or logged any other way.
  const missedKeys = [...new Set(rows.filter((r) => r.direction === "INBOUND" && r.outcome !== "CONNECTED" && r.customerKey).map((r) => r.customerKey!))];
  const after = { gte: range.lt ?? new Date(), lt: new Date((range.lt ?? new Date()).getTime() + 7 * 86_400_000) };
  const later: LaterCall[] = [];
  if (missedKeys.length) {
    const [lineLater, logged] = await Promise.all([
      db.telephonyCall.findMany({ where: { connectionId, customerKey: { in: missedKeys }, startedAt: after, OR: [{ direction: "OUTBOUND" }, { outcome: "CONNECTED" }] }, select: { customerKey: true, startedAt: true } }),
      db.callLog.findMany({ where: { direction: "OUTBOUND", source: { not: "CLOUD" }, startedAt: { gte: range.gte, lt: after.lt } }, select: { phoneNumber: true, startedAt: true }, take: 20_000 }),
    ]);
    const wanted = new Set(missedKeys);
    for (const c of lineLater) later.push({ key: c.customerKey!, at: c.startedAt });
    for (const c of logged) {
      const key = phoneKey(c.phoneNumber);
      if (key && wanted.has(key)) later.push({ key, at: c.startedAt });
    }
  }
  const agentIds = [...new Set(rows.map((r) => r.agentUserId).filter((id): id is string => !!id))];
  const names = new Map((agentIds.length ? await db.user.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  const report = buildLineReport({
    clock,
    calls: rows.map((r) => ({ ...r, logged: !!r.callLogId })),
    later,
    names,
  });
  return { ...report, from, to, today, connected: true, provider, everyone: reached === null, clamped, mayMakeLeads };
}
