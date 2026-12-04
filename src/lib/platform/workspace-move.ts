import { randomBytes, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import type { PrismaClient } from "@prisma/client";
import { backupBase, releaseLockOf, restoreInProgressFor, takeLock } from "@/lib/backup/maintenance";
import { parseDatabaseUrl } from "@/lib/backup/policy";
import { runRestore } from "@/lib/backup/restore-tool";
import { dumpStream, resolveDumpTool } from "@/lib/backup/run";
import { freeSpace } from "@/lib/bundle/jobs";
import { readyAppServers, setWorkspaceApp, workspaceAppView, type WorkspaceAppView } from "@/lib/platform/app-servers";
import { controlDb } from "@/lib/platform/control-db";
import { dbServerChoices, dbServerNames, readyDbServer } from "@/lib/platform/db-servers";
import { takeLease } from "@/lib/platform/fanout";
import { openForTenant, sealForTenant } from "@/lib/platform/kek";
import { latestMigrationName, migrateDeploy } from "@/lib/platform/migrate";
import {
  createWorkspaceDatabase,
  dropWorkspaceDatabase,
  fenceWorkspaceDatabase,
  newWorkspaceDatabaseName,
  retireWorkspaceRole,
  serverMajorVersion,
  sessionsAtWork,
  unfenceWorkspaceDatabase,
  withoutRoleLimits,
} from "@/lib/platform/provisioner";
import { ConsoleRefused } from "@/lib/platform/refused";
import { directClient } from "@/lib/tenancy/direct-client";
import { forgetRegistry, tenantById } from "@/lib/tenancy/registry";
import { runAsTenant } from "@/lib/tenancy/resolve";

/**
 * Moving a workspace's database to another server (owner, 2 Dec 2026): the CRM's own, or one of our database servers
 * (src/lib/platform/db-servers.ts), either way and back. Asked for in the console (Workspace › Operations); carried out
 * by the platform worker (scripts/platform-worker.ts), one at a time. Its files stay where they are; its code runs on the
 * CRM's own server, unless the move takes it along (src/lib/platform/app-servers.ts).
 *
 *   1. hold     The workspace is held: its restore lock is taken (the maintenance page, in every process at once) and
 *               `tenants.movingAt` is set (no scheduled job starts for it, and the registry serves it as held). Then a
 *               wait, so every process has seen it, and for jobs already running in it to end. One that doesn't end
 *               in time: the move is called off, nothing having changed.
 *   2. fence    On the old server its role's password is changed, its sessions ended, and it is made read-only. From
 *               here nothing — a process that missed the hold included — can write to the old database, so nothing
 *               written can be left behind.
 *   3. copy     pg_dump to a file only the worker's user can read, pg_restore into a new database on the new server.
 *   4. check    Every table's rows counted and hashed on both sides, every sequence, and the columns, indexes and constraints.
 *               Anything different: called off.
 *   5. switch   In one transaction the workspace's address becomes the new database's — only if nobody asked to cancel
 *               and this worker still has the move. Then the hold is lifted.
 *
 * Called off, failed or cancelled before the switch: the old role's password is put back, the half-made copy dropped,
 * the hold lifted — the workspace opens where it was. A worker that dies is noticed by its heartbeat and the next
 * worker does the same (`recoverStaleMoves`). After the switch nothing is undone: the old copy, which nothing can
 * write to, is kept OLD_COPY_DAYS and then dropped (staff may drop it sooner). To go back, move it back.
 *
 * A release's migration run cancels a move that is under way and waits for it (src/lib/platform/tenant-migrations.ts),
 * so no workspace is left out of a release.
 */

export class MoveRefused extends ConsoleRefused {}
/** Called off for a reason worth telling staff as it is. */
class CalledOff extends Error {}
/** This worker no longer has the move: another has taken it over. */
class Lost extends Error {}

export const OLD_COPY_DAYS = 7;
export const MOVE_STALE_MS = 90_000;

/** The waits, which the check suite shortens. */
export const MOVE_TIMING = {
  /** Every process has seen the hold after this: longer than the registry remembers a workspace (30 s). */
  graceMs: 35_000,
  jobsMs: 5 * 60_000,
  sessionsMs: 90_000,
  beatMs: 10_000,
};

/** For the check suite: called as each step is reached, and may throw. */
export const moveHooks: { at: ((point: "held" | "fenced" | "copied" | "checked" | "switched", move: { id: string; tenantId: string }) => Promise<void>) | null } = { at: null };

const ROLE = /^w_[0-9a-f]{12}$/;
const day = 86_400_000;

export type MoveStatus = "WAITING" | "RUNNING" | "DONE" | "FAILED" | "CANCELLED";

export type MoveRow = {
  id: string;
  status: MoveStatus;
  step: string;
  fromName: string;
  toName: string;
  error: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  cancelRequested: boolean;
  tables: number | null;
  /** As text: more than a number holds safely. */
  rows: string | null;
  /** The old copy, after a move that was done: until when it is kept, or when it was removed. */
  oldCopy: { keptUntil: Date | null; removedAt: Date | null } | null;
};

export type MoveView = {
  /** Where it is now; null: the CRM's own. */
  here: { id: string | null; name: string };
  /** Where it can go: every READY server, and the CRM's own, but the one it is on. `id` is "own" for the CRM's own. */
  /** `app`: it can run its code too — on `codeOn`, the server itself or a managed database's partner. */
  choices: { id: string; name: string; app: boolean; codeOn: string | null }[];
  /** Where its code runs (src/lib/platform/app-servers.ts). */
  app: WorkspaceAppView;
  /** Why it can't be moved now, if so. */
  blocked: string | null;
  /** The newest first. */
  moves: MoveRow[];
};

const OWN_NAME = "The CRM's own server";
const nameOf = (names: Map<string, string>, id: string | null) => (id === null ? OWN_NAME : (names.get(id) ?? "A database server the CRM no longer knows"));

const MOVE_SELECT = {
  id: true,
  status: true,
  step: true,
  fromName: true,
  toName: true,
  error: true,
  createdAt: true,
  startedAt: true,
  finishedAt: true,
  cancelRequestedAt: true,
  tables: true,
  rows: true,
  dropAfter: true,
  droppedAt: true,
} as const;

/** Whether a workspace has a move waiting or under way. */
export async function openMove(tenantId: string): Promise<{ id: string; status: string } | null> {
  return controlDb().workspaceMove.findFirst({ where: { tenantId, status: { in: ["WAITING", "RUNNING"] } }, select: { id: true, status: true } });
}

/** Why this workspace can't be moved, or null. */
async function blockedBy(t: { slug: string; status: string; isDefault: boolean; dbName: string | null; dbRole: string | null; dbUrlCipher: string | null; id: string }): Promise<string | null> {
  if (t.isDefault) return "The first workspace is the installation's own and isn't moved.";
  if (t.status === "DEPROVISIONED") return "It is closed.";
  if (t.status === "PROVISIONING") return "It is still being set up.";
  if (t.status === "MIGRATING") return "It is held for a failed migration: bring it through that first.";
  if (!t.dbName || !t.dbRole || !t.dbUrlCipher) return "It has no database yet.";
  if (!ROLE.test(t.dbName) || !ROLE.test(t.dbRole)) return "Its database wasn't made by the platform, so it is moved by hand.";
  if (restoreInProgressFor({ id: t.id, isDefault: t.isDefault })) return "It is being restored from a backup: wait for that to finish.";
  return restoreRunning(t.id);
}

/** A restore of it, or of everything, from a Backup & Restore bundle whose worker is still heard from. */
async function restoreRunning(tenantId: string): Promise<string | null> {
  const fresh = new Date(Date.now() - 30 * 60_000);
  const restore = await controlDb().restoreRun.findFirst({ where: { status: "RUNNING", OR: [{ kind: "FULL" }, { tenantId }], AND: [{ OR: [{ beatAt: { gte: fresh } }, { beatAt: null, startedAt: { gte: fresh } }] }] }, select: { id: true } });
  if (restore) return "A restore from a backup is running: wait for it to finish.";
  return null;
}

const BLOCK_SELECT = { id: true, slug: true, status: true, isDefault: true, dbName: true, dbRole: true, dbUrlCipher: true, dbServerId: true } as const;

/** What the Operations tab shows: where the workspace is, where it can go, and its moves. */
export async function moveView(tenantId: string): Promise<MoveView> {
  const control = controlDb();
  const [tenant, names, servers, apps, app, moves] = await Promise.all([
    control.tenant.findUnique({ where: { id: tenantId }, select: BLOCK_SELECT }),
    dbServerNames(),
    dbServerChoices(),
    readyAppServers(),
    workspaceAppView(tenantId),
    control.workspaceMove.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 5, select: MOVE_SELECT }),
  ]);
  if (!tenant) throw new MoveRefused("That workspace no longer exists.");
  const here = tenant.dbServerId;
  const choices = [...(here === null ? [] : [{ id: "own", name: OWN_NAME, app: false, codeOn: null }]), ...servers.filter((s) => s.id !== here).map((s) => ({ id: s.id, name: s.name, app: apps.has(s.id), codeOn: apps.get(s.id) ?? null }))];
  return {
    here: { id: here, name: nameOf(names, here) },
    choices,
    app,
    blocked: await blockedBy(tenant),
    moves: moves.map((m) => ({
      id: m.id,
      status: m.status as MoveStatus,
      step: m.step,
      fromName: m.fromName,
      toName: m.toName,
      error: m.error,
      createdAt: m.createdAt,
      startedAt: m.startedAt,
      finishedAt: m.finishedAt,
      cancelRequested: !!m.cancelRequestedAt,
      tables: m.tables,
      rows: m.rows === null ? null : m.rows.toString(),
      oldCopy: m.status === "DONE" ? { keptUntil: m.droppedAt ? null : m.dropAfter, removedAt: m.droppedAt } : null,
    })),
  };
}

/**
 * Asks for a move. `target`: a database server's id, or null for the CRM's own. `withApp`: its code is to run there too.
 * The worker starts it within seconds.
 */
export async function requestMove(tenantId: string, target: string | null, by: string, withApp = false): Promise<{ id: string; fromName: string; toName: string }> {
  const control = controlDb();
  const tenant = await control.tenant.findUnique({ where: { id: tenantId }, select: BLOCK_SELECT });
  if (!tenant) throw new MoveRefused("That workspace no longer exists.");
  const blocked = await blockedBy(tenant);
  if (blocked) throw new MoveRefused(blocked);
  if (tenant.dbServerId === target) throw new MoveRefused("It is on that server already.");
  if (target !== null) await readyDbServer(target);
  if (withApp && (target === null || !(await readyAppServers()).has(target))) throw new MoveRefused("That server can't run workspaces' code now: look at its page in the admin console, or move the database alone.");
  if (await openMove(tenantId)) throw new MoveRefused("A move of this workspace is already waiting or under way.");
  await checkServers(tenant.dbServerId, target);
  const names = await dbServerNames();
  const fromName = nameOf(names, tenant.dbServerId);
  const toName = nameOf(names, target);
  try {
    const row = await control.workspaceMove.create({
      data: { tenantId, fromServerId: tenant.dbServerId, toServerId: target, fromName, toName, withApp, oldDbName: tenant.dbName!, oldDbRole: tenant.dbRole!, createdBy: by },
      select: { id: true },
    });
    return { id: row.id, fromName, toName };
  } catch (err) {
    // The one-open-move index: two people asked at once.
    if (err instanceof Error && err.message.includes("workspace_moves_one_open")) throw new MoveRefused("A move of this workspace is already waiting or under way.");
    if ((err as { code?: unknown }).code === "P2002") throw new MoveRefused("A move of this workspace is already waiting or under way.");
    throw err;
  }
}

/** Both servers answer, and the new one's Postgres is no older: a dump goes to the same major version or a newer one. */
async function checkServers(from: string | null, to: string | null): Promise<void> {
  const versionOf = async (at: string | null, which: string) =>
    serverMajorVersion(at).catch((err) => {
      console.error(`[move] the ${which} server didn't answer: ${describe(err)}`);
      throw new MoveRefused(`The ${which} server's Postgres didn't answer. Check it on its server's page in the admin console, then try again.`);
    });
  const [old, next] = await Promise.all([versionOf(from, "old"), versionOf(to, "new")]);
  if (next < old) throw new MoveRefused(`The new server runs Postgres ${next}, older than the ${old} the workspace is on: a database can't be moved to an older version.`);
}

/** Asks a move to stop. One that hasn't started ends at once; one under way is put back by its worker — unless it has switched. */
export async function requestCancel(tenantId: string, moveId: string, by: string): Promise<void> {
  const control = controlDb();
  const now = new Date();
  const waiting = await control.workspaceMove.updateMany({ where: { id: moveId, tenantId, status: "WAITING" }, data: { status: "CANCELLED", step: "Cancelled before it started", finishedAt: now, cleanedAt: now, cancelRequestedAt: now, cancelledBy: by } });
  if (waiting.count) return;
  const running = await control.workspaceMove.updateMany({ where: { id: moveId, tenantId, status: "RUNNING", cancelRequestedAt: null }, data: { cancelRequestedAt: now, cancelledBy: by } });
  if (!running.count) throw new MoveRefused("That move has ended, or is being stopped already.");
}

/** The old copy of a finished move dropped at the worker's next turn, instead of when its time is up. */
export async function dropOldCopyNow(tenantId: string, moveId: string): Promise<void> {
  const set = await controlDb().workspaceMove.updateMany({ where: { id: moveId, tenantId, status: "DONE", droppedAt: null, dropDbName: { not: null } }, data: { dropAfter: new Date() } });
  if (!set.count) throw new MoveRefused("Its old copy is gone already.");
}

// ─── The worker's turn ───────────────────────────────────────────────────────────────────────────

let lastSweep = 0;
/** For the check suite: the next turn sweeps, without waiting its minute. */
export function resetSweepForChecks(): void {
  lastSweep = 0;
}

/**
 * The worker's turn: moves whose worker died are put back, copies whose time is up are dropped, and the next move
 * waiting is carried out. Returns what it did in a line, or null.
 */
export async function runMoves(): Promise<string | null> {
  await recoverStaleMoves();
  if (Date.now() - lastSweep > 60_000) {
    lastSweep = Date.now();
    await finishCleaning();
    await dropDueCopies();
  }
  const claimed = await claimMove();
  return claimed ? runMove(claimed) : null;
}

type Claimed = { id: string; token: string };

const migrationRunning = async () =>
  !!(await controlDb().tenantJobLease.findFirst({ where: { tenantId: "platform", job: "migrate", leasedUntil: { gt: new Date() } }, select: { tenantId: true } }));

/** Takes the oldest move waiting — none while another runs, or while a release's migrations do. */
async function claimMove(): Promise<Claimed | null> {
  const control = controlDb();
  const next = await control.workspaceMove.findFirst({ where: { status: "WAITING" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!next || (await migrationRunning())) return null;
  const token = randomUUID();
  const now = new Date();
  // One at a time: the row is taken only while no other is RUNNING.
  const taken = await control.$executeRaw`
    UPDATE "workspace_moves" SET "status" = 'RUNNING', "token" = ${token}, "startedAt" = ${now}, "heartbeatAt" = ${now}, "step" = 'Starting'
    WHERE "id" = ${next.id} AND "status" = 'WAITING' AND NOT EXISTS (SELECT 1 FROM "workspace_moves" WHERE "status" = 'RUNNING')`.catch((err: unknown) => {
    // Another worker took one in the same moment: the one-running index.
    if (String(err).includes("workspace_moves_one_running") || String(err).includes("23505")) return 0;
    throw err;
  });
  if (!taken) return null;
  // A migration run takes its lease and then looks for running moves; we are running and now look for its lease. One
  // of the two always sees the other.
  if (await migrationRunning()) {
    await control.workspaceMove.updateMany({ where: { id: next.id, token, status: "RUNNING" }, data: { status: "WAITING", token: null, startedAt: null, heartbeatAt: null, step: "Waiting for a release to finish", cancelRequestedAt: null } });
    return null;
  }
  return { id: next.id, token };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A move under way, as this worker holds it: its heartbeat, its step, and whether it was asked to stop. */
class Held {
  readonly abort = new AbortController();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lost = false;
  private cancelled = false;
  constructor(
    readonly id: string,
    readonly token: string,
    private readonly lock: () => Promise<void>,
  ) {}

  start(): void {
    this.timer = setInterval(() => void this.beat(), MOVE_TIMING.beatMs);
    this.timer.unref?.();
  }
  /** Ended when this resolves: a beat under way must not write the hold again after it is lifted. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stopped = true;
    await this.beating;
  }
  private stopped = false;
  private beating: Promise<void> | null = null;
  private async beat(): Promise<void> {
    if (this.beating || this.stopped) return;
    this.beating = (async () => {
      try {
        await this.say(null);
        // The hold must not go stale while this works.
        if (!this.stopped) await this.lock().catch((err) => console.error("[move] the hold couldn't be renewed", err));
      } catch (err) {
        if (!(err instanceof Lost) && !(err instanceof CalledOff)) console.error("[move] heartbeat failed", err);
      }
    })();
    await this.beating;
    this.beating = null;
  }
  /** Writes the step and the heartbeat, and throws if this worker has lost the move or was asked to stop. */
  async say(step: string | null): Promise<void> {
    const control = controlDb();
    const { count } = await control.workspaceMove.updateMany({ where: { id: this.id, token: this.token, status: "RUNNING" }, data: { heartbeatAt: new Date(), ...(step === null ? {} : { step }) } });
    if (!count) {
      this.lost = true;
      this.abort.abort();
    } else if ((await control.workspaceMove.findUnique({ where: { id: this.id }, select: { cancelRequestedAt: true } }))?.cancelRequestedAt) {
      this.cancelled = true;
      this.abort.abort();
    }
    this.check();
  }
  check(): void {
    if (this.lost) throw new Lost("another worker has taken the move over");
    if (this.cancelled) throw new CalledOff("cancelled");
  }
  get wasLost() {
    return this.lost;
  }
  get wasCancelled() {
    return this.cancelled;
  }
}

async function runMove(claimed: Claimed): Promise<string> {
  const control = controlDb();
  const move = await control.workspaceMove.findUniqueOrThrow({ where: { id: claimed.id } });
  const tenant = await control.tenant.findUniqueOrThrow({ where: { id: move.tenantId }, select: { ...BLOCK_SELECT, schemaVersion: true } });
  const held = new Held(move.id, claimed.token, () => lock(move.tenantId, move.id));
  let touched = false;
  let locking = false;
  const label = `${tenant.slug}: ${move.fromName} → ${move.toName}`;
  try {
    // ── 1. Hold ────────────────────────────────────────────────────────────────────────────────
    const blocked = await blockedBy(tenant);
    if (blocked) throw new CalledOff(blocked);
    if (tenant.dbName !== move.oldDbName || tenant.dbServerId !== move.fromServerId) throw new CalledOff("Its database has changed since the move was asked for.");
    if (move.toServerId !== null) await readyDbServer(move.toServerId);
    await checkServers(move.fromServerId, move.toServerId);
    const tools = await dumpTools();
    const oldUrl = openForTenant(tenant.id, "db-url", tenant.dbUrlCipher!);
    const old = parseDatabaseUrl(oldUrl);
    if (!old) throw new CalledOff("Its database address can't be read.");
    const size = await databaseSize(oldUrl);
    const work = moveDir(move.id);
    const free = await freeSpace(backupBase());
    if (free < size + 256 * 1024 * 1024) throw new CalledOff(`The CRM's server hasn't the disk space to copy it: the database is ${mb(size)}, and ${mb(free)} is free.`);

    // A migration of it running now has this lease; while we have it, none starts. Ours by the move's name, so a
    // worker that takes the move over can let it go.
    if (!(await takeLease(tenant.id, "migrate", 10 * 60_000))) throw new CalledOff("A migration of it is running. Try again when it has finished.");
    await control.tenantJobLease.updateMany({ where: { tenantId: tenant.id, job: "migrate" }, data: { holder: `move:${move.id}`, leasedUntil: new Date(Date.now() + 24 * 3_600_000) } });
    await held.say("Holding the workspace");
    touched = true;
    await control.tenant.update({ where: { id: tenant.id }, data: { movingAt: new Date() } });
    await lock(tenant.id, move.id);
    held.start();
    forgetRegistry();
    await moveHooks.at?.("held", move);
    await idle(held, MOVE_TIMING.graceMs);
    // A restore that started in the moment before it was held.
    const restoring = await restoreRunning(tenant.id);
    if (restoring) throw new CalledOff(restoring);
    await held.say("Waiting for its running jobs to finish");
    await jobsEnded(held, tenant.id);
    await sessionsEnded(held, tenant.dbName!, tenant.dbRole!, move.fromServerId);

    // ── 2. Fence ───────────────────────────────────────────────────────────────────────────────
    await held.say("Locking the old database");
    const password = randomBytes(24).toString("base64url");
    locking = true;
    await fenceWorkspaceDatabase(tenant.dbName!, tenant.dbRole!, password, move.fromServerId);
    const fenced = withPassword(oldUrl, password);
    // Taken over and put back by another worker in the same moment (this one stood still for long): what was just
    // locked is opened again.
    await held.say(null).catch(async (err) => {
      if (err instanceof Lost) {
        const now = await control.tenant.findUnique({ where: { id: tenant.id }, select: { dbName: true, movingAt: true } });
        if (now?.dbName === tenant.dbName && !now.movingAt) await unfenceWorkspaceDatabase(tenant.dbRole!, old.password, move.fromServerId);
      }
      throw err;
    });
    await moveHooks.at?.("fenced", move);

    // ── 3. Copy ────────────────────────────────────────────────────────────────────────────────
    const newName = newWorkspaceDatabaseName();
    // Written down before it is made, so a worker that dies here leaves nothing unknown behind.
    await control.workspaceMove.updateMany({ where: { id: move.id, token: claimed.token }, data: { newDbName: newName, newDbRole: newName, sizeBytes: BigInt(size) } });
    await held.say(`Copying the data out (${mb(size)})`);
    await mkdir(work, { recursive: true, mode: 0o700 });
    const file = path.join(work, "copy.dump");
    const { stream, done } = dumpStream(tools.dump, { ...old, password }, 1);
    await pipeline(stream, createWriteStream(file, { mode: 0o600 }), { signal: held.abort.signal }).catch(async (err) => {
      held.check();
      throw (await done.then(() => null, (e: unknown) => e)) ?? err;
    });
    await done;
    const dumped = (await stat(file)).size;
    if (dumped === 0) throw new Error("pg_dump wrote nothing.");
    await held.say(`Making the database on ${move.toName}`);
    const made = await createWorkspaceDatabase(move.toServerId, { name: newName });
    await held.say(`Copying the data in (${mb(dumped)} compressed)`);
    const next = parseDatabaseUrl(made.url)!;
    await withoutRoleLimits(made.dbRole, () => runRestore(tools.restore, file, next, held.abort.signal), move.toServerId);
    await rm(work, { recursive: true, force: true });
    await moveHooks.at?.("copied", move);

    // ── 4. Check ───────────────────────────────────────────────────────────────────────────────
    await held.say("Checking every table on both servers");
    const counted = await compare(fenced, made.url, held);
    await held.say("Getting it ready");
    const schemaBefore = tenant.schemaVersion;
    await migrateDeploy(made.url);
    await analyse(made.url);
    await moveHooks.at?.("checked", move);
    await held.say("Switching over");

    // ── 5. Switch ──────────────────────────────────────────────────────────────────────────────
    const now = new Date();
    const latest = latestMigrationName();
    await control.$transaction(async (tx) => {
      const mine = await tx.workspaceMove.updateMany({
        where: { id: move.id, token: claimed.token, status: "RUNNING", cancelRequestedAt: null },
        data: {
          status: "DONE",
          step: "Moved",
          finishedAt: now,
          tables: counted.tables,
          rows: counted.rows,
          dropDbName: tenant.dbName,
          dropDbRole: tenant.dbRole,
          dropServerId: move.fromServerId,
          dropAfter: new Date(now.getTime() + OLD_COPY_DAYS * day),
        },
      });
      if (!mine.count) throw new CalledOff("cancelled");
      // Its status is left as it is: one held for billing while it moved stays held.
      const switched = await tx.tenant.updateMany({
        where: { id: tenant.id, dbName: tenant.dbName, dbServerId: move.fromServerId, movingAt: { not: null }, status: { not: "DEPROVISIONED" } },
        data: { dbName: made.dbName, dbRole: made.dbRole, dbUrlCipher: sealForTenant(tenant.id, "db-url", made.url), dbServerId: move.toServerId, appServerId: null, appPort: null, schemaVersion: latest ?? schemaBefore, movingAt: null },
      });
      if (!switched.count) throw new CalledOff("Its record changed while it was being moved.");
      await tx.platformAuditLog.create({
        data: { actorKind: "SYSTEM", actor: "platform-worker", action: "tenant.move.done", tenantId: tenant.id, detail: { from: move.fromName, to: move.toName, tables: counted.tables, rows: counted.rows.toString() } },
      });
    });
    await held.stop();
    forgetRegistry();
    await moveHooks.at?.("switched", move);
    // Every process has forgotten the old address before anybody is let in.
    await wait(MOVE_TIMING.graceMs);
    await cleanUp({ id: move.id, tenantId: tenant.id, status: "DONE", oldDbRole: tenant.dbRole!, fromServerId: move.fromServerId });
    // Its code after it: never a reason to undo the move. The main app serves it until its container there is up.
    if (move.withApp) {
      await setWorkspaceApp(tenant.id, true).catch(async (err) => {
        console.error(`[move] ${label}: its code stayed on the CRM's own server`, err);
        await control.workspaceMove.updateMany({ where: { id: move.id }, data: { error: `Its data moved; its code is still on the CRM's own server: ${describe(err)}`.slice(0, 1000) } });
      });
    }
    return `${label}: moved, ${counted.tables} tables, ${counted.rows} rows`;
  } catch (err) {
    await held.stop();
    if (held.wasLost || err instanceof Lost) return `${label}: taken over by another worker`;
    // Past the switch there is nothing to put back: what is left is cleaning up, which the next turn finishes.
    const now = await control.workspaceMove.findUnique({ where: { id: move.id }, select: { status: true } });
    if (now?.status === "DONE") {
      console.error(`[move] ${label}: moved, but cleaning up after it failed — tried again`, err);
      return `${label}: moved`;
    }
    const cancelled = held.wasCancelled || (err instanceof Error && err.message === "cancelled");
    const why = cancelled ? null : describe(err);
    if (!cancelled && !(err instanceof CalledOff)) console.error(`[move] ${label} failed`, err);
    await rm(moveDir(move.id), { recursive: true, force: true }).catch(() => {});
    try {
      await putBack(move.id, claimed.token, { touched, locking, cancelled, why });
    } catch (back) {
      // Still RUNNING: its heartbeat lapses, and a worker tries again.
      console.error(`[move] ${label}: couldn't be put back yet — tried again`, back);
      await control.workspaceMove.updateMany({ where: { id: move.id, token: claimed.token }, data: { step: "Putting it back", error: `${why ?? "Cancelled."} Putting it back failed, and is being tried again: ${describe(back)}`.slice(0, 1000), ...(cancelled ? { cancelRequestedAt: new Date() } : {}) } });
      return `${label}: ${why ?? "cancelled"} — not put back yet`;
    }
    return `${label}: ${why ?? "cancelled"} — put back`;
  }
}

/**
 * The workspace opened again where it was: the old role's password as its address has it, its limits and its writing
 * back, the half-made copy dropped, the hold lifted. Safe to run twice, and for a move that never got as far.
 */
async function putBack(moveId: string, token: string, how: { touched: boolean; locking: boolean; cancelled: boolean; why: string | null }): Promise<void> {
  const control = controlDb();
  const move = await control.workspaceMove.findUniqueOrThrow({ where: { id: moveId } });
  const tenant = await control.tenant.findUnique({ where: { id: move.tenantId }, select: { ...BLOCK_SELECT, schemaVersion: true } });
  const there = !!tenant?.dbUrlCipher && tenant.dbName === move.oldDbName && tenant.dbServerId === move.fromServerId;
  if (how.touched && there) {
    const url = openForTenant(tenant.id, "db-url", tenant.dbUrlCipher!);
    const connection = parseDatabaseUrl(url);
    if (!connection) throw new Error("Its database address can't be read.");
    // Not when it never came to that: unlocking ends its sessions, and one at work then is why the move was called off.
    if (how.locking) await unfenceWorkspaceDatabase(move.oldDbRole, connection.password, move.fromServerId);
    // A release may have passed it by while it was held: the new code must not meet an old schema.
    if (tenant.status !== "DEPROVISIONED" && tenant.schemaVersion !== latestMigrationName()) {
      await migrateDeploy(url);
      await control.tenant.update({ where: { id: tenant.id }, data: { schemaVersion: latestMigrationName() } });
    }
  }
  const now = new Date();
  await control.$transaction(async (tx) => {
    const mine = await tx.workspaceMove.updateMany({
      where: { id: moveId, token, status: "RUNNING" },
      data: {
        status: how.cancelled ? "CANCELLED" : "FAILED",
        step: how.cancelled ? "Cancelled — it is open where it was" : "Not moved — it is open where it was",
        error: how.why,
        finishedAt: now,
        // The half-made copy: dropped now, or at a later turn when its server can't be reached.
        ...(move.newDbName ? { dropDbName: move.newDbName, dropDbRole: move.newDbRole, dropServerId: move.toServerId, dropAfter: now } : {}),
      },
    });
    if (!mine.count) throw new Lost("another worker has taken the move over");
    if (how.touched) await tx.tenant.updateMany({ where: { id: move.tenantId }, data: { movingAt: null } });
    await tx.platformAuditLog.create({
      data: { actorKind: "SYSTEM", actor: "platform-worker", action: how.cancelled ? "tenant.move.cancelled" : "tenant.move.failed", tenantId: move.tenantId, detail: { from: move.fromName, to: move.toName, why: how.why } },
    });
  });
  forgetRegistry();
  await cleanUp({ id: moveId, tenantId: move.tenantId, status: "FAILED", oldDbRole: move.oldDbRole, fromServerId: move.fromServerId });
  await dropDueCopies(moveId);
}

/** After a move has ended either way: the hold's file, its lease, and the old role shut. Safe to run again. */
async function cleanUp(m: { id: string; tenantId: string; status: string; oldDbRole: string; fromServerId: string | null }): Promise<void> {
  const tenant = await tenantById(m.tenantId);
  if (tenant) await runAsTenant(tenant, () => releaseLockOf(m.id));
  const now = new Date();
  await controlDb().tenantJobLease.updateMany({ where: { tenantId: m.tenantId, job: "migrate", holder: `move:${m.id}` }, data: { leasedUntil: now, lastFinishedAt: now, lastOk: true, lastError: null } });
  await rm(moveDir(m.id), { recursive: true, force: true }).catch(() => {});
  // The old copy can be opened by nobody but the provisioner. Best effort: it is fenced already.
  if (m.status === "DONE") await retireWorkspaceRole(m.oldDbRole, m.fromServerId).catch((err) => console.error("[move] the old role couldn't be shut", err));
  await controlDb().workspaceMove.updateMany({ where: { id: m.id }, data: { cleanedAt: new Date() } });
}

/** Moves that ended but whose worker died before it had cleaned up. */
async function finishCleaning(): Promise<void> {
  const left = await controlDb().workspaceMove.findMany({ where: { status: { in: ["DONE", "FAILED", "CANCELLED"] }, cleanedAt: null }, take: 20, select: { id: true, tenantId: true, status: true, oldDbRole: true, fromServerId: true } });
  for (const m of left) await cleanUp(m).catch((err) => console.error(`[move] ${m.id} couldn't be cleaned up yet`, err));
}

/**
 * Moves whose worker has not been heard from: taken over and put back. One whose switch had gone through is DONE, and
 * only cleaned up after. Also run by a release's migrations (src/lib/platform/tenant-migrations.ts).
 */
export async function recoverStaleMoves(): Promise<number> {
  const control = controlDb();
  const before = new Date(Date.now() - MOVE_STALE_MS);
  const stale = await control.workspaceMove.findMany({ where: { status: "RUNNING", heartbeatAt: { lt: before } }, select: { id: true, token: true, cancelRequestedAt: true, error: true } });
  let done = 0;
  for (const s of stale) {
    const token = randomUUID();
    const taken = await control.workspaceMove.updateMany({ where: { id: s.id, token: s.token, status: "RUNNING", heartbeatAt: { lt: before } }, data: { token, heartbeatAt: new Date(), step: "Putting it back" } });
    if (!taken.count) continue;
    try {
      await putBack(s.id, token, { touched: true, locking: true, cancelled: !!s.cancelRequestedAt, why: s.cancelRequestedAt ? null : (s.error ?? "The server restarted while it was being moved. Nothing was lost: start the move again.") });
      done += 1;
      console.log(`[move] ${s.id}: its worker stopped — put back`);
    } catch (err) {
      console.error(`[move] ${s.id} couldn't be put back yet`, err);
    }
  }
  return done;
}

/**
 * For a release's migration run, which holds its own lease (so no move starts): a move under way is asked to stop, and
 * waited for. Returns the workspaces still being moved after that — which the run must leave out.
 */
export async function stopMovesForRelease(waitMs: number, log: (line: string) => void = () => {}): Promise<string[]> {
  const control = controlDb();
  const running = () => control.workspaceMove.findMany({ where: { status: "RUNNING" }, select: { id: true, tenantId: true } });
  if ((await running()).length === 0) return [];
  log("  a workspace is being moved to another server: stopping that first…");
  await control.workspaceMove.updateMany({ where: { status: "RUNNING", cancelRequestedAt: null }, data: { cancelRequestedAt: new Date(), cancelledBy: "release" } });
  const until = Date.now() + waitMs;
  for (;;) {
    await recoverStaleMoves();
    const left = await running();
    if (left.length === 0 || Date.now() > until) return left.map((m) => m.tenantId);
    await wait(1_000);
  }
}

/** Copies whose time is up — the old one after a move, a half-made one after a failed move — dropped. Never one a workspace is on. */
async function dropDueCopies(moveId?: string): Promise<void> {
  const control = controlDb();
  const due = await control.workspaceMove.findMany({
    where: { ...(moveId ? { id: moveId } : {}), status: { in: ["DONE", "FAILED", "CANCELLED"] }, droppedAt: null, dropDbName: { not: null }, dropAfter: { lte: new Date() } },
    take: 20,
    select: { id: true, tenantId: true, dropDbName: true, dropDbRole: true, dropServerId: true, status: true },
  });
  for (const d of due) {
    try {
      if (!d.dropDbName || !d.dropDbRole) continue;
      const used = (await control.tenant.count({ where: { dbName: d.dropDbName, status: { not: "DEPROVISIONED" } } })) + (await control.warmDatabase.count({ where: { dbName: d.dropDbName } }));
      if (used) {
        console.error(`[move] ${d.dropDbName} is in use: not dropped`);
        continue;
      }
      await dropWorkspaceDatabase(d.dropDbName, d.dropDbRole, d.dropServerId);
      await control.workspaceMove.update({ where: { id: d.id }, data: { droppedAt: new Date() } });
      if (d.status === "DONE") await control.platformAuditLog.create({ data: { actorKind: "SYSTEM", actor: "platform-worker", action: "tenant.move.old-copy-dropped", tenantId: d.tenantId, detail: { database: d.dropDbName } } });
    } catch (err) {
      console.error(`[move] ${d.dropDbName} couldn't be dropped — tried again later`, err);
      await control.workspaceMove.update({ where: { id: d.id }, data: { dropAfter: new Date(Date.now() + 3_600_000) } }).catch(() => {});
    }
  }
}

// ─── Pieces ──────────────────────────────────────────────────────────────────────────────────────

const moveDir = (id: string) => path.join(backupBase(), "platform", "moves", id);
const mb = (bytes: number) => (bytes < 1024 * 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1048576))} MB` : `${(bytes / 1073741824).toFixed(1)} GB`);

function describe(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  // Never an address with a password in it.
  return text.replace(/postgres(?:ql)?:\/\/\S+/g, "postgresql://…").slice(0, 800);
}

function withPassword(url: string, password: string): string {
  const u = new URL(url);
  u.password = password;
  return u.toString();
}

/** The workspace's maintenance page: its restore lock, held as a move's. Renewed by the heartbeat. */
async function lock(tenantId: string, moveId: string): Promise<void> {
  const tenant = await tenantById(tenantId);
  if (!tenant) throw new Error("The workspace could not be read.");
  await runAsTenant(tenant, () => takeLock(moveId, new Date(), "move"));
}

async function dumpTools() {
  const [dump, restore] = await Promise.all([resolveDumpTool("pg_dump"), resolveDumpTool("pg_restore")]);
  if (!dump || !restore) throw new CalledOff("pg_dump and pg_restore could not be found on the CRM's server.");
  // Inside the database's own container they reach that one server only.
  if (dump.inContainer || restore.inContainer) throw new CalledOff("pg_dump is only inside the database's container here: install the Postgres client tools on the CRM's server, or set PG_DUMP_PATH.");
  return { dump, restore };
}

/** The session as both sides must have it for a row to read the same, and with no time limit. */
const SESSION = "-c timezone=UTC -c datestyle=ISO,YMD -c intervalstyle=postgres -c extra_float_digits=1 -c bytea_output=hex -c statement_timeout=0 -c search_path=public";

async function withClient<T>(url: string, work: (c: PrismaClient) => Promise<T>): Promise<T> {
  const u = new URL(url);
  u.searchParams.set("options", SESSION);
  const c = directClient(u.toString(), { max: 1 });
  try {
    return await work(c);
  } finally {
    await c.$disconnect().catch(() => {});
  }
}

async function databaseSize(url: string): Promise<number> {
  return withClient(url, async (c) => Number((await c.$queryRawUnsafe<{ n: bigint }[]>(`SELECT pg_database_size(current_database())::bigint AS n`))[0]?.n ?? 0));
}

/** A wait that a cancel ends. */
async function idle(held: Held, ms: number): Promise<void> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    held.check();
    await wait(Math.min(500, Math.max(1, until - Date.now())));
  }
  await held.say(null);
}

/** Its scheduled jobs that were running when it was held, ended. */
async function jobsEnded(held: Held, tenantId: string): Promise<void> {
  const until = Date.now() + MOVE_TIMING.jobsMs;
  for (;;) {
    const busy = await controlDb().tenantJobLease.findMany({ where: { tenantId, job: { not: "migrate" }, leasedUntil: { gt: new Date() } }, select: { job: true } });
    if (busy.length === 0) return;
    if (Date.now() > until) throw new CalledOff(`A job is still running in it (${busy.map((b) => b.job).join(", ")}). Try again later.`);
    await idle(held, 1_000);
  }
}

/** Queries, imports, backups still running in its database, ended — so none is cut off half way. */
async function sessionsEnded(held: Held, dbName: string, dbRole: string, at: string | null): Promise<void> {
  const until = Date.now() + MOVE_TIMING.sessionsMs;
  for (;;) {
    const busy = await sessionsAtWork(dbName, dbRole, at);
    if (busy === 0) return;
    if (Date.now() > until) throw new CalledOff("Something is still working in its database (a backup, an import or a long report). Try again later.");
    await idle(held, 1_000);
  }
}

type Table = { schema: string; name: string };
const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

const ask = <T>(c: PrismaClient, sql: string): Promise<T[]> => c.$queryRawUnsafe<T[]>(sql);

const TABLES = `SELECT n.nspname::text AS schema, c.relname::text AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' ORDER BY 1, 2`;
/**
 * What else must be there, by what it is and not by its text: an expression reads differently once it has been dumped
 * and parsed again (a CHECK's `-90`), and means the same. Columns, indexes, constraints, triggers, views, functions,
 * extensions, and every sequence with where it stands.
 */
const OURS = `n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'`;
/** Columns by name: their numbers have gaps where one was dropped, which a copy hasn't. */
const named = (table: string, numbers: string) =>
  `coalesce((SELECT string_agg(coalesce(x.attname::text, '-'), ',' ORDER BY z.o) FROM unnest(${numbers}) WITH ORDINALITY z(no, o) LEFT JOIN pg_attribute x ON x.attrelid = ${table} AND x.attnum = z.no AND z.no <> 0), '')`;
const SHAPE = `SELECT 'column ' || c.oid::regclass || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' ' || a.atthasdef || ' ' || a.attidentity::text || a.attgenerated::text AS line
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r', 'p', 'v', 'm') AND a.attnum > 0 AND NOT a.attisdropped AND ${OURS}
  UNION ALL SELECT 'index ' || i.indexrelid::regclass || ' on ' || i.indrelid::regclass || ' ' || ${named("i.indrelid", "i.indkey::int2[]")} || ' ' || i.indisunique || ' ' || i.indisprimary || ' ' || i.indisvalid || ' ' || (i.indpred IS NOT NULL) || ' ' || am.amname
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_am am ON am.oid = c.relam WHERE ${OURS}
  UNION ALL SELECT 'constraint ' || k.conrelid::regclass || ' ' || k.conname || ' ' || k.contype::text || ' ' || k.convalidated || ' ' || ${named("k.conrelid", "k.conkey")} || ' ' || k.confrelid::regclass || ' ' || ${named("k.confrelid", "k.confkey")} || ' ' || k.confdeltype::text || k.confupdtype::text
    FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace WHERE k.conrelid <> 0 AND k.contype <> 'n' AND ${OURS}
  UNION ALL SELECT 'trigger ' || tgrelid::regclass || ' ' || tgname || ' ' || tgenabled::text FROM pg_trigger WHERE NOT tgisinternal
  UNION ALL SELECT 'relation ' || c.oid::regclass || ' ' || c.relkind::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('v', 'm', 'p', 'S') AND ${OURS}
  UNION ALL SELECT 'function ' || p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE ${OURS}
  UNION ALL SELECT 'extension ' || extname FROM pg_extension
  UNION ALL SELECT 'sequence ' || schemaname || '.' || sequencename || ' ' || coalesce(last_value::text, 'unused') FROM pg_sequences ORDER BY 1`;

/** Every table's rows counted and hashed on both sides, and the indexes, constraints, triggers and sequences. Throws at the first difference. */
async function compare(oldUrl: string, newUrl: string, held: Held): Promise<{ tables: number; rows: bigint }> {
  return withClient(oldUrl, (a) =>
    withClient(newUrl, async (b) => {
      const [ta, tb] = await Promise.all([ask<Table>(a, TABLES), ask<Table>(b, TABLES)]);
      const key = (t: Table) => `${t.schema}.${t.name}`;
      const setB = new Set(tb.map(key));
      const missing = ta.filter((t) => !setB.has(key(t)));
      if (missing.length || ta.length !== tb.length) throw new Error(`The copy has ${tb.length} tables, the original ${ta.length}${missing.length ? ` (missing: ${missing.slice(0, 5).map(key).join(", ")})` : ""}.`);
      const [sa, sb] = await Promise.all([ask<{ line: string }>(a, SHAPE), ask<{ line: string }>(b, SHAPE)]);
      const inB = new Set(sb.map((s) => s.line));
      const odd = sa.filter((s) => !inB.has(s.line));
      if (odd.length || sa.length !== sb.length) throw new Error(`The copy's columns, indexes, constraints or counters differ from the original's${odd.length ? `: ${odd[0]!.line.slice(0, 200)}` : "."}`);
      let rows = BigInt(0);
      for (let i = 0; i < ta.length; i++) {
        const t = ta[i]!;
        const sql = `SELECT count(*)::text AS n, coalesce(sum(hashtextextended("_moved_row"::text, 0)::numeric), 0)::text AS h FROM ${ident(t.schema)}.${ident(t.name)} "_moved_row"`;
        const [[ra], [rb]] = await Promise.all([ask<{ n: string; h: string }>(a, sql), ask<{ n: string; h: string }>(b, sql)]);
        if (ra!.n !== rb!.n || ra!.h !== rb!.h) throw new Error(`The copy of ${key(t)} differs from the original (${rb!.n} rows there, ${ra!.n} here).`);
        rows += BigInt(ra!.n);
        if (i % 25 === 24) await held.say(`Checking every table on both servers (${i + 1} of ${ta.length})`);
        else held.check();
      }
      return { tables: ta.length, rows };
    }),
  );
}

/** Fresh statistics: without them the new server plans its first queries blind. */
async function analyse(url: string): Promise<void> {
  await withClient(url, (c) => c.$executeRawUnsafe("ANALYZE"));
}
