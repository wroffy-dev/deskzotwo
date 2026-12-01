import { randomBytes } from "node:crypto";
import { checkStore, OffsiteError } from "@/lib/offsite/store";
import { withPlatformLease } from "@/lib/platform/fanout";
import { getSetting, setSecret, setSetting } from "@/lib/platform/settings";
import { MOVE_ACTIVE, forgetStorageBoxSettings, moveStores, openSavedBox, type MoveState, type SavedBox } from "@/lib/storage/box";
import { copyMissing, missingIn, type CopyProgress } from "@/lib/storage/move-engine";

/**
 * Moving the storage box to another store — Azure to Cloudflare R2, or back (owner, 1 Dec 2026). Started, retried and
 * cancelled from the console (src/actions/platform/console-storage.ts); the copying is the platform worker's
 * (scripts/platform-worker.ts → `runStorageMove`), never a web request's: it can take hours.
 *
 *   start       the new store is checked (write, read, list, delete), saved as `storage.next` with its secret sealed,
 *               and the move is "waiting". From the next read of the settings (30 s at most), every process writes new
 *               files to the new store and reads the new store first, then the old (src/lib/storage/box.ts).
 *   copy        90 s after that, so no process still writes to the old store, the worker copies every object the new
 *               store lacks, twice — the second pass takes what the first missed — then checks nothing is left.
 *   switch      the new store becomes the box (`storage.provider` / `storage.s3` or `storage.connection` /
 *               `storage.container`), `storage.next` is cleared and the move is "done". The old store is not emptied:
 *               its owner deletes it once satisfied.
 *   failed      an object that wouldn't copy after three tries, or a store that stopped answering. The box stays both
 *               stores, so nothing stops opening; Retry runs the copy again from where it got to.
 *   cancel      the other way: new files go to the old store again, and what was written only to the new store during
 *               the move is copied back. Then `storage.next` is cleared and the move is "cancelled".
 *
 * One move at a time. Every object in the box is sealed before it is stored, so the copy moves ciphertext.
 */

const GRACE_MS = 90_000;
const LEASE_MS = 12 * 3_600_000;
const SAVE_EVERY_MS = 3_000;

const now = () => new Date().toISOString();

async function readMove(): Promise<MoveState | null> {
  const raw = await getSetting("storage.move");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MoveState;
  } catch {
    return null;
  }
}

async function saveMove(move: MoveState, by: string): Promise<void> {
  await setSetting("storage.move", JSON.stringify(move), by);
  forgetStorageBoxSettings();
}

/** `storage.next` and its secret: the store being moved to. Null clears it. */
async function saveNext(next: SavedBox | null, by: string): Promise<void> {
  if (!next) {
    await setSetting("storage.next", null, by);
    await setSecret("storage.next.connection", null, by);
    await setSecret("storage.next.s3Secret", null, by);
  } else if (next.kind === "azure") {
    await setSecret("storage.next.connection", next.connection, by);
    await setSecret("storage.next.s3Secret", null, by);
    await setSetting("storage.next", JSON.stringify({ kind: "azure", container: next.container }), by);
  } else {
    await setSecret("storage.next.s3Secret", next.secret, by);
    await setSecret("storage.next.connection", null, by);
    await setSetting("storage.next", JSON.stringify({ kind: "s3", config: next.config }), by);
  }
  forgetStorageBoxSettings();
}

/** A box saved as the one in use: the console's settings for it, the other kind's cleared. */
export async function saveActiveBox(box: SavedBox, by: string): Promise<void> {
  if (box.kind === "azure") {
    await setSecret("storage.connection", box.connection, by);
    await setSetting("storage.container", box.container, by);
    await setSetting("storage.provider", null, by);
    await setSetting("storage.s3", null, by);
    await setSecret("storage.s3Secret", null, by);
  } else {
    await setSecret("storage.s3Secret", box.secret, by);
    await setSetting("storage.s3", JSON.stringify(box.config), by);
    await setSetting("storage.provider", "s3", by);
    await setSecret("storage.connection", null, by);
    await setSetting("storage.container", null, by);
  }
  forgetStorageBoxSettings();
}

export async function currentMove(): Promise<MoveState | null> {
  return readMove();
}

export const moveIsActive = (m: MoveState | null) => Boolean(m && MOVE_ACTIVE.includes(m.status));

/**
 * The box moved to `target`. Refused while another move runs, when there is no box to move from (save the target as
 * the box instead), or when the target doesn't answer all four of write, read, list and delete.
 */
export async function startStorageMove(target: SavedBox, by: string): Promise<MoveState> {
  if (moveIsActive(await readMove())) throw new OffsiteError("A move is already running. Let it finish, or cancel it, first.");
  const { base, baseError } = await moveStores();
  if (!base) throw new OffsiteError(baseError ? `The box in use can't be opened, so there is nothing to copy from: ${baseError}` : "There is no box to move from.");
  const next = openSavedBox(target);
  if (next.fingerprint === base.fingerprint) throw new OffsiteError("That is the box already in use.");
  const failed = (await checkStore(next)).find((s) => !s.ok);
  if (failed) throw new OffsiteError(`The new store didn't answer ${failed.step}: ${failed.detail}`);
  await saveNext(target, by);
  const move: MoveState = {
    id: randomBytes(6).toString("hex"),
    status: "waiting",
    from: base.label,
    to: next.label,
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
  await saveMove(move, by);
  return move;
}

/** A failed move tried again: the copy carries on from what is already across. */
export async function retryStorageMove(by: string): Promise<MoveState> {
  const move = await readMove();
  if (!move || move.status !== "failed") throw new OffsiteError("Only a move that failed can be tried again.");
  const next: MoveState = { ...move, status: move.pass < 0 ? "cancelling" : "waiting", changedAt: now(), error: null };
  await saveMove(next, by);
  return next;
}

/** A running or failed move turned back: new files go to the old box again, and what reached only the new one is copied back. */
export async function cancelStorageMove(by: string): Promise<MoveState> {
  const move = await readMove();
  if (!moveIsActive(move) || !move) throw new OffsiteError("No move is running.");
  if (move.status === "cancelling") return move;
  const next: MoveState = { ...move, status: "cancelling", pass: -1, done: 0, total: 0, copied: 0, bytes: 0, failed: 0, changedAt: now(), error: null };
  await saveMove(next, by);
  return next;
}

/**
 * The worker's turn (scripts/platform-worker.ts): a waiting, copying or cancelling move, 90 s after it last changed,
 * under a platform lease so two workers never copy at once. Returns what it did in a line, or null when nothing was due.
 */
export async function runStorageMove(): Promise<string | null> {
  const first = await readMove();
  if (!first || !["waiting", "copying", "cancelling"].includes(first.status)) return null;
  if (Date.now() - new Date(first.changedAt).getTime() < GRACE_MS) return null;
  const leased = await withPlatformLease("storage-move", LEASE_MS, async () => {
    const move = await readMove();
    if (!move || move.id !== first.id || !["waiting", "copying", "cancelling"].includes(move.status)) return null;
    const back = move.status === "cancelling";
    const by = move.by;
    let state: MoveState = back ? move : { ...move, status: "copying", changedAt: move.status === "waiting" ? now() : move.changedAt };
    await saveMove(state, by);

    const { base, baseError, next } = await moveStores();
    if (!base || !next) {
      state = { ...state, status: "failed", error: !base ? `The old box can't be opened: ${baseError ?? "it is no longer set"}` : "The new box is no longer saved.", changedAt: now() };
      await saveMove(state, by);
      return state.error;
    }
    const [from, to] = back ? [next, base] : [base, next];

    // Across passes (and, going forward, across a retry): what this pass copies is added as it goes.
    const totals = { copied: back ? 0 : move.copied, bytes: back ? 0 : move.bytes };
    let lastSave = 0;
    const onProgress = async (p: CopyProgress) => {
      state = { ...state, total: p.total, done: p.done, failed: p.failed };
      if (Date.now() - lastSave > SAVE_EVERY_MS) {
        lastSave = Date.now();
        await setSetting("storage.move", JSON.stringify({ ...state, copied: totals.copied + p.copied, bytes: totals.bytes + p.bytes }), by);
      }
    };

    try {
      for (let pass = 1; pass <= 2; pass += 1) {
        state = { ...state, pass: back ? -pass : pass };
        const result = await copyMissing(from, to, { onProgress });
        totals.copied += result.copied;
        totals.bytes += result.bytes;
        state = { ...state, copied: totals.copied, bytes: totals.bytes, failed: result.failed };
        await saveMove(state, by);
        if (pass === 2 && result.failed) {
          const some = result.failures.slice(0, 3).map((f) => `${f.key}: ${f.error}`).join("; ");
          throw new OffsiteError(`${result.failed} files wouldn't copy (${some}). Try again.`);
        }
      }
      const left = await missingIn(from, to);
      if (left.length) throw new OffsiteError(`${left.length} files are still not across (${left.slice(0, 3).join(", ")}). Try again.`);

      const { saved } = await moveStores();
      if (back) {
        await saveNext(null, by);
        state = { ...state, status: "cancelled", finishedAt: now(), changedAt: now(), error: null };
      } else {
        if (!saved.next) throw new OffsiteError("The new box is no longer saved.");
        await saveActiveBox(saved.next, by);
        await saveNext(null, by);
        state = { ...state, status: "done", finishedAt: now(), changedAt: now(), error: null };
      }
      await saveMove(state, by);
      return back ? `Move cancelled: ${totals.copied} files copied back to ${state.from}.` : `Box moved to ${state.to}: ${totals.copied} files copied.`;
    } catch (err) {
      state = { ...state, status: "failed", error: err instanceof Error ? err.message : String(err), changedAt: now() };
      await saveMove(state, by);
      return state.error;
    }
  });
  return leased.ran ? leased.value : null;
}
