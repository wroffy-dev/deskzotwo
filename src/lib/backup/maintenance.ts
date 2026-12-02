import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_BACKUP_DIR } from "@/lib/backup/policy";
import { currentTenant } from "@/lib/tenancy/resolve";
import type { Tenant } from "@/lib/tenancy/state";

/**
 * What a restore is doing, kept somewhere a restore cannot destroy.
 *
 * Every other piece of state in this application lives in Postgres. This one cannot: a restore
 * drops the schema and replaces it with the contents of a file, so a progress row written in the
 * database would be erased halfway through by the very operation it was describing — and the row
 * that came back in its place would be whatever the backup happened to contain. A restore that
 * fails at the worst moment has to leave a readable account of itself, so the account lives on
 * disk, beside the backups.
 *
 * Two files, and the separation matters:
 *
 *   · `restore.lock`  — exists only while a restore is in flight. `src/proxy.ts` checks it on every
 *                       request and holds the application at a maintenance page, because the
 *                       alternative is serving pages off a database whose tables are being dropped.
 *   · `restore.json`  — the last run's progress and outcome. Survives the lock, so the screen can
 *                       still say what happened after the lock is gone.
 *
 * The lock is a file rather than a flag in memory because the process that sets it and the process
 * that clears it are different ones: the restore runs detached so it outlives the request that
 * started it, which is the only way for the web process to be allowed to go quiet while the schema
 * underneath it is replaced.
 *
 * ## One folder per workspace
 *
 * Each workspace's backups, chunk store, staging and restore lock live in a folder of its own, so a
 * restore holds only its own workspace and a backup list shows only its own files. The first
 * workspace keeps the folder the installation always used (BACKUP_DIR, default `backups/`), so
 * every backup it took before workspaces — and every row pointing at one — stays where it is. Every
 * other workspace's is `<BACKUP_DIR>/workspaces/<id>/`, which nothing in the first one's folder
 * reads: its listing, pruning and chunk store look only at their own names.
 */

export const RESTORE_DIR_NAME = ".restore";
const LOCK_FILE = "restore.lock";
const STATUS_FILE = "restore.json";

/**
 * How long a lock is believed.
 *
 * A worker killed by the platform — a container revision replaced, an OOM, a host reboot — never
 * reaches its own cleanup, and a lock nobody clears is an application that never serves another
 * page. So the lock carries the time it was taken and anything older than this is treated as
 * abandoned. Generous, because a large restore genuinely takes a while and clearing the lock out
 * from under a live `pg_restore` would be worse than waiting.
 */
export const LOCK_STALE_AFTER_MS = 60 * 60 * 1000;

export type RestorePhase =
  | "staged"
  | "opening"
  | "saving"
  | "dropping"
  | "restoring"
  | "rolling-back"
  | "done"
  | "failed";

export type RestoreStatus = {
  id: string;
  phase: RestorePhase;
  /** One sentence for a person watching the screen. */
  message: string;
  startedAt: string;
  finishedAt: string | null;
  /** The archive this came from, for the log. */
  archiveName: string | null;
  takenAt: string | null;
  /**
   * Set only for a workspace from the environment (before adoption), when the archive carried keys
   * it is not running under: the file on the server they were written to.
   */
  secretHandoffPath: string | null;
  /** Set when the archive's own keys were installed as the workspace's, after the restore. */
  keysFromBackup?: boolean;
  /** Who started it — the safety copy is theirs. */
  requestedById?: string | null;
  /**
   * The copy of the workspace taken just before the restore cleared it (owner, 22 Oct 2026), kept 30 days:
   * what a failed restore is put back from, and what undoes a finished one.
   */
  safetyCopy?: string | null;
  /** A failed restore whose data was put back from the safety copy: nothing was lost. */
  rolledBack?: boolean;
  error: string | null;
};

/** Where every workspace's backups live, beneath. */
export function backupBase(): string {
  return path.resolve(process.env.BACKUP_DIR?.trim() || DEFAULT_BACKUP_DIR);
}

export function backupRootFor(tenant: Pick<Tenant, "id" | "isDefault">): string {
  return tenant.isDefault ? backupBase() : path.join(backupBase(), "workspaces", tenant.id);
}

/**
 * Where a backup row's file is — only ever directly inside this workspace's own folder, or null.
 *
 * Security audit, 11 Nov 2026 (SEC-59): the download and stage routes joined the row's `directory` and `filename`
 * as stored, so a row naming another folder (another workspace's `workspaces/<id>`, the restore staging, anywhere on
 * the disk) or a filename with a separator in it was read and handed over. A backup is written straight into its
 * workspace's folder (src/lib/backup/run.ts), so that is the only place one is read from.
 */
export function backupFilePath(root: string, directory: string | null | undefined, filename: string): string | null {
  const base = path.resolve(root);
  if (directory && path.resolve(directory) !== base) return null;
  if (!filename || filename !== path.basename(filename) || filename.includes("/") || filename.includes("\\") || filename.startsWith(".")) return null;
  const file = path.resolve(base, filename);
  return path.dirname(file) === base ? file : null;
}

/**
 * Whether the first workspace may restore an uploaded archive the platform didn't sign.
 *
 * Security audit, 11 Nov 2026 (SEC-59): it always could, for its backups from before signatures — but a restore runs
 * the SQL in the dump, and a passphrase proves only that the uploader can read the file, so an unsigned upload let
 * whoever holds "restore backups" run any SQL they wrote. Now refused there too, unless whoever runs the server says
 * otherwise with BACKUP_ALLOW_UNSIGNED_RESTORE=1 — for the old backup they mean, and switched off again after.
 */
export function unsignedRestoreAllowed(tenant: Pick<Tenant, "isDefault">): boolean {
  return tenant.isDefault && process.env.BACKUP_ALLOW_UNSIGNED_RESTORE?.trim() === "1";
}

/** The backup folder of the workspace the work in hand is for. */
export async function backupRoot(): Promise<string> {
  return backupRootFor(await currentTenant());
}

const restoreDirFor = (tenant: Pick<Tenant, "id" | "isDefault">) => path.join(backupRootFor(tenant), RESTORE_DIR_NAME);

export async function restoreDir(): Promise<string> {
  return restoreDirFor(await currentTenant());
}

async function lockPath(): Promise<string> {
  return path.join(await restoreDir(), LOCK_FILE);
}

async function statusPath(): Promise<string> {
  return path.join(await restoreDir(), STATUS_FILE);
}

export async function ensureRestoreDir(): Promise<string> {
  const dir = await restoreDir();
  await mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Whether a restore is in flight, answered synchronously.
 *
 * `src/proxy.ts` runs on every request and cannot await a database round trip to decide whether to
 * serve a page, so this is two stat-sized syscalls and no I/O beyond them. It deliberately does not
 * throw: a backup directory that is missing, unreadable or on a mount that has gone away must read
 * as "no restore running" and let the application serve, rather than locking everybody out because
 * of a permissions problem on a folder most requests have nothing to do with.
 */
export function restoreInProgressFor(tenant: Pick<Tenant, "id" | "isDefault">, now = Date.now()): boolean {
  try {
    const file = path.join(restoreDirFor(tenant), LOCK_FILE);
    if (!existsSync(file)) return false;
    const raw = readFileSync(file, "utf8");
    const parsed = JSON.parse(raw) as { startedAt?: string; held?: boolean } | null;
    // Left held on purpose by a restore that failed and could not put the workspace back: until somebody has.
    if (parsed?.held === true) return true;
    const startedAt = Date.parse(parsed?.startedAt ?? "");
    if (!Number.isFinite(startedAt)) return true;
    return now - startedAt < LOCK_STALE_AFTER_MS;
  } catch {
    return false;
  }
}

/** The same, for the workspace the work in hand is for. */
export async function restoreInProgress(now = Date.now()): Promise<boolean> {
  return restoreInProgressFor(await currentTenant(), now);
}

/**
 * The lock, in one step: a neighbouring file renamed over it. A move renews its lock while it works, and one written in
 * place is empty for a moment, which reads as no lock: to a request then, and for good if its worker is killed then.
 */
async function writeLock(value: object): Promise<void> {
  await ensureRestoreDir();
  const target = await lockPath();
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(value), "utf8");
  await rename(temp, target);
}

/** `kind` "move": the workspace is held while its database is moved to another server (src/lib/platform/workspace-move.ts). */
export async function takeLock(id: string, startedAt = new Date(), kind?: "move"): Promise<void> {
  await writeLock({ id, startedAt: startedAt.toISOString(), ...(kind ? { kind } : {}) });
}

/** The lock removed only if it is `id`'s: a move never lifts a restore's. */
export async function releaseLockOf(id: string): Promise<void> {
  const file = await lockPath();
  const raw = await readFile(file, "utf8").catch(() => null);
  if (raw === null) return;
  let holder: unknown = null;
  try {
    holder = (JSON.parse(raw) as { id?: unknown } | null)?.id;
  } catch {
    return;
  }
  if (holder === id) await rm(file, { force: true });
}

/** Whether what holds a workspace is a move, for the words on the page it is held at. */
export function heldByMove(tenant: Pick<Tenant, "id" | "isDefault">): boolean {
  try {
    return (JSON.parse(readFileSync(path.join(restoreDirFor(tenant), LOCK_FILE), "utf8")) as { kind?: unknown } | null)?.kind === "move";
  } catch {
    return false;
  }
}

/**
 * The lock kept for good — a Backup & Restore restore that failed and could not put the workspace back
 * (src/lib/bundle/restore.ts): its users stay at the maintenance page, however long it takes somebody to restore the
 * safety copy, rather than being let into a half-restored database when the lock would otherwise go stale. Removed
 * by `releaseLock`, which the next successful restore does — or by hand (docs/runbook.md §4.3).
 */
export async function holdLock(id: string, reason: string): Promise<void> {
  await writeLock({ id, startedAt: new Date().toISOString(), held: true, reason });
}

export async function releaseLock(): Promise<void> {
  await rm(await lockPath(), { force: true }).catch(() => {});
}

/**
 * Writes the status, atomically.
 *
 * Written to a neighbouring file and renamed, because the page polls this several times a second
 * while the worker is writing it. A reader that catches a partial write gets unparseable JSON, and
 * the screen would flicker between "restoring" and "we cannot tell" for no reason. A rename within
 * one directory is atomic on every filesystem this runs on.
 */
export async function writeRestoreStatus(status: RestoreStatus): Promise<void> {
  await ensureRestoreDir();
  const target = await statusPath();
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(status, null, 2), "utf8");
  await rename(temp, target);
}

export async function readRestoreStatus(): Promise<RestoreStatus | null> {
  try {
    const raw = await readFile(await statusPath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<RestoreStatus>;
    if (typeof parsed.id !== "string" || typeof parsed.phase !== "string") return null;
    return {
      id: parsed.id,
      phase: parsed.phase as RestorePhase,
      message: parsed.message ?? "",
      startedAt: parsed.startedAt ?? "",
      finishedAt: parsed.finishedAt ?? null,
      archiveName: parsed.archiveName ?? null,
      takenAt: parsed.takenAt ?? null,
      secretHandoffPath: parsed.secretHandoffPath ?? null,
      keysFromBackup: parsed.keysFromBackup ?? false,
      requestedById: parsed.requestedById ?? null,
      safetyCopy: parsed.safetyCopy ?? null,
      rolledBack: parsed.rolledBack ?? false,
      error: parsed.error ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Where an upload waits between being received and being confirmed.
 *
 * Its own folder under the restore directory so the pruner, which sweeps `backups/` by filename
 * pattern, never sees these and never deletes one out from under a confirmation screen.
 */
export async function stagingPath(id: string, suffix: string): Promise<string> {
  return path.join(await restoreDir(), `staged-${id}${suffix}`);
}

/**
 * Removes everything a staged upload left behind.
 *
 * Both halves, always: the sealed archive as uploaded and the plain dump extracted from it. The
 * second is the one that matters — an unsealed dump is a complete, readable copy of the business,
 * and leaving one in a directory after a cancelled restore would undo the entire reason the archive
 * is encrypted in the first place.
 */
export async function clearStaged(id: string): Promise<void> {
  await Promise.all(
    [".wbak", ".dump", ".meta.json", ".keys"].map(async (suffix) => rm(await stagingPath(id, suffix), { force: true }).catch(() => {})),
  );
}

/**
 * What a dump staged from this server's own backup folder is.
 *
 * An uploaded archive carries its own header, so nothing has to be remembered about it. A backup
 * already on this server does not: it is staged as a bare `.dump`, and the two facts a restore
 * reports — when it was taken and which schema it holds — live in the sidecar next to the original,
 * which the staged copy has left behind. So they are copied forward into this.
 *
 * Its presence is also what tells the restore route which kind of staging it is looking at, and
 * therefore whether a passphrase is required at all.
 */
export type StagedMeta = {
  takenAt: string | null;
  schemaVersion: string | null;
  secretFingerprint: string | null;
  /** The filename in the backup folder this was copied from, for the log. */
  source: string;
};

export async function writeStagedMeta(id: string, meta: StagedMeta): Promise<void> {
  await ensureRestoreDir();
  await writeFile(await stagingPath(id, ".meta.json"), JSON.stringify(meta, null, 2), "utf8");
}

export async function readStagedMeta(id: string): Promise<StagedMeta | null> {
  try {
    const parsed = JSON.parse(await readFile(await stagingPath(id, ".meta.json"), "utf8")) as Partial<StagedMeta>;
    if (typeof parsed.source !== "string") return null;
    return {
      takenAt: parsed.takenAt ?? null,
      schemaVersion: parsed.schemaVersion ?? null,
      secretFingerprint: parsed.secretFingerprint ?? null,
      source: parsed.source,
    };
  } catch {
    return null;
  }
}
