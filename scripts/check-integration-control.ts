/**
 * check:integration-control — staff's control over integrations, and integrations kept apart from the workspace
 * (owner, 4 Dec 2026 — "console admin should have control over integration which to keep and which to turn off … no load
 * effect on main code if these plugins are off … if any issue with one plugin it should have no effect on workspace").
 *
 *   The pure part     a plan's integrations as entitlements (src/lib/platform/entitlements.ts `integrationsFrom`), the
 *                     gate's reading of them, the pause's lengths.
 *   Scratch databases a control plane and a workspace, each built from its migrations (so both of this change's
 *                     migrations are run), dropped at the end. On them: off for everyone, plans, overrides, the
 *                     console's board and a workspace's view (src/lib/platform/integrations-console.ts); the gate
 *                     (src/lib/integrations/switches.ts); failures, the pause, "Try it now" and the control plane's copy
 *                     (src/lib/integrations/health.ts); and runIntegration's time limit and containment
 *                     (src/lib/integrations/run.ts).
 *
 *   npm run check:integration-control
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { directClient } from "../src/lib/tenancy/direct-client";
import { renderHtml } from "./lib/render-html";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (t: string) => console.log(`\n— ${t} —\n`);
const withDatabase = (url: string, name: string) => {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
};

// next/cache and next/headers have no request here.
const load = Module.createRequire(__filename);
const internals = Module as unknown as {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
  _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzintctl.localhost:3000" }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {}, getAll: () => [] }),
};
const navigation = {
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => "/integrations",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND_CALLED");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT_CALLED ${to}`);
  },
};
const byName = new Map<string, unknown>([
  ["next/cache", nextCache],
  ["next/headers", nextHeaders],
  ["next/navigation", navigation],
]);
const byFile = new Map<string, unknown>([
  [load.resolve("next/cache"), nextCache],
  [load.resolve("next/headers"), nextHeaders],
  [load.resolve("next/navigation"), navigation],
]);
const textOf = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { integrationsFrom } = require("../src/lib/platform/entitlements") as typeof import("../src/lib/platform/entitlements");
const { integrationEntitled, parseEntitlements } = require("../src/lib/entitlements") as typeof import("../src/lib/entitlements");
const { pauseLength, FAILURES_BEFORE_PAUSE } = require("../src/lib/integrations/health") as typeof import("../src/lib/integrations/health");
const { INTEGRATIONS } = require("../src/lib/integrations/catalogue") as typeof import("../src/lib/integrations/catalogue");
/* eslint-enable @typescript-eslint/no-require-imports */

function pure() {
  section("A plan's integrations");
  const edition = (allIntegrations: boolean, keys: string[] = []) => ({ plan: { kind: "EDITION" as const, allIntegrations, integrations: keys.map((integrationKey) => ({ integrationKey })) } });
  const addon = (allIntegrations: boolean, keys: string[] = []) => ({ plan: { kind: "ADDON" as const, allIntegrations, integrations: keys.map((integrationKey) => ({ integrationKey })) } });
  ok("no plans at all: every one", integrationsFrom([], []).all);
  ok("an edition keeping every one: every one", integrationsFrom([edition(true)], []).all);
  ok("a plan from before this change (nothing said): every one", integrationsFrom([{ plan: { kind: "EDITION" as const } }], []).all);
  const chosen = integrationsFrom([edition(false, ["msg91", "indiamart"])], []);
  ok("an edition keeping only some: exactly those", !chosen.all && chosen.keys.join() === "indiamart,msg91", chosen);
  const plusAddon = integrationsFrom([edition(false, ["msg91"]), addon(false, ["justdial"])], []);
  ok("an add-on adds what it lists", !plusAddon.all && plusAddon.keys.join() === "justdial,msg91", plusAddon);
  ok("an add-on that lists nothing adds nothing — it never brings everything", integrationsFrom([edition(false, ["msg91"]), addon(true)], []).keys.join() === "msg91");
  const given = integrationsFrom([edition(false, ["msg91"])], [{ integrationKey: "zapier", granted: true }]);
  ok("staff give one by hand", given.keys.includes("zapier") && given.keys.includes("msg91"), given);
  const taken = integrationsFrom([edition(true)], [{ integrationKey: "indiamart", granted: false }]);
  ok("staff take one from an edition that keeps every one: every other, by name", !taken.all && !taken.keys.includes("indiamart") && taken.keys.length === INTEGRATIONS.length - 1, taken.keys.length);
  ok("an override of something that isn't an integration is ignored", !integrationsFrom([edition(false)], [{ integrationKey: "nope", granted: true }]).keys.includes("nope"));

  section("The gate's reading");
  ok("entitlements from before this change: every one", integrationEntitled(parseEntitlements({ v: 1, all: true, modules: [], seats: null, copilotTokens: null }), "indiamart"));
  ok("all: every one", integrationEntitled(parseEntitlements({ v: 1, all: true, modules: [], seats: null, copilotTokens: null, integrations: { all: true, keys: [] } }), "indiamart"));
  const some = parseEntitlements({ v: 1, all: true, modules: [], seats: null, copilotTokens: null, integrations: { all: false, keys: ["msg91"] } });
  ok("only some: those, not the rest", integrationEntitled(some, "msg91") && !integrationEntitled(some, "indiamart"));
  ok("junk in the stored JSON reads safely", (() => {
    try {
      parseEntitlements({ v: 1, all: true, modules: [], seats: null, copilotTokens: null, integrations: "junk" });
      return true;
    } catch {
      return false;
    }
  })());

  section("The pause");
  ok(`${FAILURES_BEFORE_PAUSE} failures in a row before a pause`, FAILURES_BEFORE_PAUSE === 5);
  ok("fifteen minutes, then doubling", pauseLength(0) === 15 * 60_000 && pauseLength(1) === 30 * 60_000 && pauseLength(2) === 60 * 60_000);
  ok("never longer than six hours", pauseLength(10) === 6 * 60 * 60_000);
}

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

async function main() {
  pure();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const realName = new URL(url).pathname.slice(1);
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(new URL(url).hostname);
  section("Scratch databases");
  ok("the database is a local one, so scratch databases may be made beside it", local);
  if (!local) throw new Error("not a local database");
  const controlName = `${realName}_intctl_control`;
  const workspaceName = `${realName}_intctl_ws`;
  const controlUrl = withDatabase(url, controlName);
  const workspaceUrl = withDatabase(url, workspaceName);
  const admin = directClient(withDatabase(url, "postgres"), { max: 1 });
  let closeAll: (() => Promise<void>) | null = null;
  try {
    for (const name of [controlName, workspaceName]) {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    }
    execSync("npx prisma migrate deploy --config prisma.control.config.ts", { stdio: "pipe", env: { ...process.env, CONTROL_DATABASE_URL: controlUrl }, timeout: 5 * 60_000 });
    ok("the control plane, built from its migrations", true);
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: workspaceUrl }, timeout: 10 * 60_000 });
    ok("the workspace, built from its migrations", true);
    process.env.CONTROL_DATABASE_URL = controlUrl;
    process.env.DATABASE_URL = workspaceUrl;
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { controlDb, closeControlDb } = require("../src/lib/platform/control-db") as typeof import("../src/lib/platform/control-db");
    const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
    /* eslint-enable @typescript-eslint/no-require-imports */
    closeAll = async () => {
      await db.$disconnect().catch(() => {});
      await closeControlDb().catch(() => {});
    };
    await run(controlDb(), workspaceUrl);
  } finally {
    await closeAll?.();
    for (const name of [controlName, workspaceName]) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    const gone = await admin.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from pg_database where datname in ('${controlName}', '${workspaceName}')`);
    ok("the scratch databases are dropped", Number(gone[0]?.n ?? 1) === 0);
    await admin.$disconnect();
  }
  console.log(failures === 0 ? `\nAll ${passes} integration-control checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

async function run(control: ReturnType<typeof import("../src/lib/platform/control-db").controlDb>, workspaceUrl: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const consoleLib = require("../src/lib/platform/integrations-console") as typeof import("../src/lib/platform/integrations-console");
  const { refreshEntitlements } = require("../src/lib/platform/entitlements") as typeof import("../src/lib/platform/entitlements");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const switches = require("../src/lib/integrations/switches") as typeof import("../src/lib/integrations/switches");
  const health = require("../src/lib/integrations/health") as typeof import("../src/lib/integrations/health");
  const runner = require("../src/lib/integrations/run") as typeof import("../src/lib/integrations/run");
  const platform = require("../src/lib/integrations/platform") as typeof import("../src/lib/integrations/platform");
  const { forgetIntegrationState } = require("../src/lib/integrations/brief") as typeof import("../src/lib/integrations/brief");
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { sealForTenant } = require("../src/lib/platform/kek") as typeof import("../src/lib/platform/kek");
  const keys = require("../src/lib/tenancy/keys") as typeof import("../src/lib/tenancy/keys");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const STAFF = "zz-staff-1";

  section("Fixture");
  const starter = await control.plan.create({ data: { key: "zz-starter", name: "Zz Starter", kind: "EDITION", allModules: true }, select: { id: true } });
  const pro = await control.plan.create({ data: { key: "zz-pro", name: "Zz Pro", kind: "EDITION", allModules: true }, select: { id: true } });
  await control.plan.create({ data: { key: "zz-leads", name: "Zz Lead sources", kind: "ADDON" }, select: { id: true } });
  // Its database address sealed as a real workspace's is, so the console can reach it ("Try it now").
  const tenantId = randomUUID();
  const tenant = await control.tenant.create({
    data: {
      id: tenantId,
      slug: "zzintctl",
      name: "Zz Integration Control",
      status: "ACTIVE",
      country: "IN",
      dbName: new URL(workspaceUrl).pathname.slice(1),
      dbUrlCipher: sealForTenant(tenantId, "db-url", workspaceUrl),
      keyBundleCipher: keys.sealKeyBundle(tenantId, keys.newKeyBundle()),
    },
    select: { id: true },
  });
  const other = await control.tenant.create({ data: { slug: "zzintctl2", name: "Zz Other", status: "ACTIVE", keyBundleCipher: "x", country: "IN" }, select: { id: true } });
  const sub = await control.subscription.create({ data: { tenantId: tenant.id, gateway: "MANUAL", status: "ACTIVE" }, select: { id: true } });
  await control.subscriptionItem.create({ data: { subscriptionId: sub.id, planId: starter.id } });
  const sub2 = await control.subscription.create({ data: { tenantId: other.id, gateway: "MANUAL", status: "ACTIVE" }, select: { id: true } });
  await control.subscriptionItem.create({ data: { subscriptionId: sub2.id, planId: pro.id } });
  await refreshEntitlements(tenant.id);
  await refreshEntitlements(other.id);
  ok("two workspaces, on Starter and on Pro; an add-on beside", true);

  /** The workspace as the gate reads it: its entitlements as the control plane holds them now, its scratch database. */
  const asWorkspace = async (): Promise<Tenant> => {
    const row = await control.tenant.findUniqueOrThrow({ where: { id: tenant.id }, select: { entitlements: true } });
    forgetIntegrationState();
    return {
      id: tenant.id,
      slug: "zzintctl",
      name: "Zz Integration Control",
      status: "ACTIVE",
      dbUrl: workspaceUrl,
      primaryHost: "zzintctl.localhost",
      hosts: ["zzintctl.localhost"],
      source: "control",
      isDefault: false,
      keyBundleCipher: null,
      country: "IN",
      timezone: "Asia/Kolkata",
      entitlements: row.entitlements,
      holdReason: null,
    } as unknown as Tenant;
  };
  const statusOf = async (key: string, opts?: { ignorePause?: boolean }) => runAsTenant(await asWorkspace(), () => switches.integrationStatus(key, opts));

  section("Before staff change anything");
  const stored = await control.tenant.findUniqueOrThrow({ where: { id: tenant.id }, select: { entitlements: true } });
  ok("its entitlements keep every integration", (stored.entitlements as { integrations?: { all: boolean } }).integrations?.all === true, stored.entitlements);
  ok("IndiaMART is on", (await statusOf("indiamart")).on);
  const board0 = await consoleLib.integrationsBoard();
  ok("the board reads, migrated, with the whole catalogue", board0.migrated && board0.rows.length === INTEGRATIONS.length);
  // The control plane's own internal plan (its first migration) is an edition too.
  const editions = board0.plans.filter((p) => p.base).map((p) => p.key);
  ok("  every edition keeps IndiaMART — the internal one included; the add-on adds nothing yet", editions.includes("internal-everything") && board0.rows.find((r) => r.key === "indiamart")?.plans.slice().sort().join() === [...editions].sort().join(), board0.rows.find((r) => r.key === "indiamart")?.plans);
  const allBut = (key: string, ...more: string[]) => [...editions.filter((k) => k !== key), ...more];

  section("Off for everyone");
  let refused = "";
  try {
    await consoleLib.setPlatformIntegration("indiamart", false, "", STAFF);
  } catch (err) {
    refused = (err as Error).message;
  }
  ok("refused without a reason", /Say why/.test(refused), refused);
  // Only while the catalogue has one still to come (every card is live now).
  const toCome = INTEGRATIONS.find((i) => i.status !== "live");
  if (toCome) {
    try {
      await consoleLib.setPlatformIntegration(toCome.key, false, "Not built", STAFF);
      refused = "";
    } catch (err) {
      refused = (err as Error).message;
    }
    ok(`refused for one still to come (${toCome.name})`, /isn't built yet/.test(refused), refused);
  }
  await consoleLib.setPlatformIntegration("indiamart", false, "IndiaMART's API is down.", STAFF);
  const withdrawn = await statusOf("indiamart");
  ok("IndiaMART is off for the workspace at once on this server, with staff's reason", !withdrawn.on && withdrawn.why === "withdrawn" && /API is down/.test(withdrawn.message), withdrawn);
  ok("  an address it sends to refuses too", !(await statusOf("indiamart", { ignorePause: true })).on);
  let called = false;
  const offRun = await runAsTenant(await asWorkspace(), () =>
    runner.runIntegration("indiamart", async () => {
      called = true;
      return 1;
    }),
  );
  ok("  its work isn't run, so its code isn't loaded", !called && !offRun.ran && offRun.off, offRun);
  ok("  other integrations carry on", (await statusOf("msg91")).on);
  ok("  the audit has it", (await control.platformAuditLog.count({ where: { action: "integration.platform-off" } })) === 1);
  await consoleLib.setPlatformIntegration("indiamart", true, "", STAFF);
  ok("on again", (await statusOf("indiamart")).on);
  platform.forgetPlatformWithdrawn();

  section("Plans");
  const changed = await consoleLib.setIntegrationPlans("indiamart", allBut("zz-starter"), STAFF);
  ok("Starter stops keeping IndiaMART: one plan, its one workspace worked out again", changed.plans === 1 && changed.workspaces === 1, changed);
  const starterRow = await control.plan.findUniqueOrThrow({ where: { id: starter.id }, select: { allIntegrations: true, integrations: { select: { integrationKey: true } } } });
  ok("  Starter keeps every other by name", !starterRow.allIntegrations && starterRow.integrations.length === INTEGRATIONS.length - 1 && !starterRow.integrations.some((i) => i.integrationKey === "indiamart"));
  const notInPlan = await statusOf("indiamart");
  ok("  IndiaMART isn't in the Starter workspace's plan now", !notInPlan.on && notInPlan.why === "not-in-plan", notInPlan);
  ok("  the Pro workspace still has it", consoleLib.planKeeps({ kind: "EDITION", allIntegrations: true, integrations: [] }) === "all");
  const addOn = await consoleLib.setIntegrationPlans("indiamart", allBut("zz-starter", "zz-leads"), STAFF);
  ok("the add-on adds IndiaMART (no workspace on it yet)", addOn.plans === 1 && addOn.workspaces === 0, addOn);
  await consoleLib.setIntegrationPlans("indiamart", [...editions, "zz-leads"], STAFF);
  const back = await control.plan.findUniqueOrThrow({ where: { id: starter.id }, select: { allIntegrations: true, integrations: { select: { integrationKey: true } } } });
  ok("Starter keeps it again — and, having every one, goes back to keeping every one, those to come included", back.allIntegrations && back.integrations.length === 0, back);
  ok("  IndiaMART is on again", (await statusOf("indiamart")).on);
  const none = await consoleLib.setIntegrationPlans("indiamart", [...editions, "zz-leads"], STAFF);
  ok("saving the same plans changes nothing", none.plans === 0);
  try {
    await consoleLib.setIntegrationPlans("indiamart", ["zz-gone"], STAFF);
    refused = "";
  } catch (err) {
    refused = (err as Error).message;
  }
  ok("a plan that doesn't exist is refused", /no longer exists/.test(refused), refused);

  section("One workspace's overrides");
  await consoleLib.setIntegrationOverride(tenant.id, "zapier", false, "Their Zapier keeps hammering us", STAFF);
  ok("Zapier taken from this workspace", !(await statusOf("zapier")).on && (await statusOf("zapier")).on === false);
  const otherEnt = await control.tenant.findUniqueOrThrow({ where: { id: other.id }, select: { entitlements: true } });
  ok("  the other workspace keeps it", integrationEntitled(parseEntitlements(otherEnt.entitlements), "zapier"));
  await consoleLib.setIntegrationPlans("msg91", allBut("zz-starter"), STAFF);
  ok("MSG91 out of Starter …", !(await statusOf("msg91")).on);
  await consoleLib.setIntegrationOverride(tenant.id, "msg91", true, "Pilot before they move to Pro", STAFF);
  ok("  … and given to this workspace by hand", (await statusOf("msg91")).on);
  try {
    await consoleLib.setIntegrationOverride(tenant.id, "msg91", true, "x", STAFF);
    refused = "";
  } catch (err) {
    refused = (err as Error).message;
  }
  ok("  an override needs a reason", /Say why/.test(refused), refused);
  const view = await consoleLib.workspaceIntegrations(tenant.id);
  ok("the workspace's view: given, taken, from its plans", view?.rows.find((r) => r.key === "msg91")?.state === "added" && view?.rows.find((r) => r.key === "zapier")?.state === "taken" && view?.rows.find((r) => r.key === "callerdesk")?.state === "plan", view?.rows.filter((r) => r.state !== "plan"));
  ok("  with both overrides and who made them", view?.overrides.length === 2 && view.overrides.every((o) => o.byName === "Staff"));
  const board1 = await consoleLib.integrationsBoard();
  ok("the board counts them", board1.counts.overrides === 2 && board1.rows.find((r) => r.key === "zapier")?.taken === 1 && board1.rows.find((r) => r.key === "msg91")?.granted === 1);
  await consoleLib.setIntegrationOverride(tenant.id, "zapier", null, "", STAFF);
  await consoleLib.setIntegrationOverride(tenant.id, "msg91", null, "", STAFF);
  ok("removed: back to its plans", (await statusOf("zapier")).on && !(await statusOf("msg91")).on);
  await consoleLib.setIntegrationPlans("msg91", editions, STAFF);

  section("The company's own switch");
  await runAsTenant(await asWorkspace(), () => db.integrationSwitch.create({ data: { key: "callerdesk", enabled: false } }));
  const companyOff = await statusOf("callerdesk");
  ok("switched off by the company: off, saying so", !companyOff.on && companyOff.why === "switched-off", companyOff);
  await runAsTenant(await asWorkspace(), () => db.integrationSwitch.delete({ where: { key: "callerdesk" } }));

  section("Failures, the pause, and the workspace carrying on");
  const ws = await asWorkspace();
  const boss = await runAsTenant(ws, () =>
    db.user.create({ data: { name: "Zz Boss", email: "zz-boss@zzintctl.invalid", passwordHash: "!", role: "ADMIN", isSuperAdmin: true }, select: { id: true } }),
  );
  const rep = await runAsTenant(ws, () => db.user.create({ data: { name: "Zz Rep", email: "zz-rep@zzintctl.invalid", passwordHash: "!", role: "SALES" }, select: { id: true } }));
  let tries = 0;
  for (let i = 0; i < FAILURES_BEFORE_PAUSE; i++) {
    const r = await runAsTenant(ws, () =>
      runner.runIntegration("justdial", async () => {
        tries += 1;
        throw new Error(`JustDial said 502 (${i})`);
      }),
    );
    if (r.ran || r.off) ok(`failure ${i + 1} is an answer, not an error`, false, r);
  }
  ok(`${FAILURES_BEFORE_PAUSE} failures: each an answer, never thrown at the caller`, tries === FAILURES_BEFORE_PAUSE);
  const paused = await statusOf("justdial");
  ok("then it pauses, saying why and until when", !paused.on && paused.why === "paused" && /5 times in a row/.test(paused.message) && !!paused.until, paused);
  tries = 0;
  const whilePaused = await runAsTenant(await asWorkspace(), () =>
    runner.runIntegration("justdial", async () => {
      tries += 1;
      return 1;
    }),
  );
  ok("  while paused its work isn't tried", tries === 0 && !whilePaused.ran && whilePaused.off);
  ok("  an enquiry JustDial sends still comes in", (await statusOf("justdial", { ignorePause: true })).on);
  ok("  the rest carry on", (await statusOf("msg91")).on && (await statusOf("indiamart")).on);
  const copy = await control.tenantIntegrationHealth.findUnique({ where: { tenantId_integrationKey: { tenantId: tenant.id, integrationKey: "justdial" } } });
  const told = await runAsTenant(await asWorkspace(), () => db.notification.findMany({ where: { type: "INTEGRATION_PAUSED" }, select: { userId: true, title: true, link: true } }));
  ok("  whoever manages settings is told, once — nobody else", told.length === 1 && told[0]!.userId === boss.id && told[0]!.title === "JustDial is paused" && told[0]!.link === "/settings/integrations" && !told.some((t) => t.userId === rep.id), told);
  ok("  the control plane has the console's copy", copy?.failures === FAILURES_BEFORE_PAUSE && !!copy.pausedUntil && copy.pauses === 1 && /502/.test(copy.lastError ?? ""), copy);
  const board2 = await consoleLib.integrationsBoard();
  ok("  the board lists it as paused", board2.troubles.some((t) => t.integrationKey === "justdial" && t.pausedUntil) && board2.counts.paused === 1);

  section("The console's panels, drawn");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const panels = require("../src/components/console/integrations/integrations-panels") as typeof import("../src/components/console/integrations/integrations-panels");
  await consoleLib.setPlatformIntegration("knowlarity", false, "Knowlarity's API is down.", STAFF);
  await consoleLib.setIntegrationOverride(tenant.id, "zapier", false, "Their Zapier keeps hammering us", STAFF);
  const board3 = await consoleLib.integrationsBoard();
  const table = textOf(await renderHtml(createElement(panels.IntegrationsTable, { rows: board3.rows, plans: board3.plans, manage: true, sell: true })));
  ok("the catalogue: every integration, off for everyone with its reason, any coming soon, and who's paused", table.includes("IndiaMART") && table.includes("Off for everyone") && table.includes("Knowlarity's API is down.") && (board3.counts.soon === 0 || table.includes("Coming soon")) && table.includes("1 paused"), table.slice(0, 400));
  ok("  plans in words", table.includes("Every edition"));
  const troubles = textOf(await renderHtml(createElement(panels.TroublesTable, { rows: board3.troubles, canRetry: true })));
  ok("failing in workspaces: the workspace, the integration, paused, its last error", troubles.includes("Zz Integration Control") && troubles.includes("JustDial") && troubles.includes("Paused") && troubles.includes("JustDial said 502"), troubles.slice(0, 300));
  const overrides = textOf(await renderHtml(createElement(panels.OverridesTable, { rows: board3.overrides.map((o) => ({ ...o, name: o.integrationName })), manage: true })));
  ok("overrides: taken away, with why", overrides.includes("Zapier") && overrides.includes("taken away") && overrides.includes("keeps hammering"), overrides.slice(0, 300));
  const wsView = await consoleLib.workspaceIntegrations(tenant.id);
  const wsHtml = textOf(await renderHtml(createElement(panels.WorkspaceIntegrations, { tenantId: tenant.id, view: wsView!, canOverride: true, canRetry: true })));
  ok("a workspace's panel: off for everyone, taken away, paused, failing here, its overrides", wsHtml.includes("Off for everyone") && wsHtml.includes("taken away") && wsHtml.includes("paused") && wsHtml.includes("Failing here") && wsHtml.includes("Add override"), wsHtml.slice(0, 400));
  await consoleLib.setPlatformIntegration("knowlarity", true, "", STAFF);
  await consoleLib.setIntegrationOverride(tenant.id, "zapier", null, "", STAFF);
  platform.forgetPlatformWithdrawn();
  await consoleLib.retryWorkspaceIntegration(tenant.id, "justdial", STAFF);
  ok("staff's \"Try it now\": on again", (await statusOf("justdial")).on);
  const cleared = await control.tenantIntegrationHealth.findUnique({ where: { tenantId_integrationKey: { tenantId: tenant.id, integrationKey: "justdial" } } });
  ok("  and the console's copy cleared", cleared?.failures === 0 && cleared.pausedUntil === null && !!cleared.recoveredAt, cleared);
  ok("  audited", (await control.platformAuditLog.count({ where: { action: "tenant.integration-retry", tenantId: tenant.id } })) === 1);

  await runAsTenant(await asWorkspace(), () => runner.runIntegration("magicbricks", async () => Promise.reject(new Error("once"))));
  ok("one failure counts", (await runAsTenant(await asWorkspace(), () => db.integrationHealth.findUnique({ where: { key: "magicbricks" } })))?.failures === 1);
  const okRun = await runAsTenant(await asWorkspace(), () => runner.runIntegration("magicbricks", async () => "fine"));
  ok("one success clears it", okRun.ran && (await runAsTenant(await asWorkspace(), () => db.integrationHealth.findUnique({ where: { key: "magicbricks" } })))?.failures === 0);

  section("A time limit");
  const started = Date.now();
  const hung = await runAsTenant(await asWorkspace(), () => runner.runIntegration("apollo", () => new Promise<never>(() => {}), { timeoutMs: 150 }));
  ok("work that hangs is let go of: the caller has its answer", !hung.ran && !hung.off && /didn't answer within/.test(hung.error) && Date.now() - started < 5_000, hung);
  const within = await runner.withinTime("calling", 100, () => new Promise<never>(() => {}));
  ok("  withinTime gives null, not a hang", within === null);
  const fallback = await runner.orElse("enrichment", "fallback", async () => {
    throw new Error("panel broke");
  });
  ok("orElse gives the page its fallback when an integration's read throws", fallback === "fallback");
  await runAsTenant(await asWorkspace(), () => health.clearIntegrationPause("apollo"));

  section("Only what's on is loaded");
  await runAsTenant(await asWorkspace(), () => db.integrationSwitch.createMany({ data: [{ key: "msg91", enabled: false }, { key: "twilio", enabled: false }] }));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { smsCode } = require("../src/lib/sms/lazy") as typeof import("../src/lib/sms/lazy");
  ok("MSG91 and Twilio both off: SMS's code isn't loaded", (await runAsTenant(await asWorkspace(), () => smsCode())) === null);
  await runAsTenant(await asWorkspace(), () => db.integrationSwitch.update({ where: { key: "twilio" }, data: { enabled: true } }));
  ok("Twilio on: it is", (await runAsTenant(await asWorkspace(), () => smsCode())) !== null);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
