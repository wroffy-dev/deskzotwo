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
  fingerprintSource,
  keyHint,
  kindLabel,
  leadPayloadOf,
  nextWindow,
  pullUrl,
  readKeyInput,
  readPullAnswer,
  type MbEnquiry,
  type PullAnswer,
} from "@/lib/magicbricks/api";

/**
 * MagicBricks (owner, 4 Dec 2026 — src/lib/magicbricks/api.ts says what's known of its two ways in). Either or both, as
 * the company's MagicBricks account has them:
 *
 *   · the Pull API key MagicBricks' team issues, read by the heartbeat every fifteen minutes;
 *   · the push address — Deskzo's, with a secret in it — that MagicBricks' account manager points the account at.
 *
 * Both end in the website's own intake, so an enquiry is matched to a company, assigned by the rules and scored exactly
 * as a website's is; and each is brought in once (MagicbricksEnquiry, written with the lead in one transaction), by
 * MagicBricks' id where it sends one and a fingerprint where it doesn't.
 *
 * Switched off in Settings › Integrations, neither runs and the read doesn't move on — so once it's back on, the
 * enquiries from the time it was off are read in, up to a week back. Pushes in that time are answered, not kept.
 */

export type SetupMagicbricks = {
  /** A key, the push address, or both. */
  connected: boolean;
  /** The last four of the Pull API key, when there is one. */
  keyHint: string | null;
  pushOn: boolean;
  /** Where MagicBricks posts to — the workspace's own origin goes in front. Null until the address is made. */
  pushPath: string | null;
  pulledThrough: Date | null;
  lastPulledAt: Date | null;
  lastPushAt: Date | null;
  error: string | null;
  ownerUserId: string | null;
  /** Enquiries brought in, all time, and in the last 30 days. */
  brought: { total: number; recent: number };
};

const NOT_CONNECTED: SetupMagicbricks = {
  connected: false,
  keyHint: null,
  pushOn: false,
  pushPath: null,
  pulledThrough: null,
  lastPulledAt: null,
  lastPushAt: null,
  error: null,
  ownerUserId: null,
  brought: { total: 0, recent: 0 },
};

type KeyUrl = { base: string; key: string };
const readKeyUrl = async (enc: string): Promise<KeyUrl | null> => (enc ? (JSON.parse(await decryptSecret(enc)) as KeyUrl) : null);

export async function setupMagicbricks(): Promise<SetupMagicbricks> {
  try {
    const row = await db.magicbricksConnection.findUnique({ where: { id: "default" } });
    if (!row) return NOT_CONNECTED;
    const key = await readKeyUrl(row.keyUrlEnc);
    const [total, recent] = await Promise.all([
      db.magicbricksEnquiry.count({ where: { outcome: { in: ["created", "contact"] } } }),
      db.magicbricksEnquiry.count({ where: { outcome: { in: ["created", "contact"] }, receivedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
    ]);
    return {
      connected: !!key || row.pushEnabled,
      keyHint: key ? keyHint(key.key) : null,
      pushOn: row.pushEnabled,
      pushPath: `/api/magicbricks/push/${await decryptSecret(row.pushTokenEnc)}`,
      pulledThrough: row.pulledThrough,
      lastPulledAt: row.lastPulledAt,
      lastPushAt: row.lastPushAt,
      error: row.lastError,
      ownerUserId: row.ownerUserId,
      brought: { total, recent },
    };
  } catch (err) {
    if (notMigratedYet(err)) return NOT_CONNECTED;
    throw err;
  }
}

/** The row, made with its push address the first time either way in is set up. */
async function ensureRow(userId: string): Promise<void> {
  if (await db.magicbricksConnection.findUnique({ where: { id: "default" }, select: { id: true } })) return;
  const token = randomBytes(24).toString("base64url");
  await db.magicbricksConnection
    .create({ data: { id: "default", pushTokenEnc: await encryptSecret(token), pushTokenHash: await digestSecret(token), connectedById: userId } })
    .catch((err) => {
      // Made at the same moment by another request: theirs stands.
      if (!isUniqueClash(err)) throw err;
    });
}

type Fetcher = typeof fetch;

async function askMagicbricks(key: KeyUrl, from: Date, to: Date, fetcher: Fetcher): Promise<PullAnswer> {
  try {
    const res = await fetcher(pullUrl(key.base, key.key, from, to), { headers: { accept: "application/xml, text/xml" }, signal: AbortSignal.timeout(30_000) });
    return readPullAnswer(res.status, await res.text());
  } catch (err) {
    return { kind: "error", message: `MagicBricks couldn't be reached${err instanceof Error && err.message ? ` — ${err.message}` : ""}.` };
  }
}

const badKey = (said: string) =>
  `MagicBricks no longer accepts the Pull API key${said ? ` (“${said}”)` : ""}. Ask your MagicBricks account manager for the current one and paste it here.`;

/**
 * Keeps a Pull API key MagicBricks accepts, reading today's enquiries with it — that read is the check, and what it
 * finds is brought in.
 */
export async function connectMagicbricksKey(
  input: string,
  userId: string,
  opts: { fetcher?: Fetcher; now?: Date } = {},
): Promise<{ ok: true; brought: number } | { ok: false; error: string }> {
  const key = readKeyInput(input);
  if (!key) return { ok: false, error: "That isn't a MagicBricks Pull API key or URL. Paste the key, or the whole Pull API URL, that MagicBricks' team shared with you." };
  const now = opts.now ?? new Date();
  const window = nextWindow(null, now);
  const answer = await askMagicbricks(key, window.from, window.to, opts.fetcher ?? fetch);
  if (answer.kind === "bad-key") return { ok: false, error: `MagicBricks didn't accept that key${answer.message ? ` (“${answer.message}”)` : ""}. Check it with your MagicBricks account manager.` };
  if (answer.kind === "error") return { ok: false, error: `${answer.message} The key wasn't saved — try again in a few minutes.` };

  await ensureRow(userId);
  const existing = await db.magicbricksConnection.findUniqueOrThrow({ where: { id: "default" }, select: { pulledThrough: true, keyUrlEnc: true } });
  // A new key for the same account: the reads go on from where the old key's stopped, so the gap is read in too.
  await db.magicbricksConnection.update({
    where: { id: "default" },
    data: {
      keyUrlEnc: await encryptSecret(JSON.stringify(key)),
      lastPulledAt: now,
      pulledThrough: (existing.keyUrlEnc ? existing.pulledThrough : null) ?? window.to,
      lastError: null,
      connectedById: userId,
      connectedAt: now,
    },
  });
  if (answer.kind !== "leads") return { ok: true, brought: 0 };
  const done = await bringIn(answer.enquiries, "pull");
  if (done.failed.length) await db.magicbricksConnection.update({ where: { id: "default" }, data: { pulledThrough: null, lastError: failedNote(done.failed) } });
  return { ok: true, brought: done.brought };
}

/** The key gone, so nothing is read; the push address, and whether it's on, as they were. */
export async function removeMagicbricksKey(): Promise<void> {
  await db.magicbricksConnection.updateMany({ where: { id: "default" }, data: { keyUrlEnc: "", lastError: null } });
}

/** Turns the push address on (making it the first time) or off. Off, its address stays the same for next time. */
export async function setMagicbricksPush(on: boolean, userId: string): Promise<void> {
  if (on) await ensureRow(userId);
  await db.magicbricksConnection.updateMany({ where: { id: "default" }, data: { pushEnabled: on } });
}

export async function setMagicbricksOwner(ownerUserId: string | null): Promise<void> {
  await db.magicbricksConnection.update({ where: { id: "default" }, data: { ownerUserId } });
}

export type PullOutcome =
  | { ran: false; reason: "not-connected" | "switched-off" | "too-soon" }
  | { ran: true; brought: number; seen: number; error: string | null; caughtUp: boolean };

/**
 * One read of the next window — the heartbeat's, every fifteen minutes, or "Read now" (`soon`: five). Claimed first, by
 * moving lastPulledAt, so two beats at once make one call; a key MagicBricks stopped accepting, or an enquiry that
 * couldn't be brought in, leaves the window where it was, to be read again.
 */
export async function pullMagicbricks(opts: { fetcher?: Fetcher; now?: Date; soon?: boolean } = {}): Promise<PullOutcome> {
  const now = opts.now ?? new Date();
  const row = await db.magicbricksConnection.findUnique({ where: { id: "default" }, select: { keyUrlEnc: true, pulledThrough: true } });
  if (!row?.keyUrlEnc) return { ran: false, reason: "not-connected" };
  if (!(await integrationSwitchedOn("magicbricks"))) return { ran: false, reason: "switched-off" };
  const gap = opts.soon ? MIN_GAP_MS : PULL_EVERY_MS;
  const claimed = await db.magicbricksConnection.updateMany({
    where: { id: "default", NOT: { keyUrlEnc: "" }, OR: [{ lastPulledAt: null }, { lastPulledAt: { lte: new Date(now.getTime() - gap) } }] },
    data: { lastPulledAt: now },
  });
  if (claimed.count === 0) return { ran: false, reason: "too-soon" };

  const window = nextWindow(row.pulledThrough, now);
  const key = await readKeyUrl(row.keyUrlEnc);
  if (!key) return { ran: false, reason: "not-connected" };
  const answer = await askMagicbricks(key, window.from, window.to, opts.fetcher ?? fetch);
  const caughtUp = window.to.getTime() >= now.getTime();
  switch (answer.kind) {
    case "none":
      await db.magicbricksConnection.update({ where: { id: "default" }, data: { pulledThrough: window.to, lastError: null } });
      return { ran: true, brought: 0, seen: 0, error: null, caughtUp };
    case "bad-key": {
      const error = badKey(answer.message);
      await db.magicbricksConnection.update({ where: { id: "default" }, data: { lastError: error } });
      return { ran: true, brought: 0, seen: 0, error, caughtUp: false };
    }
    case "error":
      await db.magicbricksConnection.update({ where: { id: "default" }, data: { lastError: answer.message } });
      return { ran: true, brought: 0, seen: 0, error: answer.message, caughtUp: false };
    case "leads": {
      const done = await bringIn(answer.enquiries, "pull");
      const error = done.failed.length ? failedNote(done.failed) : null;
      await db.magicbricksConnection.update({ where: { id: "default" }, data: error ? { lastError: error } : { pulledThrough: window.to, lastError: null } });
      return { ran: true, brought: done.brought, seen: done.seen, error, caughtUp: caughtUp && !error };
    }
  }
}

/** The heartbeat's part (src/lib/marketing/heartbeat.ts): where Leads is in the plan and a Pull API key is kept. */
export async function choresMagicbricks(): Promise<PullOutcome | null> {
  if (!(await moduleAvailableForTenant("leads"))) return null;
  try {
    return await pullMagicbricks();
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

/** The connection a push address belongs to, when its push is on — null for any other token. */
export async function connectionForPush(token: string): Promise<{ id: string } | null> {
  if (!/^[A-Za-z0-9_-]{24,100}$/.test(token)) return null;
  const row = await db.magicbricksConnection.findUnique({ where: { pushTokenHash: await digestSecret(token) }, select: { id: true, pushEnabled: true } });
  return row?.pushEnabled ? { id: row.id } : null;
}

/** What MagicBricks pushed. Thrown on a failure of ours, so the route answers 500 and MagicBricks may send it again. */
export async function receivePushed(enquiries: MbEnquiry[]): Promise<{ brought: number; seen: number }> {
  const done = await bringIn(enquiries, "push");
  await db.magicbricksConnection.update({ where: { id: "default" }, data: { lastPushAt: new Date() } });
  if (done.failed.length) throw new Error(done.failed[0]);
  return { brought: done.brought, seen: done.seen };
}

const failedNote = (failed: string[]) =>
  `${failed.length === 1 ? "An enquiry" : `${failed.length} enquiries`} couldn't be brought in — they'll be tried again on the next read. ${failed[0]}`;

/** The key an enquiry is kept once by: MagicBricks' own id, or a fingerprint of who asked, what and when. */
export function enquiryKeyOf(e: MbEnquiry, receivedAt: Date): string {
  return e.id ? `id:${e.id}` : `fp:${createHash("sha256").update(fingerprintSource(e, receivedAt)).digest("hex").slice(0, 40)}`;
}

/**
 * Each enquiry into the lead capture's intake, once. `seen`: already here (or arriving the same moment by the other way
 * in). `failed`: a failure of ours, not recorded, so it's tried again. One that can't be a lead — nothing to reach them
 * by, a rule that refuses it, a reseller's customer — is recorded with why, and not tried again.
 */
async function bringIn(enquiries: MbEnquiry[], via: "pull" | "push"): Promise<{ brought: number; seen: number; failed: string[] }> {
  const connection = await db.magicbricksConnection.findUnique({ where: { id: "default" }, select: { connectedById: true, ownerUserId: true } });
  const owner = connection?.ownerUserId ? await db.user.findFirst({ where: { id: connection.ownerUserId, active: true }, select: { id: true } }) : null;
  const out = { brought: 0, seen: 0, failed: [] as string[] };
  const now = new Date();

  for (const enquiry of enquiries) {
    const enquiryKey = enquiryKeyOf(enquiry, now);
    if (await db.magicbricksEnquiry.findUnique({ where: { enquiryKey }, select: { enquiryKey: true } })) {
      out.seen += 1;
      continue;
    }
    const record = { enquiryKey, kind: enquiry.kind.slice(0, 40) || "enquiry", queryTime: enquiry.at, via };
    const note = (outcome: string, why: string) =>
      db.magicbricksEnquiry.create({ data: { ...record, outcome, note: why.slice(0, 500) } }).catch((err) => {
        if (!isUniqueClash(err)) throw err;
      });

    const parsed = leadPayloadSchema.safeParse(leadPayloadOf(enquiry));
    if (!parsed.success) {
      await note("skipped", parsed.error.issues.map((i) => i.message).join("; "));
      continue;
    }
    const p = parsed.data;
    const about = enquiry.project || enquiry.subject || kindLabel(enquiry);
    try {
      const result = await intakeLead(
        { id: null, name: "MagicBricks", sourceLabel: `MagicBricks · ${kindLabel(enquiry)}`, createdById: connection?.connectedById ?? null },
        p,
        {
          ...(owner ? { ownerUserId: owner.id } : {}),
          leadTitle: `${about} — ${companyNameFor(p)}`.slice(0, 200),
          notifyTitle: "A MagicBricks enquiry was assigned to you",
          // Nobody here raised it: MagicBricks did. Incentives on leads raised aren't paid on it.
          raisedBy: null,
          path: "magicbricks",
          inTransaction: async (tx, made) => {
            await tx.magicbricksEnquiry.create({ data: { ...record, outcome: made.leadId ? "created" : "contact", leadId: made.leadId, contactId: made.contactId } });
          },
        },
      );
      if (result.status === "created" || result.status === "contact") out.brought += 1;
      else if (result.status === "reseller") await note("reseller", "A reseller's customer — passed to the reseller's account manager, as a website enquiry would be.");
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
