import { randomBytes } from "node:crypto";
import { checkStore, OffsiteError, type OffsiteStore } from "@/lib/offsite/store";
import { controlDb } from "@/lib/platform/control-db";
import { withPlatformLease } from "@/lib/platform/fanout";
import {
  MOVE_ACTIVE,
  WORKSPACE_STORE_KEY,
  boxFolder,
  encodeWorkspaceStore,
  forgetStorageBoxSettings,
  moveStores,
  openSavedBox,
  workspaceMoveStores,
  workspaceStores,
  type MoveState,
  type WorkspaceStore,
  type WorkspaceTarget,
} from "@/lib/storage/box";
import { copyPasses } from "@/lib/storage/move-engine";

/**
 * A workspace's files in a store of its own (owner, 1 Dec 2026, phase 3): its `workspaces/<id>/` folder in its own
 * Cloudflare R2 bucket, S3 bucket or Azure container instead of the server's box — and back. Set from the console
 * (src/actions/platform/console-storage.ts); every process routes the folder there (`routedStore`, src/lib/storage/box.ts).
 *
 * Its files go across as the box's own do (src/lib/storage/move.ts): new files go to the new store at once and every
 * file keeps opening from either; 90 s later the platform worker copies the folder twice, checks nothing is left, and
 * the new store becomes the workspace's. The old one is not emptied. Cancel copies back what reached only the new store.
 *
 * One move at a time on the platform — this or the box's — under the same lease ("storage-move").
 */

const GRACE_MS = 90_000;
const LEASE_MS = 12 * 3_600_000;

const now = () => new Date().toISOString();
const keyOf = (tenantId: string) => `${WORKSPACE_STORE_KEY}${tenantId}`;
const folderOf = (tenantId: string) => `workspaces/${tenantId.replace(/[^A-Za-z0-9._-]/g, "-")}`;
export const moveActive = (m: MoveState | null | undefined) => Boolean(m && MOVE_ACTIVE.includes(m.status));

async function entryOf(tenantId: string): Promise<WorkspaceStore> {
  return (await workspaceStores()).find((w) => w.tenantId === tenantId) ?? { tenantId, active: null, next: null, move: null, error: null };
}

/** The workspace's setting written; every process reads it again within 30 s, this one at once. */
async function save(entry: Omit<WorkspaceStore, "error">, by: string): Promise<void> {
  const value = await encodeWorkspaceStore(entry);
  const key = keyOf(entry.tenantId);
  await controlDb().platformSetting.upsert({ where: { key }, create: { key, value, updatedBy: by }, update: { value, updatedBy: by } });
  forgetStorageBoxSettings();
}

/** Progress only: written without making this process read every store again. */
async function saveProgress(tenantId: string, entry: Omit<WorkspaceStore, "error">, by: string): Promise<void> {
  const key = keyOf(tenantId);
  await controlDb().platformSetting.update({ where: { key }, data: { value: await encodeWorkspaceStore(entry), updatedBy: by } });
}

/** Whether a move — the box's, or any workspace's — is running: only one at a time. */
async function anyMoveActive(): Promise<boolean> {
  const [{ move }, all] = await Promise.all([moveStores(), workspaceStores()]);
  return moveActive(move) || all.some((w) => moveActive(w.move));
}

/** The workspace's folder in a store, keys relative to it: what a move copies. */
const folderIn = (store: OffsiteStore, tenantId: string) => boxFolder(store, folderOf(tenantId));

/**
 * The workspace's files to be kept in `target` — a store of its own, or "server" for the server's box. When where they
 * are now holds none, `target` is theirs at once; otherwise a move starts. Refused while any move runs, when the
 * server box is set up wrongly, when "server" is asked for on a server with no box, or when `target` is where they are already or doesn't answer write, read, list and delete.
 */
export async function setWorkspaceStore(tenantId: string, target: WorkspaceTarget, by: string): Promise<{ label: string; moving: boolean }> {
  if (await anyMoveActive()) throw new OffsiteError("A move of files is already running on this server. Let it finish, or cancel it, first.");
  const { server, serverError, own, entry } = await workspaceMoveStores(tenantId);
  // A server box set up wrongly is refused; none at all is fine — the workspace's own store doesn't need one.
  if (!server && serverError) throw new OffsiteError(`The server's files box can't be opened: ${serverError}`);
  if (entry?.error && target !== "server") throw new OffsiteError(`This workspace's own store can't be opened (${entry.error}). Move it back to the server's box first.`);
  if (target === "server" && !server) throw new OffsiteError("This server has no files box to move them back to. Set one up first.");
  if (target === "server" && !own) throw new OffsiteError("This workspace's files are in the server's box already.");
  // Where its files are now: its own store, the server's box, or — with neither — its database (nothing to copy here;
  // `npm run storage -- move --apply --workspace <slug>` takes them out of it into the new store afterwards).
  const from = own ?? server;
  const to = target === "server" ? server! : openSavedBox(target);
  if (from && to.fingerprint === from.fingerprint) throw new OffsiteError("Its files are kept there already.");
  if (target !== "server" && server && to.fingerprint === server.fingerprint) throw new OffsiteError("That is the server's own box: choose “the server's box” instead.");
  if (target !== "server") {
    const failed = (await checkStore(to)).find((s) => !s.ok);
    if (failed) throw new OffsiteError(`The store didn't answer ${failed.step}: ${failed.detail}`);
  }

  if (!from || (await folderIn(from, tenantId).list("")).objects.length === 0) {
    // Nothing to copy: the new place is the workspace's now. Its last move, if any, stays on record.
    await save({ tenantId, active: target === "server" ? null : target, next: null, move: entry?.move ?? null }, by);
    return { label: to.label, moving: false };
  }
  const move: MoveState = {
    id: randomBytes(6).toString("hex"),
    status: "waiting",
    from: from.label,
    to: to.label,
    by,
    startedAt: now(),
    changedAt: now(),
    finishedAt: null,
    pass: 0,
    total: 0,
    done: 0,
    copied: 0,
    bytes: 0,
    failed: 0,
    error: null,
  };
  await save({ tenantId, active: entry?.active ?? null, next: target, move }, by);
  return { label: to.label, moving: true };
}

/** A failed move of the workspace's files tried again, from what is already across. */
export async function retryWorkspaceMove(tenantId: string, by: string): Promise<MoveState> {
  const entry = await entryOf(tenantId);
  if (!entry.move || entry.move.status !== "failed") throw new OffsiteError("Only a move that failed can be tried again.");
  const move: MoveState = { ...entry.move, status: entry.move.pass < 0 ? "cancelling" : "waiting", changedAt: now(), error: null };
  await save({ ...entry, move }, by);
  return move;
}

/** The workspace's move turned back: new files go to the old store again, and what reached only the new one is copied back. */
export async function cancelWorkspaceMove(tenantId: string, by: string): Promise<MoveState> {
  const entry = await entryOf(tenantId);
  if (!entry.move || !moveActive(entry.move)) throw new OffsiteError("No move of this workspace's files is running.");
  if (entry.move.status === "cancelling") return entry.move;
  const move: MoveState = { ...entry.move, status: "cancelling", pass: -1, done: 0, total: 0, copied: 0, bytes: 0, failed: 0, changedAt: now(), error: null };
  await save({ ...entry, move }, by);
  return move;
}

/**
 * The worker's turn (scripts/platform-worker.ts), after the box's own: the first workspace whose move is due — 90 s
 * after it last changed — under the platform's one move lease. Returns what it did in a line, or null.
 */
export async function runWorkspaceMove(): Promise<string | null> {
  const due = (await workspaceStores()).find(
    (w) => w.move && ["waiting", "copying", "cancelling"].includes(w.move.status) && Date.now() - new Date(w.move.changedAt).getTime() >= GRACE_MS,
  );
  if (!due?.move) return null;
  const { tenantId } = due;
  const firstId = due.move.id;
  const leased = await withPlatformLease("storage-move", LEASE_MS, async () => {
    const { server, serverError, own, next, entry } = await workspaceMoveStores(tenantId);
    const move = entry?.move;
    if (!entry || !move || move.id !== firstId || !["waiting", "copying", "cancelling"].includes(move.status)) return null;
    const back = move.status === "cancelling";
    const by = move.by;
    let state: MoveState = back ? move : { ...move, status: "copying", changedAt: move.status === "waiting" ? now() : move.changedAt };
    const record = (s: MoveState) => ({ tenantId, active: entry.active, next: entry.next, move: s });
    await save(record(state), by);

    const fail = async (error: string) => {
      state = { ...state, status: "failed", error, changedAt: now() };
      await save(record(state), by);
      return `${tenantId}: ${error}`;
    };
    if (!next) return fail(entry.next === "server" ? `The server's files box can't be opened: ${serverError ?? "it is no longer set"}` : "The store it is moving to is no longer saved.");
    if (entry.error) return fail(entry.error);
    const old = own ?? server;
    if (!old) return fail(`The store it is moving from can't be opened: ${serverError ?? "the server's box is no longer set"}`);
    const [from, to] = back ? [next, old] : [old, next];

    try {
      state = await copyPasses(back ? { ...state, copied: 0, bytes: 0 } : state, folderIn(from, tenantId), folderIn(to, tenantId), back, async (s, final) => {
        state = s;
        if (final) await save(record(s), by);
        else await saveProgress(tenantId, record(s), by);
      });
      if (back) {
        state = { ...state, status: "cancelled", finishedAt: now(), changedAt: now(), error: null };
        await save({ tenantId, active: entry.active, next: null, move: state }, by);
        return `${tenantId}: move cancelled, ${state.copied} files copied back to ${state.from}.`;
      }
      state = { ...state, status: "done", finishedAt: now(), changedAt: now(), error: null };
      await save({ tenantId, active: entry.next === "server" || !entry.next ? null : entry.next, next: null, move: state }, by);
      return `${tenantId}: files moved to ${state.to}, ${state.copied} copied.`;
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });
  return leased.ran ? leased.value : null;
}
