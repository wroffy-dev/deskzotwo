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

/** How far a move's copy has got, as its state keeps it (`MoveState` in src/lib/storage/box.ts). */
export type PassCounts = { pass: number; total: number; done: number; copied: number; bytes: number; failed: number };

/**
 * A move's copy: two passes of `copyMissing` — the second takes what the first missed — then a check that nothing is
 * left. `back` (a cancelled move) numbers the passes -1 and -2. `save` is called with the counts as they change:
 * `final` after each pass, not while one runs. Throws, with what failed, when anything is still not across; the
 * counts already saved say how far it got, and running it again carries on from there.
 */
export async function copyPasses<S extends PassCounts>(
  start: S,
  from: OffsiteStore,
  to: OffsiteStore,
  back: boolean,
  save: (state: S, final: boolean) => Promise<void>,
  options: { saveEveryMs?: number; tmpDir?: string } = {},
): Promise<S> {
  let state = start;
  const totals = { copied: start.copied, bytes: start.bytes };
  let lastSave = 0;
  for (let pass = 1; pass <= 2; pass += 1) {
    state = { ...state, pass: back ? -pass : pass };
    const result = await copyMissing(from, to, {
      tmpDir: options.tmpDir,
      onProgress: async (p) => {
        state = { ...state, total: p.total, done: p.done, failed: p.failed };
        if (Date.now() - lastSave > (options.saveEveryMs ?? 3_000)) {
          lastSave = Date.now();
          await save({ ...state, copied: totals.copied + p.copied, bytes: totals.bytes + p.bytes }, false);
        }
      },
    });
    totals.copied += result.copied;
    totals.bytes += result.bytes;
    state = { ...state, copied: totals.copied, bytes: totals.bytes, failed: result.failed };
    await save(state, true);
    if (pass === 2 && result.failed) {
      const some = result.failures.slice(0, 3).map((f) => `${f.key}: ${f.error}`).join("; ");
      throw new OffsiteError(`${result.failed} files wouldn't copy (${some}). Try again.`);
    }
  }
  const left = await missingIn(from, to);
  if (left.length) throw new OffsiteError(`${left.length} files are still not across (${left.slice(0, 3).join(", ")}). Try again.`);
  return state;
}

/** The workspace a key or listing prefix belongs to: "workspaces/<id>/…" → id. */
export function workspaceOfKey(key: string): string | null {
  return key.match(/^workspaces\/([^/]+)\//)?.[1] ?? null;
}

/**
 * The box with some workspaces' files in stores of their own (owner, 1 Dec 2026, phase 3): every key under
 * `workspaces/<id>/` goes to that workspace's store when it has one (`routes`), every other key to `base`. A store of
 * a workspace's own holds the same keys it would in the box, so moving a workspace's files is a copy of one folder.
 *
 * A listing inside one workspace's folder is that store's alone. One that spans workspaces ("", "workspaces/") is the
 * box's — leaving out what it still holds of the workspaces kept elsewhere (copies left behind by a move) — and each
 * of those workspaces' own, limited to its own folder (one bucket may hold several workspaces').
 */
export function routedStore(base: OffsiteStore, routes: ReadonlyMap<string, OffsiteStore>): OffsiteStore {
  if (!routes.size) return base;
  const pick = (key: string) => {
    const id = workspaceOfKey(key);
    return (id && routes.get(id)) || base;
  };
  const folderOf = (id: string) => `workspaces/${id}/`;
  const ids = [...routes.keys()];
  return {
    label: base.label,
    // The box's own: what is kept outside workspaces' folders (backups, support files) is where it was, and the
    // off-site sync's record is keyed on it — a workspace given a store of its own mustn't make it start again.
    fingerprint: base.fingerprint,
    put: (key, body) => pick(key).put(key, body),
    putFile: (key, file) => pick(key).putFile(key, file),
    get: (key) => pick(key).get(key),
    getToFile: (key, file) => pick(key).getToFile(key, file),
    remove: (key) => pick(key).remove(key),
    async list(prefix, options): Promise<Listing> {
      if (workspaceOfKey(prefix)) return pick(prefix).list(prefix, options);
      // Only the workspaces whose folder this listing reaches into, or sits inside.
      const touched = ids.filter((id) => folderOf(id).startsWith(prefix) || prefix.startsWith(folderOf(id)));
      const [own, ...theirs] = await Promise.all([base.list(prefix, options), ...touched.map((id) => routes.get(id)!.list(prefix, options))]);
      const elsewhere = (key: string) => touched.some((id) => key.startsWith(folderOf(id)));
      const objects = new Map<string, OffsiteObject>();
      const prefixes = new Set<string>();
      for (const o of own.objects) if (!elsewhere(o.key)) objects.set(o.key, o);
      for (const p of own.prefixes) if (!elsewhere(p)) prefixes.add(p);
      touched.forEach((id, i) => {
        const folder = folderOf(id);
        for (const o of theirs[i].objects) if (o.key.startsWith(folder)) objects.set(o.key, o);
        for (const p of theirs[i].prefixes) if (p.startsWith(folder) || folder.startsWith(p)) prefixes.add(p);
      });
      return { objects: [...objects.values()].sort((x, y) => (x.key < y.key ? -1 : 1)), prefixes: [...prefixes].sort() };
    },
  };
}
