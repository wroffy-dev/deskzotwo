import { createHash, randomBytes } from "node:crypto";
import { controlDb } from "@/lib/platform/control-db";
import { openForPlatform, sealForPlatform } from "@/lib/platform/kek";
import { siteOrigin } from "@/lib/platform/site-content";
import { directClient } from "@/lib/tenancy/direct-client";

/**
 * Database servers of ours for workspaces' databases, besides the CRM's own (owner, 1 Dec 2026: "naya server add
 * karein aur workspace banate waqt server select kar sakein").
 *
 * How one joins, with nothing typed on the server:
 *
 *   1. The admin console, on a server whose agent reports in, asks for one (`addDbServer`): a row here, PENDING, and a
 *      one-time enrollment token (only its SHA-256 is kept), good for seven days, with this CRM's enroll address.
 *   2. The console hands both to that server's agent in its report's answer. The agent (src/agent/agent.py, the
 *      admin's) runs Postgres there, on the server's private address only, makes a login that may create databases
 *      and roles — the provisioner — with a random password kept on that server, and enrolls it: POST
 *      /api/platform/db-servers/enroll with the token, over HTTPS (`enrollDbServer`).
 *   3. This CRM connects to it as the provisioner, then keeps the address sealed under the platform key (purpose
 *      "db-server"). READY when it could connect; UNREACHABLE, with what went wrong, when it couldn't — the private
 *      network between the servers (VNet peering), its firewall — and the agent tries again each minute until the
 *      token is used or runs out. The admin console never sees the password: it goes from the agent straight here.
 *
 * Nothing places a workspace here yet: that is the next step (choosing a server when a workspace is made).
 */

export type DbServerState = "PENDING" | "READY" | "UNREACHABLE";

export type DbServerRow = {
  id: string;
  name: string;
  adminServerId: string | null;
  status: DbServerState;
  host: string | null;
  port: number | null;
  serverVersion: string | null;
  lastError: string | null;
  checkedAt: Date | null;
  enrolledAt: Date | null;
  /** While a token is out: when it stops working. */
  enrollExpiresAt: Date | null;
  createdAt: Date;
};

export class DbServerRefused extends Error {}

const TOKEN_DAYS = 7;
const TOKEN = /^dzs_[A-Za-z0-9_-]{43}$/;
const USER = /^[a-z_][a-z0-9_]{0,62}$/;
const PASSWORD = /^[A-Za-z0-9_-]{20,128}$/;
const NAME_MAX = 80;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** A private IPv4 address — 10/8, 172.16/12, 192.168/16: the servers talk over their private network only. */
export function privateIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** Where the agent enrolls: the public site's own address (www. where it has one), which src/proxy.ts lets this path through on. */
export function enrollUrl(): string {
  const u = new URL(siteOrigin());
  const local = u.hostname === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname) || u.hostname.endsWith(".localhost");
  // The bare domain may answer with a redirect, which a POST doesn't follow.
  if (!local && !u.hostname.startsWith("www.")) u.hostname = `www.${u.hostname}`;
  return `${u.origin}/api/platform/db-servers/enroll`;
}

const SELECT = {
  id: true,
  name: true,
  adminServerId: true,
  status: true,
  host: true,
  port: true,
  serverVersion: true,
  lastError: true,
  checkedAt: true,
  enrolledAt: true,
  enrollExpiresAt: true,
  createdAt: true,
} as const;

export async function listDbServers(): Promise<DbServerRow[]> {
  const rows = await controlDb().dbServer.findMany({ orderBy: { createdAt: "asc" }, select: SELECT });
  return rows.map((r) => ({ ...r, status: r.status as DbServerState }));
}

/**
 * A database server for an admin console's server, or a fresh token for one it has already — to enroll it again (its
 * Postgres was set up afresh). The token is returned this once.
 */
export async function addDbServer(input: { adminServerId: string; name: string }, by: string): Promise<{ id: string; token: string; url: string; expiresAt: Date }> {
  const adminServerId = String(input.adminServerId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(adminServerId)) throw new DbServerRefused("That isn't a server of the admin console.");
  const name = String(input.name ?? "").trim().slice(0, NAME_MAX) || "Database server";
  const token = `dzs_${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + TOKEN_DAYS * 86_400_000);
  const row = await controlDb().dbServer.upsert({
    where: { adminServerId },
    create: { adminServerId, name, enrollTokenHash: sha256(token), enrollExpiresAt: expiresAt, createdBy: by },
    update: { name, enrollTokenHash: sha256(token), enrollExpiresAt: expiresAt },
    select: { id: true },
  });
  return { id: row.id, token, url: enrollUrl(), expiresAt };
}

/** Connects as the provisioner and reads what it may do. Throws a sentence. */
export async function probeDbServer(url: string): Promise<{ version: string }> {
  const u = new URL(url);
  u.searchParams.set("connect_timeout", "5");
  const client = directClient(u.toString(), { max: 1 });
  try {
    const rows = await client.$queryRawUnsafe<{ version: string; may: boolean | null }[]>(
      "select current_setting('server_version') as version, (select rolcreatedb and rolcreaterole from pg_roles where rolname = current_user) as may",
    );
    const row = rows[0];
    if (!row) throw new Error("Postgres didn't answer.");
    if (!row.may) throw new Error("The login there may not create databases and roles.");
    return { version: String(row.version).split(" ")[0] };
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    if (/may not create/.test(text) || /didn't answer/.test(text)) throw err;
    if (/timeout|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ECONNREFUSED|Can't reach|connect/i.test(text)) {
      throw new Error(`Couldn't reach ${u.hostname}:${u.port || 5432} from the CRM's server: is the private network between the servers set up (VNet peering), and does its firewall let port ${u.port || 5432} in from here?`);
    }
    if (/password authentication failed|authentication/i.test(text)) throw new Error("Postgres there refused the login: enroll it again from the admin console.");
    throw new Error(text.slice(0, 300));
  } finally {
    await client.$disconnect().catch(() => {});
  }
}

export type EnrollInput = { token?: unknown; host?: unknown; port?: unknown; user?: unknown; password?: unknown };

/**
 * The agent enrolling its server's Postgres with the one-time token. The address is kept whether or not it could be
 * reached yet, so the agent's next try — after the private network is set up — only has to be checked; the token
 * goes once it is READY. Throws `DbServerRefused` for a token that isn't one.
 */
export async function enrollDbServer(input: EnrollInput): Promise<{ status: DbServerState; error: string | null }> {
  const token = typeof input.token === "string" ? input.token.trim() : "";
  if (!TOKEN.test(token)) throw new DbServerRefused("Not an enrollment token.");
  const db = controlDb();
  const row = await db.dbServer.findUnique({ where: { enrollTokenHash: sha256(token) }, select: { id: true, enrollExpiresAt: true } });
  if (!row || !row.enrollExpiresAt || row.enrollExpiresAt.getTime() < Date.now()) {
    throw new DbServerRefused("That enrollment token isn't valid, or it ran out: ask for a new one in the admin console.");
  }
  const host = typeof input.host === "string" ? input.host.trim() : "";
  const port = Number(input.port);
  const user = typeof input.user === "string" ? input.user.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!privateIpv4(host)) throw new DbServerRefused("The address must be the server's private one (10.x, 172.16–31.x or 192.168.x).");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new DbServerRefused("Not a port.");
  if (!USER.test(user)) throw new DbServerRefused("Not a login name.");
  if (!PASSWORD.test(password)) throw new DbServerRefused("Not a password the agent makes.");

  const url = `postgresql://${user}:${password}@${host}:${port}/postgres`;
  const now = new Date();
  let status: DbServerState = "READY";
  let error: string | null = null;
  let version: string | null = null;
  try {
    version = (await probeDbServer(url)).version;
  } catch (err) {
    status = "UNREACHABLE";
    error = (err instanceof Error ? err.message : String(err)).slice(0, 400);
  }
  await db.dbServer.update({
    where: { id: row.id },
    data: {
      host,
      port,
      provisionerCipher: sealForPlatform("db-server", url),
      status,
      lastError: error,
      checkedAt: now,
      enrolledAt: now,
      ...(version ? { serverVersion: version } : {}),
      // Used: a READY server's token goes. Until then the agent may try again with it.
      ...(status === "READY" ? { enrollTokenHash: null, enrollExpiresAt: null } : {}),
    },
  });
  return { status, error };
}

/** Connects again and records how it went. */
export async function checkDbServer(id: string): Promise<DbServerRow> {
  const db = controlDb();
  const row = await db.dbServer.findUnique({ where: { id: String(id ?? "") }, select: { id: true, provisionerCipher: true } });
  if (!row) throw new DbServerRefused("That database server is gone.");
  if (!row.provisionerCipher) throw new DbServerRefused("Its server's agent hasn't enrolled it yet.");
  let status: DbServerState = "READY";
  let error: string | null = null;
  let version: string | null = null;
  try {
    version = (await probeDbServer(openForPlatform("db-server", row.provisionerCipher))).version;
  } catch (err) {
    status = "UNREACHABLE";
    error = (err instanceof Error ? err.message : String(err)).slice(0, 400);
  }
  const updated = await db.dbServer.update({
    where: { id: row.id },
    data: { status, lastError: error, checkedAt: new Date(), ...(version ? { serverVersion: version } : {}), ...(status === "READY" ? { enrollTokenHash: null, enrollExpiresAt: null } : {}) },
    select: SELECT,
  });
  return { ...updated, status: updated.status as DbServerState };
}

/** Forgets a database server here. Its Postgres and whatever is in it stay on that server, untouched. */
export async function removeDbServer(id: string): Promise<{ name: string }> {
  const row = await controlDb().dbServer.findUnique({ where: { id: String(id ?? "") }, select: { id: true, name: true } });
  if (!row) throw new DbServerRefused("That database server is gone.");
  await controlDb().dbServer.delete({ where: { id: row.id } });
  return { name: row.name };
}

/** A READY database server's provisioner address, for making workspace databases there. */
export async function dbServerProvisionerUrl(id: string): Promise<string> {
  const row = await controlDb().dbServer.findUnique({ where: { id }, select: { status: true, provisionerCipher: true, name: true } });
  if (!row?.provisionerCipher) throw new DbServerRefused("That database server isn't enrolled.");
  if (row.status !== "READY") throw new DbServerRefused(`${row.name} isn't reachable now: check it in the admin console first.`);
  return openForPlatform("db-server", row.provisionerCipher);
}
