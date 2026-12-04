/**
 * check:workspace-move — moving a workspace's database to another server (src/lib/platform/workspace-move.ts), for real.
 *
 * On a scratch control plane and two local Postgres servers: DATABASE_URL's is the CRM's own, MOVE_CHECK_SECOND_URL's
 * is "a database server of ours". Both are acted on as a provisioner that is no superuser, as the agent makes one.
 * Everything made is dropped at the end.
 *
 *   · a move there and back: the data, the sequences, the address, the limits; the old copy locked, kept, dropped;
 *   · a writer that missed the hold can't write to the old database, and a writer before it isn't lost;
 *   · cancelled, a server that can't take it, a copy that differs, a job or a session still working: put back, open,
 *     writable, nothing left behind;
 *   · a worker killed at every step is put back (or, past the switch, finished) by the next;
 *   · a release during a move stops it and migrates the workspace; a release that adds the table itself;
 *   · what may not happen during one: closing it, a restore of everything, removing either server, a second move.
 *
 *   DATABASE_URL=postgresql://postgres:…@127.0.0.1:5432/postgres MOVE_CHECK_SECOND_URL=postgresql://postgres:…@127.0.0.1:5433/postgres \
 *     PLATFORM_MASTER_KEY=… PG_DUMP_PATH=…/pg_dump npx tsx scripts/check-workspace-move.ts
 */
import "dotenv/config";
import { execSync, spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import Module from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { directClient } from "../src/lib/tenancy/direct-client";

process.env.DESKZO_TENANCY_FALLBACK = "legacy";
process.env.REFERENCE_DATABASE_URL = "";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail, (_, v) => (typeof v === "bigint" ? String(v) : v))}` : ""}`);
  if (!pass) failures += 1;
};
const section = (title: string) => console.log(`\n${title}`);
const on = (url: string, database: string, user?: string, password?: string) => {
  const u = new URL(url);
  u.hostname = "127.0.0.1";
  u.pathname = `/${database}`;
  u.search = "";
  if (user) u.username = user;
  if (password) u.password = password;
  return u.toString();
};
const refusal = (work: () => Promise<unknown>) =>
  work().then(
    () => "",
    (e: unknown) => (e instanceof Error ? e.message : String(e)),
  );
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The signup's next/headers, as check:provisioning stubs it: nothing here reads a request.
const internals = Module as unknown as { _load(request: string, parent: { filename?: string } | undefined, isMain: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: { filename?: string } | undefined, isMain: boolean) {
  if (request === "next/headers" || request.endsWith(`${path.sep}next${path.sep}headers.js`)) {
    return { headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

/* eslint-disable @typescript-eslint/no-require-imports */
const moveLib = () => require("../src/lib/platform/workspace-move") as typeof import("../src/lib/platform/workspace-move");

function shorten() {
  Object.assign(moveLib().MOVE_TIMING, { graceMs: 400, jobsMs: 2_500, sessionsMs: 2_500, beatMs: 300 });
}

/** A worker of its own that dies, like a killed process, as the move reaches a step. */
async function child(at: string) {
  shorten();
  moveLib().moveHooks.at = async (point) => {
    if (point === at) process.exit(9);
  };
  console.log(await moveLib().runMoves());
  process.exit(0);
}

const PROVISIONER = "dzchk_move_provisioner";
const PASSWORD = "dzchk-move-provisioner-password";
const CONTROL = "dzchk_move_control";

async function main() {
  const first = process.env.DATABASE_URL;
  const second = process.env.MOVE_CHECK_SECOND_URL;
  if (!first || !second || !process.env.PLATFORM_MASTER_KEY) throw new Error("DATABASE_URL and MOVE_CHECK_SECOND_URL (two local Postgres superusers') and PLATFORM_MASTER_KEY are needed.");
  for (const u of [first, second]) if (!["127.0.0.1", "localhost"].includes(new URL(u).hostname)) throw new Error("Local Postgres servers only: their databases are made and dropped.");
  if (new URL(first).port === new URL(second).port) throw new Error("Two servers, on two ports.");

  const supers = [directClient(on(first, "postgres"), { max: 1 }), directClient(on(second, "postgres"), { max: 1 })];
  // Only what this run makes is dropped: what each server had before stays.
  const NAMES = `select datname::text as n from pg_database where datname ~ '^w_[0-9a-f]{12}$' union select rolname::text from pg_roles where rolname ~ '^w_[0-9a-f]{12}$'`;
  const had = await Promise.all(supers.map(async (s) => new Set((await s.$queryRawUnsafe<{ n: string }[]>(NAMES)).map((x) => x.n))));
  const made = async (i: number) => (await supers[i]!.$queryRawUnsafe<{ n: string }[]>(NAMES)).map((x) => x.n).filter((n) => !had[i]!.has(n));
  const ownProvisioner = on(first, "postgres", PROVISIONER, PASSWORD);
  const otherProvisioner = on(second, "postgres", PROVISIONER, PASSWORD);
  const controlUrl = on(first, CONTROL);
  const backups = await mkdtemp(path.join(tmpdir(), "dzchk-move-"));
  process.env.BACKUP_DIR = backups;
  let close: (() => Promise<void>) | null = null;
  try {
    section("Two servers and a scratch control plane");
    for (const s of supers) {
      await s.$executeRawUnsafe(`DROP ROLE IF EXISTS "${PROVISIONER}"`).catch(() => {});
      await s.$executeRawUnsafe(`CREATE ROLE "${PROVISIONER}" LOGIN PASSWORD '${PASSWORD}' CREATEDB CREATEROLE NOSUPERUSER`);
    }
    await supers[0]!.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${CONTROL}" WITH (FORCE)`);
    await supers[0]!.$executeRawUnsafe(`CREATE DATABASE "${CONTROL}"`);
    execSync("npx prisma migrate deploy --config prisma.control.config.ts", { stdio: "pipe", env: { ...process.env, CONTROL_DATABASE_URL: controlUrl }, timeout: 5 * 60_000 });
    process.env.CONTROL_DATABASE_URL = controlUrl;
    process.env.PLATFORM_PROVISIONER_URL = ownProvisioner;
    process.env.DATABASE_URL = on(first, "postgres");
    process.env.PLATFORM_WARM_POOL = "0";
    ok("built", true);

    const { controlDb, closeControlDb } = require("../src/lib/platform/control-db") as typeof import("../src/lib/platform/control-db");
    const servers = require("../src/lib/platform/db-servers") as typeof import("../src/lib/platform/db-servers");
    const provisioner = require("../src/lib/platform/provisioner") as typeof import("../src/lib/platform/provisioner");
    const provisioning = require("../src/lib/platform/provisioning") as typeof import("../src/lib/platform/provisioning");
    const lifecycle = require("../src/lib/platform/lifecycle") as typeof import("../src/lib/platform/lifecycle");
    const mailer = require("../src/lib/platform/mailer") as typeof import("../src/lib/platform/mailer");
    const runner = require("../src/lib/platform/tenant-migrations") as typeof import("../src/lib/platform/tenant-migrations");
    const registry = require("../src/lib/tenancy/registry") as typeof import("../src/lib/tenancy/registry");
    const resolve = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
    const maintenance = require("../src/lib/backup/maintenance") as typeof import("../src/lib/backup/maintenance");
    const fanout = require("../src/lib/platform/fanout") as typeof import("../src/lib/platform/fanout");
    const hosts = require("../src/lib/platform/workspace-hosts") as typeof import("../src/lib/platform/workspace-hosts");
    const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
    const { sealForPlatform, openForTenant } = require("../src/lib/platform/kek") as typeof import("../src/lib/platform/kek");
    const move = moveLib();
    shorten();
    close = closeControlDb;
    mailer.setTestPlatformMailer(async () => {});
    const control = controlDb();

    section("A release that adds the table itself");
    for (const sql of [
      `DROP TABLE "workspace_moves"`,
      `ALTER TABLE "tenants" DROP COLUMN "movingAt"`,
      `DROP INDEX "tenants_appServerId_appPort_key"`,
      `ALTER TABLE "tenants" DROP COLUMN "appServerId", DROP COLUMN "appPort"`,
      `ALTER TABLE "db_servers" DROP COLUMN "appEnabled", DROP COLUMN "appSeenAt", DROP COLUMN "appStatus"`,
      `DELETE FROM "_prisma_migrations" WHERE migration_name IN ('20261231020000_workspace_moves', '20261231030000_app_servers')`,
    ])
      await control.$executeRawUnsafe(sql);
    const upgraded = await runner.migrateEverything().then(
      (r) => r,
      (e: unknown) => (e instanceof Error ? e : new Error(String(e))),
    );
    ok("the migration run brings a control plane without it up to date", !(upgraded instanceof Error) && upgraded.stoppedAt === null && upgraded.platform.every((x) => x.ok), upgraded instanceof Error ? upgraded.message : upgraded);

    const india = (
      await control.dbServer.create({
        data: { name: "India DB", adminServerId: "srv-india", host: "127.0.0.1", port: Number(new URL(second).port), status: "READY", provisionerCipher: sealForPlatform("db-server", otherProvisioner), enrolledAt: new Date() },
        select: { id: true },
      })
    ).id;
    const down = (
      await control.dbServer.create({
        data: { name: "Down DB", adminServerId: "srv-down", host: "127.0.0.1", port: 1, status: "READY", provisionerCipher: sealForPlatform("db-server", `postgresql://x:x@127.0.0.1:1/postgres`), enrolledAt: new Date() },
        select: { id: true },
      })
    ).id;

    section("A workspace on the CRM's own server");
    const started = await provisioning.startProvisioning({ slug: "zzmove", companyName: "Zz Move", ownerName: "Asha Zz", ownerEmail: "asha@zzmove.example", ownerPasswordHash: "x", country: "US" });
    const job = await provisioning.runNextJob();
    ok("set up", !!job?.ok, job);
    const id = started.tenantId;
    const row = () => control.tenant.findUniqueOrThrow({ where: { id }, select: { status: true, dbName: true, dbRole: true, dbUrlCipher: true, dbServerId: true, appServerId: true, appPort: true, movingAt: true, schemaVersion: true } });
    const addressNow = async () => openForTenant(id, "db-url", (await row()).dbUrlCipher!);
    /** As a request does: the registry's workspace, through `db`. */
    const asIt = async <T>(work: () => Promise<T>) => {
      registry.forgetRegistry();
      const tenant = await registry.tenantById(id);
      return resolve.runAsTenant(tenant!, work);
    };
    const direct = async <T>(url: string, work: (c: ReturnType<typeof directClient>) => Promise<T>) => {
      const c = directClient(url, { max: 1 });
      try {
        return await work(c);
      } finally {
        await c.$disconnect().catch(() => {});
      }
    };
    await direct(await addressNow(), async (c) => {
      await c.$executeRawUnsafe(
        `CREATE TABLE "zz_move" (id bigserial PRIMARY KEY, txt text, n numeric(20,6), f double precision, at timestamptz, d date, j jsonb, b bytea, t text[], iv interval, u uuid, "zz_move" int)`,
      );
      await c.$executeRawUnsafe(
        `INSERT INTO "zz_move" (txt, n, f, at, d, j, b, t, iv, u, "zz_move") SELECT 'पंक्ति ' || g || E'\\n\\t''"', g * 1.234567, g / 3.0, now() - (g || ' minutes')::interval, current_date - (g % 900), jsonb_build_object('g', g, 'x', repeat('y', g % 40)), decode(md5(g::text), 'hex'), ARRAY['a', g::text, NULL], (g || ' hours')::interval, gen_random_uuid(), g FROM generate_series(1, 20000) g`,
      );
      await c.$executeRawUnsafe(`CREATE INDEX "zz_move_txt" ON "zz_move" (lower(txt)) WHERE n > 5`);
      await c.$executeRawUnsafe(`CREATE SEQUENCE "zz_move_unused"`);
    });
    const users = await asIt(() => db.user.count());
    ok("it has its people", users > 0, users);
    const count = async () => Number((await asIt(() => db.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from "zz_move"`)))[0]!.n);
    const write = (txt: string) => asIt(() => db.$executeRawUnsafe(`INSERT INTO "zz_move" (txt) VALUES ('${txt}')`));
    const oldest = await row();

    /** Open, writable and whole where it is; nothing held; nothing left behind. */
    const openWhere = async (label: string, server: string | null, dbName: string | null) => {
      const t = await row();
      const reads = await count().catch((e: unknown) => String(e));
      const wrote = await write("after").then(
        () => "",
        (e: unknown) => String(e),
      );
      const tenant = await registry.tenantById(id);
      const lease = await control.tenantJobLease.findFirst({ where: { tenantId: id, job: "migrate", leasedUntil: { gt: new Date() } } });
      const half = await control.workspaceMove.findMany({ where: { tenantId: id, status: { not: "DONE" }, newDbName: { not: null } }, select: { newDbName: true, toServerId: true, droppedAt: true } });
      const left = [];
      for (const h of half) if (await provisioner.workspaceDatabaseExists(h.newDbName!, h.toServerId).catch(() => false)) left.push(h.newDbName);
      const limits = await provisioner.roleLimits(t.dbRole!, t.dbServerId);
      const files = existsSync(path.join(backups, "platform", "moves")) ? readdirSync(path.join(backups, "platform", "moves")) : [];
      ok(
        label,
        t.status === "ACTIVE" &&
          t.movingAt === null &&
          t.dbServerId === server &&
          (dbName === null || t.dbName === dbName) &&
          typeof reads === "number" &&
          wrote === "" &&
          tenant?.status === "ACTIVE" &&
          !maintenance.restoreInProgressFor({ id, isDefault: false }) &&
          !lease &&
          left.length === 0 &&
          files.length === 0 &&
          limits?.connections === provisioner.ROLE_LIMITS.connections &&
          !limits.settings.some((s) => s.startsWith("default_transaction_read_only")) &&
          limits.settings.includes(`statement_timeout=${provisioner.ROLE_LIMITS.statementTimeoutMs}`),
        { status: t.status, movingAt: t.movingAt, server: t.dbServerId, reads, wrote, registry: tenant?.status, lease: lease?.holder, left, files, limits },
      );
    };
    const last = () => control.workspaceMove.findFirstOrThrow({ where: { tenantId: id }, orderBy: { createdAt: "desc" } });
    const turn = async () => {
      const said = await move.runMoves();
      registry.forgetRegistry();
      return said;
    };

    section("What is refused before anything starts");
    ok("to where it is", /on that server already/.test(await refusal(() => move.requestMove(id, null, "check"))));
    ok("to a server that doesn't answer", /didn't answer/.test(await refusal(() => move.requestMove(id, down, "check"))));
    ok("to one that isn't there", /gone/.test(await refusal(() => move.requestMove(id, "nope", "check"))));
    await control.dbServer.update({ where: { id: down }, data: { status: "UNREACHABLE" } });
    ok("to one that isn't READY", /isn't ready/.test(await refusal(() => move.requestMove(id, down, "check"))));
    await control.tenant.update({ where: { id }, data: { isDefault: true } });
    ok("the first workspace", /isn't moved/.test(await refusal(() => move.requestMove(id, india, "check"))));
    await control.tenant.update({ where: { id }, data: { isDefault: false } });
    await asIt(() => maintenance.takeLock("zz-restore"));
    ok("one being restored", /being restored/.test(await refusal(() => move.requestMove(id, india, "check"))));
    await asIt(() => maintenance.releaseLockOf("somebody-else"));
    ok("a lock that isn't the move's is never lifted", maintenance.restoreInProgressFor({ id, isDefault: false }));
    await asIt(() => maintenance.releaseLock());
    const view = await move.moveView(id);
    ok("the console offers India DB only", view.blocked === null && view.here.id === null && view.choices.map((c) => c.name).join() === "India DB", view);

    section("Waiting: cancelled before it starts");
    const waiting = await move.requestMove(id, india, "check");
    ok("a second move of it is refused", /already waiting/.test(await refusal(() => move.requestMove(id, india, "check"))));
    ok("closing it is refused", /being moved/.test(await refusal(() => lifecycle.deprovisionTenant(id, "check", { finalBackup: false }))));
    ok("removing the server is refused", /being moved to or from India DB/.test(await refusal(() => servers.removeDbServer(india))));
    await fanout.withPlatformLease("migrate", 60_000, async () => {
      ok("it doesn't start while a release's migrations run", (await turn()) === null && (await last()).status === "WAITING");
    });
    await move.requestCancel(id, waiting.id, "check");
    ok("cancelled", (await last()).status === "CANCELLED" && (await turn()) === null);
    await openWhere("open as before", null, oldest.dbName);

    section("Moved to India DB, its code asked to follow");
    ok("not to a server that can't run code", /can't run workspaces' code/.test(await refusal(() => move.requestMove(id, india, "check", true))));
    await control.dbServer.update({ where: { id: india }, data: { appEnabled: true, appSeenAt: new Date(), appStatus: { image: "0123456789ab", relay: true, error: null, workspaces: [] } } });
    ok("the console offers it", (await move.moveView(id)).choices.find((c) => c.id === india)?.app === true);
    await move.requestMove(id, india, "check", true);
    const before = await count();
    const stale = await registry.tenantById(id);
    let during = { status: "", hold: false, page: false, hosts: false, active: true, staleWrite: "", removeCopy: "" };
    const oldUrl = await addressNow();
    const held = directClient(oldUrl, { max: 1 });
    await held.$queryRawUnsafe("select 1");
    move.moveHooks.at = async (point) => {
      registry.forgetRegistry();
      if (point === "held") {
        const t = await registry.tenantById(id);
        during = {
          ...during,
          status: `${t?.status}/${t?.moving}`,
          hold: maintenance.restoreInProgressFor({ id, isDefault: false }),
          page: maintenance.heldByMove({ id, isDefault: false }),
          hosts: (await hosts.workspaceHosts()).some((h) => h.id === id),
          active: (await registry.activeTenants()).some((x) => x.id === id),
        };
        // Written by a process that hasn't seen the hold yet: it must not be lost.
        await held.$executeRawUnsafe(`INSERT INTO "zz_move" (txt) VALUES ('just before')`);
      }
      if (point === "fenced") {
        const tries = [
          await refusal(() => held.$executeRawUnsafe(`INSERT INTO "zz_move" (txt) VALUES ('too late')`)),
          await refusal(() => direct(oldUrl, (c) => c.$executeRawUnsafe(`INSERT INTO "zz_move" (txt) VALUES ('too late')`))),
          await refusal(() => resolve.runAsTenant(stale!, () => db.$executeRawUnsafe(`INSERT INTO "zz_move" (txt) VALUES ('too late')`))),
        ];
        during.staleWrite = tries.every(Boolean) ? "refused" : JSON.stringify(tries);
      }
    };
    const said = await turn();
    move.moveHooks.at = null;
    await held.$disconnect().catch(() => {});
    const done = await last();
    ok("moved", done.status === "DONE", { said, error: done.error, step: done.step });
    // No storage box here: its code can't follow, and that undoes nothing.
    ok("its code couldn't follow: said, and the move stands", /code is still on the CRM's own server: /.test(done.error ?? "") && (await row()).appServerId === null, done.error);
    // As if it had.
    await control.tenant.update({ where: { id }, data: { appServerId: india, appPort: 3100 } });
    ok("held while it was: the notice, no jobs, its container kept", during.status === "MIGRATING/true" && during.hold && during.page && during.hosts && !during.active, during);
    ok("nothing could write to the old database", during.staleWrite === "refused", during.staleWrite);
    const now = await row();
    ok("its address is India DB's", now.dbServerId === india && new URL(await addressNow()).port === new URL(second).port && now.dbName !== oldest.dbName, now);
    ok("what was written just before the lock came along", (await count()) === before + 1);
    ok("every table was checked", (done.tables ?? 0) > 50 && Number(done.rows) >= 20000, { tables: done.tables, rows: done.rows });
    ok("its people are there", (await asIt(() => db.user.count())) === users);
    ok("a sequence carries on", Number((await asIt(() => db.$queryRawUnsafe<{ id: bigint }[]>(`INSERT INTO "zz_move" (txt) VALUES ('next') RETURNING id`)))[0]!.id) > 20001);
    await openWhere("open on India DB", india, done.newDbName);
    ok("the old copy is kept, and nobody can open it", (await provisioner.workspaceDatabaseExists(oldest.dbName!, null)) && /./.test(await refusal(() => direct(oldUrl, (c) => c.$queryRawUnsafe("select 1")))));
    ok("the audit log says so", (await control.platformAuditLog.count({ where: { tenantId: id, action: "tenant.move.done" } })) === 1);
    ok("not dropped before its time", (done.dropAfter?.getTime() ?? 0) > Date.now() + 6 * 86_400_000 && done.droppedAt === null);
    const run = await runner.migrateEverything();
    ok("a release migrates it where it is now", run.workspaces.some((w) => w.slug === "zzmove" && w.ok === true), run);

    if (done.status !== "DONE") throw new Error("The move itself fails: the rest can't be checked.");

    section("The old copy removed early");
    await move.dropOldCopyNow(id, done.id);
    // The next minute's sweep.
    move.resetSweepForChecks();
    await turn();
    ok("dropped from the server it came from", !(await provisioner.workspaceDatabaseExists(oldest.dbName!, null)) && (await last()).droppedAt !== null);
    await openWhere("the workspace isn't touched", india, done.newDbName);
    ok("and can't be removed twice", /gone already/.test(await refusal(() => move.dropOldCopyNow(id, done.id))));

    section("Put back: cancelled, differing, failing, busy");
    const at = (await row()).dbName;
    const failsAs = async (label: string, hook: typeof move.moveHooks.at, expect: { status: string; error: RegExp | null }) => {
      await move.requestMove(id, null, "check");
      move.moveHooks.at = hook;
      const out = await turn();
      move.moveHooks.at = null;
      const m = await last();
      ok(label, m.status === expect.status && (expect.error ? expect.error.test(m.error ?? "") : m.error === null), { out, status: m.status, error: m.error, step: m.step });
      await openWhere("  open where it was", india, at);
    };
    for (const point of ["held", "fenced", "copied", "checked"] as const) {
      await failsAs(
        `cancelled once ${point}`,
        async (p, m) => {
          if (p === point) await move.requestCancel(id, m.id, "check");
        },
        { status: "CANCELLED", error: null },
      );
    }
    await failsAs(
      "a row changed in the copy is noticed",
      async (p, m) => {
        if (p !== "copied") return;
        const name = (await control.workspaceMove.findUniqueOrThrow({ where: { id: m.id } })).newDbName!;
        await direct(on(first, name), (c) => c.$executeRawUnsafe(`UPDATE "zz_move" SET n = n + 0.000001 WHERE id = 777`));
      },
      { status: "FAILED", error: /zz_move differs/ },
    );
    await failsAs(
      "an index missing in the copy is noticed",
      async (p, m) => {
        if (p !== "copied") return;
        const name = (await control.workspaceMove.findUniqueOrThrow({ where: { id: m.id } })).newDbName!;
        await direct(on(first, name), (c) => c.$executeRawUnsafe(`DROP INDEX "zz_move_txt"`));
      },
      { status: "FAILED", error: /columns, indexes, constraints or counters differ/ },
    );
    await failsAs(
      "an error anywhere",
      async (p) => {
        if (p === "checked") throw new Error("the disk is full");
      },
      { status: "FAILED", error: /the disk is full/ },
    );
    await failsAs(
      "a server that stops taking databases",
      async (p) => {
        if (p === "fenced") await supers[0]!.$executeRawUnsafe(`ALTER ROLE "${PROVISIONER}" NOCREATEDB`);
      },
      { status: "FAILED", error: /permission denied/ },
    );
    await supers[0]!.$executeRawUnsafe(`ALTER ROLE "${PROVISIONER}" CREATEDB`);
    await fanout.takeLease(id, "zz-nightly", 60_000);
    await failsAs("a job still running in it", null, { status: "FAILED", error: /A job is still running in it \(zz-nightly\)/ });
    await fanout.releaseLease(id, "zz-nightly", true, null);
    const longUrl = `${await addressNow()}&options=${encodeURIComponent("-c statement_timeout=0")}`;
    const long = directClient(longUrl, { max: 1 });
    const report = long.$queryRawUnsafe("select 1 as n from pg_sleep(40)").catch((e: unknown) => String(e));
    await pause(300);
    await failsAs("a long report still running: it isn't cut off", null, { status: "FAILED", error: /still working in its database/ });
    const ran = await report;
    ok("  and it ran to its end", Array.isArray(ran), ran);
    await long.$disconnect();
    const copies = await control.workspaceMove.count({ where: { tenantId: id, status: { in: ["FAILED", "CANCELLED"] }, dropDbName: { not: null }, droppedAt: null } });
    ok("no half-made copy is left to drop", copies === 0, copies);

    section("A worker killed at each step");
    const kill = (point: string) =>
      new Promise<number | null>((done) => {
        const c = spawn(process.execPath, [...process.execArgv, process.argv[1]!, "--die-at", point], { env: { ...process.env }, stdio: "pipe" });
        let out = "";
        c.stdout.on("data", (d) => (out += String(d)));
        c.stderr.on("data", (d) => (out += String(d)));
        c.on("close", (code) => {
          if (code !== 9) console.log(out);
          done(code);
        });
      });
    const age = () => control.workspaceMove.updateMany({ where: { status: "RUNNING" }, data: { heartbeatAt: new Date(Date.now() - move.MOVE_STALE_MS - 1_000) } });
    for (const point of ["held", "fenced", "copied", "checked"]) {
      await move.requestMove(id, null, "check");
      const code = await kill(point);
      const t = await row();
      ok(`killed once ${point}: it stays held`, code === 9 && t.movingAt !== null && (await last()).status === "RUNNING" && maintenance.restoreInProgressFor({ id, isDefault: false }), { code, t: t.movingAt, m: (await last()).status });
      ok("  a worker that may still be alive is left alone", (await move.recoverStaleMoves()) === 0);
      await age();
      ok("  the next worker puts it back", (await move.recoverStaleMoves()) === 1 && (await last()).status === "FAILED");
      await openWhere("  open where it was", india, at);
    }

    section("A release during a move");
    await move.requestMove(id, null, "check");
    let release: Promise<unknown> | null = null;
    move.moveHooks.at = async (point) => {
      if (point === "held") release = runner.migrateEverything({ stopMovesMs: 60_000 }).catch((e: unknown) => e);
      if (point === "fenced") await pause(3_000);
    };
    await turn();
    move.moveHooks.at = null;
    const released = (await release) as Awaited<ReturnType<typeof runner.migrateEverything>>;
    ok("it stops the move", (await last()).status === "CANCELLED" && (await last()).cancelledBy === "release", await last());
    ok("and migrates the workspace", released.workspaces?.some((w) => w.slug === "zzmove" && w.ok === true), released);
    await openWhere("open where it was", india, at);

    section("The old server lost while it is being put back");
    await move.requestMove(id, null, "check");
    move.moveHooks.at = async (point) => {
      if (point !== "fenced") return;
      await supers[1]!.$executeRawUnsafe(`ALTER ROLE "${PROVISIONER}" NOLOGIN`);
      throw new Error("lost it");
    };
    const lost = await turn();
    move.moveHooks.at = null;
    ok("it stays held, and says so", /not put back yet/.test(lost ?? "") && (await last()).status === "RUNNING" && /tried again/.test((await last()).error ?? "") && (await row()).movingAt !== null, { lost, m: await last() });
    await supers[1]!.$executeRawUnsafe(`ALTER ROLE "${PROVISIONER}" LOGIN`);
    await age();
    ok("put back once the server answers", (await move.recoverStaleMoves()) === 1 && (await last()).status === "FAILED");
    await openWhere("open where it was", india, at);
    ok("its code is still there after every move that was put back", (await row()).appServerId === india && (await row()).appPort === 3100, await row());

    section("Held for billing while it is moved back; killed just after the switch");
    await control.tenant.update({ where: { id }, data: { status: "SUSPENDED", suspendedFor: "BILLING", suspendedAt: new Date() } });
    await move.requestMove(id, null, "check");
    const code = await kill("switched");
    const switched = await row();
    ok("switched before it was killed", code === 9 && switched.dbServerId === null && switched.movingAt === null && (await last()).status === "DONE" && (await last()).cleanedAt === null, switched);
    ok("its code isn't left where its database isn't", switched.appServerId === null && switched.appPort === null, switched);
    ok("still held for billing", switched.status === "SUSPENDED");
    ok("the notice is still up", maintenance.restoreInProgressFor({ id, isDefault: false }));
    move.resetSweepForChecks();
    await turn();
    ok("the next worker finishes it", (await last()).cleanedAt !== null && !maintenance.restoreInProgressFor({ id, isDefault: false }));
    await lifecycle.liftBillingHold(id, "check");
    await openWhere("opened by paying, on the CRM's own server", null, (await last()).newDbName);
    ok("its data came back with it", (await count()) >= 20001 && (await asIt(() => db.user.count())) === users);

    section("Removing the server, closing the workspace");
    ok("not while an old copy is on it", /old copy of a workspace that was moved is still on India DB/.test(await refusal(() => servers.removeDbServer(india))));
    const back = await last();
    await lifecycle.deprovisionTenant(id, "check:workspace-move", { finalBackup: false });
    move.resetSweepForChecks();
    await turn();
    ok("closing it drops what its move left too", !(await provisioner.workspaceDatabaseExists(back.dropDbName!, india)));
    await servers.removeDbServer(india);
    ok("then the server can go", (await control.dbServer.count({ where: { id: india } })) === 0);

    section("Nothing left on either server");
    for (const i of [0, 1]) {
      const names = await made(i);
      ok(`server ${i + 1}`, names.length === 0, names);
    }
  } finally {
    if (close) await close().catch(() => {});
    for (const [i, s] of supers.entries()) {
      for (const n of await made(i).catch(() => [])) {
        await s.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${n}" WITH (FORCE)`).catch(() => {});
        await s.$executeRawUnsafe(`DROP ROLE IF EXISTS "${n}"`).catch(() => {});
      }
    }
    await supers[0]!.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${CONTROL}" WITH (FORCE)`).catch(() => {});
    for (const s of supers) {
      await s.$executeRawUnsafe(`DROP ROLE IF EXISTS "${PROVISIONER}"`).catch(() => {});
      await s.$disconnect();
    }
    await rm(backups, { recursive: true, force: true }).catch(() => {});
  }
  console.log(failures ? `\n${failures} failed` : "\nAll passed");
  process.exit(failures ? 1 : 0);
}

const dieAt = process.argv.indexOf("--die-at");
(dieAt > 0 ? child(process.argv[dieAt + 1]!) : main()).catch((err) => {
  console.error(err);
  process.exit(1);
});
