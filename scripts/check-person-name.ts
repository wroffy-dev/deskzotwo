/**
 * Changing a person's name (owner, 27 Nov 2026 — "can't see name edit"): there was no way to, once the account
 * was made.
 *
 *   1. Somebody renames themselves from Profile (updateOwnName): kept trimmed, audited as it was and as it is;
 *      a name too short is refused; nothing changes while viewing as somebody.
 *   2. An admin renames somebody from Settings › Users (updateWorkProfile with `name`): audited; somebody without
 *      users.manage is refused; leaving the name out changes nothing.
 *
 * On the local database, every row named Zzprobe and removed in a finally.
 *
 *   npm run check:person-name
 */
import "dotenv/config";
import Module from "node:module";
import { directClient } from "../src/lib/tenancy/direct-client";

let actorId = "";
let viewingAs = false;
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/navigation") return { notFound: () => { throw new Error("notFound"); }, redirect: (to: string) => { throw new Error(`redirect ${to}`); } };
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: (fn: unknown) => fn };
  if (request === "@/lib/session" || request.endsWith("lib/session")) {
    const user = () => (actorId ? { id: actorId, role: "ADMIN", name: "Zzprobe", email: `${actorId}${MAIL}` } : null);
    return {
      requireUser: async () => {
        const u = user();
        if (!u) throw new Error("Unauthorized");
        return u;
      },
      currentUser: async () => user(),
      viewAsContext: async () => (viewingAs ? { user: user(), actor: user() } : null),
      refuseWhileViewingAs: async () => (viewingAs ? "Not while viewing as somebody." : null),
    };
  }
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

const db = directClient();
const MAIL = "@zzprobe-name.invalid";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MAIL } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  if (!ids.length) return;
  await db.auditLog.deleteMany({ where: { OR: [{ userId: { in: ids } }, { entityType: "User", entityId: { in: ids } }] } });
  await db.employeeProfile.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

async function main() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const profile = require("../src/actions/profile") as typeof import("../src/actions/profile");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const users = require("../src/actions/user") as typeof import("../src/actions/user");
  await cleanup();
  try {
    const make = (name: string, role: string) => db.user.create({ data: { name: `Zzprobe ${name}`, email: `${name.toLowerCase()}${MAIL}`, role: role as never, active: true, passwordHash: "!zzprobe-no-sign-in" }, select: { id: true } });
    const admin = await make("Admin", "ADMIN");
    const person = await make("Himanshu", "SALES");

    console.log("\n— 1. Their own name —\n");
    actorId = person.id;
    const own = await profile.updateOwnName({ name: "  Zzprobe Meta Reviewer  " });
    const after = await db.user.findUnique({ where: { id: person.id }, select: { name: true } });
    ok("renamed themselves, kept trimmed", own.ok && after?.name === "Zzprobe Meta Reviewer", own);
    const audit = await db.auditLog.findFirst({ where: { entityType: "User", entityId: person.id }, orderBy: { createdAt: "desc" }, select: { entityLabel: true } });
    ok("  audited as it was and as it is", audit?.entityLabel === "Zzprobe Himanshu renamed to Zzprobe Meta Reviewer", audit);
    const short = await profile.updateOwnName({ name: "Z" });
    ok("  a name of one letter is refused", !short.ok && /at least 2/.test(short.error), short);
    viewingAs = true;
    const viewing = await profile.updateOwnName({ name: "Zzprobe Somebody Else" });
    viewingAs = false;
    ok("  nothing changes while viewing as somebody", !viewing.ok && (await db.user.findUnique({ where: { id: person.id }, select: { name: true } }))?.name === "Zzprobe Meta Reviewer");

    console.log("\n— 2. An admin renames somebody —\n");
    actorId = admin.id;
    const byAdmin = await users.updateWorkProfile({ id: person.id, jobTitle: "", phone: "", name: "Zzprobe Reviewer Two" });
    ok("an admin renames somebody from Settings › Users", byAdmin.ok && (await db.user.findUnique({ where: { id: person.id }, select: { name: true } }))?.name === "Zzprobe Reviewer Two", byAdmin);
    const audit2 = await db.auditLog.findFirst({ where: { entityType: "User", entityId: person.id, userId: admin.id }, orderBy: { createdAt: "desc" }, select: { entityLabel: true } });
    ok("  audited under the admin", audit2?.entityLabel === "Zzprobe Meta Reviewer renamed to Zzprobe Reviewer Two", audit2);
    const noName = await users.updateWorkProfile({ id: person.id, jobTitle: "Tester", phone: "" });
    ok("  leaving the name out changes nothing", noName.ok && (await db.user.findUnique({ where: { id: person.id }, select: { name: true } }))?.name === "Zzprobe Reviewer Two");
    actorId = person.id;
    const bySales = await users.updateWorkProfile({ id: admin.id, jobTitle: "", phone: "", name: "Zzprobe Hijacked" });
    ok("somebody without users.manage can't rename anyone", !bySales.ok && (await db.user.findUnique({ where: { id: admin.id }, select: { name: true } }))?.name === "Zzprobe Admin", bySales);
  } finally {
    actorId = "";
    await cleanup();
    ok("everything named for this check is gone", (await db.user.count({ where: { email: { endsWith: MAIL } } })) === 0);
  }
}

main()
  .then(() => {
    console.log(failures ? `\n${failures} check(s) failed.` : "\nAll person name checks passed.");
    process.exit(failures ? 1 : 0);
  })
  .catch(async (err) => {
    console.error(err);
    await cleanup().catch(() => {});
    process.exit(1);
  });
