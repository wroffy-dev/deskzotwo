/**
 * check:cloud-schema — a workspace database made on a cloud's Postgres whose `public` schema isn't the database
 * owner's (owner, 4 Dec 2026: a move to Azure India DB failed "permission denied for schema public").
 *
 * Azure Database for PostgreSQL flexible server ships a template1 whose public schema belongs to its admin group
 * (azure_pg_admin), with CREATE for nobody else, and its admin login is no superuser. This check makes the local
 * Postgres look like that for a moment — an admin group owning template1's public schema, a provisioner in it with
 * CREATEDB and CREATEROLE only — then makes workspace databases there as the CRM does, and has the workspace's own
 * role create a table, an enum type and run a migration-like DDL in public. template1 is put back after.
 *
 *   DATABASE_URL=postgresql://postgres:…@127.0.0.1:5432/postgres PLATFORM_MASTER_KEY=… npx tsx scripts/check-cloud-schema.ts
 */
import "dotenv/config";
import { directClient } from "../src/lib/tenancy/direct-client";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};
const GROUP = "dzchk_cloud_admins";
const ADMIN = "dzchk_cloud_admin";
const PASS = "Cl0ud-Admin_" + "y".repeat(20);

async function main() {
  const first = process.env.DATABASE_URL;
  if (!first) throw new Error("DATABASE_URL (a local Postgres superuser's) is needed.");
  if (!["127.0.0.1", "localhost"].includes(new URL(first).hostname)) throw new Error("A local Postgres only: its template1 is changed for a moment.");
  const at = (db: string, user?: string, password?: string) => {
    const u = new URL(first);
    u.pathname = `/${db}`;
    u.search = "";
    if (user) u.username = user;
    if (password) u.password = password;
    return u.toString();
  };
  const root = directClient(at("postgres"), { max: 1 });
  // template1 can't be copied while anybody is connected to it: a client of its own for each change.
  const onTemplate = async (sql: string) => {
    const t = directClient(at("template1"), { max: 1 });
    try {
      await t.$executeRawUnsafe(sql);
    } finally {
      await t.$disconnect();
    }
  };
  const made: { dbName: string; dbRole: string }[] = [];
  try {
    await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${ADMIN}"`).catch(() => {});
    await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${GROUP}"`).catch(() => {});
    await root.$executeRawUnsafe(`CREATE ROLE "${GROUP}" NOLOGIN`);
    await root.$executeRawUnsafe(`CREATE ROLE "${ADMIN}" LOGIN PASSWORD '${PASS}' CREATEDB CREATEROLE IN ROLE "${GROUP}"`);
    // As Azure's: public belongs to the admin group, nobody else may create there.
    await onTemplate(`ALTER SCHEMA public OWNER TO "${GROUP}"`);
    await onTemplate(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);

    process.env.PLATFORM_PROVISIONER_URL = at("postgres", ADMIN, PASS);
    const { createWorkspaceDatabase, ensureWorkspaceDatabase } = await import("../src/lib/platform/provisioner");

    const db = await createWorkspaceDatabase();
    made.push(db);
    const as = directClient(db.url, { max: 1 });
    try {
      const owner = await as.$queryRawUnsafe<{ owner: string }[]>(`select nspowner::regrole::text as owner from pg_namespace where nspname = 'public'`);
      ok("its public schema is the workspace role's", owner[0]?.owner === db.dbRole, owner);
      const step = async (sql: string) =>
        as.$executeRawUnsafe(sql).then(
          () => "",
          (e: unknown) => String(e instanceof Error ? e.message : e),
        );
      ok("its role makes an enum there (what the move's pg_restore failed on)", (await step(`CREATE TYPE public."AccessLevel" AS ENUM ('NONE', 'OWN')`)) === "");
      ok("and a table", (await step(`CREATE TABLE public.zz (id text primary key, level public."AccessLevel")`)) === "");
      ok("and changes it", (await step(`ALTER TABLE public.zz ADD COLUMN n int`)) === "");
    } finally {
      await as.$disconnect();
    }

    // A new workspace's database there: every migration the CRM has, run as its own role.
    const { migrateDeploy } = await import("../src/lib/platform/migrate");
    const fresh = await createWorkspaceDatabase();
    made.push(fresh);
    const migrated = await migrateDeploy(fresh.url).then(
      () => "",
      (e: unknown) => String(e instanceof Error ? e.message : e).slice(0, 300),
    );
    ok("a new workspace's database there takes every migration", migrated === "", migrated);

    // Put back from an off-site copy (recover.ts): made again with the name and password its address holds.
    const again = { dbName: "w_chkcloudagain", dbRole: "w_chkcloudagain" };
    await root.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${again.dbName}" WITH (FORCE)`);
    await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${again.dbRole}"`);
    made.push(again);
    const r = await ensureWorkspaceDatabase(again.dbName, again.dbRole, "Again-Pass_" + "z".repeat(20));
    const back = directClient(at(again.dbName, again.dbRole, "Again-Pass_" + "z".repeat(20)), { max: 1 });
    try {
      const failed = await back.$executeRawUnsafe(`CREATE TABLE public.zz (id text)`).then(
        () => "",
        (e: unknown) => String(e instanceof Error ? e.message : e),
      );
      ok("one made again for a recovery: its role creates there too", r.made && failed === "", failed);
    } finally {
      await back.$disconnect();
    }

    // A server like ours (public the database owner's): nothing is changed.
    await onTemplate(`ALTER SCHEMA public OWNER TO pg_database_owner`);
    const plain = await createWorkspaceDatabase();
    made.push(plain);
    const plainAs = directClient(plain.url, { max: 1 });
    try {
      const owner = await plainAs.$queryRawUnsafe<{ owner: string }[]>(`select nspowner::regrole::text as owner from pg_namespace where nspname = 'public'`);
      ok("on a server like ours, public stays the database owner's", owner[0]?.owner === "pg_database_owner", owner);
    } finally {
      await plainAs.$disconnect();
    }
  } finally {
    await onTemplate(`ALTER SCHEMA public OWNER TO pg_database_owner`).catch((e) => console.error("template1 couldn't be put back", e));
    for (const m of made) {
      await root.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${m.dbName}" WITH (FORCE)`).catch(() => {});
      await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${m.dbRole}"`).catch(() => {});
    }
    await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${ADMIN}"`).catch(() => {});
    await root.$executeRawUnsafe(`DROP ROLE IF EXISTS "${GROUP}"`).catch(() => {});
    await root.$disconnect();
  }
  console.log(failures ? `\n${failures} failed` : "\nAll passed");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
