import { createHash, randomBytes } from "node:crypto";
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
  emailOf,
  fingerprintSource,
  keyHint,
  kindLabel,
  leadPayloadOf,
  maskedPhone,
  nextWindow,
  pullUrl,
  readApiKey,
  readProfileId,
  readPullAnswer,
  type HcEnquiry,
  type PullAnswer,
} from "@/lib/housing/api";

/**
 * Housing.com (owner, 4 Dec 2026). src/lib/housing/api.ts says what's known of its two ways in. The company can use
 * either or both, as its Housing.com account has them:
 *
 *   · the lead API, with the ID and API key Housing.com issues, read by the heartbeat every fifteen minutes;
 *   · the push address, Deskzo's, with a secret in it, which Housing.com's team points the account at.
 *
 * Both end in the website's own intake. So an enquiry is matched to a company, assigned by the rules and scored exactly
 * as a website's is. Each is brought in once (HousingEnquiry, written with the lead in one transaction), by a
 * fingerprint of who asked, about what, and the day.
 *
 * Switched off in Settings › Integrations, neither runs and the read doesn't move on. Once it's back on, the enquiries
 * from the time it was off are read in, up to a week back. Pushes in that time are answered, not kept.
 */

export type SetupHousing = {
  /** A key, the push address, or both. */
  connected: boolean;
  /** The account's ID, when a key is kept. */
  profileId: string | null;
  /** The last four of the API key, when there is one. */
  keyHint: string | null;
  pushOn: boolean;
  /** Where Housing.com posts to. The workspace's own origin goes in front. Null until the address is made. */
  pushPath: string | null;
  pulledThrough: Date | null;
  lastPulledAt: Date | null;
  lastPushAt: Date | null;
  error: string | null;
  ownerUserId: string | null;
  /** Enquiries brought in, all time, and in the last 30 days. */
  brought: { total: number; recent: number };
  /** Enquiries in the last 30 days with nothing to reach them by, such as a masked number and no email. */
  unreachable: number;
};

const NOT_CONNECTED: SetupHousing = {
  connected: false,
  profileId: null,
  keyHint: null,
  pushOn: false,
  pushPath: null,
  pulledThrough: null,
  lastPulledAt: null,
  lastPushAt: null,
  error: null,
  ownerUserId: null,
  brought: { total: 0, recent: 0 },
  unreachable: 0,
};

const MONTH_MS = 30 * 86_400_000;

export async function setupHousing(): Promise<SetupHousing> {
  try {
    const row = await db.housingConnection.findUnique({ where: { id: "default" } });
    if (!row) return NOT_CONNECTED;
    const key = row.apiKeyEnc ? await decryptSecret(row.apiKeyEnc) : null;
    const since = new Date(Date.now() - MONTH_MS);
    const [total, recent, unreachable] = await Promise.all([
      db.housingEnquiry.count({ where: { outcome: { in: ["created", "contact"] } } }),
      db.housingEnquiry.count({ where: { outcome: { in: ["created", "contact"] }, receivedAt: { gte: since } } }),
      db.housingEnquiry.count({ where: { outcome: "skipped", receivedAt: { gte: since } } }),
    ]);
    return {
      connected: !!key || row.pushEnabled,
      profileId: key ? row.profileId : null,
      keyHint: key ? keyHint(key) : null,
      pushOn: row.pushEnabled,
      pushPath: `/api/housing/push/${await decryptSecret(row.pushTokenEnc)}`,
      pulledThrough: row.pulledThrough,
      lastPulledAt: row.lastPulledAt,
      lastPushAt: row.lastPushAt,
      error: row.lastError,
      ownerUserId: row.ownerUserId,
      brought: { total, recent },
      unreachable,
    };
  } catch (err) {
    if (notMigratedYet(err)) return NOT_CONNECTED;
    throw err;
  }
}

/** The row, made with its push address the first time either way in is set up. */
async function ensureRow(userId: string): Promise<void> {
  if (await db.housingConnection.findUnique({ where: { id: "default" }, select: { id: true } })) return;
  const token = randomBytes(24).toString("base64url");
  await db.housingConnection
    .create({ data: { id: "default", pushTokenEnc: await encryptSecret(token), pushTokenHash: await digestSecret(token), connectedById: userId } })
    .catch((err) => {
      // Made at the same moment by another request: theirs stands.
      if (!isUniqueClash(err)) throw err;
    });
}

type Fetcher = typeof fetch;

async function askHousing(profileId: string, apiKey: string, from: Date, to: Date, now: Date, fetcher: Fetcher): Promise<PullAnswer> {
  try {
    const res = await fetcher(pullUrl(profileId, apiKey, from, to, now), { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
    return readPullAnswer(res.status, await res.text());
  } catch (err) {
    return { kind: "error", message: `Housing.com couldn't be reached${err instanceof Error && err.message ? ` — ${err.message}` : ""}.` };
  }
}

const quoted = (said: string) => (said ? ` (“${said}”)` : "");
const badKey = (said: string) =>
  `Housing.com no longer accepts the ID and API key${quoted(said)}. Check them with your Housing.com account manager and enter the current ones here. If they're right, check this server's clock: Housing.com refuses a request more than fifteen minutes out.`;

/**
 * Keeps an ID and API key Housing.com accepts. The check is a read of the last day's enquiries with them, and what it
 * finds is brought in.
 */
export async function connectHousing(
  profileIdInput: string,
  apiKeyInput: string,
  userId: string,
  opts: { fetcher?: Fetcher; now?: Date } = {},
): Promise<{ ok: true; brought: number } | { ok: false; error: string }> {
  const profileId = readProfileId(profileIdInput);
  if (!profileId) return { ok: false, error: "That isn't a Housing.com ID. Enter the ID Housing.com gave your account for its lead API (a number, usually)." };
  const apiKey = readApiKey(apiKeyInput);
  if (!apiKey) return { ok: false, error: "That isn't a Housing.com API key. Paste the key Housing.com's team sent you, as it is." };
  const now = opts.now ?? new Date();
  const window = nextWindow(null, now);
  const answer = await askHousing(profileId, apiKey, window.from, window.to, now, opts.fetcher ?? fetch);
  if (answer.kind === "bad-key")
    return { ok: false, error: `Housing.com didn't accept that ID and key${quoted(answer.message)}. Check them with your Housing.com account manager.` };
  if (answer.kind === "error") return { ok: false, error: `${answer.message} Nothing was saved. Try again in a few minutes.` };

  await ensureRow(userId);
  const existing = await db.housingConnection.findUniqueOrThrow({ where: { id: "default" }, select: { pulledThrough: true, apiKeyEnc: true, profileId: true } });
  // A new key for the same account: the reads go on from where the old key's stopped, so the gap is read in too.
  const sameAccount = !!existing.apiKeyEnc && existing.profileId === profileId;
  await db.housingConnection.update({
    where: { id: "default" },
    data: {
      profileId,
      apiKeyEnc: await encryptSecret(apiKey),
      lastPulledAt: now,
      pulledThrough: (sameAccount ? existing.pulledThrough : null) ?? window.to,
      lastError: null,
      connectedById: userId,
      connectedAt: now,
    },
  });
  if (answer.kind !== "leads") return { ok: true, brought: 0 };
  const done = await bringIn(answer.enquiries, "pull");
  if (done.failed.length) await db.housingConnection.update({ where: { id: "default" }, data: { pulledThrough: sameAccount ? existing.pulledThrough : null, lastError: failedNote(done.failed) } });
  return { ok: true, brought: done.brought };
}

/** The key gone, so nothing is read. The push address, and whether it's on, stay as they were. */
export async function removeHousingKey(): Promise<void> {
  await db.housingConnection.updateMany({ where: { id: "default" }, data: { apiKeyEnc: "", profileId: "", lastError: null } });
}

/** Turns the push address on (making it the first time) or off. Off, its address stays the same for next time. */
export async function setHousingPush(on: boolean, userId: string): Promise<void> {
  if (on) await ensureRow(userId);
  await db.housingConnection.updateMany({ where: { id: "default" }, data: { pushEnabled: on } });
}

export async function setHousingOwner(ownerUserId: string | null): Promise<void> {
  await db.housingConnection.update({ where: { id: "default" }, data: { ownerUserId } });
}

export type PullOutcome =
  | { ran: false; reason: "not-connected" | "switched-off" | "too-soon" }
  | { ran: true; brought: number; seen: number; error: string | null; caughtUp: boolean };

/**
 * One read of the next window: the heartbeat's, every fifteen minutes, or "Read now" (`soon`: every five). It's claimed
 * first, by moving lastPulledAt, so two beats at once make one call. A key Housing.com stopped accepting, or an enquiry
 * that couldn't be brought in, leaves the window where it was, to be read again.
 */
export async function pullHousing(opts: { fetcher?: Fetcher; now?: Date; soon?: boolean } = {}): Promise<PullOutcome> {
  const now = opts.now ?? new Date();
  const row = await db.housingConnection.findUnique({ where: { id: "default" }, select: { apiKeyEnc: true, profileId: true, pulledThrough: true } });
  if (!row?.apiKeyEnc || !row.profileId) return { ran: false, reason: "not-connected" };
  if (!(await integrationSwitchedOn("housing"))) return { ran: false, reason: "switched-off" };
  const gap = opts.soon ? MIN_GAP_MS : PULL_EVERY_MS;
  const claimed = await db.housingConnection.updateMany({
    where: { id: "default", NOT: { apiKeyEnc: "" }, OR: [{ lastPulledAt: null }, { lastPulledAt: { lte: new Date(now.getTime() - gap) } }] },
    data: { lastPulledAt: now },
  });
  if (claimed.count === 0) return { ran: false, reason: "too-soon" };

  const window = nextWindow(row.pulledThrough, now);
  const answer = await askHousing(row.profileId, await decryptSecret(row.apiKeyEnc), window.from, window.to, now, opts.fetcher ?? fetch);
  const caughtUp = window.to.getTime() >= now.getTime();
  switch (answer.kind) {
    case "none":
      await db.housingConnection.update({ where: { id: "default" }, data: { pulledThrough: window.to, lastError: null } });
      return { ran: true, brought: 0, seen: 0, error: null, caughtUp };
    case "bad-key": {
      const error = badKey(answer.message);
      await db.housingConnection.update({ where: { id: "default" }, data: { lastError: error } });
      return { ran: true, brought: 0, seen: 0, error, caughtUp: false };
    }
    case "error":
      await db.housingConnection.update({ where: { id: "default" }, data: { lastError: answer.message } });
      return { ran: true, brought: 0, seen: 0, error: answer.message, caughtUp: false };
    case "leads": {
      const done = await bringIn(answer.enquiries, "pull");
      const error = done.failed.length ? failedNote(done.failed) : null;
      await db.housingConnection.update({ where: { id: "default" }, data: error ? { lastError: error } : { pulledThrough: window.to, lastError: null } });
      return { ran: true, brought: done.brought, seen: done.seen, error, caughtUp: caughtUp && !error };
    }
  }
}

/** The heartbeat's part (src/lib/marketing/heartbeat.ts): only where Leads is in the plan and an API key is kept. */
export async function choresHousing(): Promise<PullOutcome | null> {
  if (!(await moduleAvailableForTenant("leads"))) return null;
  try {
    return await pullHousing();
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

/** The connection a push address belongs to, when its push is on. Null for any other token. */
export async function connectionForPush(token: string): Promise<{ id: string } | null> {
  if (!/^[A-Za-z0-9_-]{24,100}$/.test(token)) return null;
  const row = await db.housingConnection.findUnique({ where: { pushTokenHash: await digestSecret(token) }, select: { id: true, pushEnabled: true } });
  return row?.pushEnabled ? { id: row.id } : null;
}

/** What Housing.com pushed. Thrown on a failure of ours, so the route answers 500 and Housing.com may send it again. */
export async function receivePushed(enquiries: HcEnquiry[]): Promise<{ brought: number; seen: number }> {
  const done = await bringIn(enquiries, "push");
  await db.housingConnection.update({ where: { id: "default" }, data: { lastPushAt: new Date() } });
  if (done.failed.length) throw new Error(done.failed[0]);
  return { brought: done.brought, seen: done.seen };
}

const failedNote = (failed: string[]) =>
  `${failed.length === 1 ? "An enquiry" : `${failed.length} enquiries`} couldn't be brought in. They'll be tried again on the next read. ${failed[0]}`;

/** The key an enquiry is kept once by: a fingerprint of who asked, about what, and the day. */
export function enquiryKeyOf(e: HcEnquiry, receivedAt: Date): string {
  return `fp:${createHash("sha256").update(fingerprintSource(e, receivedAt)).digest("hex").slice(0, 40)}`;
}

/**
 * Each enquiry into the lead capture's intake, once.
 *   · `seen`: already here, or arriving the same moment by the other way in.
 *   · `failed`: a failure of ours. It isn't recorded, so it's tried again.
 *   · One that can't be a lead (nothing to reach them by, a rule that refuses it, a reseller's customer) is recorded
 *     with why, and not tried again.
 */
async function bringIn(enquiries: HcEnquiry[], via: "pull" | "push"): Promise<{ brought: number; seen: number; failed: string[] }> {
  const connection = await db.housingConnection.findUnique({ where: { id: "default" }, select: { connectedById: true, ownerUserId: true } });
  const owner = connection?.ownerUserId ? await db.user.findFirst({ where: { id: connection.ownerUserId, active: true }, select: { id: true } }) : null;
  const out = { brought: 0, seen: 0, failed: [] as string[] };
  const now = new Date();

  for (const enquiry of enquiries) {
    const enquiryKey = enquiryKeyOf(enquiry, now);
    if (await db.housingEnquiry.findUnique({ where: { enquiryKey }, select: { enquiryKey: true } })) {
      out.seen += 1;
      continue;
    }
    const record = { enquiryKey, kind: enquiry.serviceType.slice(0, 40) || "enquiry", queryTime: enquiry.at, via };
    const note = (outcome: string, why: string) =>
      db.housingEnquiry.create({ data: { ...record, outcome, note: why.slice(0, 500) } }).catch((err) => {
        if (!isUniqueClash(err)) throw err;
      });

    const parsed = leadPayloadSchema.safeParse(leadPayloadOf(enquiry));
    if (!parsed.success) {
      const hidden = maskedPhone(enquiry.phone) && !emailOf(enquiry.email);
      await note("skipped", hidden ? `Housing.com sent the number masked (${enquiry.phone.slice(0, 20)}) and no email, so there's nothing to reach them by.` : parsed.error.issues.map((i) => i.message).join("; "));
      continue;
    }
    const p = parsed.data;
    const about = enquiry.project || (enquiry.locality ? `Property in ${enquiry.locality}` : kindLabel(enquiry));
    try {
      const result = await intakeLead(
        { id: null, name: "Housing.com", sourceLabel: `Housing.com · ${kindLabel(enquiry)}`, createdById: connection?.connectedById ?? null },
        p,
        {
          ...(owner ? { ownerUserId: owner.id } : {}),
          leadTitle: `${about} — ${companyNameFor(p)}`.slice(0, 200),
          notifyTitle: "A Housing.com enquiry was assigned to you",
          // Nobody here raised it: Housing.com did. Incentives on leads raised aren't paid on it.
          raisedBy: null,
          path: "housing",
          inTransaction: async (tx, made) => {
            await tx.housingEnquiry.create({ data: { ...record, outcome: made.leadId ? "created" : "contact", leadId: made.leadId, contactId: made.contactId } });
          },
        },
      );
      if (result.status === "created" || result.status === "contact") out.brought += 1;
      else if (result.status === "reseller") await note("reseller", "A reseller's customer: passed to the reseller's account manager, as a website enquiry would be.");
      else await note("duplicate", "Already a lead.");
    } catch (err) {
      if (isUniqueClash(err)) {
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
