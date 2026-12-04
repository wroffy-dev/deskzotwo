import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { decryptSecret, digestSecret, encryptSecret } from "@/lib/crypto";
import { notMigratedYet } from "@/lib/not-migrated";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { integrationSwitchedOn } from "@/lib/integrations/switches";
import { companyNameFor, intakeLead, leadPayloadSchema } from "@/lib/lead-capture/intake";
import { leadCapacityError } from "@/lib/leads/limits";
import { LeadRuleRefused } from "@/lib/leads/intake-owner";
import {
  MIN_GAP_MS,
  PULL_EVERY_MS,
  leadPayloadOf,
  nextWindow,
  pullUrl,
  queryIdOf,
  queryTypeLabel,
  readPullAnswer,
  readQueryTime,
  type IndiamartLead,
  type PullAnswer,
} from "@/lib/indiamart/api";

/**
 * IndiaMART Lead Manager (owner, 4 Dec 2026 — "IndiaMART" first among the new connectors; src/lib/indiamart/api.ts says
 * what IndiaMART allows). Two ways in, both ending in the website's own intake, so an enquiry is matched to a company,
 * assigned by the rules and scored exactly as a website's is:
 *
 *   · the Pull API, read by the heartbeat every ten minutes — what makes it work with nothing set up on IndiaMART's side;
 *   · the Push API, IndiaMART posting each enquiry to the workspace's secret address the moment it arrives.
 *
 * Each enquiry is brought in once, by its UNIQUE_QUERY_ID (IndiamartEnquiry, written with the lead in one transaction),
 * so a push and a read of the same one, or a window read twice, make one lead.
 *
 * Switched off in Settings › Integrations, neither runs and the read doesn't move on — so once it's back on, the
 * enquiries from the time it was off are read in, a week at a time, as far back as IndiaMART keeps them (365 days).
 */

export type IndiamartSetup = {
  connected: boolean;
  pulledThrough: Date | null;
  lastPulledAt: Date | null;
  lastPushAt: Date | null;
  error: string | null;
  ownerUserId: string | null;
  /** Where IndiaMART's Push API posts to — the workspace's own origin goes in front. */
  pushPath: string | null;
  /** Enquiries brought in, all time, and in the last 30 days. */
  brought: { total: number; recent: number };
};

const NOT_CONNECTED: IndiamartSetup = { connected: false, pulledThrough: null, lastPulledAt: null, lastPushAt: null, error: null, ownerUserId: null, pushPath: null, brought: { total: 0, recent: 0 } };

export async function indiamartSetup(): Promise<IndiamartSetup> {
  try {
    const row = await db.indiamartConnection.findUnique({ where: { id: "default" } });
    if (!row?.active || !row.apiKeyEnc) return NOT_CONNECTED;
    const [total, recent] = await Promise.all([
      db.indiamartEnquiry.count({ where: { outcome: { in: ["created", "contact"] } } }),
      db.indiamartEnquiry.count({ where: { outcome: { in: ["created", "contact"] }, receivedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
    ]);
    return {
      connected: true,
      pulledThrough: row.pulledThrough,
      lastPulledAt: row.lastPulledAt,
      lastPushAt: row.lastPushAt,
      error: row.lastError,
      ownerUserId: row.ownerUserId,
      pushPath: `/api/indiamart/push/${await decryptSecret(row.pushTokenEnc)}`,
      brought: { total, recent },
    };
  } catch (err) {
    if (notMigratedYet(err)) return NOT_CONNECTED;
    throw err;
  }
}

type Fetcher = typeof fetch;

async function askIndiamart(key: string, from: Date, to: Date, fetcher: Fetcher): Promise<PullAnswer> {
  try {
    const res = await fetcher(pullUrl(key, from, to), { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
    const text = await res.text();
    let body: unknown = {};
    try {
      body = text.trim() ? JSON.parse(text) : {};
    } catch {
      return { kind: "error", message: `IndiaMART answered ${res.status} with something that isn't JSON.` };
    }
    return readPullAnswer(res.status, body);
  } catch (err) {
    return { kind: "error", message: `IndiaMART couldn't be reached${err instanceof Error && err.message ? ` — ${err.message}` : ""}.` };
  }
}

const KEY_SHAPE = /^[A-Za-z0-9+/=_-]{16,200}$/;

const badKey = (said: string) =>
  `IndiaMART no longer accepts the key (“${said}”). A key expires when it goes unused for seven days, or when a new one is made in Lead Manager — paste the current one.`;

/**
 * Keeps a key IndiaMART accepts, reading the last 24 hours with it as it does — that read is the check, and what it
 * finds is brought in, not thrown away. A key IndiaMART says was used too recently (another CRM reading with it) is
 * kept: it's right, and the next read will go through.
 */
export async function connectIndiamart(
  key: string,
  userId: string,
  opts: { fetcher?: Fetcher; now?: Date } = {},
): Promise<{ ok: true; brought: number } | { ok: false; error: string }> {
  const trimmed = String(key ?? "").trim();
  if (!KEY_SHAPE.test(trimmed)) return { ok: false, error: "That doesn't look like an IndiaMART CRM key. In Lead Manager, open Import/Export Leads › Pull API, and copy the key IndiaMART emailed you." };
  const now = opts.now ?? new Date();
  const window = nextWindow(null, now);
  const answer = await askIndiamart(trimmed, window.from, window.to, opts.fetcher ?? fetch);
  if (answer.kind === "bad-key") return { ok: false, error: `IndiaMART didn't accept that key (“${answer.message}”). Check it's the current one from Lead Manager › Import/Export Leads › Pull API.` };
  if (answer.kind === "error") return { ok: false, error: `${answer.message} The key wasn't saved — try again in a few minutes.` };

  const existing = await db.indiamartConnection.findUnique({ where: { id: "default" }, select: { pushTokenEnc: true, pulledThrough: true } });
  // The push address stays across a new key, so what IndiaMART has been given stays right.
  const token = existing ? await decryptSecret(existing.pushTokenEnc) : randomBytes(24).toString("base64url");
  const read = answer.kind === "leads" || answer.kind === "none";
  const data = {
    apiKeyEnc: await encryptSecret(trimmed),
    active: true,
    lastPulledAt: now,
    // A new key for an expired one: the reads go on from where the old key's stopped, so the gap is read in too.
    pulledThrough: existing?.pulledThrough ?? (read ? window.to : null),
    lastError: null,
    connectedById: userId,
    connectedAt: now,
  };
  await db.indiamartConnection.upsert({
    where: { id: "default" },
    update: data,
    create: { id: "default", ...data, pushTokenEnc: await encryptSecret(token), pushTokenHash: await digestSecret(token) },
  });
  if (answer.kind !== "leads") return { ok: true, brought: 0 };
  const done = await bringIn(answer.leads, "pull");
  if (done.failed.length) await db.indiamartConnection.update({ where: { id: "default" }, data: { pulledThrough: null, lastError: failedNote(done.failed) } });
  return { ok: true, brought: done.brought };
}

/** The key gone; the push address kept, so connecting again needs nothing changed on IndiaMART's side. */
export async function disconnectIndiamart(): Promise<void> {
  await db.indiamartConnection.updateMany({ where: { id: "default" }, data: { active: false, apiKeyEnc: "", lastError: null } });
}

export async function setIndiamartOwner(ownerUserId: string | null): Promise<void> {
  await db.indiamartConnection.update({ where: { id: "default" }, data: { ownerUserId } });
}

export type PullOutcome =
  | { ran: false; reason: "not-connected" | "switched-off" | "too-soon" }
  | { ran: true; brought: number; seen: number; error: string | null; caughtUp: boolean };

/**
 * One read of the next window — the heartbeat's, every ten minutes, or "Read now" (`soon`: five, IndiaMART's own
 * floor). Claimed first, by moving lastPulledAt, so two beats at once make one call; a key IndiaMART stopped accepting,
 * or an enquiry that couldn't be brought in, leaves the window where it was, to be read again.
 */
export async function pullIndiamart(opts: { fetcher?: Fetcher; now?: Date; soon?: boolean } = {}): Promise<PullOutcome> {
  const now = opts.now ?? new Date();
  const row = await db.indiamartConnection.findUnique({ where: { id: "default" }, select: { active: true, apiKeyEnc: true, pulledThrough: true } });
  if (!row?.active || !row.apiKeyEnc) return { ran: false, reason: "not-connected" };
  if (!(await integrationSwitchedOn("indiamart"))) return { ran: false, reason: "switched-off" };
  const gap = opts.soon ? MIN_GAP_MS : PULL_EVERY_MS;
  const claimed = await db.indiamartConnection.updateMany({
    where: { id: "default", active: true, OR: [{ lastPulledAt: null }, { lastPulledAt: { lte: new Date(now.getTime() - gap) } }] },
    data: { lastPulledAt: now },
  });
  if (claimed.count === 0) return { ran: false, reason: "too-soon" };

  const window = nextWindow(row.pulledThrough, now);
  const answer = await askIndiamart(await decryptSecret(row.apiKeyEnc), window.from, window.to, opts.fetcher ?? fetch);
  const caughtUp = window.to.getTime() >= now.getTime();
  switch (answer.kind) {
    case "none":
      await db.indiamartConnection.update({ where: { id: "default" }, data: { pulledThrough: window.to, lastError: null } });
      return { ran: true, brought: 0, seen: 0, error: null, caughtUp };
    case "wait":
      // Read too soon — by another CRM with the same key, most likely. Nothing's wrong; the next beat reads it.
      return { ran: true, brought: 0, seen: 0, error: null, caughtUp: false };
    case "bad-key": {
      const error = badKey(answer.message);
      await db.indiamartConnection.update({ where: { id: "default" }, data: { lastError: error } });
      return { ran: true, brought: 0, seen: 0, error, caughtUp: false };
    }
    case "error":
      await db.indiamartConnection.update({ where: { id: "default" }, data: { lastError: answer.message } });
      return { ran: true, brought: 0, seen: 0, error: answer.message, caughtUp: false };
    case "leads": {
      const done = await bringIn(answer.leads, "pull");
      const error = done.failed.length ? failedNote(done.failed) : null;
      await db.indiamartConnection.update({ where: { id: "default" }, data: error ? { lastError: error } : { pulledThrough: window.to, lastError: null } });
      return { ran: true, brought: done.brought, seen: done.seen, error, caughtUp: caughtUp && !error };
    }
  }
}

/** The heartbeat's part (src/lib/marketing/heartbeat.ts): where Leads is in the plan and IndiaMART is connected. */
export async function indiamartChores(): Promise<PullOutcome | null> {
  if (!(await moduleAvailableForTenant("leads"))) return null;
  try {
    return await pullIndiamart();
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

/** The connection a push address belongs to, when it's connected — null for any other token. */
export async function connectionForPush(token: string): Promise<{ id: string } | null> {
  if (!/^[A-Za-z0-9_-]{24,100}$/.test(token)) return null;
  const row = await db.indiamartConnection.findUnique({ where: { pushTokenHash: await digestSecret(token) }, select: { id: true, active: true, apiKeyEnc: true } });
  return row?.active && row.apiKeyEnc ? { id: row.id } : null;
}

/** One enquiry IndiaMART pushed. Thrown on a failure of ours, so the route answers 500 and IndiaMART sends it again. */
export async function receivePushed(lead: IndiamartLead): Promise<{ brought: boolean; seen: boolean }> {
  const done = await bringIn([lead], "push");
  await db.indiamartConnection.update({ where: { id: "default" }, data: { lastPushAt: new Date() } });
  if (done.failed.length) throw new Error(done.failed[0]);
  return { brought: done.brought === 1, seen: done.seen === 1 };
}

const failedNote = (failed: string[]) =>
  `${failed.length === 1 ? "An enquiry" : `${failed.length} enquiries`} couldn't be brought in — they'll be tried again on the next read. ${failed[0]}`;

/**
 * Each enquiry into the lead capture's intake, once. `seen`: already here (or arriving the same moment by the other way
 * in). `failed`: a failure of ours, not recorded, so it's tried again. One that can't be a lead — nothing to reach the
 * buyer by, a rule that refuses it, a reseller's customer — is recorded with why, and not tried again.
 */
async function bringIn(leads: IndiamartLead[], via: "pull" | "push"): Promise<{ brought: number; seen: number; failed: string[] }> {
  const connection = await db.indiamartConnection.findUnique({ where: { id: "default" }, select: { connectedById: true, ownerUserId: true } });
  const owner = connection?.ownerUserId ? await db.user.findFirst({ where: { id: connection.ownerUserId, active: true }, select: { id: true } }) : null;
  const out = { brought: 0, seen: 0, failed: [] as string[] };

  for (const lead of leads) {
    const queryId = queryIdOf(lead);
    if (!queryId) continue;
    if (await db.indiamartEnquiry.findUnique({ where: { queryId }, select: { queryId: true } })) {
      out.seen += 1;
      continue;
    }
    const record = { queryId, queryType: String(lead.QUERY_TYPE ?? "").trim().slice(0, 10) || "W", queryTime: readQueryTime(lead.QUERY_TIME), via };
    const note = (outcome: string, why: string) =>
      db.indiamartEnquiry.create({ data: { ...record, outcome, note: why.slice(0, 500) } }).catch((err) => {
        if (!isUniqueClash(err)) throw err;
      });

    const parsed = leadPayloadSchema.safeParse(leadPayloadOf(lead));
    if (!parsed.success) {
      await note("skipped", parsed.error.issues.map((i) => i.message).join("; "));
      continue;
    }
    const p = parsed.data;
    try {
      const result = await intakeLead(
        { id: null, name: "IndiaMART", sourceLabel: `IndiaMART · ${queryTypeLabel(lead.QUERY_TYPE)}`, createdById: connection?.connectedById ?? null },
        p,
        {
          ...(owner ? { ownerUserId: owner.id } : {}),
          leadTitle: `${p.product_interest || queryTypeLabel(lead.QUERY_TYPE)} — ${companyNameFor(p)}`.slice(0, 200),
          notifyTitle: "An IndiaMART enquiry was assigned to you",
          // Nobody here raised it: IndiaMART did. Incentives on leads raised aren't paid on it.
          raisedBy: null,
          path: "indiamart",
          inTransaction: async (tx, made) => {
            await tx.indiamartEnquiry.create({ data: { ...record, outcome: made.leadId ? "created" : "contact", leadId: made.leadId, contactId: made.contactId } });
          },
        },
      );
      if (result.status === "created" || result.status === "contact") out.brought += 1;
      else if (result.status === "reseller") await note("reseller", "A reseller's customer — passed to the reseller's account manager, as a website enquiry would be.");
      else await note("duplicate", "Already a lead.");
    } catch (err) {
      if (isUniqueClash(err)) {
        // The same enquiry, by the other way in, at the same moment: its lead was made there.
        out.seen += 1;
        continue;
      }
      const full = leadCapacityError(err);
      if (full || err instanceof LeadRuleRefused) {
        await note("refused", full ? full.message : (err as Error).message);
        continue;
      }
      out.failed.push(err instanceof Error ? err.message : String(err));
    }
  }
  return out;
}

const isUniqueClash = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
