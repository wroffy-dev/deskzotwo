/**
 * check:db-placement — workspaces' databases on our database servers (src/lib/platform/db-servers.ts), for real.
 *
 * On a scratch control plane, against a local Postgres reached by two names: 127.0.0.1 is the CRM's own server (its
 * provisioner), localhost is "a database server of ours" enrolled in the control plane. Same Postgres, different
 * addresses — so where each step acted shows in the addresses it made. Every database made is dropped at the end.
 *
 *   · which server an address is on; countries to servers, "*" for the rest, one server per country, never a server
 *     that isn't READY;
 *   · a database made, limited and dropped on the server asked;
 *   · a signup from India lands on India's server, from elsewhere on the CRM's own; staff's choice wins; a server
 *     that isn't ready is refused;
 *   · each server keeps a warm pool, and a workspace takes its own server's;
 *   · a server holding a workspace can't be removed; closing the workspace drops its database there; then it can.
 *
 *   DATABASE_URL=postgresql://postgres:…@127.0.0.1:5432/postgres PLATFORM_MASTER_KEY=… npx tsx scripts/check-db-placement.ts
 */
import "dotenv/config";
import { execSync } from "node:child_process";
import Module from "node:module";
import path from "node:path";
import { directClient } from "../src/lib/tenancy/direct-client";

process.env.DESKZO_TENANCY_FALLBACK = "legacy";
process.env.REFERENCE_DATABASE_URL = "";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};
const section = (title: string) => console.log(`\n${title}`);
const at = (url: string, host: string, database: string) => {
  const u = new URL(url);
  u.hostname = host;
  u.pathname = `/${database}`;
  return u.toString();
};
const refusal = (work: () => Promise<unknown>) =>
  work().then(
    () => "",
    (e: unknown) => (e instanceof Error ? e.message : String(e)),
  );

// The signup's next/headers, as check:provisioning stubs it: nothing here reads a request.
const internals = Module as unknown as { _load(request: string, parent: { filename?: string } | undefined, isMain: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: { filename?: string } | undefined, isMain: boolean) {
  if (request === "next/headers" || request.endsWith(`${path.sep}next${path.sep}headers.js`)) {
    return { headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url || !process.env.PLATFORM_MASTER_KEY) throw new Error("DATABASE_URL (a local Postgres superuser's) and PLATFORM_MASTER_KEY are needed.");
  const base = new URL(url);
  if (!["127.0.0.1", "localhost"].includes(base.hostname)) throw new Error("A local Postgres only: its databases are made and dropped.");
  const own = at(url, "127.0.0.1", "postgres");
  process.env.PLATFORM_PROVISIONER_URL = own;
  process.env.DATABASE_URL = own;

  const controlName = "dzchk_placement_control";
  const controlUrl = at(url, "127.0.0.1", controlName);
  const admin = directClient(own, { max: 1 });
  const made = new Set<string>();
  let cleanup: (() => Promise<void>) | null = null;
  try {
    section("A scratch control plane");
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${controlName}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${controlName}"`);
    execSync("npx prisma migrate deploy --config prisma.control.config.ts", { stdio: "pipe", env: { ...process.env, CONTROL_DATABASE_URL: controlUrl }, timeout: 5 * 60_000 });
    process.env.CONTROL_DATABASE_URL = controlUrl;
    ok("built from its migrations", true);

    /* eslint-disable @typescript-eslint/no-require-imports */
    const { controlDb, closeControlDb } = require("../src/lib/platform/control-db") as typeof import("../src/lib/platform/control-db");
    const servers = require("../src/lib/platform/db-servers") as typeof import("../src/lib/platform/db-servers");
    const provisioner = require("../src/lib/platform/provisioner") as typeof import("../src/lib/platform/provisioner");
    const provisioning = require("../src/lib/platform/provisioning") as typeof import("../src/lib/platform/provisioning");
    const lifecycle = require("../src/lib/platform/lifecycle") as typeof import("../src/lib/platform/lifecycle");
    const mailer = require("../src/lib/platform/mailer") as typeof import("../src/lib/platform/mailer");
    const runner = require("../src/lib/platform/tenant-migrations") as typeof import("../src/lib/platform/tenant-migrations");
    const { sealForPlatform } = require("../src/lib/platform/kek") as typeof import("../src/lib/platform/kek");
    cleanup = closeControlDb;
    mailer.setTestPlatformMailer(async () => {});
    const control = controlDb();
    const remember = async () => {
      for (const t of await control.tenant.findMany({ select: { dbName: true } })) if (t.dbName) made.add(t.dbName);
      for (const w of await control.warmDatabase.findMany({ select: { dbName: true } })) made.add(w.dbName);
    };
    section("A release that adds these columns");
    for (const sql of [
      `ALTER TABLE "tenants" DROP COLUMN "dbServerId"`,
      `ALTER TABLE "db_servers" DROP COLUMN "placeCountries"`,
      `ALTER TABLE "warm_databases" DROP COLUMN "dbServerId"`,
      `DELETE FROM "_prisma_migrations" WHERE migration_name = '20261231010000_db_server_placement'`,
    ])
      await control.$executeRawUnsafe(sql);
    const upgraded = await runner.migrateEverything().then(
      (r) => r,
      (e: unknown) => (e instanceof Error ? e : new Error(String(e))),
    );
    ok("the migration run brings a control plane without them up to date", !(upgraded instanceof Error) && upgraded.stoppedAt === null && upgraded.platform.every((x) => x.ok), upgraded instanceof Error ? upgraded.message : upgraded);

    const enrolled = (name: string, host: string, status: "READY" | "UNREACHABLE") =>
      control.dbServer.create({
        data: { name, host, port: Number(base.port || 5432), status, provisionerCipher: sealForPlatform("db-server", at(url, host, "postgres")), enrolledAt: new Date() },
        select: { id: true },
      });
    const india = (await enrolled("India DB", "localhost", "READY")).id;
    const down = (await enrolled("Down DB", "10.255.255.1", "UNREACHABLE")).id;

    section("Which server an address is on");
    ok("a workspace's address on localhost is India DB's", (await servers.dbServerOfAddress(at(url, "localhost", "w_000000000000"))) === india);
    ok("one on 127.0.0.1 is the CRM's own", (await servers.dbServerOfAddress(at(url, "127.0.0.1", "w_000000000000"))) === null);
    ok("so is one we don't know", (await servers.dbServerOfAddress("postgresql://u@db.example:5432/x")) === null);

    section("Where new workspaces go");
    ok("nothing set: every country to the CRM's own", (await servers.dbServerForCountry("IN")) === null);
    await servers.setDbServerPlacement(india, ["in"]);
    ok("India to India DB", (await servers.dbServerForCountry("IN")) === india);
    ok("elsewhere to the CRM's own", (await servers.dbServerForCountry("US")) === null);
    await servers.setDbServerPlacement(down, ["*", "AE"]);
    ok("a server that isn't READY takes nobody, even with \"*\"", (await servers.dbServerForCountry("US")) === null && (await servers.dbServerForCountry("AE")) === null);
    const moved = await servers.setDbServerPlacement(india, ["IN", "AE", "*"]);
    const downRow = await control.dbServer.findUniqueOrThrow({ where: { id: down }, select: { placeCountries: true } });
    ok("naming a country takes it from the other server", moved.movedFrom.includes("Down DB") && downRow.placeCountries.length === 0, { moved, downRow });
    ok("\"*\" sends the rest there, kept last", (await servers.dbServerForCountry("US")) === india && moved.placeCountries.join(",") === "AE,IN,*", moved.placeCountries);
    ok("not a country: refused", /isn't a country code/.test(await refusal(() => servers.setDbServerPlacement(india, ["XX"]))));
    await servers.setDbServerPlacement(india, ["IN"]);

    section("A database on the server asked");
    const there = await provisioner.createWorkspaceDatabase(india);
    const here = await provisioner.createWorkspaceDatabase(null);
    made.add(there.dbName);
    made.add(here.dbName);
    ok("on India DB: its address is India DB's", new URL(there.url).hostname === "localhost");
    ok("on the CRM's own: its address is the CRM's own", new URL(here.url).hostname === "127.0.0.1");
    ok("it exists there, with its role's limits", (await provisioner.workspaceDatabaseExists(there.dbName, india)) && ((await provisioner.roleLimits(there.dbRole, india))?.connections ?? 0) > 0);
    await provisioner.withoutRoleLimits(
      there.dbRole,
      async () => {
        const during = await provisioner.roleLimits(there.dbRole, { url: there.url });
        ok("limits lifted for a migration, found by its address", !!during?.settings.includes("statement_timeout=0"), during);
      },
      { url: there.url },
    );
    ok("and put back after", !(await provisioner.roleLimits(there.dbRole, india))?.settings.includes("statement_timeout=0"));
    await provisioner.dropWorkspaceDatabase(there.dbName, there.dbRole, india);
    await provisioner.dropWorkspaceDatabase(here.dbName, here.dbRole);
    ok("dropped where it was", !(await provisioner.workspaceDatabaseExists(there.dbName, india)) && !(await provisioner.workspaceDatabaseExists(here.dbName)));

    section("Signups placed by country, or by staff");
    const signup = (slug: string, country: string, dbServerId?: string | null) =>
      provisioning.startProvisioning({ slug, companyName: `Zz ${slug}`, ownerName: "Asha Zz", ownerEmail: `${slug}@zzplace.example`, ownerPasswordHash: "x", country, dbServerId });
    const fromIndia = await signup("zzplace-india", "IN");
    const fromUs = await signup("zzplace-us", "US");
    const chosen = await signup("zzplace-chosen", "US", india);
    const ownChosen = await signup("zzplace-own", "IN", null);
    const where = async (id: string) => (await control.tenant.findUniqueOrThrow({ where: { id }, select: { dbServerId: true } })).dbServerId;
    ok("from India: India DB", (await where(fromIndia.tenantId)) === india);
    ok("from the US: the CRM's own", (await where(fromUs.tenantId)) === null);
    ok("staff chose India DB: India DB", (await where(chosen.tenantId)) === india);
    ok("staff chose the CRM's own: the CRM's own, even from India", (await where(ownChosen.tenantId)) === null);
    ok("staff chose a server that isn't ready: refused", /isn't ready for workspaces/.test(await refusal(() => signup("zzplace-down", "IN", down))));
    await control.provisioningJob.deleteMany({ where: { tenantId: { in: [fromUs.tenantId, chosen.tenantId, ownChosen.tenantId] } } });

    section("A warm pool on each server");
    const pool = await provisioning.fillWarmPool(1);
    await remember();
    const warm = await control.warmDatabase.findMany({ where: { claimedAt: null }, select: { dbName: true, dbServerId: true, dbUrlCipher: true } });
    ok("one made on the CRM's own and one on India DB", pool.made === 2 && warm.some((w) => w.dbServerId === null) && warm.some((w) => w.dbServerId === india), pool);
    const indiaWarm = warm.find((w) => w.dbServerId === india)!;

    const job = await provisioning.runNextJob();
    await remember();
    ok("the India signup is set up", !!job?.ok, job);
    const tenant = await control.tenant.findUniqueOrThrow({ where: { id: fromIndia.tenantId }, select: { status: true, dbName: true, dbRole: true, dbServerId: true } });
    ok("from India DB's own pool", tenant.dbName === indiaWarm?.dbName && tenant.status === "ACTIVE", tenant);
    ok("the CRM's own warm database still waits", (await control.warmDatabase.count({ where: { claimedAt: null, dbServerId: null } })) === 1);

    section("A server that is down stops nothing else");
    await control.dbServer.update({
      where: { id: down },
      data: { host: "127.0.0.1", port: 1, provisionerCipher: sealForPlatform("db-server", "postgresql://deskzo_provisioner:x@127.0.0.1:1/postgres") },
    });
    servers.forgetDbServerAddresses();
    const lost = await control.warmDatabase.create({
      data: { dbName: "w_aaaaaaaaaaaa", dbRole: "w_aaaaaaaaaaaa", dbUrlCipher: sealForPlatform("warm-db-url", "postgresql://w_aaaaaaaaaaaa:x@127.0.0.1:1/w_aaaaaaaaaaaa"), schemaVersion: "old", dbServerId: down },
    });
    await control.warmDatabase.deleteMany({ where: { claimedAt: null, dbServerId: null } });
    const refilled = await provisioning.fillWarmPool(1).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))));
    await remember();
    ok("the CRM's own pool is still filled", !(refilled instanceof Error) && (await control.warmDatabase.count({ where: { claimedAt: null, dbServerId: null } })) === 1, refilled instanceof Error ? refilled.message : refilled);
    const run = await runner.migrateEverything();
    ok("a release goes on to the workspaces, reporting the one it couldn't reach", run.stoppedAt === null && run.platform.some((x) => x.target === "warm:w_aaaaaaaaaaaa" && !x.ok) && run.workspaces.some((w) => w.slug === "zzplace-india" && w.ok === true), run);
    await control.warmDatabase.delete({ where: { id: lost.id } });

    section("Switching a server off, and closing a workspace on it");
    ok("not while a workspace is on it", /on India DB: it can't be switched off/.test(await refusal(() => servers.removeDbServer(india))));
    await lifecycle.deprovisionTenant(fromIndia.tenantId, "check:db-placement", { finalBackup: false });
    ok("closing it drops its database on India DB", !(await provisioner.workspaceDatabaseExists(tenant.dbName!, india)));
    ok("one still being set up there holds it too", /1 workspace's database is on India DB/.test(await refusal(() => servers.removeDbServer(india))));
    await control.tenant.deleteMany({ where: { id: { in: [fromIndia.tenantId, chosen.tenantId] } } });
    await servers.removeDbServer(india);
    ok("then it can be: gone, its addresses forgotten", (await control.dbServer.count({ where: { id: india } })) === 0 && (await servers.dbServerOfAddress(at(url, "localhost", "x"))) === null);
  } finally {
    for (const name of made) {
      if (!/^w_[0-9a-f]{12}$/.test(name)) continue;
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
      await admin.$executeRawUnsafe(`DROP ROLE IF EXISTS "${name}"`).catch(() => {});
    }
    if (cleanup) await cleanup().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${controlName}" WITH (FORCE)`).catch(() => {});
    await admin.$disconnect();
  }
  console.log(failures ? `\n${failures} failed` : "\nAll passed");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
