/**
 * Moving the storage box (src/lib/storage/move-engine.ts) against two real stores — folders here, as the box's own
 * check uses — with no database: `npx tsx scripts/check-storage-move.ts`.
 *
 *   - every file copied; one already across skipped; folder markers left out
 *   - a key written again in the new store during the move is never overwritten by the old store's copy
 *   - going back (a cancelled move) brings what reached only the new store to the old one
 *   - a file deleted while the copy runs is skipped, not an error
 *   - the box while moving: writes to the new store, reads fall back to the old, listings are both, deletes both
 *   - a big file goes through disk and arrives whole
 *   - nothing is left once the copy is done (`missingIn`), and a store can't be copied onto itself
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, utimes } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { openStore, type OffsiteStore } from "../src/lib/offsite/store";
import { copyMissing, missingIn, movingStore, needsCopy } from "../src/lib/storage/move-engine";

let failures = 0;
function ok(what: string, cond: boolean, detail = ""): void {
  if (cond) console.log(`  ✓ ${what}`);
  else {
    failures += 1;
    console.log(`  ✗ ${what}${detail ? ` — ${detail}` : ""}`);
  }
}

const folderStore = (dir: string): OffsiteStore => openStore({ provider: "filesystem", path: dir, prefix: "" }, null);
const sha = (b: Buffer | null) => (b ? createHash("sha256").update(b).digest("hex") : "none");

async function main() {
  const root = await mkdtemp(path.join(os.tmpdir(), "deskzo-check-move-"));
  try {
    const oldDir = path.join(root, "old");
    const newDir = path.join(root, "new");
    const old = folderStore(oldDir);
    const fresh = folderStore(newDir);

    console.log("Copy");
    const big = randomBytes(6 * 1024 * 1024);
    await old.put("workspaces/w1/files/employee-documents/2026-11/aaaaaaaaaaaaaaaaaaaaaaaa", Buffer.from("one"));
    await old.put("workspaces/w1/recordings/2026-11/r1", Buffer.from("recording"));
    await old.put("workspaces/w2/files/photos/2026-11/bbbbbbbbbbbbbbbbbbbbbbbb", big);
    await old.put("support/w1/req1/att1", Buffer.from("attachment"));
    await old.put("offsite/index.json", Buffer.from('{"v":1}'));
    // Already across, same size: skipped.
    await fresh.put("support/w1/req1/att1", Buffer.from("attachment"));
    // Written again in the new store during the move (newer, another size): must not be overwritten.
    await fresh.put("offsite/index.json", Buffer.from('{"v":2,"more":true}'));
    const past = new Date(Date.now() - 3_600_000);
    await utimes(path.join(oldDir, "offsite/index.json"), past, past);

    const progress: number[] = [];
    const first = await copyMissing(old, fresh, { concurrency: 3, onProgress: (p) => void progress.push(p.done) });
    ok("five files seen", first.total === 5, JSON.stringify(first));
    ok("three copied, two skipped", first.copied === 3 && first.skipped === 2, JSON.stringify(first));
    ok("no failures", first.failed === 0 && first.failures.length === 0);
    ok("progress reported to the end", progress.at(-1) === 5);
    ok("the big file arrives whole", sha(await fresh.get("workspaces/w2/files/photos/2026-11/bbbbbbbbbbbbbbbbbbbbbbbb")) === sha(big));
    ok("a newer copy in the new store is kept", (await fresh.get("offsite/index.json"))?.toString() === '{"v":2,"more":true}');
    ok("nothing left to copy", (await missingIn(old, fresh)).length === 0);
    const again = await copyMissing(old, fresh);
    ok("a second pass copies nothing", again.copied === 0 && again.skipped === 5, JSON.stringify(again));

    console.log("needsCopy");
    const t = (ms: number) => new Date(ms);
    ok("missing → copy", needsCopy({ key: "k", size: 1, modified: t(1) }, undefined));
    ok("same size → no", !needsCopy({ key: "k", size: 1, modified: t(5) }, { key: "k", size: 1, modified: t(1) }));
    ok("other size, source older → no", !needsCopy({ key: "k", size: 1, modified: t(1) }, { key: "k", size: 2, modified: t(5) }));
    ok("other size, source newer → copy", needsCopy({ key: "k", size: 1, modified: t(5) }, { key: "k", size: 2, modified: t(1) }));
    ok("other size, no times → no", !needsCopy({ key: "k", size: 1, modified: null }, { key: "k", size: 2, modified: null }));

    console.log("The box while moving");
    const box = movingStore(fresh, old);
    await old.put("workspaces/w1/files/close-attachments/2026-11/cccccccccccccccccccccccc", Buffer.from("only-old"));
    ok("a read falls back to the old store", (await box.get("workspaces/w1/files/close-attachments/2026-11/cccccccccccccccccccccccc"))?.toString() === "only-old");
    const file = path.join(root, "via-file");
    ok("getToFile falls back too", await box.getToFile("workspaces/w1/files/close-attachments/2026-11/cccccccccccccccccccccccc", file));
    await box.put("workspaces/w3/files/quick-templates/2026-12/dddddddddddddddddddddddd", Buffer.from("new-write"));
    ok("a write goes to the new store", (await fresh.get("workspaces/w3/files/quick-templates/2026-12/dddddddddddddddddddddddd"))?.toString() === "new-write");
    ok("and not to the old", (await old.get("workspaces/w3/files/quick-templates/2026-12/dddddddddddddddddddddddd")) === null);
    const listed = await box.list("workspaces/", { delimiter: true });
    ok("a listing is both stores", ["workspaces/w1/", "workspaces/w2/", "workspaces/w3/"].every((p) => listed.prefixes.includes(p)), JSON.stringify(listed.prefixes));
    await box.remove("workspaces/w1/recordings/2026-11/r1");
    ok("a delete removes from both", (await fresh.get("workspaces/w1/recordings/2026-11/r1")) === null && (await old.get("workspaces/w1/recordings/2026-11/r1")) === null);
    ok("a missing file reads as null", (await box.get("nope/none")) === null);

    console.log("Going back (cancel)");
    const back = await copyMissing(fresh, old);
    ok("what reached only the new store is copied back", (await old.get("workspaces/w3/files/quick-templates/2026-12/dddddddddddddddddddddddd"))?.toString() === "new-write", JSON.stringify(back));
    ok("the newer index goes back too", (await old.get("offsite/index.json"))?.toString() === '{"v":2,"more":true}');
    ok("nothing left in either direction", (await missingIn(fresh, old)).length === 0);

    console.log("Deleted while copying");
    const third = folderStore(path.join(root, "third"));
    const vanishing: OffsiteStore = {
      ...old,
      label: old.label,
      fingerprint: `${old.fingerprint}|vanishing`,
      list: (p, o) => old.list(p, o),
      async getToFile(key, f) {
        if (key.startsWith("support/")) return false;
        return old.getToFile(key, f);
      },
    };
    const gone = await copyMissing(vanishing, third);
    ok("a file gone meanwhile is skipped, not failed", gone.failed === 0 && gone.skipped >= 1, JSON.stringify(gone));

    console.log("Refusals");
    const self = await copyMissing(old, old).then(
      () => false,
      () => true,
    );
    ok("a store can't be copied onto itself", self);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  console.log(failures ? `\n${failures} failed` : "\nAll passed");
  process.exit(failures ? 1 : 0);
}

void main();
