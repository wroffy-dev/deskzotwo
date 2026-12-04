import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { decryptSecret, digestSecret, encryptSecret } from "@/lib/crypto";
import { notMigratedYet } from "@/lib/not-migrated";
import { companyNameFor, intakeLead, leadPayloadSchema } from "@/lib/lead-capture/intake";
import { leadCapacityError } from "@/lib/leads/limits";
import { LeadRuleRefused } from "@/lib/leads/intake-owner";
import { justdialLeadId, leadPayloadOfJustdial, type JustdialFields } from "@/lib/justdial/api";

/**
 * JustDial (owner, 4 Dec 2026 — src/lib/justdial/api.ts says what it sends). The company's listing calls a secret
 * address once per enquiry; there's nothing to read back, so that address is the whole connection:
 *
 *   · **Made here, given to JustDial.** Settings › JustDial makes it; the company emails it to its JustDial account
 *     manager, who switches the listing on to call it. A new address ends the old one at once.
 *   · **Into the website's own intake**, so an enquiry is matched to a company, assigned by the rules (or to one person)
 *     and scored exactly as a website's is, marked JustDial.
 *   · **Once.** Each enquiry by JustDial's leadid (JustdialEnquiry, written with the lead in one transaction).
 */

export type JustdialSetup = {
  connected: boolean;
  /** The address JustDial calls — the workspace's own origin goes in front. */
  pushPath: string | null;
  ownerUserId: string | null;
  lastPushAt: Date | null;
  error: string | null;
  /** Enquiries brought in, all time, and in the last 30 days. */
  brought: { total: number; recent: number };
};

const NOT_CONNECTED: JustdialSetup = { connected: false, pushPath: null, ownerUserId: null, lastPushAt: null, error: null, brought: { total: 0, recent: 0 } };
const BROUGHT = ["created", "contact"];
export const justdialPath = (token: string) => `/api/justdial/${token}`;

export async function justdialSetup(): Promise<JustdialSetup> {
  try {
    const row = await db.justdialConnection.findUnique({ where: { id: "default" } });
    if (!row?.active) return NOT_CONNECTED;
    const [total, recent] = await Promise.all([
      db.justdialEnquiry.count({ where: { outcome: { in: BROUGHT } } }),
      db.justdialEnquiry.count({ where: { outcome: { in: BROUGHT }, receivedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
    ]);
    return {
      connected: true,
      pushPath: justdialPath(await decryptSecret(row.pushTokenEnc)),
      ownerUserId: row.ownerUserId,
      lastPushAt: row.lastPushAt,
      error: row.lastError,
      brought: { total, recent },
    };
  } catch (err) {
    if (notMigratedYet(err)) return NOT_CONNECTED;
    throw err;
  }
}

/**
 * Switches JustDial on: an address for its account manager. Connected before, the same address comes back, so what
 * JustDial was given stays right; `fresh` makes a new one and ends the old.
 */
export async function connectJustdial(userId: string, opts: { fresh?: boolean } = {}): Promise<{ path: string }> {
  const existing = await db.justdialConnection.findUnique({ where: { id: "default" }, select: { pushTokenEnc: true } });
  const token = existing && !opts.fresh ? await decryptSecret(existing.pushTokenEnc) : randomBytes(24).toString("base64url");
  const secret = { pushTokenEnc: await encryptSecret(token), pushTokenHash: await digestSecret(token) };
  const data = { active: true, lastError: null, connectedById: userId, connectedAt: new Date(), ...secret };
  await db.justdialConnection.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data, select: { id: true } });
  return { path: justdialPath(token) };
}

/** Stops taking enquiries. The address is kept, so switching back on needs nothing changed at JustDial. */
export async function disconnectJustdial(): Promise<void> {
  await db.justdialConnection.updateMany({ where: { id: "default" }, data: { active: false, lastError: null } });
}

export async function setJustdialOwner(ownerUserId: string | null): Promise<void> {
  await db.justdialConnection.update({ where: { id: "default" }, data: { ownerUserId } });
}

/** The connection an address belongs to, when it's on — null for any other token. */
export async function connectionForJustdial(token: string): Promise<{ id: string } | null> {
  if (!/^[A-Za-z0-9_-]{24,100}$/.test(token)) return null;
  const row = await db.justdialConnection.findUnique({ where: { pushTokenHash: await digestSecret(token) }, select: { id: true, active: true } });
  return row?.active ? { id: row.id } : null;
}

export type Received = { kind: "brought" | "seen" | "not-a-lead" | "no-id"; why?: string };

const isUniqueClash = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/**
 * One enquiry JustDial sent, into Leads once. An enquiry that can't be a lead — nothing to reach them by, a rule that
 * refuses it, a reseller's customer — is recorded with why and not tried again. Thrown on a failure of ours, so the
 * address answers 500 and JustDial can send it again.
 */
export async function receiveJustdial(fields: JustdialFields): Promise<Received> {
  const jdLeadId = justdialLeadId(fields);
  if (!jdLeadId) return { kind: "no-id" };
  const connection = await db.justdialConnection.findUnique({ where: { id: "default" }, select: { connectedById: true, ownerUserId: true } });
  const stamp = () => db.justdialConnection.updateMany({ where: { id: "default" }, data: { lastPushAt: new Date(), lastError: null } });
  if (await db.justdialEnquiry.findUnique({ where: { jdLeadId }, select: { jdLeadId: true } })) {
    await stamp();
    return { kind: "seen" };
  }
  const payload = leadPayloadOfJustdial(fields);
  const record = { jdLeadId, category: payload.product_interest || null };
  const note = async (outcome: string, why: string): Promise<Received> => {
    await db.justdialEnquiry.create({ data: { ...record, outcome, note: why.slice(0, 500) } }).catch((err) => {
      if (!isUniqueClash(err)) throw err;
    });
    await stamp();
    return { kind: "not-a-lead", why };
  };

  const parsed = leadPayloadSchema.safeParse(payload);
  if (!parsed.success) return note("skipped", parsed.error.issues.map((i) => i.message).join("; "));
  const p = parsed.data;
  const owner = connection?.ownerUserId ? await db.user.findFirst({ where: { id: connection.ownerUserId, active: true }, select: { id: true } }) : null;
  try {
    const result = await intakeLead(
      { id: null, name: "JustDial", sourceLabel: p.product_interest ? `JustDial · ${p.product_interest}` : "JustDial", createdById: connection?.connectedById ?? null },
      p,
      {
        ...(owner ? { ownerUserId: owner.id } : {}),
        leadTitle: `${p.product_interest || "JustDial enquiry"} — ${companyNameFor(p)}`.slice(0, 200),
        notifyTitle: "A JustDial enquiry was assigned to you",
        // Nobody here raised it: JustDial did. Incentives on leads raised aren't paid on it.
        raisedBy: null,
        path: "justdial",
        inTransaction: async (tx, made) => {
          await tx.justdialEnquiry.create({ data: { ...record, outcome: made.leadId ? "created" : "contact", leadId: made.leadId, contactId: made.contactId } });
        },
      },
    );
    if (result.status === "created" || result.status === "contact") {
      await stamp();
      return { kind: "brought" };
    }
    if (result.status === "reseller") return note("reseller", "A reseller's customer — passed to the reseller's account manager, as a website enquiry would be.");
    return note("duplicate", "Already a lead.");
  } catch (err) {
    // The same enquiry sent twice at the same moment: its lead was made by the other.
    if (isUniqueClash(err)) return { kind: "seen" };
    const full = leadCapacityError(err);
    if (full || err instanceof LeadRuleRefused) return note("refused", full ? full.message : (err as Error).message);
    await db.justdialConnection
      .updateMany({ where: { id: "default" }, data: { lastPushAt: new Date(), lastError: `An enquiry JustDial sent couldn't be brought in: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300) } })
      .catch(() => undefined);
    throw err;
  }
}
