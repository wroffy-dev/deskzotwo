import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { directClient } from "@/lib/tenancy/direct-client";
import { sslParams } from "@/lib/tenancy/db-ssl";
import { dbServerAddress, dbServerOfAddress } from "@/lib/platform/db-servers";

/**
 * Making and removing a workspace's database on the Postgres server.
 *
 * Each workspace gets a database of its own, owned by a login role of its own:
 *
 *   · not a superuser, cannot create databases or roles — it can do exactly what the app does;
 *   · CONNECT on its database is revoked from PUBLIC, so no other workspace's role can even open it;
 *   · its password is random, and exists only inside the workspace's sealed database address;
 *   · it has limits (ROLE_LIMITS): a statement runs thirty seconds at most, waits ten for a lock, sits
 *     idle in a transaction a minute; and it opens a bounded number of connections. One workspace's
 *     runaway query or forgotten transaction cannot take the server's capacity from the others.
 *     Migrations lift them while they run (`withoutRoleLimits`); pg_dump and pg_restore lift them for
 *     their own sessions.
 *
 * The provisioner — PLATFORM_PROVISIONER_URL, a role with CREATEDB and CREATEROLE, connected to the
 * server's maintenance database — is the only thing that makes or drops them. In development it
 * falls back to DATABASE_URL's server and credentials.
 *
 * Names are generated here, never taken from input: `w_` and twelve hex characters, for both the
 * database and its role.
 *
 * Which server (owner, 2 Dec 2026): the CRM's own, or one of our database servers (src/lib/platform/db-servers.ts),
 * each with a provisioner of its own. Every function takes where to act (`DbAt`): a database server's id, null for the
 * CRM's own, or a workspace's address — whose host names its server. Left out: the CRM's own, as before.
 */

/** Where to act: a database server's id, null (the CRM's own), or a database address on the server meant. */
export type DbAt = string | null | { url: string } | { host: string; port?: number | string | null };

export type WorkspaceDatabase = { dbName: string; dbRole: string; url: string };

const NAME = /^w_[0-9a-f]{12}$/;

/** Each workspace role's limits — the environment may loosen or tighten them for a whole server. */
export const ROLE_LIMITS = {
  statementTimeoutMs: Number(process.env.TENANCY_STATEMENT_TIMEOUT_MS ?? 30_000),
  lockTimeoutMs: Number(process.env.TENANCY_LOCK_TIMEOUT_MS ?? 10_000),
  idleInTransactionMs: Number(process.env.TENANCY_IDLE_IN_TRANSACTION_MS ?? 60_000),
  connections: Number(process.env.TENANCY_ROLE_CONNECTION_LIMIT ?? 20),
};

const whole = (n: number, fallback: number) => (Number.isInteger(n) && n >= 0 ? n : fallback);

/** The limits, on one role. Its sessions pick them up as they connect. */
async function applyLimits(admin: PrismaClient, role: string): Promise<void> {
  if (!NAME.test(role)) throw new Error(`Refusing to limit "${role}": not a workspace role this platform made.`);
  await admin.$executeRawUnsafe(`ALTER ROLE "${role}" SET statement_timeout = ${whole(ROLE_LIMITS.statementTimeoutMs, 30_000)}`);
  await admin.$executeRawUnsafe(`ALTER ROLE "${role}" SET lock_timeout = ${whole(ROLE_LIMITS.lockTimeoutMs, 10_000)}`);
  await admin.$executeRawUnsafe(`ALTER ROLE "${role}" SET idle_in_transaction_session_timeout = ${whole(ROLE_LIMITS.idleInTransactionMs, 60_000)}`);
  await admin.$executeRawUnsafe(`ALTER ROLE "${role}" CONNECTION LIMIT ${whole(ROLE_LIMITS.connections, 20)}`);
}

/** For workspaces made before the limits existed, and after changing them: `platform:tenant -- limits`. */
export async function applyRoleLimits(role: string, at: DbAt = null): Promise<void> {
  await withProvisioner(at, (admin) => applyLimits(admin, role));
}

/** A role's limits as the server has them — for checks and the console. */
export async function roleLimits(role: string, at: DbAt = null): Promise<{ settings: string[]; connections: number } | null> {
  return withProvisioner(at, async (admin) => {
    const rows = await admin.$queryRaw<{ rolconfig: string[] | null; rolconnlimit: number }[]>`select rolconfig, rolconnlimit from pg_roles where rolname = ${role}`;
    return rows[0] ? { settings: rows[0].rolconfig ?? [], connections: rows[0].rolconnlimit } : null;
  });
}

/**
 * The work with the role's time limits lifted, then put back — for a migration, whose one statement
 * may rightly run for minutes on a large workspace. The connection limit stays.
 * Anything but a workspace role (the installation's own database) runs as it is.
 */
export async function withoutRoleLimits<T>(role: string | null, work: () => Promise<T>, at: DbAt = null): Promise<T> {
  if (!role || !NAME.test(role)) return work();
  await withProvisioner(at, async (admin) => {
    for (const setting of ["statement_timeout", "lock_timeout", "idle_in_transaction_session_timeout"]) {
      await admin.$executeRawUnsafe(`ALTER ROLE "${role}" SET ${setting} = 0`);
    }
  });
  try {
    return await work();
  } finally {
    await applyRoleLimits(role, at).catch((err) => console.error(`[provisioner] could not put the limits back on ${role}`, err));
  }
}

/** The database server's admin address: what makes and drops workspace databases, and reads their load (workspace-load.ts). */
export function provisionerUrl(): string {
  const configured = process.env.PLATFORM_PROVISIONER_URL?.trim();
  if (configured) return configured;
  const fallback = process.env.DATABASE_URL;
  if (!fallback) throw new Error("PLATFORM_PROVISIONER_URL is not set — see .env.example.");
  const u = new URL(fallback);
  u.pathname = "/postgres";
  u.search = "";
  return u.toString();
}

/** The provisioner's address on the server `at` names. */
export async function provisionerUrlAt(at: DbAt): Promise<string> {
  let server: string | null;
  if (at === null || typeof at === "string") server = at;
  else if ("url" in at) server = await dbServerOfAddress(at.url);
  else server = await dbServerOfAddress(`postgresql://x@${at.host}:${at.port || 5432}/x`);
  return server ? dbServerAddress(server) : provisionerUrl();
}

async function withProvisioner<T>(at: DbAt, work: (admin: PrismaClient) => Promise<T>): Promise<T> {
  return withAdmin(await provisionerUrlAt(at), work);
}

async function withAdmin<T>(provisioner: string, work: (admin: PrismaClient) => Promise<T>): Promise<T> {
  const admin = directClient(provisioner);
  try {
    return await work(admin);
  } finally {
    await admin.$disconnect();
  }
}

/** The address a workspace's app connections use: the server's, with the workspace's own role — and its SSL settings (a managed database's). */
export function workspaceUrl(provisioner: string, dbName: string, dbRole: string, password: string): string {
  const u = new URL(provisioner);
  u.username = dbRole;
  u.password = password;
  u.pathname = `/${dbName}`;
  u.search = "?schema=public";
  for (const [k, v] of sslParams(provisioner)) u.searchParams.set(k, v);
  return u.toString();
}

/** A name for a workspace database and its role that no other has. */
export function newWorkspaceDatabaseName(): string {
  return `w_${randomBytes(6).toString("hex")}`;
}

/** A new workspace database and its role, on the server `at` names (the CRM's own when left out). `name`: one written down beforehand. */
export async function createWorkspaceDatabase(at: DbAt = null, options: { name?: string } = {}): Promise<WorkspaceDatabase> {
  const name = options.name ?? newWorkspaceDatabaseName();
  if (!NAME.test(name)) throw new Error(`Refusing to make "${name}": not a workspace database name.`);
  // URL-safe and quote-free, so it goes into both the SQL literal and the address untouched.
  const password = randomBytes(24).toString("base64url");
  const provisioner = await provisionerUrlAt(at);
  await withAdmin(provisioner, async (admin) => {
    await admin.$executeRawUnsafe(`CREATE ROLE "${name}" LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`);
    await applyLimits(admin, name);
    try {
      // Postgres 16 lets a CREATEROLE role make a database owned by a role only if it may act as
      // that role; a superuser already may.
      await admin.$executeRawUnsafe(`GRANT "${name}" TO CURRENT_USER`).catch(() => {});
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}" OWNER "${name}"`);
      try {
        await ownPublicSchema(provisioner, name, name);
      } catch (err) {
        await dropDatabase(admin, name, name).catch(() => {});
        throw err;
      }
      await admin.$executeRawUnsafe(`REVOKE CONNECT, TEMPORARY ON DATABASE "${name}" FROM PUBLIC`);
    } catch (err) {
      await admin.$executeRawUnsafe(`DROP ROLE IF EXISTS "${name}"`).catch(() => {});
      throw err;
    }
  });
  return { dbName: name, dbRole: name, url: workspaceUrl(provisioner, name, name, password) };
}

/** A database or role name the recovery below may make: a plain identifier, never one of the server's own. */
const RECOVERABLE = /^[a-z_][a-z0-9_]{1,62}$/;
const SERVER_OWN = new Set(["postgres", "template0", "template1"]);

export class RecoveryRefused extends Error {}

/**
 * A workspace's database made again, for putting it back from an off-site copy onto a server that has lost
 * it (src/lib/offsite/recover.ts). Its name, role and password are the ones its sealed address holds, so
 * that address keeps working: the role is made when missing (its password set again when not), the
 * database when missing. One that exists and has tables is refused unless `replace`, which drops it first.
 */
export async function ensureWorkspaceDatabase(dbName: string, dbRole: string, password: string, options: { replace?: boolean; at?: DbAt } = {}): Promise<{ made: boolean }> {
  for (const name of [dbName, dbRole]) {
    if (!RECOVERABLE.test(name) || SERVER_OWN.has(name)) throw new RecoveryRefused(`Refusing "${name}": not a workspace database or role name.`);
  }
  const quoted = password.replace(/'/g, "''");
  const provisioner = await provisionerUrlAt(options.at ?? null);
  return withAdmin(provisioner, async (admin) => {
    const role = await admin.$queryRaw<unknown[]>`select 1 from pg_roles where rolname = ${dbRole}`;
    if (role.length === 0) await admin.$executeRawUnsafe(`CREATE ROLE "${dbRole}" LOGIN PASSWORD '${quoted}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`);
    else await admin.$executeRawUnsafe(`ALTER ROLE "${dbRole}" LOGIN PASSWORD '${quoted}'`);
    if (NAME.test(dbRole)) await applyLimits(admin, dbRole);
    await admin.$executeRawUnsafe(`GRANT "${dbRole}" TO CURRENT_USER`).catch(() => {});

    const exists = (await admin.$queryRaw<unknown[]>`select 1 from pg_database where datname = ${dbName}`).length > 0;
    if (exists) {
      const inside = directClient(adminUrlFor(provisioner, dbName), { max: 1 });
      const tables = await inside
        .$queryRaw<{ n: number }[]>`select count(*)::int as n from information_schema.tables where table_schema = 'public'`
        .finally(() => inside.$disconnect());
      if (tables[0].n > 0 && !options.replace) throw new RecoveryRefused(`The database ${dbName} already exists and has ${tables[0].n} tables. Give --replace to drop it and put the copy back in its place.`);
      if (tables[0].n > 0) await dropDatabase(admin, dbName, dbRole);
      else return { made: false };
    }
    await admin.$executeRawUnsafe(`CREATE DATABASE "${dbName}" OWNER "${dbRole}"`);
    await ownPublicSchema(provisioner, dbName, dbRole);
    await admin.$executeRawUnsafe(`REVOKE CONNECT, TEMPORARY ON DATABASE "${dbName}" FROM PUBLIC`);
    return { made: true };
  });
}

/**
 * Its `public` schema the workspace role's to create in. Postgres 15+ gives a new database's public schema to its
 * owner (pg_database_owner), so on our own servers nothing is changed. A cloud's Postgres may not: Azure Database for
 * PostgreSQL flexible server ships a template1 whose public schema belongs to its admin group, with CREATE for nobody
 * else (owner, 4 Dec 2026: a move to Azure India DB failed "permission denied for schema public"). Then it is made the
 * workspace role's — the provisioner is in that admin group and may act as the role — or, failing that, the role is
 * granted what it needs. Refused in words when neither works: no workspace is put in a database it can't change.
 */
async function ownPublicSchema(provisioner: string, dbName: string, dbRole: string): Promise<void> {
  const inside = directClient(adminUrlFor(provisioner, dbName), { max: 1 });
  try {
    // Each on its own: given a list, Postgres says yes when any one of them is held.
    const can = async () =>
      (await inside.$queryRaw<{ ok: boolean }[]>`select has_schema_privilege(${dbRole}::text, 'public', 'USAGE') and has_schema_privilege(${dbRole}::text, 'public', 'CREATE') as ok`)[0]?.ok === true;
    if (await can()) return;
    await inside.$executeRawUnsafe(`ALTER SCHEMA public OWNER TO "${dbRole}"`).catch(() => inside.$executeRawUnsafe(`GRANT USAGE, CREATE ON SCHEMA public TO "${dbRole}"`));
    if (!(await can())) throw new Error(`The new database's public schema isn't its own to create in, and the provisioner couldn't change that: give the admin login rights over the public schema in new databases.`);
  } finally {
    await inside.$disconnect();
  }
}

/** The provisioner's own address, on another database of the same server. */
function adminUrlFor(provisioner: string, dbName: string): string {
  const u = new URL(provisioner);
  u.pathname = `/${dbName}`;
  return u.toString();
}

/**
 * FORCE ends every session in it first, and refuses to start when one isn't the provisioner's to end: while autovacuum
 * works there, for a provisioner that is no superuser. Then the workspace's own sessions are ended and it is dropped
 * without: Postgres sends autovacuum away itself, and waits five seconds.
 */
async function dropDatabase(admin: PrismaClient, dbName: string, dbRole: string): Promise<void> {
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  } catch (err) {
    if (!/permission denied to terminate process/.test(String(err))) throw err;
    await admin.$queryRaw`select pg_terminate_backend(pid) from pg_stat_activity where datname = ${dbName} and usename = ${dbRole}`;
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}"`);
  }
}

/** Drops a workspace's database and its role. Refuses any name it did not make. */
export async function dropWorkspaceDatabase(dbName: string, dbRole: string, at: DbAt = null): Promise<void> {
  if (!NAME.test(dbName) || !NAME.test(dbRole)) throw new Error(`Refusing to drop "${dbName}" / "${dbRole}": not a workspace database this platform made.`);
  await withProvisioner(at, async (admin) => {
    await dropDatabase(admin, dbName, dbRole);
    await admin.$executeRawUnsafe(`DROP ROLE IF EXISTS "${dbRole}"`);
  });
}

/** Whether a workspace database exists on the server — for checks and the console. */
export async function workspaceDatabaseExists(dbName: string, at: DbAt = null): Promise<boolean> {
  return withProvisioner(at, async (admin) => (await admin.$queryRaw<unknown[]>`select 1 from pg_database where datname = ${dbName}`).length > 0);
}

// ─── A move to another server (src/lib/platform/workspace-move.ts) ───────────────────────────────

/** The major version of the Postgres there: 16, 18. */
export async function serverMajorVersion(at: DbAt = null): Promise<number> {
  return withProvisioner(at, async (admin) => {
    const rows = await admin.$queryRawUnsafe<{ n: number }[]>("select (current_setting('server_version_num')::int / 10000)::int as n");
    return Number(rows[0]!.n);
  });
}

/** How many of a workspace's sessions are in the middle of something: a query, or an open transaction. */
export async function sessionsAtWork(dbName: string, dbRole: string, at: DbAt = null): Promise<number> {
  return withProvisioner(at, async (admin) => {
    // Seeing what a role's sessions do, and ending them, needs its privileges; making the role granted them.
    await admin.$executeRawUnsafe(`GRANT "${dbRole}" TO CURRENT_USER`).catch(() => {});
    const rows = await admin.$queryRaw<{ n: number }[]>`
      select count(*)::int as n from pg_stat_activity where datname = ${dbName} and usename = ${dbRole} and state is distinct from 'idle'`;
    return rows[0]!.n;
  });
}

/**
 * Nothing can write to a workspace's database any more, in a session open now or a new one: its role's password is
 * changed, its sessions ended — and none left is checked — and what connects with the new password reads only.
 */
export async function fenceWorkspaceDatabase(dbName: string, dbRole: string, password: string, at: DbAt = null): Promise<void> {
  if (!NAME.test(dbName) || !NAME.test(dbRole)) throw new Error(`Refusing to lock "${dbName}" / "${dbRole}": not a workspace database this platform made.`);
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(password)) throw new Error("Not a password the platform makes.");
  await withProvisioner(at, async (admin) => {
    await admin.$executeRawUnsafe(`GRANT "${dbRole}" TO CURRENT_USER`).catch(() => {});
    await admin.$executeRawUnsafe(`ALTER ROLE "${dbRole}" LOGIN PASSWORD '${password}'`);
    await admin.$executeRawUnsafe(`ALTER ROLE "${dbRole}" SET default_transaction_read_only = on`);
    for (let i = 0; i < 40; i++) {
      await admin.$queryRaw`select pg_terminate_backend(pid) from pg_stat_activity where usename = ${dbRole}`;
      const left = await admin.$queryRaw<{ n: number }[]>`select count(*)::int as n from pg_stat_activity where usename = ${dbRole}`;
      if (left[0]!.n === 0) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error("Sessions in its database could not be ended.");
  });
}

/** The above undone: its password as its address has it, writing again, its limits. Safe to run when it wasn't fenced. */
export async function unfenceWorkspaceDatabase(dbRole: string, password: string, at: DbAt = null): Promise<void> {
  if (!NAME.test(dbRole)) throw new Error(`Refusing to change "${dbRole}": not a workspace role this platform made.`);
  const quoted = password.replace(/'/g, "''");
  await withProvisioner(at, async (admin) => {
    await admin.$executeRawUnsafe(`GRANT "${dbRole}" TO CURRENT_USER`).catch(() => {});
    await admin.$executeRawUnsafe(`ALTER ROLE "${dbRole}" LOGIN PASSWORD '${quoted}'`);
    await admin.$executeRawUnsafe(`ALTER ROLE "${dbRole}" RESET default_transaction_read_only`);
    await applyLimits(admin, dbRole);
    // A session that connected while it was locked reads only: it goes, so the next one writes.
    await admin.$queryRaw`select pg_terminate_backend(pid) from pg_stat_activity where usename = ${dbRole}`;
  });
}

/** An old copy's role can't sign in at all. */
export async function retireWorkspaceRole(dbRole: string, at: DbAt = null): Promise<void> {
  if (!NAME.test(dbRole)) throw new Error(`Refusing to change "${dbRole}": not a workspace role this platform made.`);
  await withProvisioner(at, async (admin) => {
    await admin.$executeRawUnsafe(`ALTER ROLE "${dbRole}" NOLOGIN`);
    await admin.$queryRaw`select pg_terminate_backend(pid) from pg_stat_activity where usename = ${dbRole}`;
  });
}
