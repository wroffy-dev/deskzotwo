import { createHash, randomBytes } from "node:crypto";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { openForPlatform, sealForPlatform } from "@/lib/platform/kek";
import { siteOrigin } from "@/lib/platform/site-content";
import { directClient } from "@/lib/tenancy/direct-client";
import { WORLD_COUNTRIES } from "@/lib/geo/world-countries";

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
 * Where workspaces go (owner, 2 Dec 2026): a workspace's database is made on the server chosen when it is made —
 * by staff in the console's New workspace, or by its country (`placeCountries`: the countries whose new workspaces go
 * to a server, "*" for every country no server names). Neither, or a server that isn't READY: the CRM's own. The
 * choice is kept on the workspace (`tenants.dbServerId`) and every later step — its migrations, limits, restores,
 * closing it — acts on that server (src/lib/platform/provisioner.ts `DbAt`). Each server keeps a warm pool of its own.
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
  /** Countries whose new workspaces are made here; "*": every country no server names. */
  placeCountries: string[];
  /** A managed database's partner: the server of ours that runs its workspaces' code (app-servers.ts `setDbCodeServer`). */
  codeServerId: string | null;
  createdAt: Date;
  /** Open workspaces whose database is here, and empty databases waiting here for new ones. */
  workspaces: number;
  warmWaiting: number;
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

/**
 * Where workspaces whose database is on this server may run their code, other than the CRM's own server: on itself
 * when it is a server of ours, on its partner when it is a managed database (null: nowhere else).
 */
export function codeHomeOf(row: { id: string; adminServerId: string | null; codeServerId: string | null }): string | null {
  return row.adminServerId ? row.id : row.codeServerId;
}

/** The database servers whose workspaces' code a server of ours runs: itself, and the managed databases paired with it. */
export async function dbServersServedBy(serverId: string): Promise<string[]> {
  const paired = await controlDb().dbServer.findMany({ where: { codeServerId: serverId, adminServerId: null }, select: { id: true } });
  return [serverId, ...paired.map((p) => p.id)];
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
  placeCountries: true,
  codeServerId: true,
  createdAt: true,
} as const;

type Selected = Omit<DbServerRow, "workspaces" | "warmWaiting" | "status"> & { status: string };

async function withCounts(rows: Selected[]): Promise<DbServerRow[]> {
  const ids = rows.map((r) => r.id);
  const [tenants, warm] = await Promise.all([
    controlDb().tenant.groupBy({ by: ["dbServerId"], where: { dbServerId: { in: ids }, status: { not: "DEPROVISIONED" } }, _count: { _all: true } }),
    controlDb().warmDatabase.groupBy({ by: ["dbServerId"], where: { dbServerId: { in: ids }, claimedAt: null }, _count: { _all: true } }),
  ]);
  const count = (list: { dbServerId: string | null; _count: { _all: number } }[], id: string) => list.find((t) => t.dbServerId === id)?._count._all ?? 0;
  return rows.map((r) => ({ ...r, status: r.status as DbServerState, workspaces: count(tenants, r.id), warmWaiting: count(warm, r.id) }));
}

export async function listDbServers(): Promise<DbServerRow[]> {
  return withCounts(await controlDb().dbServer.findMany({ orderBy: { createdAt: "asc" }, select: SELECT }));
}

// ─── Finding a server from an address ────────────────────────────────────────────────────────────

const CACHE_MS = 60_000;
let addresses: { at: number; byPlace: Map<string, string> } | null = null;

/** Forgets what `dbServerOfAddress` read: after a server is enrolled or removed. */
export function forgetDbServerAddresses(): void {
  addresses = null;
}

/**
 * The database server a database address is on — by its host and port — or null: the CRM's own (or one we don't
 * know, which is acted on as before). For work that has only a workspace's address, such as its migrations.
 */
export async function dbServerOfAddress(url: string): Promise<string | null> {
  let place: string;
  try {
    const u = new URL(url);
    place = `${u.hostname}:${u.port || "5432"}`;
  } catch {
    return null;
  }
  // No control plane (an installation from before workspaces, a check suite): there are no database servers.
  if (!controlConfigured()) return null;
  if (!addresses || Date.now() - addresses.at > CACHE_MS) {
    const rows = await controlDb().dbServer.findMany({ where: { host: { not: null }, provisionerCipher: { not: null } }, select: { id: true, host: true, port: true } });
    addresses = { at: Date.now(), byPlace: new Map(rows.map((r) => [`${r.host}:${r.port ?? 5432}`, r.id])) };
  }
  return addresses.byPlace.get(place) ?? null;
}

/** A database server's provisioner address, whatever its state: for acting on workspaces already there. */
export async function dbServerAddress(id: string): Promise<string> {
  const row = await controlDb().dbServer.findUnique({ where: { id }, select: { provisionerCipher: true } });
  if (!row) throw new DbServerRefused("Its database server is gone from the CRM: add it again from the admin console, with the same server.");
  if (!row.provisionerCipher) throw new DbServerRefused("Its database server hasn't been enrolled by its agent yet.");
  return openForPlatform("db-server", row.provisionerCipher);
}

// ─── Where new workspaces go ─────────────────────────────────────────────────────────────────────

const COUNTRY_CODES = new Set(WORLD_COUNTRIES.map((c) => c.code));

/**
 * The countries whose new workspaces are made on this server, and "*" for every country no other server names. A
 * country goes to one server only: naming it here takes it from another.
 */
export async function setDbServerPlacement(id: string, countries: unknown): Promise<{ name: string; placeCountries: string[]; movedFrom: string[] }> {
  const wanted = [...new Set((Array.isArray(countries) ? countries : []).map((c) => String(c ?? "").trim().toUpperCase()).filter(Boolean))];
  for (const c of wanted) if (c !== "*" && !COUNTRY_CODES.has(c)) throw new DbServerRefused(`"${c}" isn't a country code.`);
  if (wanted.length > 60) throw new DbServerRefused("At most 60 countries on one server.");
  wanted.sort((a, b) => (a === "*" ? 1 : b === "*" ? -1 : a.localeCompare(b)));
  const db = controlDb();
  const row = await db.dbServer.findUnique({ where: { id: String(id ?? "") }, select: { id: true, name: true } });
  if (!row) throw new DbServerRefused("That database server is gone.");
  const movedFrom: string[] = [];
  await db.$transaction(async (tx) => {
    if (wanted.length) {
      const others = await tx.dbServer.findMany({ where: { id: { not: row.id }, placeCountries: { hasSome: wanted } }, select: { id: true, name: true, placeCountries: true } });
      for (const o of others) {
        movedFrom.push(o.name);
        await tx.dbServer.update({ where: { id: o.id }, data: { placeCountries: o.placeCountries.filter((c) => !wanted.includes(c)) } });
      }
    }
    await tx.dbServer.update({ where: { id: row.id }, data: { placeCountries: wanted } });
  });
  return { name: row.name, placeCountries: wanted, movedFrom };
}

/**
 * Where a new workspace from this country goes: the READY server that names the country, else the READY one with "*",
 * else null — the CRM's own. A server that isn't READY takes nobody new.
 */
export async function dbServerForCountry(country: string): Promise<string | null> {
  const code = String(country ?? "").trim().toUpperCase();
  const rows = await controlDb().dbServer.findMany({ where: { status: "READY", provisionerCipher: { not: null }, placeCountries: { hasSome: [code, "*"] } }, select: { id: true, placeCountries: true } });
  return (rows.find((r) => r.placeCountries.includes(code)) ?? rows.find((r) => r.placeCountries.includes("*")))?.id ?? null;
}

/** A server staff chose for a new workspace: it has to be READY. */
export async function readyDbServer(id: string): Promise<{ id: string; name: string }> {
  const row = await controlDb().dbServer.findUnique({ where: { id: String(id ?? "") }, select: { id: true, name: true, status: true, provisionerCipher: true } });
  if (!row) throw new DbServerRefused("That database server is gone.");
  if (row.status !== "READY" || !row.provisionerCipher) throw new DbServerRefused(`${row.name} isn't ready for workspaces: check it on its server's page in the admin console.`);
  return { id: row.id, name: row.name };
}

/** The READY servers that take new workspaces by country: each keeps a warm pool. */
export async function placingDbServers(): Promise<string[]> {
  const rows = await controlDb().dbServer.findMany({ where: { status: "READY", provisionerCipher: { not: null } }, select: { id: true, placeCountries: true } });
  return rows.filter((r) => r.placeCountries.length > 0).map((r) => r.id);
}

/** For the console's New workspace: the servers a workspace may be made on now. */
export async function dbServerChoices(): Promise<{ id: string; name: string; placeCountries: string[] }[]> {
  return controlDb().dbServer.findMany({ where: { status: "READY", provisionerCipher: { not: null } }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, placeCountries: true } });
}

/** Database servers' names by id, for the console's workspace pages. */
export async function dbServerNames(): Promise<Map<string, string>> {
  return new Map((await controlDb().dbServer.findMany({ select: { id: true, name: true } })).map((r) => [r.id, r.name]));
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
  forgetDbServerAddresses();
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
    if (/does not support SSL/i.test(text)) throw new Error(`${u.hostname} doesn't take encrypted connections: switch SSL on there.`);
    if (/certificate|self[- ]signed|Hostname\/IP|altnames|CERT_|SSL/i.test(text)) {
      throw new Error(`${u.hostname}'s certificate couldn't be checked (${text.slice(0, 160)}): give its full name as its certificate has it, such as name.postgres.database.azure.com.`);
    }
    if (/timeout|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ECONNREFUSED|Can't reach|connect/i.test(text)) {
      throw new Error(`Couldn't reach ${u.hostname}:${u.port || 5432} from the CRM's server: is the private network between the servers set up (VNet peering), and does its firewall let port ${u.port || 5432} in from here?`);
    }
    if (/password authentication failed|authentication/i.test(text)) {
      throw new Error(u.searchParams.get("sslmode") ? "Postgres there refused the login: check its admin login and password." : "Postgres there refused the login: enroll it again from the admin console.");
    }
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
  forgetDbServerAddresses();
  return { status, error };
}

// ─── A managed database (Azure Database for PostgreSQL, and the like) ────────────────────────────

/**
 * A managed Postgres as a database server (owner, 4 Dec 2026: "postgresql flexible server from azure … move there
 * workspace database"): no server of ours and no agent — staff type its address and admin login in the admin console,
 * and the CRM keeps them sealed like an enrolled server's. Its row has no `adminServerId`; that is what makes it one.
 *
 *   · Always encrypted, its certificate checked (`sslmode=verify-full`): it may be reached over the internet, so it is
 *     given by its full name as its certificate has it (name.postgres.database.azure.com), never a bare address.
 *   · Its name may not lead back into the CRM's own server (loopback, link-local such as the cloud's metadata address).
 *   · Its admin login must be allowed to create databases and roles (Azure's is). Workspaces' databases and roles are
 *     made there just as on our own servers (src/lib/platform/provisioner.ts), and moved there the same way.
 *   · Workspaces' code can't run there (no agent): it stays on the CRM's server (src/lib/platform/app-servers.ts).
 *
 * Saving again with its id changes its name or login; an empty password keeps the one it has. Its address can't
 * change while a workspace's database (or a waiting one, or an old copy) is there: their addresses name it.
 */
export type ManagedDbInput = { id?: unknown; name?: unknown; host?: unknown; port?: unknown; user?: unknown; password?: unknown };

const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const MANAGED_USER = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/** How its name is looked up; checks put their own in. */
export const managedDbHooks: { lookup: (host: string) => Promise<string[]>; cname: (host: string) => Promise<string[]> } = {
  lookup: async (host) => {
    const { lookup } = await import("node:dns/promises");
    return (await lookup(host, { all: true })).map((a) => a.address);
  },
  cname: async (host) => {
    const { resolveCname } = await import("node:dns/promises");
    return resolveCname(host);
  },
};

/**
 * Why a name can't be found, when its cloud says: an Azure server made with Private access (VNet integration) has a
 * public name that only points on to `….private.postgres.database.azure.com`, known inside the networks linked to
 * that private DNS zone and nowhere else (owner, 4 Dec 2026: pg-deskzo-5224 was one).
 */
async function notFoundWhy(host: string): Promise<string> {
  const plain = `${host} can't be found from the CRM's server: check the name (Azure › its server › Overview › Server name).`;
  const names = await managedDbHooks.cname(host).catch(() => [] as string[]);
  const inner = names.map((n) => n.toLowerCase().replace(/\.$/, "")).find((n) => /(^|\.)private\./.test(n));
  if (!inner) return plain;
  const zone = inner.slice(inner.indexOf(".") + 1);
  return `${host} was made with Private access (VNet): its name leads to ${inner}, known only inside networks linked to the private DNS zone ${zone}, and the CRM's server isn't in one. Either link that zone to the CRM server's VNet (and peer the two VNets if they differ), or make it again with Public access and let only the CRM server's public address in.`;
}

/** An address the CRM must never be sent to as a database: its own machine, link-local (metadata), nowhere. */
export function forbiddenDbAddress(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/i.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 127 || (a === 169 && b === 254) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || /^fe[89ab]/.test(v6) || v6.startsWith("ff");
}

/** Whether every address a name has is a private one (10/8, 172.16/12, 192.168/16, fc00::/7). */
const allPrivate = (ips: string[]) => ips.length > 0 && ips.every((ip) => privateIpv4(ip.replace(/^::ffff:/i, "")) || /^f[cd]/i.test(ip));

export async function saveManagedDbServer(
  input: ManagedDbInput,
  by: string,
): Promise<{ id: string; name: string; status: DbServerState; error: string | null; network: "private" | "internet"; created: boolean }> {
  const db = controlDb();
  const id = typeof input.id === "string" && input.id.trim() ? input.id.trim() : null;
  const name = String(input.name ?? "").trim().slice(0, NAME_MAX) || "Managed database";
  const host = String(input.host ?? "").trim().toLowerCase().replace(/\.$/, "");
  const port = input.port === undefined || input.port === null || input.port === "" ? 5432 : Number(input.port);
  const user = String(input.user ?? "").trim();
  let password = typeof input.password === "string" ? input.password : "";

  if (!HOSTNAME.test(host)) throw new DbServerRefused("Give its full name, such as deskzo-db.postgres.database.azure.com: a bare address can't be checked against its certificate.");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new DbServerRefused("Not a port.");
  if (!MANAGED_USER.test(user)) throw new DbServerRefused("Not a login name: letters, digits and _ only, as Azure shows it under Admin username.");
  if (/[\u0000-\u001f\u007f]/.test(password) || password.length > 256) throw new DbServerRefused("Not a password.");

  const existing = id ? await db.dbServer.findUnique({ where: { id }, select: { id: true, adminServerId: true, host: true, port: true, provisionerCipher: true } }) : null;
  if (id && !existing) throw new DbServerRefused("That database server is gone.");
  if (existing?.adminServerId) throw new DbServerRefused("That one is set up by its server's agent: it can't be changed here.");
  if (!password) {
    if (!existing?.provisionerCipher) throw new DbServerRefused("Give its admin password.");
    password = decodeURIComponent(new URL(openForPlatform("db-server", existing.provisionerCipher)).password);
  }
  if (password.length < 8) throw new DbServerRefused("Not a password: Azure's are at least 8 characters.");

  const moved = existing && (existing.host !== host || (existing.port ?? 5432) !== port);
  if (moved) {
    const [tenants, warm, copies, moves] = await Promise.all([
      db.tenant.count({ where: { dbServerId: existing.id, status: { not: "DEPROVISIONED" } } }),
      db.warmDatabase.count({ where: { dbServerId: existing.id, claimedAt: null } }),
      db.workspaceMove.count({ where: { dropServerId: existing.id, dropDbName: { not: null }, droppedAt: null } }),
      db.workspaceMove.count({ where: { status: { in: ["WAITING", "RUNNING"] }, OR: [{ fromServerId: existing.id }, { toServerId: existing.id }] } }),
    ]);
    if (tenants + warm + copies + moves > 0) throw new DbServerRefused("Workspaces' databases are there, and their addresses name it: its address can't change now. Its login and password can.");
  }
  const twin = await db.dbServer.findFirst({ where: { host, port, ...(existing ? { id: { not: existing.id } } : {}) }, select: { name: true } });
  if (twin) throw new DbServerRefused(`${twin.name} is that database already.`);

  let ips: string[];
  try {
    ips = await managedDbHooks.lookup(host);
  } catch {
    throw new DbServerRefused(await notFoundWhy(host));
  }
  if (!ips.length || ips.some(forbiddenDbAddress)) throw new DbServerRefused(`${host} leads back into the CRM's own server: not a database server.`);
  const network = allPrivate(ips) ? "private" : "internet";

  const url = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/postgres?sslmode=verify-full`;
  let status: DbServerState = "READY";
  let error: string | null = null;
  let version: string | null = null;
  try {
    version = (await probeDbServer(url)).version;
  } catch (err) {
    status = "UNREACHABLE";
    error = (err instanceof Error ? err.message : String(err)).slice(0, 400);
  }
  const now = new Date();
  const data = { name, host, port, provisionerCipher: sealForPlatform("db-server", url), status, lastError: error, checkedAt: now, ...(version ? { serverVersion: version } : {}) };
  const row = existing
    ? await db.dbServer.update({ where: { id: existing.id }, data, select: { id: true } })
    : await db.dbServer.create({ data: { ...data, enrolledAt: now, createdBy: by }, select: { id: true } });
  forgetDbServerAddresses();
  return { id: row.id, name, status, error, network, created: !existing };
}

/**
 * A database server's name, as the console and the workspaces' pages show it (owner, 4 Dec 2026: "server wgaera ka naam
 * bhi change kr paye"). Only the name: workspaces find it by its id, never by its name.
 */
export async function renameDbServer(id: string, name: unknown): Promise<{ name: string; was: string }> {
  const clean = String(name ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, NAME_MAX);
  if (clean.length < 2) throw new DbServerRefused("Give it a name of two letters or more.");
  const db = controlDb();
  const row = await db.dbServer.findUnique({ where: { id: String(id ?? "") }, select: { id: true, name: true } });
  if (!row) throw new DbServerRefused("That database server is gone.");
  const twin = await db.dbServer.findFirst({ where: { name: clean, id: { not: row.id } }, select: { id: true } });
  if (twin) throw new DbServerRefused(`Another database server is called ${clean} already.`);
  await db.dbServer.update({ where: { id: row.id }, data: { name: clean } });
  return { name: clean, was: row.name };
}

/** Connects again and records how it went. */
export async function checkDbServer(id: string): Promise<DbServerRow> {
  forgetDbServerAddresses();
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
  return (await withCounts([updated]))[0]!;
}

/**
 * Forgets a database server here — never while a workspace's database is on it. Its waiting warm databases are
 * dropped there when it can be reached, and forgotten either way. Its Postgres stays on that server, untouched.
 */
export async function removeDbServer(id: string): Promise<{ name: string }> {
  const db = controlDb();
  const row = await db.dbServer.findUnique({ where: { id: String(id ?? "") }, select: { id: true, name: true } });
  if (!row) throw new DbServerRefused("That database server is gone.");
  const holding = await db.tenant.count({ where: { dbServerId: row.id, status: { not: "DEPROVISIONED" } } });
  if (holding) {
    throw new DbServerRefused(`${holding} workspace${holding === 1 ? "'s database is" : "s' databases are"} on ${row.name}: it can't be switched off while ${holding === 1 ? "it is" : "they are"} there.`);
  }
  const moves = await db.workspaceMove.count({ where: { status: { in: ["WAITING", "RUNNING"] }, OR: [{ fromServerId: row.id }, { toServerId: row.id }] } });
  if (moves) throw new DbServerRefused(`A workspace is being moved to or from ${row.name}: wait for that to finish.`);
  const running = await db.tenant.count({ where: { appServerId: row.id, status: { not: "DEPROVISIONED" } } });
  if (running) {
    throw new DbServerRefused(`${running} workspace${running === 1 ? "'s code runs" : "s' code runs"} on ${row.name}: bring ${running === 1 ? "it" : "them"} back first (switch its code off, or pair their managed database with another server).`);
  }
  const copies = await db.workspaceMove.count({ where: { dropServerId: row.id, dropDbName: { not: null }, droppedAt: null } });
  if (copies) {
    throw new DbServerRefused(`${copies} old ${copies === 1 ? "copy of a workspace that was moved is" : "copies of workspaces that were moved are"} still on ${row.name}: remove ${copies === 1 ? "it" : "them"} on the workspace's Operations tab first.`);
  }
  const warm = await db.warmDatabase.findMany({ where: { dbServerId: row.id, claimedAt: null }, select: { id: true, dbName: true, dbRole: true } });
  if (warm.length) {
    const { dropWorkspaceDatabase } = await import("@/lib/platform/provisioner");
    for (const w of warm) await dropWorkspaceDatabase(w.dbName, w.dbRole, row.id).catch(() => {});
    await db.warmDatabase.deleteMany({ where: { id: { in: warm.map((w) => w.id) } } });
  }
  // A managed database paired with it is left as it was, its workspaces' code on the CRM's server.
  await db.$transaction(async (tx) => {
    await tx.dbServer.updateMany({ where: { codeServerId: row.id }, data: { codeServerId: null } });
    await tx.dbServer.delete({ where: { id: row.id } });
  });
  forgetDbServerAddresses();
  return { name: row.name };
}

/** A READY database server's provisioner address, for making workspace databases there. */
export async function dbServerProvisionerUrl(id: string): Promise<string> {
  const row = await controlDb().dbServer.findUnique({ where: { id }, select: { status: true, provisionerCipher: true, name: true } });
  if (!row?.provisionerCipher) throw new DbServerRefused("That database server isn't enrolled.");
  if (row.status !== "READY") throw new DbServerRefused(`${row.name} isn't reachable now: check it in the admin console first.`);
  return openForPlatform("db-server", row.provisionerCipher);
}
