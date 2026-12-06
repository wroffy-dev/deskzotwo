/**
 * check:assignment-history — who looked after a company, customer or lead, and when that changed (owner, 6 Dec 2026 —
 * src/lib/assignments/history.ts, migration 20261236200000_assignment_history).
 *
 *   · matching (no database): a change is credited to the audit entry for the same record written in the moments after
 *     it, the one naming that kind of change first; each entry once; what the entry adds ("via API key …") kept;
 *   · a scratch workspace database built from the migrations: the database keeps every change, however made — the
 *     account manager set by the app's own action (and credited to who did it), a caller and a renewal manager, a
 *     change made straight in the database (credited to nobody: Deskzo), a bulk change, a company added with its account
 *     manager; a lead's deal owner, and its company's account manager on the lead's history too; nothing kept when
 *     nothing changed; and only someone who may see the record can read it.
 *
 * Needs DATABASE_URL on a local server (its databases are not touched: a scratch one is made beside them and dropped at
 * the end, pass or fail). `--no-db` runs the first part only.
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { directClient } from "../src/lib/tenancy/direct-client";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};
const section = (title: string) => console.log(`\n${title}`);

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

// Who is signed in, for the actions: set by the check.
type Actor = { id: string; name: string; email: string; role: string };
let actor: Actor | null = null;
const session = {
  requireUser: async () => {
    if (!actor) throw new Error("The check called an action without saying who was calling it.");
    return actor;
  },
  currentUser: async () => actor,
  viewAsContext: async () => null,
  refuseWhileViewingAs: async () => null,
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const load = Module.createRequire(__filename);
const internals = Module as unknown as {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
  _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
};
const byName = new Map<string, unknown>([
  ["next/cache", nextCache],
  ["@/lib/session", session],
]);
const byFile = new Map<string, unknown>([
  [load.resolve("next/cache"), nextCache],
  [load.resolve("../src/lib/session"), session],
]);
const realLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (byName.has(request)) return byName.get(request);
  let resolved: string | null = null;
  try {
    resolved = internals._resolveFilename(request, parent, isMain);
  } catch {
    resolved = null;
  }
  if (resolved !== null && byFile.has(resolved)) return byFile.get(resolved);
  return realLoad.call(this, request, parent, isMain);
};

function checkMatching() {
  section("Matching a change to who made it");
  const h = load("../src/lib/assignments/history") as typeof import("../src/lib/assignments/history");
  const t = new Date("2026-12-06T10:00:00Z");
  const at = (ms: number) => new Date(t.getTime() + ms);
  const row = (id: string, ms: number, label: string, action = "UPDATE") => ({ id, userId: `u-${id}`, action, entityLabel: label, impersonatedByUserId: null, createdAt: at(ms), entityType: "Company", entityId: "c1" });
  const change = (id: string, role: "ACCOUNT_MANAGER" | "CALLER" | "DEAL_OWNER", ms: number, fromName: string | null, toName: string | null, initial = false) => ({ id, role, changedAt: at(ms), initial, fromName, toName });
  const entries = [row("a", 200, "Acme — caller: — → Ravi"), row("b", 300, "Acme — account manager: Asha → Ravi"), row("c", 90_000, "Acme — account manager: Ravi → Meera")];
  const m = h.matchChanges([change("am", "ACCOUNT_MANAGER", 0, "Asha", "Ravi"), change("cl", "CALLER", 0, null, "Ravi", true)], entries);
  ok("the entry naming the change's people wins over a nearer one", m.get("am")?.id === "b" && m.get("cl")?.id === "a", [...m].map(([k, v]) => `${k}:${v.id}`));
  ok("a record added a moment before a change doesn't take the change's entry", (() => {
    const r = h.matchChanges([change("added", "ACCOUNT_MANAGER", 0, null, "Asha", true), change("moved", "ACCOUNT_MANAGER", 100, "Asha", "Ravi")], [row("x", 200, "Acme — account manager: Asha → Ravi")]);
    return r.get("moved")?.id === "x" && !r.has("added");
  })());
  ok("  but takes the entry that added it", h.matchChanges([change("added", "ACCOUNT_MANAGER", 0, null, "Asha", true)], [row("n", 100, "Acme", "CREATE")]).get("added")?.id === "n");
  ok("an entry without names fits its kind of change (a workflow)", h.matchChanges([change("w", "DEAL_OWNER", 0, "Asha", "Ravi")], [row("w1", 500, "Deal — owner changed by workflow “Round robin”")]).get("w")?.id === "w1");
  ok("  but not another kind", !h.matchChanges([change("c", "CALLER", 0, "Asha", "Ravi")], [row("w1", 500, "Deal — owner changed by workflow “Round robin”")]).has("c"));
  ok("too long after: nobody (Deskzo made it)", !h.matchChanges([change("late", "ACCOUNT_MANAGER", -200_000, "Ravi", "Meera")], entries).has("late"));
  ok("an entry written well before the change isn't its", !h.matchChanges([change("e", "ACCOUNT_MANAGER", 10_000, "A", "B")], [row("x", 0, "Acme — account manager: A → B")]).has("e"));
  ok("taken away: an entry saying nobody now", h.matchChanges([change("off", "ACCOUNT_MANAGER", 0, "Ravi", null)], [row("o", 100, "Acme — account manager: Ravi → —")]).get("off")?.id === "o");
  ok("what the entry adds: the API key", h.noteOf("Deal — owner: A → B — via API key “Zapier”") === "Via API key “Zapier”");
  ok("  a rule's reason", h.noteOf("Deal — owner: A → B (no response in 4 hours)") === "No response in 4 hours");
  ok("  nothing when it only names the people", h.noteOf("Acme — account manager: Asha → Ravi") === null);
  ok("every role has its words", Object.keys(h.ASSIGNMENT_ROLE_LABELS).length === 5);
}

async function checkDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is needed.");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(new URL(url).hostname);
  if (!local) throw new Error("check:assignment-history makes a scratch database, so it runs only against a local server.");
  const scratch = `${new URL(url).pathname.slice(1) || "deskzo"}_assignhist`;
  const admin = directClient(withDatabase(url, "postgres"), { max: 1 });
  let close: (() => Promise<void>) | null = null;
  try {
    section("A scratch workspace");
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${scratch}"`);
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: withDatabase(url, scratch) }, timeout: 10 * 60_000 });
    ok("built from the migrations", true);
    process.env.DATABASE_URL = withDatabase(url, scratch);
    process.env.CONTROL_DATABASE_URL = "";

    /* eslint-disable @typescript-eslint/no-require-imports */
    const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
    close = () => db.$disconnect();
    const history = require("../src/lib/assignments/history") as typeof import("../src/lib/assignments/history");
    const companies = require("../src/actions/company") as typeof import("../src/actions/company");
    const { loadAssignmentHistory } = require("../src/actions/assignment-history") as typeof import("../src/actions/assignment-history");
    const { recordAudit } = require("../src/lib/audit") as typeof import("../src/lib/audit");
    /* eslint-enable @typescript-eslint/no-require-imports */

    const person = (name: string, extra: Record<string, unknown> = {}) =>
      db.user.create({ data: { name, email: `${name.toLowerCase().replace(/\W+/g, ".")}@zz-ah.in`, passwordHash: "!", role: "SALES", ...extra }, select: { id: true, name: true, email: true, role: true } });
    const boss = await person("Zz Boss", { role: "ADMIN", isSuperAdmin: true });
    const asha = await person("Asha Rao");
    const ravi = await person("Ravi Kumar");
    const meera = await person("Meera Iyer");
    actor = { id: boss.id, name: boss.name, email: boss.email!, role: boss.role };

    section("A company");
    const acme = await db.company.create({ data: { name: "Acme Traders", normalizedName: "acme traders", createdById: boss.id, ownerUserId: asha.id }, select: { id: true } });
    let rows = await db.assignmentChange.findMany({ where: { entityId: acme.id }, orderBy: { changedAt: "asc" } });
    ok("added with an account manager: kept, from nobody", rows.length === 1 && rows[0].role === "ACCOUNT_MANAGER" && rows[0].fromUserId === null && rows[0].toUserId === asha.id, rows);

    const moved = await companies.setCompanyOwner(acme.id, ravi.id);
    ok("the account manager changed through the app", moved.ok, moved);
    rows = await db.assignmentChange.findMany({ where: { entityId: acme.id }, orderBy: { changedAt: "asc" } });
    ok("  kept: Asha → Ravi", rows.length === 2 && rows[1].fromUserId === asha.id && rows[1].toUserId === ravi.id, rows);
    const same = await companies.setCompanyOwner(acme.id, ravi.id);
    ok("set to the same person: nothing kept", same.ok && (await db.assignmentChange.count({ where: { entityId: acme.id } })) === 2);
    await db.company.update({ where: { id: acme.id }, data: { name: "Acme Traders Pvt Ltd" } });
    ok("another field changed: nothing kept", (await db.assignmentChange.count({ where: { entityId: acme.id } })) === 2);

    const caller = await companies.setCompanyCaller(acme.id, meera.id);
    ok("a caller given", caller.ok, caller);
    await db.company.update({ where: { id: acme.id }, data: { renewalManagerId: asha.id } });
    // Straight in the database, as an import, a merge or a clean-up does: no audit entry.
    await db.$executeRawUnsafe(`UPDATE "companies" SET "ownerUserId" = $1 WHERE "id" = $2`, meera.id, acme.id);

    const list = await history.assignmentHistory({ kind: "company", id: acme.id });
    const am = list.filter((e) => e.role === "ACCOUNT_MANAGER");
    ok("the history: newest first", list.length === 5 && list[0].to?.id === meera.id && new Date(list[0].at) >= new Date(list[list.length - 1].at), list.map((e) => `${e.role} ${e.from?.name}→${e.to?.name}`));
    ok("  each change named with its people", am.some((e) => e.from?.name === "Asha Rao" && e.to?.name === "Ravi Kumar") && list.some((e) => e.role === "CALLER" && e.from === null && e.to?.name === "Meera Iyer") && list.some((e) => e.role === "RENEWAL_MANAGER" && e.to?.name === "Asha Rao"));
    const byApp = am.find((e) => e.to?.id === ravi.id);
    ok("  the app's change credited to who made it", byApp?.by?.id === boss.id, byApp);
    const byCaller = list.find((e) => e.role === "CALLER");
    ok("  the caller's too", byCaller?.by?.id === boss.id, byCaller);
    const direct = list.find((e) => e.role === "ACCOUNT_MANAGER" && e.to?.id === meera.id);
    ok("  the change made straight in the database: kept, credited to nobody (Deskzo)", !!direct && direct.from?.id === ravi.id && direct.by === null, direct);

    section("Many at once");
    const b1 = await db.company.create({ data: { name: "Bharat Steel", normalizedName: "bharat steel", createdById: boss.id }, select: { id: true } });
    const b2 = await db.company.create({ data: { name: "Chennai Mills", normalizedName: "chennai mills", createdById: boss.id, ownerUserId: asha.id }, select: { id: true } });
    ok("added with nobody: nothing kept", (await db.assignmentChange.count({ where: { entityId: b1.id } })) === 0);
    await db.company.updateMany({ where: { id: { in: [b1.id, b2.id] } }, data: { ownerUserId: ravi.id } });
    const bulk = await db.assignmentChange.findMany({ where: { entityId: { in: [b1.id, b2.id] }, fromUserId: { not: undefined } }, orderBy: { changedAt: "asc" } });
    ok("a bulk change: one row for each company", bulk.filter((r) => r.toUserId === ravi.id).length === 2 && bulk.some((r) => r.entityId === b2.id && r.fromUserId === asha.id), bulk);

    section("A lead");
    const lead = await db.lead.create({ data: { title: "Steel order", companyId: acme.id, ownerUserId: asha.id }, select: { id: true } });
    await db.lead.update({ where: { id: lead.id }, data: { ownerUserId: ravi.id } });
    await recordAudit({ userId: asha.id, action: "UPDATE", entityType: "Lead", entityId: lead.id, entityLabel: "Steel order — owner: Asha Rao → Ravi Kumar — via API key “Zapier”" });
    await db.lead.update({ where: { id: lead.id }, data: { status: "WON" } }).catch(() => undefined);
    const leadList = await history.assignmentHistory({ kind: "lead", id: lead.id });
    const owners = leadList.filter((e) => e.role === "DEAL_OWNER");
    ok("its deal owner: added with Asha, then Ravi", owners.length === 2 && owners[0].from?.id === asha.id && owners[0].to?.id === ravi.id && owners[1].from === null, owners.map((e) => `${e.from?.name}→${e.to?.name}`));
    ok("  credited, with how it was done", owners[0].by?.id === asha.id && owners[0].note === "Via API key “Zapier”", owners[0]);
    const viaCompany = leadList.filter((e) => e.role === "ACCOUNT_MANAGER");
    ok("its company's account manager changes too, named as the company's", viaCompany.length === 3 && viaCompany.every((e) => e.companyName === "Acme Traders Pvt Ltd"), viaCompany);
    ok("  but not the company's caller or renewal manager", !leadList.some((e) => e.role === "CALLER" || e.role === "RENEWAL_MANAGER"));

    section("Who may read it");
    const read = await loadAssignmentHistory("company", acme.id);
    ok("someone who may see the company reads its history", read.ok && read.data.length === 5, read);
    const stranger = await person("Zz Stranger", { role: "SALES" });
    actor = { id: stranger.id, name: stranger.name, email: stranger.email!, role: stranger.role };
    const refused = await loadAssignmentHistory("company", b1.id);
    ok("someone who can't see the company is refused", !refused.ok, refused);
    const nonsense = await loadAssignmentHistory("contact" as "company", acme.id);
    ok("a kind of record it doesn't keep: refused", !nonsense.ok);
  } finally {
    await close?.().catch(() => undefined);
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratch}" WITH (FORCE)`).catch(() => undefined);
    await admin.$disconnect();
  }
}

async function main() {
  checkMatching();
  if (!process.argv.includes("--no-db")) await checkDatabase();
  console.log(failures ? `\n${failures} check(s) FAILED.` : "\nAll assignment history checks passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
