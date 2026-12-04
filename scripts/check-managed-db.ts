/**
 * A managed database as a database server (src/lib/platform/db-servers.ts `saveManagedDbServer`) — Azure Database for
 * PostgreSQL and the like: what is taken and refused, its address kept sealed, and SSL carried everywhere its
 * workspaces' addresses go: the CRM's own connections (checking the certificate), Prisma's migrations, pg_dump and
 * pg_restore (a move's copy).
 *
 * On a scratch control plane in DATABASE_URL's local Postgres, dropped at the end. The SSL part needs that Postgres to
 * take SSL with a certificate for "localhost" from a certificate authority in CHECK_TLS_CA (a file), which the check
 * hands to Node: without it, that part is skipped.
 *
 *   DATABASE_URL=postgresql://postgres:…@127.0.0.1:55432/postgres PLATFORM_MASTER_KEY=… PG_DUMP_PATH=…/pg_dump \
 *     CHECK_TLS_CA=…/ca.crt npx tsx scripts/check-managed-db.ts
 */
import "dotenv/config";
import { execSync, spawnSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { directClient } from "../src/lib/tenancy/direct-client";

process.env.REFERENCE_DATABASE_URL = "";

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`  ${ok ? "✓" : "✗"} ${name}${ok || detail === undefined ? "" : ` — got ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
const refusal = (work: () => Promise<unknown>) =>
  work().then(
    () => "",
    (e: unknown) => (e instanceof Error ? e.message : String(e)),
  );

const CONTROL = "dzchk_managed_control";
const PASS = "Az-Admin_" + "p@ss:w/rd?#".repeat(2);

async function main() {
  const first = process.env.DATABASE_URL;
  if (!first || !process.env.PLATFORM_MASTER_KEY) throw new Error("DATABASE_URL (a local Postgres superuser's) and PLATFORM_MASTER_KEY are needed.");
  if (!["127.0.0.1", "localhost"].includes(new URL(first).hostname)) throw new Error("A local Postgres only: its scratch database is made and dropped.");
  const at = (name: string) => {
    const u = new URL(first);
    u.pathname = `/${name}`;
    u.search = "";
    return u.toString();
  };

  const { sslModeForTools, forPrismaCli, sslParams } = await import("../src/lib/tenancy/db-ssl");
  const { parseDatabaseUrl, pgEnv } = await import("../src/lib/backup/policy");
  const { workspaceUrl } = await import("../src/lib/platform/provisioner");
  const dbs = await import("../src/lib/platform/db-servers");

  console.log("SSL on an address, for the tools");
  const managed = "postgresql://w_abc:pw@db.example.postgres.database.azure.com:5432/w_abc?schema=public&sslmode=verify-full";
  check("libpq and Prisma's command line get require", sslModeForTools(managed) === "require");
  check("no sslmode: none", sslModeForTools("postgresql://a:b@10.0.0.4:5432/x?schema=public") === null);
  check("disable: none", sslModeForTools("postgresql://a:b@h:5432/x?sslmode=disable") === null);
  check("Prisma's command line: sslmode=require, the rest kept", /sslmode=require/.test(forPrismaCli(managed)) && /schema=public/.test(forPrismaCli(managed)), forPrismaCli(managed));
  check("an address without SSL goes to Prisma as it is", forPrismaCli("postgresql://a:b@h:5432/x?schema=public") === "postgresql://a:b@h:5432/x?schema=public");
  check("its SSL settings read", JSON.stringify(sslParams(managed)) === JSON.stringify([["sslmode", "verify-full"]]), sslParams(managed));
  const ws = workspaceUrl("postgresql://admin:x@db.example.postgres.database.azure.com:5432/postgres?sslmode=verify-full", "w_0123456789ab", "w_0123456789ab", "pw");
  check("a workspace's address on a managed database keeps sslmode=verify-full", new URL(ws).searchParams.get("sslmode") === "verify-full" && new URL(ws).searchParams.get("schema") === "public", ws);
  const ours = workspaceUrl("postgresql://p:x@10.0.1.4:5432/postgres", "w_0123456789ab", "w_0123456789ab", "pw");
  check("one on our own server is as before", ours === "postgresql://w_0123456789ab:pw@10.0.1.4:5432/w_0123456789ab?schema=public", ours);
  const conn = parseDatabaseUrl(managed)!;
  check("pg_dump's connection carries sslmode require", conn.sslmode === "require", conn);
  check("and its environment PGSSLMODE", pgEnv(conn).PGSSLMODE === "require" && pgEnv(conn).PGPASSWORD === "pw");
  check("none for our own server's", parseDatabaseUrl("postgresql://a:b@10.0.0.4:5432/x")!.sslmode === undefined && pgEnv({ password: "b" }).PGSSLMODE === process.env.PGSSLMODE);

  console.log("Addresses it must never be sent to");
  for (const ip of ["127.0.0.1", "127.8.8.8", "169.254.169.254", "0.0.0.0", "::1", "::", "fe80::1", "224.0.0.1", "::ffff:127.0.0.1"]) check(`${ip} refused`, dbs.forbiddenDbAddress(ip));
  for (const ip of ["10.0.1.4", "172.16.0.4", "20.204.1.9", "fd00::5", "2603:1040::9"]) check(`${ip} taken`, !dbs.forbiddenDbAddress(ip));

  const admin = directClient(at("postgres"), { max: 1 });
  let close: (() => Promise<void>) | null = null;
  let sslPassExit: number | null = null;
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${CONTROL}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${CONTROL}"`);
    execSync("npx prisma migrate deploy --config prisma.control.config.ts", { stdio: "pipe", env: { ...process.env, CONTROL_DATABASE_URL: at(CONTROL) }, timeout: 5 * 60_000 });
    process.env.CONTROL_DATABASE_URL = at(CONTROL);
    process.env.PLATFORM_PROVISIONER_URL = at("postgres");
    const { controlDb, closeControlDb } = await import("../src/lib/platform/control-db");
    close = closeControlDb;
    const { openForPlatform, sealForPlatform } = await import("../src/lib/platform/kek");
    const apps = await import("../src/lib/platform/app-servers");
    const control = controlDb();

    console.log("Adding one: what is refused");
    const lookups: string[] = [];
    let answer: string[] = ["10.0.2.4"];
    dbs.managedDbHooks.lookup = async (host) => {
      lookups.push(host);
      if (host.endsWith(".nowhere.test")) throw new Error("ENOTFOUND");
      return answer;
    };
    const save = (input: Record<string, unknown>) => dbs.saveManagedDbServer({ name: "Azure India", host: "deskzo-in.check.test", port: 1, user: "deskzoadmin", password: PASS, ...input }, "staff_check");
    check("a bare address, naming why", /full name/.test(await refusal(() => save({ host: "10.0.2.4" }))));
    check("localhost (no domain)", /full name/.test(await refusal(() => save({ host: "localhost" }))));
    check("not a port", /Not a port/.test(await refusal(() => save({ port: 70000 }))));
    check("not a login name", /Not a login name/.test(await refusal(() => save({ user: "admin; drop" }))));
    check("no password", /Give its admin password/.test(await refusal(() => save({ password: "" }))));
    check("a short password", /at least 8/.test(await refusal(() => save({ password: "short" }))));
    dbs.managedDbHooks.cname = async (host) => {
      if (host === "pg-in.nowhere.test") return ["d37fe18ae48c.deskzo.private.postgres.database.azure.com"];
      throw new Error("ENODATA");
    };
    check("a name nobody knows", /can't be found/.test(await refusal(() => save({ host: "db.nowhere.test" }))));
    const privateWhy = await refusal(() => save({ host: "pg-in.nowhere.test" }));
    check("a name made with Private access, naming its zone", /Private access/.test(privateWhy) && privateWhy.includes("deskzo.private.postgres.database.azure.com") && !/can't be found/.test(privateWhy));
    answer = ["169.254.169.254"];
    check("a name that leads to the metadata address", /leads back into the CRM's own server/.test(await refusal(() => save({}))));
    answer = ["127.0.0.1"];
    check("a name that leads to this machine", /leads back/.test(await refusal(() => save({}))));
    check("nothing was kept", (await control.dbServer.count()) === 0);

    console.log("Adding one it can't reach yet");
    answer = ["10.0.2.4"];
    const first1 = await save({});
    check("kept, UNREACHABLE, with what went wrong", first1.status === "UNREACHABLE" && !!first1.error && first1.created, first1);
    check("on the private network", first1.network === "private");
    const row = await control.dbServer.findUniqueOrThrow({ where: { id: first1.id } });
    check("no server of ours: no adminServerId", row.adminServerId === null);
    check("its host and port kept, lowercased", row.host === "deskzo-in.check.test" && row.port === 1);
    const sealed = openForPlatform("db-server", row.provisionerCipher!);
    check("its address sealed, with SSL checked", new URL(sealed).searchParams.get("sslmode") === "verify-full" && !row.provisionerCipher!.includes("deskzoadmin"), sealed.replace(/:[^:@/]+@/, ":…@"));
    check("its password kept whole, though it has @ : / ? #", decodeURIComponent(new URL(sealed).password) === PASS);
    check("the same database twice is refused", /is that database already/.test(await refusal(() => save({ name: "Twin" }))));
    answer = ["20.204.1.9"];
    const internet = await save({ id: first1.id, host: "deskzo-in2.check.test", password: "" });
    check("changed with an empty password: the one it had kept", decodeURIComponent(new URL(openForPlatform("db-server", (await control.dbServer.findUniqueOrThrow({ where: { id: first1.id } })).provisionerCipher!)).password) === PASS && !internet.created);
    check("a public address: reached over the internet", internet.network === "internet", internet);
    const agentRow = await control.dbServer.create({ data: { name: "Agent's", adminServerId: "srv_1", host: "10.0.1.4", port: 5432, status: "READY", provisionerCipher: sealForPlatform("db-server", "postgresql://p:x@10.0.1.4:5432/postgres"), createdBy: "x" } });
    check("an agent's server can't be changed here", /set up by its server's agent/.test(await refusal(() => save({ id: agentRow.id, host: "x.check.test" }))));
    await control.tenant.create({ data: { id: "t_managed", slug: "managed", name: "managed", status: "ACTIVE", dbName: "w_000000000001", dbRole: "w_000000000001", dbUrlCipher: "x", keyBundleCipher: "x", dbServerId: first1.id } });
    check("its address can't change with a workspace there", /can't change now/.test(await refusal(() => save({ id: first1.id, host: "deskzo-in3.check.test", password: "" }))));
    const renamed = await save({ id: first1.id, host: "deskzo-in2.check.test", name: "Azure Mumbai", password: "" });
    check("but its name and login can", renamed.name === "Azure Mumbai");
    const named = await dbs.renameDbServer(first1.id, "  Azure Pune  ");
    check("renamed alone, trimmed, saying what it was", named.name === "Azure Pune" && named.was === "Azure Mumbai");
    check("a name another one has is refused", /called Agent's already/.test(await refusal(() => dbs.renameDbServer(first1.id, "Agent's"))));
    check("a one-letter name is refused", /two letters/.test(await refusal(() => dbs.renameDbServer(first1.id, "x"))));
    check("its address untouched by a rename", decodeURIComponent(new URL(openForPlatform("db-server", (await control.dbServer.findUniqueOrThrow({ where: { id: first1.id } })).provisionerCipher!)).password) === PASS);
    await control.dbServer.update({ where: { id: first1.id }, data: { status: "READY" } });
    check("workspaces' code can't run on it", /managed database: it holds databases only/.test(await refusal(() => apps.setAppServer(first1.id, true))));
    await control.tenant.delete({ where: { id: "t_managed" } });

    const ca = process.env.CHECK_TLS_CA?.trim();
    if (!ca) {
      console.log("SSL end to end: skipped (set CHECK_TLS_CA, and switch SSL on in the scratch Postgres)");
    } else if (!process.env.NODE_EXTRA_CA_CERTS) {
      // Not yet trusting its certificate authority: its certificate is checked, so it is turned away, saying why.
      const u = new URL(first);
      u.hostname = "localhost";
      u.searchParams.set("sslmode", "verify-full");
      const untrusted = await refusal(() => dbs.probeDbServer(u.toString()));
      check("a certificate from an authority nobody trusts is refused, said so", /certificate couldn't be checked/.test(untrusted), untrusted);
      // Node reads extra certificate authorities only as it starts: this check runs itself again with them.
      await close();
      close = null;
      const again = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: "inherit", env: { ...process.env, NODE_EXTRA_CA_CERTS: ca, CHECK_SSL_ONLY: "1" } });
      sslPassExit = again.status ?? 1;
    }
  } finally {
    if (close) await close().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${CONTROL}" WITH (FORCE)`).catch(() => {});
    await admin.$disconnect().catch(() => {});
  }
  if (sslPassExit !== null) {
    if (failed) console.log(`${failed} failed before the SSL pass`);
    process.exit(failed ? 1 : sslPassExit);
  }
  console.log(failed ? `\n${failed} failed` : "\nAll passed");
  process.exit(failed ? 1 : 0);
}

/**
 * The SSL pass, in a Node that trusts CHECK_TLS_CA: a "managed" server at localhost (whose certificate names it), and a
 * role that may sign in over SSL only (pg_hba: hostssl for +chk_ssl_only, reject otherwise), so every connection the
 * platform makes for it — the CRM's, Prisma's migrations, pg_dump, pg_restore — must have asked for SSL to get in.
 */
async function sslPass() {
  const first = process.env.DATABASE_URL!;
  const port = new URL(first).port || "5432";
  const at = (name: string) => {
    const u = new URL(first);
    u.pathname = `/${name}`;
    u.search = "";
    return u.toString();
  };
  const admin = directClient(at("postgres"), { max: 1 });
  const dumpDir = await mkdtemp(path.join(os.tmpdir(), "dzchk-managed-"));
  let close: (() => Promise<void>) | null = null;
  const made: string[] = [];
  try {
    const hba = (await admin.$queryRawUnsafe<{ line: string }[]>(`select pg_read_file(current_setting('hba_file')) as line`))[0]!.line;
    if (!hba.includes("+chk_ssl_only")) throw new Error("Put these first in the scratch Postgres's pg_hba.conf and reload it: hostssl all +chk_ssl_only 127.0.0.1/32 scram-sha-256 · hostssl all +chk_ssl_only ::1/128 scram-sha-256 · host all +chk_ssl_only all reject");
    await admin.$executeRawUnsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chk_ssl_only') THEN CREATE ROLE chk_ssl_only NOLOGIN; END IF; END $$`);
    await admin.$executeRawUnsafe(`DROP ROLE IF EXISTS chk_mprov`);
    await admin.$executeRawUnsafe(`CREATE ROLE chk_mprov LOGIN CREATEDB CREATEROLE PASSWORD '${PASS.replace(/'/g, "''")}' IN ROLE chk_ssl_only`);
    // A workspace role signs in over SSL only too: the provisioner's new roles are put in the group as they are made.
    await admin.$executeRawUnsafe(`GRANT chk_ssl_only TO chk_mprov WITH ADMIN OPTION`);

    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${CONTROL}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${CONTROL}"`);
    execSync("npx prisma migrate deploy --config prisma.control.config.ts", { stdio: "pipe", env: { ...process.env, CONTROL_DATABASE_URL: at(CONTROL) }, timeout: 5 * 60_000 });
    process.env.CONTROL_DATABASE_URL = at(CONTROL);
    process.env.PLATFORM_PROVISIONER_URL = at("postgres");
    const { controlDb, closeControlDb } = await import("../src/lib/platform/control-db");
    close = closeControlDb;
    const dbs = await import("../src/lib/platform/db-servers");
    const prov = await import("../src/lib/platform/provisioner");
    const { migrateDeploy } = await import("../src/lib/platform/migrate");
    const { parseDatabaseUrl } = await import("../src/lib/backup/policy");
    const { dumpStream, resolveDumpTool } = await import("../src/lib/backup/run");
    const { runRestore } = await import("../src/lib/backup/restore-tool");
    const { sealForPlatform } = await import("../src/lib/platform/kek");
    const control = controlDb();

    console.log("SSL end to end (a managed database at localhost, its certificate from CHECK_TLS_CA)");
    const enc = encodeURIComponent;
    const plainUrl = `postgresql://chk_mprov:${enc(PASS)}@localhost:${port}/postgres`;
    const noSsl = await refusal(() => dbs.probeDbServer(plainUrl));
    check("without SSL its login is turned away (the check's pg_hba works)", noSsl !== "", noSsl);
    const wrong = await refusal(() => dbs.probeDbServer(`postgresql://chk_mprov:wrong-password-1@localhost:${port}/postgres?sslmode=verify-full`));
    check("a wrong password: check its admin login", /check its admin login and password/.test(wrong), wrong);

    // saveManagedDbServer takes names with a domain only; "localhost" is put in as staff's form would leave it.
    const server = await control.dbServer.create({
      data: { name: "Managed (check)", host: "localhost", port: Number(port), status: "PENDING", provisionerCipher: sealForPlatform("db-server", `${plainUrl}?sslmode=verify-full`), createdBy: "check" },
    });
    dbs.forgetDbServerAddresses();
    const checked = await dbs.checkDbServer(server.id);
    check("checked: READY, over SSL with its certificate checked", checked.status === "READY" && !!checked.serverVersion, checked.lastError);

    const a = await prov.createWorkspaceDatabase(server.id);
    made.push(a.dbName);
    await admin.$executeRawUnsafe(`GRANT chk_ssl_only TO "${a.dbRole}"`);
    check("a workspace's address there asks for SSL, its certificate checked", new URL(a.url).searchParams.get("sslmode") === "verify-full", a.url.replace(/:[^:@/]+@/, ":…@"));
    check("and names the server, found again by its address", (await dbs.dbServerOfAddress(a.url)) === server.id);
    const c = directClient(a.url, { max: 1 });
    const ssl = await c.$queryRawUnsafe<{ ssl: boolean }[]>(`select ssl from pg_stat_ssl where pid = pg_backend_pid()`).finally(() => c.$disconnect());
    check("the workspace's own connection is encrypted", ssl[0]?.ssl === true);

    const migrated = await refusal(() => migrateDeploy(a.url));
    check("Prisma's migrations run there over SSL", migrated === "", migrated.slice(-400));
    const w = directClient(a.url, { max: 1 });
    const tables = await w.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from information_schema.tables where table_schema = 'public'`).finally(() => w.$disconnect());
    check("its tables made", (tables[0]?.n ?? 0) > 20, tables);

    const [dump, restore] = await Promise.all([resolveDumpTool("pg_dump"), resolveDumpTool("pg_restore")]);
    if (!dump || !restore || dump.inContainer) {
      console.log("  (pg_dump/pg_restore not found: set PG_DUMP_PATH — the copy is skipped)");
    } else {
      const file = path.join(dumpDir, "copy.dump");
      const { stream, done } = dumpStream(dump, parseDatabaseUrl(a.url)!, 1);
      const out = await pipeline(stream, createWriteStream(file)).then(() => done).then(() => "", (e: unknown) => String(e));
      check("pg_dump copies it out over SSL", out === "" && (await stat(file)).size > 0, out.slice(0, 300));
      const b = await prov.createWorkspaceDatabase(server.id);
      made.push(b.dbName);
      await admin.$executeRawUnsafe(`GRANT chk_ssl_only TO "${b.dbRole}"`);
      const into = await refusal(() => prov.withoutRoleLimits(b.dbRole, () => runRestore(restore, file, parseDatabaseUrl(b.url)!), server.id));
      check("pg_restore copies it into another database there over SSL", into === "", into.slice(0, 300));
      const r = directClient(b.url, { max: 1 });
      const copied = await r.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from information_schema.tables where table_schema = 'public'`).finally(() => r.$disconnect());
      check("with the same tables", copied[0]?.n === tables[0]?.n, copied);
    }
    for (const name of made) await prov.dropWorkspaceDatabase(name, name, server.id);
    made.length = 0;
    check("dropped there again", !(await prov.workspaceDatabaseExists(a.dbName, server.id)));
  } finally {
    for (const name of made) {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
      await admin.$executeRawUnsafe(`DROP ROLE IF EXISTS "${name}"`).catch(() => {});
    }
    await rm(dumpDir, { recursive: true, force: true }).catch(() => {});
    if (close) await close().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${CONTROL}" WITH (FORCE)`).catch(() => {});
    await admin.$executeRawUnsafe(`DROP ROLE IF EXISTS chk_mprov`).catch(() => {});
    await admin.$disconnect().catch(() => {});
  }
  console.log(failed ? `\n${failed} failed` : "\nAll passed");
  process.exit(failed ? 1 : 0);
}

(process.env.CHECK_SSL_ONLY ? sslPass() : main()).catch((err) => {
  console.error(err);
  process.exit(1);
});
