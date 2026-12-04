import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { notMigratedYet } from "@/lib/not-migrated";
import { moduleAvailableForTenant } from "@/lib/modules-access";
import { integrationSwitchedOn } from "@/lib/integrations/switches";
import { companyNameFor, intakeLead, leadPayloadSchema } from "@/lib/lead-capture/intake";
import { leadCapacityError } from "@/lib/leads/limits";
import { LeadRuleRefused } from "@/lib/leads/intake-owner";
import {
  API_URL,
  MIN_GAP_MS,
  PULL_EVERY_MS,
  kindLabel,
  leadPayloadOf,
  nextWindow,
  readAnswer,
  requestBody,
  type AcresEnquiry,
  type PullAnswer,
} from "@/lib/99acres/api";

/**
 * 99acres (owner, 4 Dec 2026 — src/lib/99acres/api.ts says what 99acres' lead API is and allows). The company's 99acres
 * account, read by the heartbeat every fifteen minutes for new enquiries, each ending in the website's own intake — so an
 * enquiry is matched to a company, assigned by the rules and scored exactly as a website's is.
 *
 * Each enquiry is brought in once, by its QueryId (NinetyNineAcresEnquiry, written with the lead in one transaction), so
 * a window read twice — the overlap every read has — makes one lead.
 *
 * Switched off in Settings › Integrations, nothing is read and the read doesn't move on — so once it's back on, the
 * enquiries from the time it was off are read in, a day at a time, as far back as 99acres keeps them (30 days).
 */

export type Setup99acres = {
  connected: boolean;
  /** Kept after a disconnect, so connecting again needs only the password. */
  userName: string | null;
  pulledThrough: Date | null;
  lastPulledAt: Date | null;
  error: string | null;
  ownerUserId: string | null;
  /** Enquiries brought in, all time, and in the last 30 days. */
  brought: { total: number; recent: number };
};

const NOT_CONNECTED: Setup99acres = { connected: false, userName: null, pulledThrough: null, lastPulledAt: null, error: null, ownerUserId: null, brought: { total: 0, recent: 0 } };

export async function setup99acres(): Promise<Setup99acres> {
  try {
    const row = await db.ninetyNineAcresConnection.findUnique({ where: { id: "default" } });
    if (!row?.active || !row.passwordEnc) return { ...NOT_CONNECTED, userName: row?.userName || null };
    const [total, recent] = await Promise.all([
      db.ninetyNineAcresEnquiry.count({ where: { outcome: { in: ["created", "contact"] } } }),
      db.ninetyNineAcresEnquiry.count({ where: { outcome: { in: ["created", "contact"] }, receivedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
    ]);
    return {
      connected: true,
      userName: row.userName,
      pulledThrough: row.pulledThrough,
      lastPulledAt: row.lastPulledAt,
      error: row.lastError,
      ownerUserId: row.ownerUserId,
      brought: { total, recent },
    };
  } catch (err) {
    if (notMigratedYet(err)) return NOT_CONNECTED;
    throw err;
  }
}

type Fetcher = typeof fetch;

async function ask99acres(userName: string, password: string, from: Date, to: Date, fetcher: Fetcher): Promise<PullAnswer> {
  try {
    const res = await fetcher(API_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/xml, text/xml" },
      body: requestBody(userName, password, from, to),
      signal: AbortSignal.timeout(30_000),
    });
    return readAnswer(res.status, await res.text());
  } catch (err) {
    return { kind: "error", message: `99acres couldn't be reached${err instanceof Error && err.message ? ` — ${err.message}` : ""}.` };
  }
}

const badLogin = (said: string) =>
  `99acres no longer accepts the sign-in (“${said}”). If the password was changed on 99acres, enter the new one here; if CRM access was switched off, ask your 99acres account manager.`;

/**
 * Keeps a sign-in 99acres accepts, reading the last 24 hours with it — that read is the check, and what it finds is
 * brought in, not thrown away.
 */
export async function connect99acres(
  userName: string,
  password: string,
  userId: string,
  opts: { fetcher?: Fetcher; now?: Date } = {},
): Promise<{ ok: true; brought: number } | { ok: false; error: string }> {
  const user = String(userName ?? "").trim();
  const pass = String(password ?? "");
  if (!user || user.length > 200) return { ok: false, error: "Enter the username of your 99acres account." };
  if (!pass || pass.length > 200) return { ok: false, error: "Enter the password of your 99acres account." };
  const now = opts.now ?? new Date();
  const window = nextWindow(null, now);
  const answer = await ask99acres(user, pass, window.from, window.to, opts.fetcher ?? fetch);
  if (answer.kind === "bad-login")
    return { ok: false, error: `99acres didn't accept that sign-in (“${answer.message}”). Check the username and password, and that your 99acres account manager has switched on CRM access for it.` };
  if (answer.kind === "error") return { ok: false, error: `${answer.message} Nothing was saved — try again in a few minutes.` };

  const existing = await db.ninetyNineAcresConnection.findUnique({ where: { id: "default" }, select: { pulledThrough: true, userName: true } });
  const read = answer.kind === "leads" || answer.kind === "none";
  // The same account again (a new password): the reads go on from where they stopped, so the gap is read in too.
  const sameAccount = existing?.userName.toLowerCase() === user.toLowerCase();
  const data = {
    userName: user,
    passwordEnc: await encryptSecret(pass),
    active: true,
    lastPulledAt: now,
    pulledThrough: (sameAccount ? existing?.pulledThrough : null) ?? (read ? window.to : null),
    lastError: null,
    connectedById: userId,
    connectedAt: now,
  };
  await db.ninetyNineAcresConnection.upsert({ where: { id: "default" }, update: data, create: { id: "default", ...data } });
  if (answer.kind !== "leads") return { ok: true, brought: 0 };
  const done = await bringIn(answer.enquiries);
  if (done.failed.length) await db.ninetyNineAcresConnection.update({ where: { id: "default" }, data: { pulledThrough: null, lastError: failedNote(done.failed) } });
  return { ok: true, brought: done.brought };
}

/** The password gone; the username kept, to show. */
export async function disconnect99acres(): Promise<void> {
  await db.ninetyNineAcresConnection.updateMany({ where: { id: "default" }, data: { active: false, passwordEnc: "", lastError: null } });
}

export async function set99acresOwner(ownerUserId: string | null): Promise<void> {
  await db.ninetyNineAcresConnection.update({ where: { id: "default" }, data: { ownerUserId } });
}

export type PullOutcome =
  | { ran: false; reason: "not-connected" | "switched-off" | "too-soon" }
  | { ran: true; brought: number; seen: number; error: string | null; caughtUp: boolean };

/**
 * One read of the next window — the heartbeat's, every fifteen minutes, or "Read now" (`soon`: ten, so never more than the six an hour 99acres allows). Claimed first, by
 * moving lastPulledAt, so two beats at once make one call; a sign-in 99acres stopped accepting, or an enquiry that
 * couldn't be brought in, leaves the window where it was, to be read again.
 */
export async function pull99acres(opts: { fetcher?: Fetcher; now?: Date; soon?: boolean } = {}): Promise<PullOutcome> {
  const now = opts.now ?? new Date();
  const row = await db.ninetyNineAcresConnection.findUnique({ where: { id: "default" }, select: { active: true, userName: true, passwordEnc: true, pulledThrough: true } });
  if (!row?.active || !row.passwordEnc) return { ran: false, reason: "not-connected" };
  if (!(await integrationSwitchedOn("99acres"))) return { ran: false, reason: "switched-off" };
  const gap = opts.soon ? MIN_GAP_MS : PULL_EVERY_MS;
  const claimed = await db.ninetyNineAcresConnection.updateMany({
    where: { id: "default", active: true, OR: [{ lastPulledAt: null }, { lastPulledAt: { lte: new Date(now.getTime() - gap) } }] },
    data: { lastPulledAt: now },
  });
  if (claimed.count === 0) return { ran: false, reason: "too-soon" };

  const window = nextWindow(row.pulledThrough, now);
  const answer = await ask99acres(row.userName, await decryptSecret(row.passwordEnc), window.from, window.to, opts.fetcher ?? fetch);
  const caughtUp = window.to.getTime() >= now.getTime();
  switch (answer.kind) {
    case "none":
      await db.ninetyNineAcresConnection.update({ where: { id: "default" }, data: { pulledThrough: window.to, lastError: null } });
      return { ran: true, brought: 0, seen: 0, error: null, caughtUp };
    case "bad-login": {
      const error = badLogin(answer.message);
      await db.ninetyNineAcresConnection.update({ where: { id: "default" }, data: { lastError: error } });
      return { ran: true, brought: 0, seen: 0, error, caughtUp: false };
    }
    case "error":
      await db.ninetyNineAcresConnection.update({ where: { id: "default" }, data: { lastError: answer.message } });
      return { ran: true, brought: 0, seen: 0, error: answer.message, caughtUp: false };
    case "leads": {
      const done = await bringIn(answer.enquiries);
      const error = done.failed.length ? failedNote(done.failed) : null;
      await db.ninetyNineAcresConnection.update({ where: { id: "default" }, data: error ? { lastError: error } : { pulledThrough: window.to, lastError: null } });
      return { ran: true, brought: done.brought, seen: done.seen, error, caughtUp: caughtUp && !error };
    }
  }
}

/** The heartbeat's part (src/lib/marketing/heartbeat.ts): where Leads is in the plan and 99acres is connected. */
export async function chores99acres(): Promise<PullOutcome | null> {
  if (!(await moduleAvailableForTenant("leads"))) return null;
  try {
    return await pull99acres();
  } catch (err) {
    if (notMigratedYet(err)) return null;
    throw err;
  }
}

const failedNote = (failed: string[]) =>
  `${failed.length === 1 ? "An enquiry" : `${failed.length} enquiries`} couldn't be brought in — they'll be tried again on the next read. ${failed[0]}`;

/**
 * Each enquiry into the lead capture's intake, once. `seen`: already here. `failed`: a failure of ours, not recorded, so
 * it's tried again. One that can't be a lead — nothing to reach the buyer by, a rule that refuses it, a reseller's
 * customer — is recorded with why, and not tried again.
 */
async function bringIn(enquiries: AcresEnquiry[]): Promise<{ brought: number; seen: number; failed: string[] }> {
  const connection = await db.ninetyNineAcresConnection.findUnique({ where: { id: "default" }, select: { connectedById: true, ownerUserId: true } });
  const owner = connection?.ownerUserId ? await db.user.findFirst({ where: { id: connection.ownerUserId, active: true }, select: { id: true } }) : null;
  const out = { brought: 0, seen: 0, failed: [] as string[] };

  for (const enquiry of enquiries) {
    const queryId = enquiry.queryId;
    if (await db.ninetyNineAcresEnquiry.findUnique({ where: { queryId }, select: { queryId: true } })) {
      out.seen += 1;
      continue;
    }
    const record = { queryId, kind: enquiry.kind.slice(0, 40) || "enquiry", queryTime: enquiry.receivedOn };
    const note = (outcome: string, why: string) =>
      db.ninetyNineAcresEnquiry.create({ data: { ...record, outcome, note: why.slice(0, 500) } }).catch((err) => {
        if (!isUniqueClash(err)) throw err;
      });

    const parsed = leadPayloadSchema.safeParse(leadPayloadOf(enquiry));
    if (!parsed.success) {
      await note("skipped", parsed.error.issues.map((i) => i.message).join("; "));
      continue;
    }
    const p = parsed.data;
    const about = enquiry.projectName || enquiry.propertyLabel || kindLabel(enquiry);
    try {
      const result = await intakeLead(
        { id: null, name: "99acres", sourceLabel: `99acres · ${kindLabel(enquiry)}`, createdById: connection?.connectedById ?? null },
        p,
        {
          ...(owner ? { ownerUserId: owner.id } : {}),
          leadTitle: `${about} — ${companyNameFor(p)}`.slice(0, 200),
          notifyTitle: "A 99acres enquiry was assigned to you",
          // Nobody here raised it: 99acres did. Incentives on leads raised aren't paid on it.
          raisedBy: null,
          path: "99acres",
          inTransaction: async (tx, made) => {
            await tx.ninetyNineAcresEnquiry.create({ data: { ...record, outcome: made.leadId ? "created" : "contact", leadId: made.leadId, contactId: made.contactId } });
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
