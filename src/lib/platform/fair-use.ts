import { broadcast, clustered, onBroadcast, shared } from "@/lib/cluster/hub";
import { getSetting, setSetting } from "@/lib/platform/settings";
import { currentTenantOrNull } from "@/lib/tenancy/resolve";

/**
 * One workspace's load must not fall on the others (owner, 1 Dec 2026: "ek company ka load doosri par na pade").
 *
 * Every workspace runs in the same web processes. Its database is already fenced: a pool of its own in each process
 * (src/lib/tenancy/clients.ts) and a login with a statement timeout and a connection limit (src/lib/platform/
 * provisioner.ts). What they share is the processes' time and memory, so two things here guard that:
 *
 *   · Requests. Each workspace may make `perMinute` requests a minute (FAIR_USE_DEFAULT, or what the console sets for
 *     the platform or for one workspace; 0 is no limit). A bucket that holds half a minute's worth and fills at the
 *     limit's pace, so a burst — a page and everything it asks for, a dozen people opening the app at nine — passes,
 *     and only a sustained flood (a script, a runaway integration, a crawler with a session) is turned away, with 429
 *     and when to try again. Counted by the proxy (src/proxy.ts) for every request on a workspace's address.
 *
 *   · Heavy work: an export, an import, a part of a migration — seconds of one process's time and a file's worth of
 *     memory each. `heavyWork` lets each workspace run HEAVY_PER_WORKSPACE at a time and the process HEAVY_TOTAL; what
 *     waits is let in turn about, workspace by workspace, so one company's fifty export clicks queue behind themselves
 *     and not in front of everybody else. What waits longer than HEAVY_WAIT_MS is refused with a sentence.
 *
 * State is in memory, on globalThis (the proxy, the pages and the actions are bundled apart and must share it). With
 * several web processes (DESKZO_WEB_PROCESSES) each takes its share of the limit — the processes take requests in
 * turn — and they tell each other their counts every few seconds (src/lib/cluster/hub.ts), so the console sees the
 * whole server whichever process it asks.
 */

export const FAIR_USE_KEY = "limits.fairUse" as const;

const envInt = (name: string, fallback: number, min: number) => {
  const n = Number(process.env[name]?.trim() || NaN);
  return Number.isFinite(n) ? Math.max(min, Math.floor(n)) : fallback;
};

/** Requests a minute per workspace when the console has said nothing (TENANCY_REQUESTS_PER_MINUTE; 0 is no limit). */
export const FAIR_USE_DEFAULT = envInt("TENANCY_REQUESTS_PER_MINUTE", 3000, 0);
/** The most the console may set: higher than any real use, so "no limit" is said with 0 instead. */
export const PER_MINUTE_MAX = 1_000_000;
export const HEAVY_PER_WORKSPACE = envInt("TENANCY_HEAVY_PER_WORKSPACE", 1, 1);
export const HEAVY_TOTAL = envInt("TENANCY_HEAVY_TOTAL", 3, 1);
export const HEAVY_WAIT_MS = envInt("TENANCY_HEAVY_WAIT_MS", 45_000, 1_000);

const CONFIG_TTL_MS = 30_000;
const STATS_MS = 15 * 60_000;
const FLUSH_MS = 5_000;
/** A process's word on what it is running counts this long; a process that stopped saying anything is forgotten. */
const PEER_FRESH_MS = 3 * FLUSH_MS;
const MAX_TRACKED = 5_000;

// ─── Pure: the settings, the bucket ──────────────────────────────────────────────────────────────

export type FairUseConfig = {
  /** Requests a minute for every workspace without its own; 0 is no limit. */
  perMinute: number;
  /** Workspaces with their own, by tenant id. */
  overrides: Record<string, number>;
};

const limitValue = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= PER_MINUTE_MAX ? v : null);

/** The saved setting, read leniently: anything unreadable is the default, never an error on the way of a request. */
export function parseFairUse(raw: string | null, fallback = FAIR_USE_DEFAULT): FairUseConfig {
  let value: unknown = null;
  try {
    value = raw ? JSON.parse(raw) : null;
  } catch {
    value = null;
  }
  const v = (value && typeof value === "object" ? value : {}) as { perMinute?: unknown; overrides?: unknown };
  const overrides: Record<string, number> = {};
  if (v.overrides && typeof v.overrides === "object") {
    for (const [id, n] of Object.entries(v.overrides as Record<string, unknown>)) {
      const limit = limitValue(n);
      if (limit !== null && /^[A-Za-z0-9_-]{1,64}$/.test(id)) overrides[id] = limit;
    }
  }
  return { perMinute: limitValue(v.perMinute) ?? fallback, overrides };
}

export function limitFor(config: FairUseConfig, tenantId: string): number {
  return Object.prototype.hasOwnProperty.call(config.overrides, tenantId) ? config.overrides[tenantId] : config.perMinute;
}

export type Bucket = { tokens: number; at: number };

/**
 * One request against a bucket that holds half a minute of `perMinute` (spread over `processes`) and fills at its
 * pace. Returns the bucket after it, and when refused, how many seconds until one request would pass.
 */
export function take(bucket: Bucket | undefined, perMinute: number, processes: number, now: number): { bucket: Bucket; ok: boolean; retryAfterS: number } {
  const share = perMinute / Math.max(1, processes);
  const capacity = Math.max(1, share / 2);
  const perMs = share / 60_000;
  const tokens = bucket ? Math.min(capacity, bucket.tokens + Math.max(0, now - bucket.at) * perMs) : capacity;
  if (tokens >= 1) return { bucket: { tokens: tokens - 1, at: now }, ok: true, retryAfterS: 0 };
  return { bucket: { tokens, at: now }, ok: false, retryAfterS: Math.max(1, Math.ceil((1 - tokens) / perMs / 1000)) };
}

// ─── State ───────────────────────────────────────────────────────────────────────────────────────

/** A minute's counts for one workspace. */
export type Counts = { requests: number; refused: number; heavyRuns: number; heavyWaited: number; heavyRefused: number };
const ZERO: Counts = { requests: 0, refused: 0, heavyRuns: 0, heavyWaited: 0, heavyRefused: 0 };

type Waiter = { resolve: () => void; timer: ReturnType<typeof setTimeout> };

type FairUseState = {
  config: FairUseConfig | null;
  configAt: number;
  loading: Promise<FairUseConfig> | null;
  buckets: Map<string, Bucket>;
  /** Every process's counts, this one's included: tenant id → minute (epoch minutes) → counts. */
  stats: Map<string, Map<number, Counts>>;
  /** This process's counts not yet told to the others. */
  unsent: Map<string, Map<number, Counts>>;
  lastRefusedAt: Map<string, number>;
  heavy: { running: Map<string, number>; total: number; waiting: Map<string, Waiter[]>; order: string[] };
  /** What the other processes say they are running and holding: pid → its word. */
  peers: Map<number, { at: number; heavy: [string, number, number][] }>;
  flushing: boolean;
};

function state(): FairUseState {
  const g = globalThis as { [key: symbol]: FairUseState | undefined };
  const key = Symbol.for("deskzo.fair-use");
  if (!g[key]) {
    g[key] = {
      config: null,
      configAt: 0,
      loading: null,
      buckets: new Map(),
      stats: new Map(),
      unsent: new Map(),
      lastRefusedAt: new Map(),
      heavy: { running: new Map(), total: 0, waiting: new Map(), order: [] },
      peers: new Map(),
      flushing: false,
    };
    listen();
  }
  return g[key]!;
}

const minuteOf = (ms: number) => Math.floor(ms / 60_000);

function addTo(store: Map<string, Map<number, Counts>>, tenantId: string, minute: number, add: Partial<Counts>) {
  let byMinute = store.get(tenantId);
  if (!byMinute) {
    if (store.size >= MAX_TRACKED) {
      const oldest = store.keys().next().value;
      if (oldest !== undefined) store.delete(oldest);
    }
    byMinute = new Map();
    store.set(tenantId, byMinute);
  }
  const c = byMinute.get(minute) ?? { ...ZERO };
  for (const k of Object.keys(add) as (keyof Counts)[]) c[k] += add[k] ?? 0;
  byMinute.set(minute, c);
  // Older than the window: gone.
  const oldest = minute - STATS_MS / 60_000;
  for (const m of byMinute.keys()) if (m <= oldest) byMinute.delete(m);
}

function count(tenantId: string, add: Partial<Counts>, now = Date.now()) {
  const s = state();
  const minute = minuteOf(now);
  addTo(s.stats, tenantId, minute, add);
  if (clustered()) {
    addTo(s.unsent, tenantId, minute, add);
    scheduleFlush();
  }
}

type FlushPayload = { pid: number; at: number; counts: [string, number, Counts][]; heavy: [string, number, number][] };

function heavyNow(): [string, number, number][] {
  const h = state().heavy;
  const ids = new Set([...h.running.keys(), ...h.waiting.keys()]);
  return [...ids].map((id) => [id, h.running.get(id) ?? 0, h.waiting.get(id)?.length ?? 0]);
}

/** Tells the other processes what this one counted since last time, and what it is running. */
function flush() {
  const s = state();
  s.flushing = false;
  const counts: [string, number, Counts][] = [];
  for (const [id, byMinute] of s.unsent) for (const [m, c] of byMinute) counts.push([id, m, c]);
  s.unsent.clear();
  const heavy = heavyNow();
  if (counts.length || heavy.length) broadcast("fair-use:counts", { pid: process.pid, at: Date.now(), counts, heavy } satisfies FlushPayload);
  if (heavy.length) scheduleFlush();
}

function scheduleFlush() {
  const s = state();
  if (s.flushing) return;
  s.flushing = true;
  const timer = setTimeout(flush, FLUSH_MS);
  timer.unref?.();
}

function listen() {
  onBroadcast("fair-use:counts", (payload) => {
    const p = payload as FlushPayload;
    if (!p || typeof p.pid !== "number" || !Array.isArray(p.counts)) return;
    const s = state();
    for (const [id, m, c] of p.counts) addTo(s.stats, id, m, c);
    s.peers.set(p.pid, { at: p.at, heavy: Array.isArray(p.heavy) ? p.heavy : [] });
  });
}

/** Forgets the saved limits in every process, so the next request reads them again. */
export const forgetFairUse = shared("fair-use", () => {
  const s = state();
  s.config = null;
  s.configAt = 0;
});

/** The limits: read from the console's setting at most every CONFIG_TTL_MS. A database that can't be read keeps the last ones. */
export async function fairUseConfig(): Promise<FairUseConfig> {
  const s = state();
  if (s.config && Date.now() - s.configAt < CONFIG_TTL_MS) return s.config;
  s.loading ??= getSetting(FAIR_USE_KEY)
    .then((raw) => parseFairUse(raw))
    .catch(() => s.config ?? parseFairUse(null))
    .then((config) => {
      s.config = config;
      s.configAt = Date.now();
      return config;
    })
    .finally(() => {
      s.loading = null;
    });
  return s.loading;
}

export async function saveFairUse(config: FairUseConfig, by: string): Promise<void> {
  await setSetting(FAIR_USE_KEY, JSON.stringify(config), by);
  forgetFairUse();
}

/** How many web processes share the limit: they take requests in turn, so each takes its part. */
export function processCount(): number {
  return clustered() ? envInt("DESKZO_WEB_PROCESSES", 1, 1) : 1;
}

// ─── Requests ────────────────────────────────────────────────────────────────────────────────────

export type Admission = { ok: true } | { ok: false; retryAfterS: number; perMinute: number };

/** One request on a workspace's address: counted, and let through unless its workspace is over its limit. */
export async function admitRequest(tenantId: string, now = Date.now()): Promise<Admission> {
  const perMinute = limitFor(await fairUseConfig(), tenantId);
  if (perMinute === 0) {
    count(tenantId, { requests: 1 }, now);
    return { ok: true };
  }
  const s = state();
  const result = take(s.buckets.get(tenantId), perMinute, processCount(), now);
  if (!s.buckets.has(tenantId) && s.buckets.size >= MAX_TRACKED) {
    const oldest = s.buckets.keys().next().value;
    if (oldest !== undefined) s.buckets.delete(oldest);
  }
  s.buckets.set(tenantId, result.bucket);
  if (result.ok) {
    count(tenantId, { requests: 1 }, now);
    return { ok: true };
  }
  count(tenantId, { requests: 1, refused: 1 }, now);
  s.lastRefusedAt.set(tenantId, now);
  return { ok: false, retryAfterS: result.retryAfterS, perMinute };
}

// ─── Heavy work ──────────────────────────────────────────────────────────────────────────────────

/** Heavy work that waited its turn too long. Its message is for the person who asked. */
export class FairUseBusy extends Error {
  constructor() {
    super("Your workspace is already running an import or export. Try again in a minute, once it has finished.");
    this.name = "FairUseBusy";
  }
}

function start(tenantId: string) {
  const h = state().heavy;
  h.running.set(tenantId, (h.running.get(tenantId) ?? 0) + 1);
  h.total += 1;
}

/** Lets in whoever is next: workspace by workspace in turn, while the process has room and the workspace has a turn. */
function pump() {
  const h = state().heavy;
  let tries = h.order.length;
  while (h.total < HEAVY_TOTAL && tries > 0) {
    const id = h.order.shift()!;
    const queue = h.waiting.get(id);
    if (!queue || queue.length === 0) {
      h.waiting.delete(id);
      tries = h.order.length;
      continue;
    }
    if ((h.running.get(id) ?? 0) < HEAVY_PER_WORKSPACE) {
      const next = queue.shift()!;
      clearTimeout(next.timer);
      start(id);
      next.resolve();
      if (queue.length) h.order.push(id);
      else h.waiting.delete(id);
      tries = h.order.length;
    } else {
      h.order.push(id);
      tries -= 1;
    }
  }
}

function finish(tenantId: string) {
  const h = state().heavy;
  const n = (h.running.get(tenantId) ?? 1) - 1;
  if (n > 0) h.running.set(tenantId, n);
  else h.running.delete(tenantId);
  h.total = Math.max(0, h.total - 1);
  pump();
}

/** Waits for a turn for `tenantId`. Rejects with FairUseBusy after `waitMs`. */
export function heavyTurn(tenantId: string, waitMs = HEAVY_WAIT_MS): Promise<void> {
  const h = state().heavy;
  const queued = h.waiting.get(tenantId);
  if (!queued?.length && h.total < HEAVY_TOTAL && (h.running.get(tenantId) ?? 0) < HEAVY_PER_WORKSPACE) {
    start(tenantId);
    count(tenantId, { heavyRuns: 1 });
    return Promise.resolve();
  }
  count(tenantId, { heavyWaited: 1 });
  if (clustered()) scheduleFlush();
  return new Promise<void>((resolve, reject) => {
    const waiter: Waiter = {
      resolve: () => {
        count(tenantId, { heavyRuns: 1 });
        resolve();
      },
      timer: setTimeout(() => {
        const queue = h.waiting.get(tenantId);
        const at = queue?.indexOf(waiter) ?? -1;
        if (queue && at >= 0) queue.splice(at, 1);
        if (queue && queue.length === 0) {
          h.waiting.delete(tenantId);
          h.order = h.order.filter((id) => id !== tenantId);
        }
        count(tenantId, { heavyRefused: 1 });
        reject(new FairUseBusy());
      }, waitMs),
    };
    if (!h.waiting.has(tenantId)) {
      h.waiting.set(tenantId, []);
      h.order.push(tenantId);
    }
    h.waiting.get(tenantId)!.push(waiter);
  });
}

/** Gives back a turn `heavyTurn` gave. */
export function heavyDone(tenantId: string): void {
  finish(tenantId);
}

/**
 * Runs `work` when the current workspace has a turn for heavy work (an export, an import, a migration's part).
 * Throws FairUseBusy when the turn didn't come within HEAVY_WAIT_MS — `busyMessage` turns that into the action's error.
 * Outside a workspace (a script, a check) it simply runs.
 */
export async function heavyWork<T>(work: () => Promise<T>): Promise<T> {
  const tenant = await currentTenantOrNull();
  if (!tenant) return work();
  await heavyTurn(tenant.id);
  try {
    return await work();
  } finally {
    heavyDone(tenant.id);
  }
}

/** The sentence for an action to return when `err` is a turn that didn't come; null for anything else. */
export function busyMessage(err: unknown): string | null {
  return err instanceof FairUseBusy ? err.message : null;
}

/** An action's heavy work in the workspace's turn: a turn that didn't come is the action's `{ ok: false, error }`. */
export async function heavyAction<R>(work: () => Promise<R>): Promise<R | { ok: false; error: string }> {
  try {
    return await heavyWork(work);
  } catch (err) {
    const busy = busyMessage(err);
    if (busy !== null) return { ok: false, error: busy };
    throw err;
  }
}

// ─── For the console ─────────────────────────────────────────────────────────────────────────────

export type FairUseRow = {
  /** Its requests a minute; 0 is no limit. */
  perMinute: number;
  /** Whether that is its own rather than the platform's. */
  own: boolean;
  /** Requests in the last full minute and the one running, across the server's web processes. */
  lastMinute: number;
  requests15: number;
  /** Requests turned away in the last 15 minutes. */
  refused15: number;
  lastRefusedAt: number | null;
  heavyRunning: number;
  heavyWaiting: number;
  /** Heavy work that waited, and that gave up waiting, in the last 15 minutes. */
  heavyWaited15: number;
  heavyRefused15: number;
};

export type FairUseLimits = { perMinute: number; envDefault: number; processes: number; heavyPerWorkspace: number; heavyTotal: number; heavyWaitS: number };

/** Each workspace's requests and heavy work, for the server page's load panel. */
export async function fairUseOf(tenantIds: string[], now = Date.now()): Promise<{ limits: FairUseLimits; rows: Record<string, FairUseRow> }> {
  const config = await fairUseConfig();
  const s = state();
  const minute = minuteOf(now);
  const running = new Map<string, [number, number]>();
  const add = (id: string, r: number, w: number) => {
    const [a, b] = running.get(id) ?? [0, 0];
    running.set(id, [a + r, b + w]);
  };
  for (const [id, r, w] of heavyNow()) add(id, r, w);
  for (const [pid, word] of s.peers) {
    if (now - word.at > PEER_FRESH_MS) s.peers.delete(pid);
    else for (const [id, r, w] of word.heavy) add(id, r, w);
  }
  const rows: Record<string, FairUseRow> = {};
  for (const id of tenantIds) {
    const byMinute = s.stats.get(id);
    const total = { ...ZERO };
    let lastMinute = 0;
    for (const [m, c] of byMinute ?? []) {
      if (m <= minute - STATS_MS / 60_000) continue;
      for (const k of Object.keys(total) as (keyof Counts)[]) total[k] += c[k];
      // The minute running is part-way through: the one before it is added to it, scaled to what of it is left.
      if (m === minute) lastMinute += c.requests;
      else if (m === minute - 1) lastMinute += c.requests * (1 - (now % 60_000) / 60_000);
    }
    const [heavyRunning, heavyWaiting] = running.get(id) ?? [0, 0];
    rows[id] = {
      perMinute: limitFor(config, id),
      own: Object.prototype.hasOwnProperty.call(config.overrides, id),
      lastMinute: Math.round(lastMinute),
      requests15: total.requests,
      refused15: total.refused,
      lastRefusedAt: s.lastRefusedAt.get(id) ?? null,
      heavyRunning,
      heavyWaiting,
      heavyWaited15: total.heavyWaited,
      heavyRefused15: total.heavyRefused,
    };
  }
  return {
    limits: { perMinute: config.perMinute, envDefault: FAIR_USE_DEFAULT, processes: processCount(), heavyPerWorkspace: HEAVY_PER_WORKSPACE, heavyTotal: HEAVY_TOTAL, heavyWaitS: Math.round(HEAVY_WAIT_MS / 1000) },
    rows,
  };
}

/** Only for the check script. */
export function resetFairUse(): void {
  const s = state();
  for (const queue of s.heavy.waiting.values()) for (const w of queue) clearTimeout(w.timer);
  s.config = null;
  s.configAt = 0;
  s.buckets.clear();
  s.stats.clear();
  s.unsent.clear();
  s.lastRefusedAt.clear();
  s.heavy = { running: new Map(), total: 0, waiting: new Map(), order: [] };
  s.peers.clear();
}

/** Only for the check script: the limits as if read from the console. */
export function setFairUseForCheck(config: FairUseConfig): void {
  const s = state();
  s.config = config;
  s.configAt = Date.now() + 365 * 24 * 3_600_000;
}
