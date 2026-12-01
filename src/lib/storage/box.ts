import { KeptByStore, openAzureWithKey, openStore, OffsiteError, type OffsiteStore, type S3Config } from "@/lib/offsite/store";
import { movingStore, routedStore } from "@/lib/storage/move-engine";

/**
 * The storage box (owner, 13 Nov 2026: "deskzo k saare pdf and doc vhi pr save ho naa ki vm mein"): one Azure Blob
 * container that holds every file Deskzo keeps — documents, attachments, photos, call recordings, backups and logs —
 * so neither the server's disk nor its database carries them.
 *
 * Set in the platform console (owner, 24 Nov 2026: "ye saas admin me option add kr do whi se add ho jaye") — Settings ›
 * Backups & logs › Storage box: the connection string, sealed under the platform key and never shown back, and the
 * container (`storage.connection`, `storage.container` — src/actions/platform/console-storage.ts). What the console
 * saves comes first. Without it, the server's environment, as before:
 *
 *   STORAGE_AZURE_CONNECTION_STRING   the storage account's connection string (Azure portal › Storage account ›
 *                                     Access keys). Its key never leaves the server: each request carries a
 *                                     container SAS signed with it for the hour (src/lib/offsite/store.ts).
 *   STORAGE_AZURE_CONTAINER           the container, "deskzo" unless set. Private — no anonymous access.
 *   or, instead of the two above,
 *   STORAGE_AZURE_CONTAINER_URL       https://<account>.blob.core.windows.net/<container>
 *   STORAGE_AZURE_SAS                 a SAS token on it with read, add, create, write, delete and list
 *
 *   STORAGE_DIR                       a folder instead of Azure — the check suite, and a server being tried out
 *   STORAGE_PREFIX                    a folder inside the container for this installation ("" unless set). Tidiness
 *                                     only, never isolation (security audit round three, 14 Nov 2026): a SAS or
 *                                     account key opens the whole container whatever the prefix, so a staging
 *                                     server that shares production's container can read and delete production's
 *                                     files. Give every environment its own container — better, its own storage
 *                                     account — and its own PLATFORM_MASTER_KEY.
 *
 * None set: there is no box, and every file stays where it always was — nothing changes until one is.
 *
 * What lives where inside it:
 *
 *   workspaces/<workspace id>/files/<kind>/<yyyy-mm>/<id>   documents, attachments and photos (src/lib/storage/files.ts)
 *   workspaces/<workspace id>/recordings/…                  call recordings (src/lib/calls/recordings.ts)
 *   offsite/…                                               backups and archived logs, when the console sets no
 *                                                           off-site store of its own (src/lib/offsite/config.ts)
 *   support/…                                               support requests' attachments (src/lib/support/storage.ts)
 */

export type BoxMode = "azure" | "s3" | "filesystem";

export type BoxSource = "console" | "environment";

let cached: {
  signature: string;
  store: OffsiteStore | null;
  server: OffsiteStore | null;
  routes: ReadonlyMap<string, OffsiteStore>;
  mode: BoxMode | null;
  error: string | null;
  source: BoxSource | null;
} | null = null;

/**
 * A box saved in the console: an Azure container (its connection string, `storage.connection`, and `storage.container`)
 * or a bucket on S3-compatible storage — Cloudflare R2, AWS S3, Wasabi (`storage.provider` "s3", its address in
 * `storage.s3`, its secret access key in `storage.s3Secret`).
 */
export type SavedBox = { kind: "azure"; connection: string; container: string } | { kind: "s3"; config: S3Config; secret: string };

/**
 * A move of the box to another store (src/lib/storage/move.ts), as `storage.move` keeps it. While it is active
 * (waiting, copying, failed or cancelling) the box is both stores at once (`movingStore`): going forward, new files go
 * to the new store and reads look there first, then in the old; cancelling, the other way round.
 */
export type MoveStatus = "waiting" | "copying" | "failed" | "cancelling" | "done" | "cancelled";
export type MoveState = {
  id: string;
  status: MoveStatus;
  /** The stores' labels, never a key. */
  from: string;
  to: string;
  by: string;
  startedAt: string;
  /** When the status last changed: the worker waits 90 s after it before copying, until every process has seen it. */
  changedAt: string;
  finishedAt: string | null;
  pass: number;
  total: number;
  done: number;
  copied: number;
  bytes: number;
  failed: number;
  error: string | null;
};
export const MOVE_ACTIVE: readonly MoveStatus[] = ["waiting", "copying", "failed", "cancelling"];
/** Whether a move is going back to the old box: cancelling, or a cancel that failed (its pass is negative). */
export const movingBack = (m: Pick<MoveState, "status" | "pass">) => m.status === "cancelling" || (m.status === "failed" && m.pass < 0);

/**
 * A workspace's own store (owner, 1 Dec 2026, phase 3: "workspace wise"): its `workspaces/<id>/` folder kept in a
 * bucket or container of its own instead of the server's box, under the same keys. Kept as the platform setting
 * `storage.workspace.<id>`, its secret sealed under the workspace's own key ("storage-secret"), so it opens only as
 * that workspace's. `active` null: the server's box. A move of its files to another store, or back to the server's
 * box (`next` "server"), runs as the box's own does (src/lib/storage/workspace-stores.ts).
 */
export const WORKSPACE_STORE_KEY = "storage.workspace.";
export type WorkspaceTarget = SavedBox | "server";
export type WorkspaceStore = { tenantId: string; active: SavedBox | null; next: WorkspaceTarget | null; move: MoveState | null; error: string | null };
type SealedBox = { kind: "azure"; container: string; connection: string } | { kind: "s3"; config: S3Config; secret: string };
type StoredWorkspace = { active: SealedBox | null; next: SealedBox | "server" | null; move: MoveState | null };

/** A workspace's store as its setting's value: the secret sealed under the workspace's key. */
export async function encodeWorkspaceStore(entry: Omit<WorkspaceStore, "error">): Promise<string> {
  const { sealForTenant } = await import("@/lib/platform/kek");
  const seal = (b: SavedBox): SealedBox =>
    b.kind === "azure"
      ? { kind: "azure", container: b.container, connection: sealForTenant(entry.tenantId, "storage-secret", b.connection) }
      : { kind: "s3", config: b.config, secret: sealForTenant(entry.tenantId, "storage-secret", b.secret) };
  const stored: StoredWorkspace = { active: entry.active && seal(entry.active), next: entry.next === "server" ? "server" : entry.next && seal(entry.next), move: entry.move };
  return JSON.stringify(stored);
}

async function decodeWorkspaceStore(tenantId: string, raw: string | null): Promise<WorkspaceStore> {
  const { openForTenant } = await import("@/lib/platform/kek");
  const unseal = (b: SealedBox): SavedBox =>
    b.kind === "azure"
      ? { kind: "azure", container: b.container, connection: openForTenant(tenantId, "storage-secret", b.connection) }
      : { kind: "s3", config: b.config, secret: openForTenant(tenantId, "storage-secret", b.secret) };
  const stored = parseJson<StoredWorkspace>(raw);
  if (!stored) return { tenantId, active: null, next: null, move: null, error: raw ? "Its setting can't be read." : null };
  try {
    return { tenantId, active: stored.active && unseal(stored.active), next: stored.next === "server" ? "server" : stored.next && unseal(stored.next), move: stored.move, error: null };
  } catch (err) {
    // Sealed under another platform key, or for another workspace: its files can't be reached until it is set again.
    return { tenantId, active: null, next: null, move: stored.move, error: `Its secret can't be opened: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** The console's saved box, read at most every 30 seconds — every file saved and opened asks for the box. */
type ConsoleBox = { active: SavedBox | null; next: SavedBox | null; move: MoveState | null; workspaces: WorkspaceStore[] };
let consoleCache: { at: number; value: ConsoleBox } | null = null;
const CONSOLE_TTL_MS = 30_000;

function parseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function consoleBox(): Promise<ConsoleBox> {
  if (consoleCache && Date.now() - consoleCache.at < CONSOLE_TTL_MS) return consoleCache.value;
  let value: ConsoleBox = { active: null, next: null, move: null, workspaces: [] };
  // Loaded when asked, not imported: the request proxy reaches this file, and needs no database client to.
  const { controlConfigured, controlDb } = await import("@/lib/platform/control-db");
  if (controlConfigured()) {
    const { getSecret, getSetting } = await import("@/lib/platform/settings");
    const secret = (key: Parameters<typeof getSecret>[0]) => getSecret(key).catch(() => null);
    const setting = (key: Parameters<typeof getSetting>[0]) => getSetting(key).catch(() => null);
    const workspaceRows = controlDb()
      .platformSetting.findMany({ where: { key: { startsWith: WORKSPACE_STORE_KEY } }, select: { key: true, value: true } })
      .catch(() => []);
    const [provider, connection, container, s3, s3Secret, nextRaw, nextConnection, nextS3Secret, moveRaw, rows] = await Promise.all([
      setting("storage.provider"),
      secret("storage.connection"),
      setting("storage.container"),
      setting("storage.s3"),
      secret("storage.s3Secret"),
      setting("storage.next"),
      secret("storage.next.connection"),
      secret("storage.next.s3Secret"),
      setting("storage.move"),
      workspaceRows,
    ]);
    const s3Config = parseJson<S3Config>(s3);
    const active: SavedBox | null =
      provider === "s3"
        ? s3Config && s3Secret
          ? { kind: "s3", config: s3Config, secret: s3Secret }
          : null
        : connection
          ? { kind: "azure", connection, container: container?.trim() || "deskzo" }
          : null;
    const nextConfig = parseJson<{ kind: "azure"; container: string } | { kind: "s3"; config: S3Config }>(nextRaw);
    const next: SavedBox | null =
      nextConfig?.kind === "azure" && nextConnection
        ? { kind: "azure", connection: nextConnection, container: nextConfig.container }
        : nextConfig?.kind === "s3" && nextS3Secret
          ? { kind: "s3", config: nextConfig.config, secret: nextS3Secret }
          : null;
    const workspaces = await Promise.all(rows.map((r) => decodeWorkspaceStore(r.key.slice(WORKSPACE_STORE_KEY.length), r.value)));
    value = { active, next, move: parseJson<MoveState>(moveRaw), workspaces };
  }
  consoleCache = { at: Date.now(), value };
  return value;
}

/** After the console saves or removes the box: the next file saved or opened reads it again. */
export function forgetStorageBoxSettings(): void {
  consoleCache = null;
  cached = null;
}

const env = (name: string) => process.env[name]?.trim() || "";

/** What the environment says now — read each call, so a changed environment in the checks is seen. */
function signature(): string {
  return ["STORAGE_AZURE_CONNECTION_STRING", "STORAGE_AZURE_CONTAINER", "STORAGE_AZURE_CONTAINER_URL", "STORAGE_AZURE_SAS", "STORAGE_DIR", "STORAGE_PREFIX"].map(env).join("\u0000");
}

/** "DefaultEndpointsProtocol=https;AccountName=x;AccountKey=y;EndpointSuffix=core.windows.net" → its parts. */
export function parseConnectionString(text: string): { account: string; key: string; blobEndpoint: string } {
  const parts = new Map<string, string>();
  for (const piece of text.split(";")) {
    const at = piece.indexOf("=");
    if (at > 0) parts.set(piece.slice(0, at).trim().toLowerCase(), piece.slice(at + 1).trim());
  }
  const account = parts.get("accountname") ?? "";
  const key = parts.get("accountkey") ?? "";
  if (!account || !key) throw new OffsiteError("The connection string has no AccountName or AccountKey.");
  const protocol = parts.get("defaultendpointsprotocol") || "https";
  const blobEndpoint = (parts.get("blobendpoint") || `${protocol}://${account}.blob.${parts.get("endpointsuffix") || "core.windows.net"}`).replace(/\/+$/, "");
  return { account, key, blobEndpoint };
}

/** Plain http only to this machine — the emulator in the checks. Anything else would send the files in the clear. */
function checkAddress(url: string): void {
  const u = new URL(url);
  if (u.protocol === "https:") return;
  if (u.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) return;
  throw new OffsiteError("The storage box's address must be https.");
}

/** A box from a connection string and a container — the console's, or one typed to be checked before it is saved. */
export function openAzureBox(connection: string, container: string, prefix = ""): OffsiteStore {
  const { key, blobEndpoint } = parseConnectionString(connection);
  const name = container.trim() || "deskzo";
  if (!/^[a-z0-9](?!.*--)[a-z0-9-]{1,61}[a-z0-9]$/.test(name)) throw new OffsiteError("A container's name is 3–63 lower-case letters, digits and dashes, like deskzo-files.");
  const containerUrl = `${blobEndpoint}/${name}`;
  checkAddress(containerUrl);
  return openAzureWithKey({ provider: "azure", containerUrl, prefix }, key);
}

/** A bucket on S3-compatible storage as the box. https only, as for Azure. */
export function openS3Box(config: S3Config, secret: string, prefix = ""): OffsiteStore {
  checkAddress(config.endpoint);
  return openStore({ ...config, prefix }, secret);
}

/** A saved box opened, at the installation's prefix. */
export function openSavedBox(saved: SavedBox, prefix = env("STORAGE_PREFIX")): OffsiteStore {
  return saved.kind === "azure" ? openAzureBox(saved.connection, saved.container, prefix) : openS3Box(saved.config, saved.secret, prefix);
}

type Opened = { store: OffsiteStore | null; mode: BoxMode | null; error: string | null; source: BoxSource | null };

/** The box with any move put aside: the console's saved box, or the environment's. */
function openBase(active: SavedBox | null): Opened {
  const prefix = env("STORAGE_PREFIX");
  if (active) {
    try {
      return { store: openSavedBox(active, prefix), mode: active.kind, error: null, source: "console" };
    } catch (err) {
      return { store: null, mode: null, error: err instanceof Error ? err.message : String(err), source: "console" };
    }
  }
  try {
    const connection = env("STORAGE_AZURE_CONNECTION_STRING");
    if (connection) {
      const { key, blobEndpoint } = parseConnectionString(connection);
      const containerUrl = `${blobEndpoint}/${env("STORAGE_AZURE_CONTAINER") || "deskzo"}`;
      checkAddress(containerUrl);
      return { store: openAzureWithKey({ provider: "azure", containerUrl, prefix }, key), mode: "azure", error: null, source: "environment" };
    }
    const containerUrl = env("STORAGE_AZURE_CONTAINER_URL");
    if (containerUrl) {
      checkAddress(containerUrl);
      return { store: openStore({ provider: "azure", containerUrl, prefix }, env("STORAGE_AZURE_SAS") || null), mode: "azure", error: null, source: "environment" };
    }
    const dir = env("STORAGE_DIR");
    if (dir) return { store: openStore({ provider: "filesystem", path: dir, prefix }, null), mode: "filesystem", error: null, source: "environment" };
    return { store: null, mode: null, error: null, source: null };
  } catch (err) {
    return { store: null, mode: null, error: err instanceof Error ? err.message : String(err), source: "environment" };
  }
}

/** A store that can't be opened: every use says why, rather than quietly reading and writing somewhere else. */
function brokenStore(label: string, why: string): OffsiteStore {
  const fail = async (): Promise<never> => {
    throw new OffsiteError(why);
  };
  return { label, fingerprint: `broken:${label}`, put: fail, putFile: fail, get: fail, getToFile: fail, list: fail, remove: fail };
}

/**
 * Where one workspace's files are now, given the server's box: its own store, or during a move of them both stores
 * together, as the box's own move has them. Null: the server's box, with nothing to route.
 */
function workspaceRoute(ws: WorkspaceStore, server: OffsiteStore | null): OffsiteStore | null {
  const label = `workspace ${ws.tenantId}`;
  if (ws.error) return brokenStore(label, `This workspace's own files store can't be opened: ${ws.error}`);
  try {
    const own = ws.active ? openSavedBox(ws.active) : null;
    if (!ws.move || !MOVE_ACTIVE.includes(ws.move.status) || !ws.next) return own;
    const from = own ?? server;
    const to = ws.next === "server" ? server : openSavedBox(ws.next);
    // A move to or from the server's box, on a server that has none now: say so rather than lose files.
    if (!from || !to) return brokenStore(label, "This workspace's files are being moved to or from the server's box, and the server has no box now.");
    return movingBack(ws.move) ? movingStore(from, to) : movingStore(to, from);
  } catch (err) {
    return brokenStore(label, `This workspace's own files store can't be opened: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const routeId = (tenantId: string) => tenantId.replace(/[^A-Za-z0-9._-]/g, "-");

/**
 * The box as it is now, with the workspaces kept in stores of their own routed to them (`routedStore`). A workspace
 * may have one on a server with no box: it is in `routes` for `storageBoxFor`, while the box itself stays null.
 */
function open(saved: ConsoleBox): Opened & { server: OffsiteStore | null; routes: ReadonlyMap<string, OffsiteStore> } {
  const server = openServer(saved);
  const routes = new Map<string, OffsiteStore>();
  for (const ws of saved.workspaces) {
    const route = workspaceRoute(ws, server.store);
    if (route) routes.set(routeId(ws.tenantId), route);
  }
  if (!server.store) return { ...server, server: null, routes };
  return { ...server, store: routedStore(server.store, routes), server: server.store, routes };
}

/** Where nothing outside a workspace's own folder can go: the server has no box. */
const NO_BOX = brokenStore("no storage box", "This server has no storage box.");

/** The server's box as it is now: during a move, the old and the new store together (`movingStore`). */
function openServer(saved: ConsoleBox): Opened {
  const base = openBase(saved.active);
  const move = saved.move;
  if (!move || !MOVE_ACTIVE.includes(move.status) || !saved.next) return base;
  let next: OffsiteStore;
  try {
    next = openSavedBox(saved.next);
  } catch (err) {
    return { store: null, mode: null, error: `The box being moved to can't be opened: ${err instanceof Error ? err.message : String(err)}`, source: "console" };
  }
  if (!base.store) return base.error ? base : { store: next, mode: saved.next.kind, error: null, source: "console" };
  // Going back (cancelling, or a cancel that failed — its pass is negative): new files go to the old box again.
  return movingBack(move)
    ? { ...base, store: movingStore(base.store, next) }
    : { store: movingStore(next, base.store), mode: saved.next.kind, error: null, source: "console" };
}

async function current() {
  const saved = await consoleBox();
  // What the console saved is part of what decides the box: a new connection, bucket or move opens a new store.
  const sig = `${signature()}\u0001${JSON.stringify(saved)}`;
  if (!cached || cached.signature !== sig) cached = { signature: sig, ...open(saved) };
  return cached;
}

/**
 * For the move (src/lib/storage/move.ts), read afresh: the store it copies from and the one it copies to, each on its
 * own and never the two together, and the move's state.
 */
export async function moveStores(): Promise<{ base: OffsiteStore | null; baseError: string | null; next: OffsiteStore | null; move: MoveState | null; saved: ConsoleBox }> {
  forgetStorageBoxSettings();
  const saved = await consoleBox();
  const base = openBase(saved.active);
  return { base: base.store, baseError: base.error, next: saved.next ? openSavedBox(saved.next) : null, move: saved.move, saved };
}

/** Whether the box, or any workspace's files, are being moved: the nightly sweep waits meanwhile, as it deletes. */
export async function storageMoveActive(): Promise<boolean> {
  const saved = await consoleBox();
  const active = (m: MoveState | null) => Boolean(m && MOVE_ACTIVE.includes(m.status));
  return active(saved.move) || saved.workspaces.some((w) => active(w.move));
}

/** Every workspace kept in a store of its own, or with a move of its files on record — read afresh, secrets opened. */
export async function workspaceStores(): Promise<WorkspaceStore[]> {
  forgetStorageBoxSettings();
  return (await consoleBox()).workspaces;
}

/**
 * For a workspace's move (src/lib/storage/workspace-stores.ts), read afresh: the server's box on its own (not routed),
 * the workspace's own store if it has one, and the store it is moving to — the server's box for "server".
 */
export async function workspaceMoveStores(tenantId: string): Promise<{ server: OffsiteStore | null; serverError: string | null; own: OffsiteStore | null; next: OffsiteStore | null; entry: WorkspaceStore | null }> {
  forgetStorageBoxSettings();
  const saved = await consoleBox();
  const server = openServer(saved);
  const entry = saved.workspaces.find((w) => w.tenantId === tenantId) ?? null;
  const own = entry?.active ? openSavedBox(entry.active) : null;
  const next = !entry?.next ? null : entry.next === "server" ? server.store : openSavedBox(entry.next);
  return { server: server.store, serverError: server.error, own, next, entry };
}

/**
 * The server's box without any workspace's own store: what a purge empties as well, for the copies a move to a
 * workspace's own store left behind.
 */
export async function serverBox(): Promise<OffsiteStore | null> {
  const c = await current();
  if (c.error) throw new OffsiteError(`The storage box is set up wrongly: ${c.error}`);
  return c.server;
}

/**
 * Where one workspace's files go (its `workspaces/<id>/` folder): its own store when it has one — on a server with a
 * box or without — else the server's box; null when neither, and its files stay in its database as before. What works
 * on one workspace's files asks this, not `storageBox`; support files, backups and logs are the server's (`storageBox`).
 * Keys outside the workspace's folder, on a server with no box, are refused.
 */
export async function storageBoxFor(tenantId: string): Promise<OffsiteStore | null> {
  const c = await current();
  const route = c.routes.get(routeId(tenantId));
  if (route) return c.store ?? routedStore(NO_BOX, new Map([[routeId(tenantId), route]]));
  if (c.error) throw new OffsiteError(`The storage box is set up wrongly: ${c.error}`);
  return c.store;
}

/** The workspaces kept in stores of their own, for the console: where, and any move — never a key. */
export type WorkspaceStoreState = { tenantId: string; kind: "azure" | "s3" | null; label: string | null; error: string | null; nextLabel: string | null; move: MoveState | null };

export async function workspaceStoreStates(): Promise<WorkspaceStoreState[]> {
  const saved = await consoleBox();
  const labelOf = (b: SavedBox) => {
    try {
      return openSavedBox(b).label;
    } catch (err) {
      return `${b.kind === "s3" ? b.config.bucket : b.container} (${err instanceof Error ? err.message : String(err)})`;
    }
  };
  return saved.workspaces.map((w) => ({
    tenantId: w.tenantId,
    kind: w.active?.kind ?? null,
    label: w.active ? labelOf(w.active) : null,
    error: w.error,
    nextLabel: !w.next ? null : w.next === "server" ? "the server's box" : labelOf(w.next),
    move: w.move,
  }));
}

/**
 * The box, at its root, or null when the server has none. A box set up wrongly (a connection string without a key,
 * an http address) throws rather than quietly keeping files on the server the owner meant to empty.
 */
export async function storageBox(): Promise<OffsiteStore | null> {
  const c = await current();
  if (c.error) throw new OffsiteError(`The storage box is set up wrongly: ${c.error}`);
  return c.store;
}

/** Whether a box is set up — and if it is set up wrongly, why. For the console and the status script. */
export async function storageBoxState(): Promise<{ configured: boolean; mode: BoxMode | null; label: string | null; error: string | null; source: BoxSource | null; move: MoveState | null }> {
  const c = await current();
  const saved = await consoleBox();
  return { configured: Boolean(c.store), mode: c.mode, label: c.store?.label ?? null, error: c.error, source: c.source, move: saved.move };
}

/** A part of the box: everything under `folder` ("workspaces/abc/files"), keys relative to it. */
export function boxFolder(store: OffsiteStore, folder: string): OffsiteStore {
  const base = folder.replace(/^\/+|\/+$/g, "") + "/";
  const strip = (key: string) => (key.startsWith(base) ? key.slice(base.length) : key);
  return {
    label: `${store.label} › ${base.slice(0, -1)}`,
    fingerprint: `${store.fingerprint}|${base}`,
    put: (key, body) => store.put(base + key, body),
    putFile: (key, file) => store.putFile(base + key, file),
    get: (key) => store.get(base + key),
    getToFile: (key, file) => store.getToFile(base + key, file),
    async list(prefix, options) {
      const listing = await store.list(base + prefix, options);
      return { objects: listing.objects.map((o) => ({ ...o, key: strip(o.key) })), prefixes: listing.prefixes.map(strip) };
    },
    remove: (key) => store.remove(base + key),
  };
}

/**
 * Security audit round three, 14 Nov 2026 (R3-24): everything under `folder` deleted — a closed workspace's
 * `workspaces/<id>/` and `support/<id>/` when it is purged (src/lib/platform/lifecycle.ts). `folder` must name a
 * folder ("workspaces/abc"), never the box's root. Returns how many files went; one the store's own retention keeps
 * (KeptByStore) is left and not counted.
 */
export async function removeBoxFolder(store: OffsiteStore, folder: string): Promise<number> {
  const base = folder.replace(/^\/+|\/+$/g, "");
  if (!base || !/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)+$/.test(base)) throw new OffsiteError(`Not a folder that can be emptied: "${folder}".`);
  const { objects } = await store.list(`${base}/`);
  let removed = 0;
  for (const o of objects) {
    try {
      await store.remove(o.key);
      removed += 1;
    } catch (err) {
      if (!(err instanceof KeptByStore)) throw err;
    }
  }
  return removed;
}

/** A workspace's own part of the box: `workspaces/<id>/<area>`. */
export function workspaceBox(store: OffsiteStore, tenantId: string, area: "files" | "recordings"): OffsiteStore {
  const id = tenantId.replace(/[^A-Za-z0-9._-]/g, "-");
  return boxFolder(store, `workspaces/${id}/${area}`);
}
