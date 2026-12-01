import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { KeptByStore, OffsiteError, type Listing, type OffsiteObject, type OffsiteStore } from "@/lib/offsite/store";

/**
 * Moving the storage box to another store (owner, 1 Dec 2026: "r2 storage … server wise and workspace wise"): the
 * parts that touch only the two stores — no database, no settings — so the check suite can run them against folders
 * (scripts/check-storage-move.ts). The move itself, its state and the worker's turn: src/lib/storage/move.ts.
 *
 *   movingStore(primary, secondary)   the box while a move runs: new files go to `primary`, reads look there first
 *                                     and then in `secondary`, listings are both, deletions both
 *   copyMissing(from, to)             every object in `from` that `to` lacks, or holds an older copy of, copied
 *   missingIn(from, to)               what is still not across: the check before the box is switched
 *
 * Objects go through a file on this server's disk, never whole into memory: a backup can be gigabytes. Every object
 * in the box is sealed before it is stored (src/lib/backup/at-rest.ts), so the copy moves ciphertext and opens nothing.
 */

export function movingStore(primary: OffsiteStore, secondary: OffsiteStore): OffsiteStore {
  return {
    label: primary.label,
    fingerprint: primary.fingerprint,
    put: (key, body) => primary.put(key, body),
    putFile: (key, file) => primary.putFile(key, file),
    async get(key) {
      return (await primary.get(key)) ?? (await secondary.get(key));
    },
    async getToFile(key, file) {
      return (await primary.getToFile(key, file)) || (await secondary.getToFile(key, file));
    },
    async list(prefix, options): Promise<Listing> {
      const [a, b] = await Promise.all([primary.list(prefix, options), secondary.list(prefix, options)]);
      const objects = new Map<string, OffsiteObject>();
      for (const o of b.objects) objects.set(o.key, o);
      for (const o of a.objects) objects.set(o.key, o);
      return { objects: [...objects.values()].sort((x, y) => (x.key < y.key ? -1 : 1)), prefixes: [...new Set([...a.prefixes, ...b.prefixes])].sort() };
    },
    async remove(key) {
      // A file deleted during the move is deleted: from the new store, and from the old so the copy can't bring it back.
      await primary.remove(key);
      try {
        await secondary.remove(key);
      } catch (err) {
        if (!(err instanceof KeptByStore)) throw err;
      }
    },
  };
}

export type CopyProgress = { total: number; done: number; copied: number; skipped: number; bytes: number; failed: number };
export type CopyResult = CopyProgress & { failures: { key: string; error: string }[] };

/**
 * Whether `src` has to be copied over what `to` holds at its key. Missing: yes. There: only when `src` is newer and
 * differs — a key written again in the new store during the move (an index the off-site sync rewrites) is newer
 * there than the old store's copy, and is never overwritten by it; going back (a cancelled move), it is newer in the
 * store being copied from, and is.
 */
export function needsCopy(src: OffsiteObject, dst: OffsiteObject | undefined): boolean {
  if (!dst) return true;
  if (dst.size === src.size) return false;
  return Boolean(src.modified && dst.modified && src.modified.getTime() > dst.modified.getTime());
}

/** A folder's marker ("a/b/") rather than a file. */
const isMarker = (o: OffsiteObject) => o.key.endsWith("/") && o.size === 0;

async function withRetries<T>(work: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i += 1) {
    try {
      return await work();
    } catch (err) {
      last = err;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw last;
}

/**
 * Every object in `from` that `to` lacks or holds an older copy of (`needsCopy`), copied. One that `from` lists but no longer has (it
 * was deleted meanwhile) is skipped. A failure is retried three times, then counted and left for the next pass —
 * the copy goes on with the rest. `onProgress` is called after each object; `stop` is asked between objects.
 */
export async function copyMissing(
  from: OffsiteStore,
  to: OffsiteStore,
  options: { concurrency?: number; onProgress?: (p: CopyProgress) => void | Promise<void>; stop?: () => boolean; tmpDir?: string } = {},
): Promise<CopyResult> {
  if (from.fingerprint === to.fingerprint) throw new OffsiteError("The box can't be copied onto itself.");
  const [source, target] = await Promise.all([from.list(""), to.list("")]);
  const there = new Map(target.objects.map((o) => [o.key, o]));
  const objects = source.objects.filter((o) => !isMarker(o));
  const progress: CopyProgress = { total: objects.length, done: 0, copied: 0, skipped: 0, bytes: 0, failed: 0 };
  const failures: { key: string; error: string }[] = [];
  const work = objects.filter((o) => {
    if (!needsCopy(o, there.get(o.key))) {
      progress.done += 1;
      progress.skipped += 1;
      return false;
    }
    return true;
  });
  await options.onProgress?.({ ...progress });

  const tmp = await mkdtemp(path.join(options.tmpDir ?? os.tmpdir(), "deskzo-box-move-"));
  let next = 0;
  const worker = async () => {
    for (;;) {
      if (options.stop?.()) return;
      const o = work[next++];
      if (!o) return;
      const file = path.join(tmp, randomBytes(8).toString("hex"));
      try {
        const found = await withRetries(() => from.getToFile(o.key, file));
        if (found) {
          await withRetries(() => to.putFile(o.key, file));
          progress.copied += 1;
          progress.bytes += o.size;
        } else {
          progress.skipped += 1;
        }
      } catch (err) {
        progress.failed += 1;
        failures.push({ key: o.key, error: err instanceof Error ? err.message : String(err) });
      } finally {
        await rm(file, { force: true }).catch(() => undefined);
      }
      progress.done += 1;
      await options.onProgress?.({ ...progress });
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.max(1, Math.min(16, options.concurrency ?? 4)) }, worker));
  } finally {
    await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
  return { ...progress, failures };
}

/** The objects of `from` that `to` still needs (`needsCopy`). Empty: everything is across. */
export async function missingIn(from: OffsiteStore, to: OffsiteStore): Promise<string[]> {
  const [source, target] = await Promise.all([from.list(""), to.list("")]);
  const there = new Map(target.objects.map((o) => [o.key, o]));
  return source.objects.filter((o) => !isMarker(o) && needsCopy(o, there.get(o.key))).map((o) => o.key);
}
