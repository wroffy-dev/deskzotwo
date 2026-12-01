import { Prisma, type PrismaClient } from "@prisma/client";
import { MILLI } from "@/lib/ai/catalogue";
import { monthOf } from "@/lib/ai/credits";
import { parseEntitlements } from "@/lib/entitlements";
import { controlConfigured, controlDb } from "@/lib/platform/control-db";
import { fairUseOf, type FairUseLimits, type FairUseRow } from "@/lib/platform/fair-use";
import { provisionerUrl } from "@/lib/platform/provisioner";
import { directClient } from "@/lib/tenancy/direct-client";
import { activeTenants } from "@/lib/tenancy/registry";
import type { Tenant } from "@/lib/tenancy/state";

/**
 * How hard each workspace is working its database, live, for the admin console's server page (owner, 1 Dec 2026: "we
 * can see the load of every workspace also how much its consuming and i want this data live").
 *
 * Every workspace runs in the same processes, so its CPU and memory can't be told apart; its database is its own, and
 * Postgres counts the work done in each (`pg_stat_database`, `pg_stat_activity`). Two readings a few seconds apart give
 * the rates: how long its database was busy (Postgres 14+), transactions, rows read and written, and how much was
 * served from memory. This counts the app, the worker and the scheduler alike, and adds nothing to a customer's
 * request: the counters are Postgres's own.
 *
 * Read on demand — one reading per server, however many consoles ask (at most one each SAMPLE_MS), and none while
 * nobody watches. The readings of the last HISTORY_MS are kept in this process for the trend lines. Each database
 * server is read once over one connection: the provisioner's, which sees every workspace's sessions; a workspace on
 * another server is read with its own address, which may hide what other roles' sessions are doing.
 */

const SAMPLE_MS = 4_000;
const HISTORY_MS = 15 * 60_000;
const SIZES_MS = 5 * 60_000;
const CONSUMPTION_MS = 60_000;

/** One database's counters, as Postgres keeps them (since its last statistics reset). */
export type DbCounters = {
  /** Milliseconds spent running statements (Postgres 14+); null before that. */
  activeMs: number | null;
  xacts: number;
  rowsRead: number;
  rowsWritten: number;
  blocksRead: number;
  blocksHit: number;
};

/** What one database did between two readings, per second. */
export type DbRates = {
  /** Share of the interval its database spent running statements: 100 is one connection busy the whole time. */
  busyPct: number | null;
  xactsPerSec: number;
  rowsReadPerSec: number;
  rowsWrittenPerSec: number;
  /** Blocks found in memory, of those asked for; null when nothing was asked. */
  cacheHitPct: number | null;
};

export type LoadPoint = { at: number; busyPct: number | null; xactsPerSec: number };

export type WorkspaceLoadRow = {
  id: string;
  slug: string;
  name: string;
  rates: DbRates | null;
  /** Its part of every workspace's busy time (or, before Postgres 14, transactions) in the last interval. */
  sharePct: number | null;
  connections: number;
  /** Running a statement now; null when the database server doesn't show other roles' sessions. */
  activeQueries: number | null;
  /** Its database's size, read every five minutes. */
  dbBytes: number | null;
  /** Its files and database together as last measured (src/lib/storage/quota.ts), and its plan's limit. */
  storageUsedBytes: number | null;
  storageLimitMb: number | null;
  /** AI credits used this month on its clock, and what its plans allow (null: no limit). */
  aiCreditsUsed: number | null;
  aiCreditsAllowed: number | null;
  history: LoadPoint[];
  /** Its requests and heavy work against its limits (src/lib/platform/fair-use.ts); null when they couldn't be read. */
  fairUse: FairUseRow | null;
  /** Why its database couldn't be read. */
  error: string | null;
};

export type WorkspaceLoad = {
  at: Date;
  /** Between this reading and the one before; null on the first, when there are no rates yet. */
  intervalMs: number | null;
  /** Whether busy time is counted (Postgres 14+). */
  busyCounted: boolean;
  rows: WorkspaceLoadRow[];
  totals: { busyPct: number | null; xactsPerSec: number | null; connections: number; activeQueries: number | null; dbBytes: number | null };
  /** The database servers' connection limits and use, for headroom. */
  servers: { label: string; connections: number; maxConnections: number | null; version: string | null; error: string | null }[];
  /** The platform's limits on each workspace (src/lib/platform/fair-use.ts); null when they couldn't be read. */
  limits: FairUseLimits | null;
};

// ─── Pure: rates between two readings ────────────────────────────────────────────────────────────

const round = (n: number, places = 1) => Math.round(n * 10 ** places) / 10 ** places;

/**
 * The rates between two readings `ms` apart. Null when a counter went backwards (statistics reset, database
 * recreated) or no time passed: nothing can be said about that interval.
 */
export function ratesBetween(before: DbCounters, after: DbCounters, ms: number): DbRates | null {
  if (!(ms > 0)) return null;
  const d = (a: number, b: number) => a - b;
  const deltas = [d(after.xacts, before.xacts), d(after.rowsRead, before.rowsRead), d(after.rowsWritten, before.rowsWritten), d(after.blocksRead, before.blocksRead), d(after.blocksHit, before.blocksHit)];
  if (deltas.some((x) => x < 0)) return null;
  const [xacts, rowsRead, rowsWritten, blocksRead, blocksHit] = deltas;
  const sec = ms / 1000;
  let busyPct: number | null = null;
  if (after.activeMs !== null && before.activeMs !== null) {
    const busy = after.activeMs - before.activeMs;
    if (busy < 0) return null;
    busyPct = round((busy / ms) * 100);
  }
  const asked = blocksRead + blocksHit;
  return {
    busyPct,
    xactsPerSec: round(xacts / sec),
    rowsReadPerSec: round(rowsRead / sec),
    rowsWrittenPerSec: round(rowsWritten / sec),
    cacheHitPct: asked > 0 ? round((blocksHit / asked) * 100) : null,
  };
}

/** Each row's part of the whole: by busy time when counted, else by transactions. Null when nothing was done. */
export function sharesOf(rates: (DbRates | null)[]): (number | null)[] {
  const busyCounted = rates.some((r) => r?.busyPct !== null && r?.busyPct !== undefined);
  const value = (r: DbRates | null) => (r ? (busyCounted ? (r.busyPct ?? 0) : r.xactsPerSec) : 0);
  const total = rates.reduce((sum, r) => sum + value(r), 0);
  return rates.map((r) => (r && total > 0 ? round((value(r) / total) * 100) : null));
}

/** The points of the last HISTORY_MS, the newest added. */
export function withPoint(history: LoadPoint[], point: LoadPoint): LoadPoint[] {
  return [...history.filter((p) => p.at > point.at - HISTORY_MS && p.at < point.at), point];
}

// ─── Reading the servers ─────────────────────────────────────────────────────────────────────────

type ServerReading = {
  label: string;
  at: number;
  counters: Map<string, DbCounters & { connections: number }>;
  active: Map<string, number> | null;
  connections: number;
  maxConnections: number | null;
  version: string | null;
  busyCounted: boolean;
  error: string | null;
};

type LoadState = {
  clients: Map<string, { client: PrismaClient; url: string }>;
  last: { at: number; counters: Map<string, DbCounters> } | null;
  history: Map<string, LoadPoint[]>;
  sizes: { at: number; bytes: Map<string, number> } | null;
  consumption: { at: number; byTenant: Map<string, { storageUsedBytes: number; storageLimitMb: number | null; aiUsed: number | null; aiAllowed: number | null }> } | null;
  result: WorkspaceLoad | null;
  reading: Promise<WorkspaceLoad> | null;
};

const g = globalThis as unknown as { __workspaceLoad?: LoadState };
const state = (): LoadState => (g.__workspaceLoad ??= { clients: new Map(), last: null, history: new Map(), sizes: null, consumption: null, result: null, reading: null });

const num = (v: unknown): number => (typeof v === "bigint" ? Number(v) : typeof v === "number" ? v : Number(v ?? 0) || 0);
const why = (err: unknown) => (err instanceof Error ? err.message.split("\n")[0] : String(err)).slice(0, 200);

/** Where a database lives — "host:port" — and its name. Never the address itself: that carries a password. */
function placeOf(url: string): { server: string; db: string } {
  const u = new URL(url);
  return { server: `${u.hostname}:${u.port || "5432"}`, db: decodeURIComponent(u.pathname.replace(/^\//, "")) };
}

/** One connection per database server, kept between readings; its pool closes it after 30 s idle. */
function clientFor(server: string, url: string): PrismaClient {
  const clients = state().clients;
  const known = clients.get(server);
  if (known && known.url === url) return known.client;
  if (known) void known.client.$disconnect().catch(() => {});
  const client = directClient(url, { max: 1 });
  clients.set(server, { client, url });
  return client;
}

async function readServer(server: string, url: string, dbs: string[]): Promise<ServerReading> {
  const at = Date.now();
  const base: ServerReading = { label: server, at, counters: new Map(), active: null, connections: 0, maxConnections: null, version: null, busyCounted: false, error: null };
  try {
    const db = clientFor(server, url);
    const [info] = await db.$queryRaw<{ version: string; vnum: number; max: string; seesAll: boolean }[]>`
      SELECT current_setting('server_version') AS version, current_setting('server_version_num')::int AS vnum,
             current_setting('max_connections') AS max,
             (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) OR pg_has_role(current_user, 'pg_read_all_stats', 'MEMBER') AS "seesAll"`;
    const busyCounted = num(info.vnum) >= 140000;
    // active_time is Postgres 14's; before that the column doesn't exist.
    const stats = await db.$queryRaw<Record<string, unknown>[]>`
      SELECT datname, numbackends, xact_commit + xact_rollback AS xacts, tup_returned + tup_fetched AS rows_read,
             tup_inserted + tup_updated + tup_deleted AS rows_written, blks_read, blks_hit
             ${Prisma.raw(busyCounted ? ", active_time" : "")}
        FROM pg_stat_database WHERE datname = ANY(${dbs}::text[])`;
    for (const r of stats)
      base.counters.set(String(r.datname), {
        activeMs: busyCounted ? num(r.active_time) : null,
        xacts: num(r.xacts),
        rowsRead: num(r.rows_read),
        rowsWritten: num(r.rows_written),
        blocksRead: num(r.blks_read),
        blocksHit: num(r.blks_hit),
        connections: num(r.numbackends),
      });
    const [all] = await db.$queryRaw<{ n: unknown }[]>`SELECT count(*) AS n FROM pg_stat_activity WHERE backend_type = 'client backend'`;
    base.connections = num(all.n);
    if (info.seesAll) {
      const active = await db.$queryRaw<{ datname: string; n: unknown }[]>`
        SELECT datname, count(*) AS n FROM pg_stat_activity
         WHERE backend_type = 'client backend' AND state = 'active' AND pid <> pg_backend_pid() AND datname = ANY(${dbs}::text[])
         GROUP BY datname`;
      base.active = new Map(active.map((r) => [r.datname, num(r.n)]));
    }
    return { ...base, maxConnections: Number(info.max) || null, version: info.version, busyCounted };
  } catch (err) {
    return { ...base, error: why(err) };
  }
}

/** Database sizes, every SIZES_MS: `pg_database_size` reads every file of each database, so not every few seconds. */
async function sizesOf(groups: Map<string, { url: string; dbs: string[] }>): Promise<Map<string, number>> {
  const s = state();
  if (s.sizes && Date.now() - s.sizes.at < SIZES_MS) return s.sizes.bytes;
  const bytes = new Map<string, number>();
  for (const [server, { url, dbs }] of groups) {
    try {
      const rows = await clientFor(server, url).$queryRaw<{ datname: string; n: unknown }[]>`
        SELECT datname, pg_database_size(datname) AS n FROM pg_database WHERE datname = ANY(${dbs}::text[])`;
      for (const r of rows) bytes.set(`${server}/${r.datname}`, num(r.n));
    } catch {
      // Sizes stay unknown; the rates are read on their own.
    }
  }
  s.sizes = { at: Date.now(), bytes };
  return bytes;
}

/** Storage as last measured and AI credits this month, from the control database, every minute. */
async function consumptionOf(tenants: Tenant[]): Promise<NonNullable<LoadState["consumption"]>["byTenant"]> {
  const s = state();
  if (s.consumption && Date.now() - s.consumption.at < CONSUMPTION_MS) return s.consumption.byTenant;
  const byTenant: NonNullable<LoadState["consumption"]>["byTenant"] = new Map();
  if (controlConfigured()) {
    const ids = tenants.filter((t) => t.source === "control").map((t) => t.id);
    const control = controlDb();
    const [rows, months] = await Promise.all([
      control.tenant.findMany({ where: { id: { in: ids } }, select: { id: true, storageUsedBytes: true, entitlements: true } }),
      control.aiCreditMonth.findMany({
        where: { tenantId: { in: ids }, month: { gte: new Date(Date.now() - 40 * 86_400_000) } },
        select: { tenantId: true, month: true, allowance: true, allowanceUsed: true, packsUsed: true, overdraft: true },
      }),
    ]);
    const byId = new Map(tenants.map((t) => [t.id, t]));
    for (const r of rows) {
      const tenant = byId.get(r.id);
      const thisMonth = tenant ? monthOf(tenant).date.getTime() : null;
      const m = months.find((x) => x.tenantId === r.id && x.month.getTime() === thisMonth);
      const limit = parseEntitlements(r.entitlements).storageMb;
      byTenant.set(r.id, {
        storageUsedBytes: Number(r.storageUsedBytes),
        storageLimitMb: typeof limit === "number" ? limit : null,
        aiUsed: m ? Math.floor((m.allowanceUsed + m.packsUsed + m.overdraft) / MILLI) : 0,
        aiAllowed: m?.allowance === null || m?.allowance === undefined ? null : Math.floor(m.allowance / MILLI),
      });
    }
  }
  s.consumption = { at: Date.now(), byTenant };
  return byTenant;
}

async function read(): Promise<WorkspaceLoad> {
  const s = state();
  const tenants = await activeTenants();
  let admin: string | null = null;
  try {
    admin = provisionerUrl();
  } catch {
    // No provisioner address: each server is read with a workspace's own.
  }
  const adminServer = admin ? placeOf(admin).server : null;
  const places = new Map<string, { server: string; db: string } | null>();
  const groups = new Map<string, { url: string; dbs: string[] }>();
  for (const t of tenants) {
    let place: { server: string; db: string } | null = null;
    try {
      place = placeOf(t.dbUrl);
    } catch {
      // An address that doesn't parse: shown as unreadable below.
    }
    places.set(t.id, place);
    if (!place) continue;
    const group = groups.get(place.server) ?? { url: place.server === adminServer && admin ? admin : t.dbUrl, dbs: [] };
    if (!group.dbs.includes(place.db)) group.dbs.push(place.db);
    groups.set(place.server, group);
  }

  const [readings, sizes, consumption] = await Promise.all([
    Promise.all([...groups].map(([server, { url, dbs }]) => readServer(server, url, dbs))),
    sizesOf(groups),
    consumptionOf(tenants).catch(() => new Map() as Awaited<ReturnType<typeof consumptionOf>>),
  ]);
  const byServer = new Map(readings.map((r) => [r.label, r]));
  const at = Date.now();
  const before = s.last;
  const counters = new Map<string, DbCounters>();
  const busyCounted = readings.some((r) => r.busyCounted);

  const draft = tenants.map((t) => {
    const place = places.get(t.id);
    const reading = place ? byServer.get(place.server) : undefined;
    const key = place ? `${place.server}/${place.db}` : "";
    const c = reading?.counters.get(place?.db ?? "");
    if (c) counters.set(key, c);
    const prev = before?.counters.get(key);
    const rates = c && prev && before ? ratesBetween(prev, c, reading!.at - before.at) : null;
    const use = consumption.get(t.id);
    const error = !place ? "Its database address can't be read." : reading?.error ? `Its database server didn't answer: ${reading.error}` : !c ? "Its database isn't on its server." : null;
    return {
      id: t.id,
      slug: t.slug,
      name: t.name,
      rates,
      connections: c?.connections ?? 0,
      activeQueries: reading?.active ? (reading.active.get(place?.db ?? "") ?? 0) : null,
      dbBytes: sizes.get(key) ?? null,
      storageUsedBytes: use?.storageUsedBytes ?? null,
      storageLimitMb: use?.storageLimitMb ?? null,
      aiCreditsUsed: use?.aiUsed ?? null,
      aiCreditsAllowed: use?.aiAllowed ?? null,
      error,
    };
  });

  const shares = sharesOf(draft.map((d) => d.rates));
  const history = new Map<string, LoadPoint[]>();
  const rows: WorkspaceLoadRow[] = draft.map((d, i) => {
    const points = d.rates ? withPoint(s.history.get(d.id) ?? [], { at, busyPct: d.rates.busyPct, xactsPerSec: d.rates.xactsPerSec }) : (s.history.get(d.id) ?? []).filter((p) => p.at > at - HISTORY_MS);
    history.set(d.id, points);
    return { ...d, sharePct: shares[i], history: points, fairUse: null };
  });
  // Heaviest first: by share, then by connections, then by name.
  rows.sort((a, b) => (b.sharePct ?? -1) - (a.sharePct ?? -1) || b.connections - a.connections || a.name.localeCompare(b.name));

  s.last = { at, counters };
  s.history = history;
  const sum = (values: (number | null)[]) => (values.some((v) => v !== null) ? round(values.reduce<number>((a, v) => a + (v ?? 0), 0)) : null);
  return {
    at: new Date(at),
    intervalMs: before ? at - before.at : null,
    busyCounted,
    rows,
    totals: {
      busyPct: busyCounted ? sum(rows.map((r) => r.rates?.busyPct ?? null)) : null,
      xactsPerSec: sum(rows.map((r) => r.rates?.xactsPerSec ?? null)),
      connections: rows.reduce((a, r) => a + r.connections, 0),
      activeQueries: sum(rows.map((r) => r.activeQueries)),
      dbBytes: sum(rows.map((r) => r.dbBytes)),
    },
    servers: readings.map((r) => ({ label: r.label, connections: r.connections, maxConnections: r.maxConnections, version: r.version, error: r.error })),
    limits: null,
  };
}

/** The database reading with each workspace's requests and heavy work as they are now — in this process's memory, so read every time. */
async function withFairUse(load: WorkspaceLoad): Promise<WorkspaceLoad> {
  try {
    const fair = await fairUseOf(load.rows.map((r) => r.id));
    return { ...load, limits: fair.limits, rows: load.rows.map((r) => ({ ...r, fairUse: fair.rows[r.id] ?? null })) };
  } catch {
    return load;
  }
}

/**
 * Every open workspace's database load now, heaviest first, with its trend over the last 15 minutes and what it
 * uses. A reading less than SAMPLE_MS old is shared; the first one has no rates yet (they need two).
 */
export async function workspaceLoad(): Promise<WorkspaceLoad> {
  const s = state();
  if (s.result && Date.now() - s.result.at.getTime() < SAMPLE_MS) return withFairUse(s.result);
  s.reading ??= read()
    .then((result) => (s.result = result))
    .finally(() => {
      s.reading = null;
    });
  return withFairUse(await s.reading);
}
