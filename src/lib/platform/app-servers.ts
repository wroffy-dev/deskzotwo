import { createHmac, timingSafeEqual } from "node:crypto";
import { restoreInProgressFor } from "@/lib/backup/maintenance";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { DbServerRefused, codeHomeOf, dbServersServedBy, enrollUrl, privateIpv4 } from "@/lib/platform/db-servers";
import { openForPlatform } from "@/lib/platform/kek";
import { gateDnsOf, GATE_FRESH_MS } from "@/lib/platform/app-gate";
import { ConsoleRefused } from "@/lib/platform/refused";
import { storageBoxFor, storageBoxState } from "@/lib/storage/box";
import { activeTenants, forgetRegistry, movingTenants } from "@/lib/tenancy/registry";

/**
 * Workspaces' code on a server of ours other than the CRM's own (owner, 2 Dec 2026: "code and db dono"): a workspace
 * whose database is on a database server (src/lib/platform/db-servers.ts) can have its container run there too.
 *
 * Only there: a workspace's code runs beside its database or on the CRM's own server, never on a third one, and it
 * comes back by itself when its database is moved away (src/lib/platform/workspace-move.ts). A managed database
 * (Azure and the like) is no server of ours, so it runs nothing; paired with one of ours (`setDbCodeServer`; owner,
 * 4 Dec 2026: "code INDeskzo par, DB Azure par") its workspaces' code runs on that one instead, as if beside it
 * (db-servers.ts `codeHomeOf`).
 *
 *   · Staff allow it on a database server (`setAppServer`), then per workspace (`setWorkspaceApp`, or a move that
 *     takes the code along). Each workspace gets a port of its own there. A new workspace made on such a server gets
 *     its code there by itself once it is set up (`placeNewWorkspaceApp`; owner, 3 Dec 2026: "apne aap wahi bane").
 *   · That server's agent (the admin console's src/agent/agent.py) asks once a minute what to run
 *     (POST /api/platform/app-servers/work): its workspaces, and the settings their containers need. It signs with the
 *     provisioner's password, which only that server's root and this CRM hold — never the admin console — so a token
 *     from the console can't ask for them.
 *   · The app's image it downloads from the CRM's server, over HTTPS (the CRM server's agent writes it where Caddy
 *     serves it, behind `imageTokenOf`), and its containers reach the control plane through a relay the CRM server's
 *     agent runs on the private network, for the app servers' addresses only (deploy/db-relay.mjs).
 *   · The CRM's Caddy still takes every request, with the same certificates, and sends a workspace's to its container
 *     there while that server said within three minutes that it is healthy and on the image the CRM runs; otherwise
 *     to the main app, which serves every workspace. So nothing breaks while a server is down or behind.
 *
 * Such a server holds the platform's keys, as the CRM's own does: only a server of ours.
 *
 * What needs the CRM server's own disk stays on the main app (`MAIN_ONLY_PATHS`): backups, restores, importing and
 * deleting data. A restore of such a workspace is refused until its code is back: its containers can't see the lock.
 */

/** A server not heard from for this long serves nobody. */
export const APP_SEEN_MS = 3 * 60_000;
const PORT_FROM = 3100;
const PORT_TO = 3999;

/** Paths the HTTPS proxy always sends to the main app: what they read and write is on the CRM server's disk. */
export const MAIN_ONLY_PATHS = [
  "/api/backups",
  "/api/backups/*",
  "/settings/backups",
  "/settings/backups/*",
  "/settings/data",
  "/settings/data/*",
  "/api/legacy-import/*",
  "/api/data-import/*",
  "/api/access/geo-database",
  "/api/platform/*",
] as const;

/** What a server's agent last said about the workspaces' containers it runs. */
export type AppServerStatus = {
  /** The image it has, as the CRM server's agent names it: the first 12 characters of its id. */
  image: string | null;
  /** Its containers can reach the CRM's Postgres. */
  relay: boolean;
  error: string | null;
  /** `redeploy`: the redeploy its container was made for (agent 1.7.3+; `redeployWorkspaceApp`), or null. */
  workspaces: { id: string; port: number; image: string | null; healthy: boolean; state: string; redeploy: string | null }[];
  /** Its own HTTPS proxy (agent 1.7.1+): the addresses it serves. */
  gate: { hosts: string[] } | null;
};

export type AppServerRow = {
  id: string;
  name: string;
  enabled: boolean;
  seenAt: Date | null;
  status: AppServerStatus | null;
  /** Why it can't run workspaces' code now; null: it can. */
  problem: string | null;
  workspaces: number;
  /**
   * Its own HTTPS proxy (src/lib/platform/app-gate.ts): the public address it proved itself at and when, whether its
   * workspaces' addresses may point there now, which do on Cloudflare, and anything worth saying about them.
   */
  gate: { ip: string | null; seenAt: Date | null; ready: boolean; pointed: string[]; note: string | null };
};

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);

/** A redeploy as the agent is told it and says it back: when it was asked, in milliseconds. */
const REDEPLOY_TOKEN = /^\d{1,16}$/;
const redeployToken = (at: Date | null) => (at ? String(at.getTime()) : null);
/** Asked again sooner than this, a redeploy is refused: the last one is still being made. */
export const REDEPLOY_GAP_MS = 2 * 60_000;

function statusOf(v: unknown): AppServerStatus | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const image = (x: unknown) => (typeof x === "string" && /^[0-9a-f]{12}$/.test(x) ? x : null);
  return {
    image: image(o.image),
    relay: o.relay === true,
    error: text(o.error, 400),
    workspaces: (Array.isArray(o.workspaces) ? o.workspaces : []).slice(0, 1000).map((r) => {
      const x = (r ?? {}) as Record<string, unknown>;
      const redeploy = typeof x.redeploy === "string" && REDEPLOY_TOKEN.test(x.redeploy) ? x.redeploy : null;
      return { id: text(x.id, 64) ?? "", port: Number.isInteger(x.port) ? Number(x.port) : 0, image: image(x.image), healthy: x.healthy === true, state: text(x.state, 40) ?? "", redeploy };
    }),
    gate: gateOf(o.gate),
  };
}

function gateOf(v: unknown): AppServerStatus["gate"] {
  if (!v || typeof v !== "object") return null;
  const hosts = (v as { hosts?: unknown }).hosts;
  return { hosts: (Array.isArray(hosts) ? hosts : []).filter((h): h is string => typeof h === "string" && h.length <= 253 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)).slice(0, 1000) };
}

const APP_SELECT = { id: true, name: true, host: true, status: true, appEnabled: true, appSeenAt: true, appStatus: true, gateIp: true, gateSeenAt: true, gateDns: true } as const;
type AppSelected = {
  id: string;
  name: string;
  host: string | null;
  status: string;
  appEnabled: boolean;
  appSeenAt: Date | null;
  appStatus: unknown;
  gateIp: string | null;
  gateSeenAt: Date | null;
  gateDns: unknown;
};

const fresh = (seenAt: Date | null, now: number) => !!seenAt && now - seenAt.getTime() < APP_SEEN_MS;

function problemOf(s: AppSelected, now = Date.now()): string | null {
  if (!s.appEnabled) return `${s.name} isn't set to run workspaces' code: switch that on on its server's page in the admin console.`;
  if (!s.appSeenAt) return `${s.name}'s agent hasn't asked for work yet: update its agent, then wait a minute.`;
  if (!fresh(s.appSeenAt, now)) return `${s.name}'s agent hasn't been heard from for a few minutes.`;
  const status = statusOf(s.appStatus);
  if (status?.error) return `${s.name}: ${status.error}`;
  if (!status?.relay) return `${s.name} can't reach the CRM's Postgres yet.`;
  if (!status.image) return `${s.name} hasn't got the app's image yet.`;
  return null;
}

async function rowsOf(rows: AppSelected[]): Promise<AppServerRow[]> {
  const counts = await controlDb().tenant.groupBy({ by: ["appServerId"], where: { appServerId: { in: rows.map((r) => r.id) }, status: { not: "DEPROVISIONED" } }, _count: { _all: true } });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    enabled: r.appEnabled,
    seenAt: r.appSeenAt,
    status: statusOf(r.appStatus),
    problem: problemOf(r),
    workspaces: counts.find((c) => c.appServerId === r.id)?._count._all ?? 0,
    gate: {
      ip: r.gateIp,
      seenAt: r.gateSeenAt,
      ready: r.appEnabled && !!r.gateIp && !!r.gateSeenAt && Date.now() - r.gateSeenAt.getTime() < GATE_FRESH_MS,
      pointed: gateDnsOf(r.gateDns)?.pointed ?? [],
      note: gateDnsOf(r.gateDns)?.note ?? null,
    },
  }));
}

export async function listAppServers(): Promise<AppServerRow[]> {
  return rowsOf(await controlDb().dbServer.findMany({ orderBy: { createdAt: "asc" }, select: APP_SELECT }));
}

/**
 * The database servers whose workspaces can have their code off the CRM's server now, by id: the name of the server
 * it would run on — itself, or a managed database's partner.
 */
export async function readyAppServers(): Promise<Map<string, string>> {
  const rows = await controlDb().dbServer.findMany({ where: { appEnabled: true, status: "READY" }, select: APP_SELECT });
  const ready = new Map(rows.filter((r) => problemOf(r) === null).map((r) => [r.id, r.name]));
  if (ready.size) {
    const paired = await controlDb().dbServer.findMany({ where: { adminServerId: null, status: "READY", codeServerId: { in: [...ready.keys()] } }, select: { id: true, codeServerId: true } });
    for (const m of paired) ready.set(m.id, ready.get(m.codeServerId!)!);
  }
  return ready;
}

/**
 * Where a workspace on this database server may run its code, other than the CRM's own: that server as APP_SELECT
 * reads it, or null — then `unpaired` names a managed database without a partner.
 */
async function codeHome(dbServerId: string | null): Promise<{ server: AppSelected | null; unpaired: string | null }> {
  if (!dbServerId) return { server: null, unpaired: null };
  const db = await controlDb().dbServer.findUnique({ where: { id: dbServerId }, select: { id: true, name: true, adminServerId: true, codeServerId: true } });
  const home = db ? codeHomeOf(db) : null;
  if (!home) return { server: null, unpaired: db ? db.name : null };
  return { server: await controlDb().dbServer.findUnique({ where: { id: home }, select: APP_SELECT }), unpaired: null };
}
const unpairedWhy = (name: string) => `${name} is a managed database: pair it with a server of ours (Servers › Managed databases › Code runs on) for its workspaces' code to run there.`;

/**
 * A managed database paired with a server of ours: its workspaces' code may run there, as if their database were on
 * it — put there per workspace, by a move that takes the code along, or by itself for a new one. That server has to
 * reach the managed database over its own network (the same VNet or a peered one, with its private DNS zone linked):
 * the CRM can't check that from here. Null unpairs it. Either way, its workspaces' code on the old partner comes back
 * to the CRM's server first: nobody is cut off, the main app serves them.
 */
export async function setDbCodeServer(id: string, codeServerId: string | null): Promise<{ name: string; partner: string | null; back: number }> {
  const db = controlDb();
  const row = await db.dbServer.findUnique({ where: { id: String(id ?? "") }, select: { id: true, name: true, adminServerId: true, codeServerId: true } });
  if (!row) throw new DbServerRefused("That database server is gone.");
  if (row.adminServerId) throw new DbServerRefused(`${row.name} is a server of ours: its workspaces' code runs on it, switched on on its page.`);
  let partner: { id: string; name: string } | null = null;
  if (codeServerId) {
    const s = await db.dbServer.findUnique({ where: { id: String(codeServerId) }, select: { id: true, name: true, status: true, host: true, adminServerId: true, appEnabled: true } });
    if (!s || !s.adminServerId) throw new DbServerRefused("Pair it with a server of ours, one whose agent is enrolled.");
    if (s.status !== "READY" || !s.host || !privateIpv4(s.host)) throw new DbServerRefused(`${s.name} isn't ready as a database server yet.`);
    if (!s.appEnabled) throw new DbServerRefused(`${s.name} isn't set to run workspaces' code: switch that on on its server's page first.`);
    partner = { id: s.id, name: s.name };
  }
  if (row.codeServerId === (partner?.id ?? null)) return { name: row.name, partner: partner?.name ?? null, back: 0 };
  const back = await db.$transaction(async (tx) => {
    await tx.dbServer.update({ where: { id: row.id }, data: { codeServerId: partner?.id ?? null } });
    return (await tx.tenant.updateMany({ where: { dbServerId: row.id, appServerId: { not: null } }, data: { appServerId: null, appPort: null, appRedeployAt: null } })).count;
  });
  if (back) {
    forgetRegistry();
    const was = row.codeServerId;
    if (was) void import("@/lib/platform/app-gate").then((g) => g.syncGate(was, null, { force: true })).catch((err: unknown) => console.error("[app-gate] sync failed", err));
  }
  return { name: row.name, partner: partner?.name ?? null, back };
}

/**
 * Whether workspaces' code may run on a database server. Off: its workspaces' code goes back to the CRM's server.
 * On before the storage box is set up (owner, 3 Dec 2026): the server only gets ready — no workspace's code goes there
 * until files can travel (`setWorkspaceApp`), and a new workspace's stays on the CRM's server, the audit log says why.
 */
export async function setAppServer(id: string, on: boolean): Promise<{ name: string; back: number }> {
  const db = controlDb();
  const row = await db.dbServer.findUnique({ where: { id: String(id ?? "") }, select: { id: true, name: true, status: true, host: true, adminServerId: true } });
  if (!row) throw new DbServerRefused("That database server is gone.");
  // A managed database (db-servers.ts saveManagedDbServer) is no server of ours: nothing there could run the code.
  if (on && !row.adminServerId) throw new DbServerRefused(`${row.name} is a managed database: it holds databases only. Pair it with a server of ours (Servers › Managed databases › Code runs on) for its workspaces' code to run there.`);
  if (on && (row.status !== "READY" || !row.host || !privateIpv4(row.host))) throw new DbServerRefused(`${row.name} isn't ready as a database server yet: its workspaces' code runs beside their databases.`);
  if (!on) {
    // Its gate goes with it: nobody may be sent there first.
    const { clearGateRecords } = await import("@/lib/platform/app-gate");
    await clearGateRecords(row.id).catch((err: unknown) => {
      throw new DbServerRefused(`Its workspaces' addresses point at ${row.name} on Cloudflare and couldn't be pointed back: ${err instanceof Error ? err.message : String(err)} Try again, or delete those records by hand first.`);
    });
  }
  const back = await db.$transaction(async (tx) => {
    await tx.dbServer.update({ where: { id: row.id }, data: on ? { appEnabled: true } : { appEnabled: false, appSeenAt: null } });
    return on ? 0 : (await tx.tenant.updateMany({ where: { appServerId: row.id }, data: { appServerId: null, appPort: null } })).count;
  });
  if (back) forgetRegistry();
  return { name: row.name, back };
}

/** Refuses when files are kept on this server's own disk: code on another server couldn't read them. */
async function filesCanTravel(): Promise<void> {
  const box = await storageBoxState();
  if (!box.configured || box.error || box.mode === "filesystem") {
    throw new DbServerRefused("Set up the storage box first (Settings › Backups & logs › Storage box): files kept on the CRM server's own disk can't be read from another server.");
  }
  if (process.env.RECORDINGS_DIR?.trim()) throw new DbServerRefused("Call recordings are kept on the CRM server's own disk (RECORDINGS_DIR): move them to the storage box first.");
}

/** Where a workspace's code runs, for the console. */
export type WorkspaceAppView = {
  /** The server it runs on, when not the CRM's own. */
  here: { id: string; name: string } | null;
  /** Serving from there now. */
  serving: boolean;
  /** Why the main app is serving it meanwhile. */
  note: string | null;
  /** Its database's server can take its code now. */
  can: boolean;
  /** Why not, when its database is on another server. */
  blocked: string | null;
  /** The last redeploy staff asked for, while its code runs there: when, and whether its container has been made for it. */
  redeploy: { at: Date; done: boolean } | null;
};

export async function workspaceAppView(tenantId: string): Promise<WorkspaceAppView> {
  const t = await controlDb().tenant.findUnique({ where: { id: tenantId }, select: { dbServerId: true, appServerId: true, appPort: true, appRedeployAt: true } });
  const none: WorkspaceAppView = { here: null, serving: false, note: null, can: false, blocked: null, redeploy: null };
  if (!t?.dbServerId) return none;
  const { server, unpaired } = await codeHome(t.dbServerId);
  if (!server) return unpaired ? { ...none, blocked: unpairedWhy(unpaired) } : none;
  const problem = problemOf(server);
  if (t.appServerId !== server.id) return { ...none, can: problem === null, blocked: problem };
  const row = statusOf(server.appStatus)?.workspaces.find((w) => w.id === tenantId);
  const serving = problem === null && !!row?.healthy && row.port === t.appPort;
  const redeploy = t.appRedeployAt ? { at: t.appRedeployAt, done: !!row?.healthy && row.redeploy === redeployToken(t.appRedeployAt) } : null;
  return {
    here: { id: server.id, name: server.name },
    serving,
    note: serving ? null : (problem ?? `Its container there is ${row?.state || "not started yet"}: the CRM's server is serving it meanwhile.`),
    can: false,
    blocked: null,
    redeploy,
  };
}

/**
 * Its container on the server its code runs on, made again from scratch (owner, 4 Dec 2026: "ek ko redeploy kr ske"):
 * the same code the CRM runs — there is no other — with its settings read afresh, and nothing else touched. That
 * server's agent does it at its next look (agent 1.7.3+). Nobody is cut off: the CRM's server serves it until the new
 * container is healthy. A workspace served by the CRM's own app shares it with every other, so it has none of its own
 * to make again: a redeploy of the CRM is what updates it.
 */
export async function redeployWorkspaceApp(tenantId: string, now = new Date()): Promise<{ name: string }> {
  const db = controlDb();
  const t = await db.tenant.findUnique({ where: { id: tenantId }, select: { id: true, status: true, dbServerId: true, appServerId: true, appPort: true, appRedeployAt: true } });
  if (!t) throw new ConsoleRefused("That workspace no longer exists.");
  if (t.status === "DEPROVISIONED") throw new ConsoleRefused("It is closed.");
  if (!t.appServerId || !t.appPort || t.appServerId !== (await codeHome(t.dbServerId)).server?.id) {
    throw new ConsoleRefused("Its code runs in the CRM's own app, together with every other workspace there: redeploying the CRM is what updates it.");
  }
  const server = await db.dbServer.findUnique({ where: { id: t.appServerId }, select: APP_SELECT });
  const problem = server ? problemOf(server, now.getTime()) : "Its server is gone from the CRM.";
  if (problem) throw new ConsoleRefused(problem);
  if (t.appRedeployAt && now.getTime() - t.appRedeployAt.getTime() < REDEPLOY_GAP_MS) {
    throw new ConsoleRefused("A redeploy was asked for under two minutes ago: give that one time to finish.");
  }
  // Only while its code is still there: it may have been brought back in the same moment.
  const set = await db.tenant.updateMany({ where: { id: t.id, appServerId: t.appServerId, appPort: t.appPort }, data: { appRedeployAt: now } });
  if (!set.count) throw new ConsoleRefused("Its code has moved: look again.");
  return { name: server!.name };
}

/**
 * A workspace's code beside its database (`on`), or back on the CRM's own server. Nothing is copied and nobody is cut
 * off: the main app serves it until its container there is healthy, and again as soon as it isn't.
 */
export async function setWorkspaceApp(tenantId: string, on: boolean): Promise<{ name: string }> {
  const db = controlDb();
  const t = await db.tenant.findUnique({ where: { id: tenantId }, select: { id: true, isDefault: true, status: true, dbServerId: true, appServerId: true } });
  if (!t) throw new ConsoleRefused("That workspace no longer exists.");
  if (!on) {
    if (!t.appServerId) throw new ConsoleRefused("Its code runs on the CRM's own server already.");
    const was = await db.dbServer.findUnique({ where: { id: t.appServerId }, select: { id: true, name: true } });
    await db.tenant.update({ where: { id: t.id }, data: { appServerId: null, appPort: null, appRedeployAt: null } });
    forgetRegistry();
    // Its addresses back to the CRM's server now, not at the next look (the gate sends it to the main app meanwhile).
    if (was) void import("@/lib/platform/app-gate").then((g) => g.syncGate(was.id, null, { force: true })).catch((err: unknown) => console.error("[app-gate] sync failed", err));
    return { name: was?.name ?? "another server" };
  }
  if (t.isDefault) throw new ConsoleRefused("The first workspace is the installation's own and stays on the CRM's server.");
  if (t.status === "DEPROVISIONED") throw new ConsoleRefused("It is closed.");
  if (!t.dbServerId) throw new ConsoleRefused("Its database is on the CRM's own server: move it to another server first, with its code.");
  const { server, unpaired } = await codeHome(t.dbServerId);
  if (unpaired) throw new ConsoleRefused(unpairedWhy(unpaired));
  if (server && t.appServerId === server.id) throw new ConsoleRefused("Its code runs there already.");
  const problem = server ? problemOf(server) : "Its database server is gone from the CRM.";
  if (problem) throw new ConsoleRefused(problem);
  await filesCanTravel();
  if (!(await storageBoxFor(t.id))) throw new ConsoleRefused("It has no storage box for its files: code on another server couldn't read them.");
  if (restoreInProgressFor({ id: t.id, isDefault: t.isDefault })) throw new ConsoleRefused("It is being restored from a backup: wait for that to finish.");
  // The lowest port nobody has; two at once: the unique index refuses one, which takes the next.
  for (let attempt = 0; ; attempt++) {
    const taken = new Set((await db.tenant.findMany({ where: { appServerId: server!.id, appPort: { not: null } }, select: { appPort: true } })).map((x) => x.appPort));
    let port = PORT_FROM;
    while (taken.has(port)) port += 1;
    if (port > PORT_TO) throw new ConsoleRefused(`${server!.name} has no room for another workspace's code.`);
    try {
      // Only while its database is still there: a move may have switched it in the same moment.
      const set = await db.tenant.updateMany({ where: { id: t.id, dbServerId: t.dbServerId, status: { not: "DEPROVISIONED" } }, data: { appServerId: server!.id, appPort: port } });
      if (!set.count) throw new ConsoleRefused("Its database has moved: look again.");
      break;
    } catch (err) {
      if ((err as { code?: unknown }).code !== "P2002" || attempt >= 5) throw err;
    }
  }
  forgetRegistry();
  return { name: server!.name };
}

/**
 * A workspace just set up (src/lib/platform/provisioning.ts): its code beside its database when that server runs
 * workspaces' code. Null when it doesn't (or its database is on the CRM's own); otherwise where it went, or why not —
 * then it stays on the CRM's server, which serves it either way, and staff can put it there later (Operations).
 */
export async function placeNewWorkspaceApp(tenantId: string): Promise<{ placed: string } | { skipped: string; server: string } | null> {
  const t = await controlDb().tenant.findUnique({ where: { id: tenantId }, select: { dbServerId: true, appServerId: true, isDefault: true } });
  if (!t?.dbServerId || t.isDefault || t.appServerId) return null;
  const { server } = await codeHome(t.dbServerId);
  if (!server?.appEnabled) return null;
  try {
    return { placed: (await setWorkspaceApp(tenantId, true)).name };
  } catch (err) {
    if (err instanceof ConsoleRefused || err instanceof DbServerRefused) return { skipped: err.message, server: server.name };
    throw err;
  }
}

/** Why a workspace (or, with null, everything) can't be restored over now: code on another server can't see the restore's lock. */
export async function appElsewhere(tenantId: string | null): Promise<string | null> {
  if (!controlConfigured()) return null;
  const t = await controlDb().tenant.findFirst({ where: { ...(tenantId ? { id: tenantId } : {}), appServerId: { not: null }, status: { not: "DEPROVISIONED" } }, select: { slug: true } });
  if (!t) return null;
  return `${tenantId ? "This workspace's" : `${t.slug}'s`} code runs on another server. Bring it back to the CRM's own first (admin console › the workspace › Operations), then restore.`;
}

// ─── The agent's question ────────────────────────────────────────────────────────────────────────

/** Where the agent asks: beside where it enrolled. */
export function appWorkUrl(): string {
  return `${new URL(enrollUrl()).origin}/api/platform/app-servers/work`;
}

const passwordOf = (url: string) => decodeURIComponent(new URL(url).password);
/** What the image and its notes are served behind: made from the provisioner's password, so nobody sends it. */
export const imageTokenOf = (password: string) => createHmac("sha256", password).update("deskzo app image v1").digest("base64url");
export const signWork = (password: string, at: string, host: string, body: string) => createHmac("sha256", password).update(`deskzo app work v1\n${at}\n${host}\n${body}`).digest("base64url");

/** Set by the image, by Node or Next, or not for another server: everything else the app was given goes. */
const NOT_SENT =
  /^(PATH|HOME|HOSTNAME|PWD|OLDPWD|SHLVL|_|TERM|USER|LOGNAME|SHELL|INIT_CWD|COLOR|EDITOR|PORT|NODE|NODE_.*|YARN_.*|npm_.*|NEXT_(?!PUBLIC_).*|__.*|TURBOPACK.*|DESKZO_(ONLY_WORKSPACE|WEB_.*|WORKER|APP_SERVER|INTERNAL_API.*|CONSOLE.*)|PLATFORM_PROVISIONER_URL|TENANCY_POOLER_URL|TLS_ASK_SECRET|POSTGRES_.*|.*_TICK_SECRET|STORAGE_DIR|RECORDINGS_DIR|(BACKUP|SUPPORT|GEOIP|LOG)_DIR)$/;

export function containerEnv(env: Record<string, string | undefined> = process.env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined || NOT_SENT.test(k) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || /[\r\n\0]/.test(v)) continue;
    out[k] = v;
  }
  return out;
}

/** The names the app's own database addresses use inside the CRM's server ("postgres"), which another server doesn't know. */
export function databaseNames(env: Record<string, string | undefined> = process.env): string[] {
  const names = new Set<string>();
  for (const k of ["DATABASE_URL", "CONTROL_DATABASE_URL", "REFERENCE_DATABASE_URL", "PLATFORM_PROVISIONER_URL"]) {
    const v = env[k]?.trim();
    if (!v || !URL.canParse(v)) continue;
    const u = new URL(v);
    if (/^[a-z0-9][a-z0-9-]*$/.test(u.hostname) && u.hostname !== "localhost" && (u.port || "5432") === "5432") names.add(u.hostname);
  }
  return [...names];
}

export class AppWorkRefused extends Error {}

export type AppWork = {
  enabled: boolean;
  /**
   * `hosts`: every address that reaches it, for that server's own HTTPS proxy (agent 1.7+, its "gate"). `redeploy`:
   * the last redeploy staff asked for (`redeployWorkspaceApp`), when there was one — a new value makes its container
   * again, once (agent 1.7.3+).
   */
  workspaces: { id: string; slug: string; port: number; hosts: string[]; redeploy?: string }[];
  env: Record<string, string>;
  /** Names its containers find at the CRM server's relay. */
  databaseNames: string[];
  /** Paths the gate sends to the CRM server's main app, as the CRM server's own proxy does (`MAIN_ONLY_PATHS`). */
  mainOnly: readonly string[];
};

/** A server's agent asking what to run, saying how it stands. Throws `AppWorkRefused` for anybody else. */
export async function appWork(input: { host: string | null; at: string | null; sign: string | null; body: string; caller?: string | null }, now = Date.now()): Promise<AppWork> {
  const { host, at, sign, body } = input;
  if (!host || !privateIpv4(host) || !at || !/^\d{9,11}$/.test(at) || !sign) throw new AppWorkRefused("Not a server of ours.");
  if (Math.abs(now / 1000 - Number(at)) > 300) throw new AppWorkRefused("This server's clock is off by more than five minutes.");
  const rows = await controlDb().dbServer.findMany({ where: { host, provisionerCipher: { not: null } }, select: { ...APP_SELECT, provisionerCipher: true } });
  const row = rows.find((r) => {
    const want = Buffer.from(signWork(passwordOf(openForPlatform("db-server", r.provisionerCipher!)), at, host, body));
    const got = Buffer.from(sign);
    return want.length === got.length && timingSafeEqual(want, got);
  });
  if (!row) throw new AppWorkRefused("Not a server of ours.");
  // Its gate, from the address it asked from: after the answer, not holding it up (switched off: records go).
  const gate = () => {
    if (input.caller === undefined) return;
    void import("@/lib/platform/app-gate").then((g) => g.syncGate(row.id, input.caller ?? null, { now })).catch((err: unknown) => console.error("[app-gate] sync failed", err));
  };
  if (!row.appEnabled) {
    gate();
    return { enabled: false, workspaces: [], env: {}, databaseNames: [], mainOnly: [] };
  }
  let said: unknown;
  try {
    said = (JSON.parse(body) as { status?: unknown }).status;
  } catch {
    throw new AppWorkRefused("Send JSON.");
  }
  const status = statusOf(said);
  await controlDb().dbServer.update({ where: { id: row.id }, data: { appSeenAt: new Date(now), ...(status ? { appStatus: status } : {}) } });
  gate();
  const open = new Map([...(await activeTenants()), ...(await movingTenants())].map((t) => [t.id, t]));
  const mine = await controlDb().tenant.findMany({ where: { appServerId: row.id, dbServerId: { in: await dbServersServedBy(row.id) }, appPort: { not: null }, status: { not: "DEPROVISIONED" } }, orderBy: { createdAt: "asc" }, select: { id: true, slug: true, appPort: true, appRedeployAt: true } });
  const { hostsOf } = await import("@/lib/platform/workspace-hosts");
  return {
    enabled: true,
    workspaces: mine
      .filter((t) => open.has(t.id))
      .map((t) => {
        const redeploy = redeployToken(t.appRedeployAt);
        return { id: t.id, slug: t.slug, port: t.appPort!, hosts: hostsOf(open.get(t.id)!), ...(redeploy ? { redeploy } : {}) };
      }),
    env: containerEnv(),
    databaseNames: databaseNames(),
    mainOnly: MAIN_ONLY_PATHS,
  };
}

// ─── What the CRM server's agent routes ──────────────────────────────────────────────────────────

export type AppRoutes = {
  /** By workspace: where its code runs, and whether it is up there now and on which image. */
  byTenant: Map<string, { host: string; port: number; image: string | null; ready: boolean }>;
  /** Servers that may download the image and reach the relay. */
  servers: { host: string; token: string }[];
};

export async function appRoutes(now = Date.now()): Promise<AppRoutes> {
  const none: AppRoutes = { byTenant: new Map(), servers: [] };
  if (!controlConfigured()) return none;
  const rows = await controlDb().dbServer.findMany({ where: { appEnabled: true, host: { not: null }, provisionerCipher: { not: null } }, select: { ...APP_SELECT, provisionerCipher: true } });
  if (rows.length === 0) return none;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const byTenant: AppRoutes["byTenant"] = new Map();
  const homes = new Map((await controlDb().dbServer.findMany({ select: { id: true, adminServerId: true, codeServerId: true } })).map((d) => [d.id, codeHomeOf(d)]));
  for (const t of await controlDb().tenant.findMany({ where: { appServerId: { in: [...byId.keys()] }, appPort: { not: null } }, select: { id: true, dbServerId: true, appServerId: true, appPort: true } })) {
    const s = byId.get(t.appServerId!)!;
    if (!t.dbServerId || homes.get(t.dbServerId) !== t.appServerId || !s.host) continue;
    const row = statusOf(s.appStatus)?.workspaces.find((w) => w.id === t.id && w.port === t.appPort);
    byTenant.set(t.id, { host: s.host, port: t.appPort!, image: row?.image ?? null, ready: problemOf(s, now) === null && !!row?.healthy });
  }
  return { byTenant, servers: rows.map((r) => ({ host: r.host!, token: imageTokenOf(passwordOf(openForPlatform("db-server", r.provisionerCipher!))) })) };
}
