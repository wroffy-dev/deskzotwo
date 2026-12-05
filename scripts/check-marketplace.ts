/**
 * check:marketplace — Settings › Marketplace (owner, 5 Dec 2026 — src/lib/marketplace, src/actions/marketplace.ts):
 * modules by the kind of business they serve, installed and taken away there, and modules that wait to be installed.
 *
 * The pure part:
 *   · The catalogue: Deskzo Sites' thirteen industries, each naming real modules and real industry templates — every
 *     template in exactly one — and modules on the way that are never also real ones.
 *   · The switch: a module nobody switched off is on, as before; one that waits to be installed (`offUntilInstalled`) is
 *     off until it is; a core module is always on. No module that existed when the marketplace arrived waits — so no
 *     workspace lost one.
 *   · Sold separately (owner, 5 Dec 2026 — the paid industry modules aren't part of Deskzo One): "every module" leaves
 *     such a module out, on the workspace's side and the control plane's; a plan listing it, an add-on, staff giving it
 *     or an internal plan brings it. No module from before the marketplace is sold separately.
 *
 * The rest builds a scratch workspace database beside the real one, from the migrations, with two made-up modules that
 * wait to be installed (a restaurant's tables, and a kitchen that needs them) and a trigger of theirs:
 *   · On a Deskzo One workspace they're in the plan and still nowhere — not in the menu, not offered in Automate,
 *     not in the AI's drafting prompt — until installed. That is the software reseller's guarantee.
 *   · Installing needs settings.manage; brings what a module needs along; is recorded in the audit log; does nothing
 *     twice; refuses a module on the way, an unknown one, and one outside the plan.
 *   · Taking one away takes what needs it too, keeps every record, and refuses a core module.
 *   · An industry installs what it starts with that the plan has, and names the rest.
 *   · The page renders, and Settings lists it for settings managers.
 *
 *   npm run check:marketplace
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { Utensils } from "lucide-react";
import { directClient } from "../src/lib/tenancy/direct-client";
import { renderHtml } from "./lib/render-html";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)?.slice(0, 600)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

const TAG = "ZZMKT";
const MAIL = "@zzmkt.invalid";

// ── Who the code thinks is calling ──────────────────────────────────────────────────────────────

let browserUser: { id: string; name: string; email: string; role: string } | null = null;

const load = Module.createRequire(__filename);
const internals = Module as unknown as {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
  _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
};
const auth = {
  auth: async () => (browserUser ? { user: browserUser, expires: "" } : null),
  signIn: async () => {},
  signOut: async () => {},
  handlers: {},
};
const navigation = {
  notFound: () => {
    throw new Error("NOT_FOUND_CALLED");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT_CALLED ${to}`);
  },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => "/settings/marketplace",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzmkt.localhost:3000" }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {}, getAll: () => [], has: () => false }),
};
const email = { sendEmailNotification: async () => {} };
const byName = new Map<string, unknown>([
  ["next/cache", nextCache],
  ["next/navigation", navigation],
  ["next/headers", nextHeaders],
  ["@/lib/auth", auth],
  ["@/lib/email", email],
]);
const byFile = new Map<string, unknown>([
  [load.resolve("next/cache"), nextCache],
  [load.resolve("next/navigation"), navigation],
  [load.resolve("next/headers"), nextHeaders],
  [load.resolve("../src/lib/auth"), auth],
  [load.resolve("../src/lib/email"), email],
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

const textOf = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");

/* eslint-disable @typescript-eslint/no-require-imports */
const modules = require("../src/lib/modules") as typeof import("../src/lib/modules");
const catalogue = require("../src/lib/marketplace/catalogue") as typeof import("../src/lib/marketplace/catalogue");
const { INDUSTRY_TEMPLATES } = require("../src/lib/industry-templates/catalogue") as typeof import("../src/lib/industry-templates/catalogue");
const { decideModuleAccess } = require("../src/lib/navigation") as typeof import("../src/lib/navigation");
const { TRIGGERS } = require("../src/lib/automate/triggers") as typeof import("../src/lib/automate/triggers");
const { SETTINGS_ITEMS } = require("../src/lib/settings/catalogue") as typeof import("../src/lib/settings/catalogue");
const entitlements = require("../src/lib/entitlements") as typeof import("../src/lib/entitlements");
/* eslint-enable @typescript-eslint/no-require-imports */
const { withDependencies } = entitlements;

/** Every module there was when the marketplace arrived (5 Dec 2026). None of them may ever wait to be installed: a workspace using one would lose it. */
const BEFORE_THE_MARKETPLACE = [
  "leads", "companies", "items", "orders", "sales_documents", "purchase_documents", "renewals", "payments", "receivables", "payables", "accounting",
  "revenue_close", "workspace", "domains", "calls", "targets", "incentives", "it_assets", "hr", "visitors", "engagement", "payroll", "contacts_library",
  "vendors", "resellers", "commission_parties", "visits", "expenses", "automate", "notifications", "tasks", "desks", "calendar", "notes", "chat",
  "marketing", "wins", "forecast", "booking", "site", "forms", "customer_portal", "feedback", "projects", "vault", "cards", "signatures", "helpdesk",
  "inbox", "reports",
];

/** Deskzo Sites' industries (the owner's Industry and Template Reference, Dec 2026), in its order. */
const SITES_INDUSTRIES = [
  "Healthcare", "Beauty & wellness", "Food & hospitality", "Retail & D2C", "Home & field services", "Auto services", "Property & community",
  "Education & training", "Professional services", "Events & creative", "Wholesale & B2B", "Travel & experiences", "Other services",
];

function pure() {
  section("The catalogue");
  const { MARKETPLACE_INDUSTRIES, SOON_MODULES, recommendedModules } = catalogue;
  ok("the thirteen industries of Deskzo Sites, in its order", JSON.stringify(MARKETPLACE_INDUSTRIES.map((i) => i.label)) === JSON.stringify(SITES_INDUSTRIES), MARKETPLACE_INDUSTRIES.map((i) => i.label));
  ok("industry keys are unique", new Set(MARKETPLACE_INDUSTRIES.map((i) => i.key)).size === MARKETPLACE_INDUSTRIES.length);
  const unknownModules = MARKETPLACE_INDUSTRIES.flatMap((i) => i.modules.filter((k) => !modules.getModuleDefinition(k)).map((k) => `${i.key}:${k}`));
  ok("every module an industry names is a real one", unknownModules.length === 0, unknownModules);
  const unknownTemplates = MARKETPLACE_INDUSTRIES.flatMap((i) => i.templates.filter((t) => !INDUSTRY_TEMPLATES.some((x) => x.key === t)).map((t) => `${i.key}:${t}`));
  ok("every template an industry names is a real one", unknownTemplates.length === 0, unknownTemplates);
  const placed = INDUSTRY_TEMPLATES.map((t) => ({ key: t.key, in: MARKETPLACE_INDUSTRIES.filter((i) => i.templates.includes(t.key)).length }));
  ok("every industry template belongs to exactly one industry", placed.every((p) => p.in === 1), placed.filter((p) => p.in !== 1));
  ok("each industry starts with five modules or more", MARKETPLACE_INDUSTRIES.every((i) => recommendedModules(i).length >= 5), MARKETPLACE_INDUSTRIES.map((i) => [i.key, recommendedModules(i).length]));
  ok("soon modules have unique keys", new Set(SOON_MODULES.map((m) => m.key)).size === SOON_MODULES.length);
  const both = SOON_MODULES.filter((m) => modules.getModuleDefinition(m.key));
  ok("no module is both on the way and real — a built one leaves the soon list", both.length === 0, both.map((m) => m.key));
  const unknownSoon = MARKETPLACE_INDUSTRIES.flatMap((i) => i.soon.filter((k) => !SOON_MODULES.some((m) => m.key === k)).map((k) => `${i.key}:${k}`));
  ok("every soon module an industry names is in the soon list", unknownSoon.length === 0, unknownSoon);
  const orphans = SOON_MODULES.filter((m) => !MARKETPLACE_INDUSTRIES.some((i) => i.soon.includes(m.key)));
  ok("every soon module is on the way for some industry", orphans.length === 0, orphans.map((m) => m.key));
  const groups = new Set<string>(modules.NAV_GROUP_ORDER);
  ok("every soon module files under a real sidebar group", SOON_MODULES.every((m) => groups.has(m.group)), SOON_MODULES.filter((m) => !groups.has(m.group)).map((m) => m.group));
  ok("the soon descriptions never call one live", SOON_MODULES.every((m) => !/\b(now|available today|live)\b/i.test(m.description)));

  section("The switch");
  const missing = BEFORE_THE_MARKETPLACE.filter((k) => !modules.getModuleDefinition(k));
  ok("every module from before the marketplace is still there", missing.length === 0, missing);
  const waiting = BEFORE_THE_MARKETPLACE.filter((k) => modules.getModuleDefinition(k)?.offUntilInstalled);
  ok("none of them waits to be installed — no workspace loses one", waiting.length === 0, waiting);
  const none = new Map<string, boolean>();
  ok("a module nobody switched off is on", modules.switchedOnFrom("leads", none) === true);
  ok("a module switched off is off", modules.switchedOnFrom("leads", new Map([["leads", false]])) === false);
  ok("a core module is on whatever its row says", modules.switchedOnFrom("companies", new Map([["companies", false]])) === true);
  ok("an unknown key is on, as before (it is never in a plan)", modules.switchedOnFrom("zz_nothing", none) === true);
}

/** Two made-up modules that wait to be installed: a restaurant's tables, and a kitchen that needs them (and Items). */
function addTheFixtureModules() {
  modules.MODULE_REGISTRY.push(
    {
      key: "zz_tables",
      label: `${TAG} Tables`,
      description: "Made up for check:marketplace.",
      navGroup: "Front desk",
      navItems: [{ href: "/zz-tables", label: `${TAG} Tables`, icon: Utensils }],
      requires: ["items"],
      offUntilInstalled: true,
    },
    {
      key: "zz_kitchen",
      label: `${TAG} Kitchen`,
      description: "Made up for check:marketplace.",
      navGroup: "Front desk",
      navItems: [{ href: "/zz-kitchen", label: `${TAG} Kitchen`, icon: Utensils }],
      requires: ["zz_tables"],
      offUntilInstalled: true,
    },
    {
      // A paid industry module: sold separately, so not part of Deskzo One.
      key: "zz_rooms",
      label: `${TAG} Rooms`,
      description: "Made up for check:marketplace.",
      navGroup: "Front desk",
      navItems: [{ href: "/zz-rooms", label: `${TAG} Rooms`, icon: Utensils }],
      requires: ["items"],
      offUntilInstalled: true,
      soldSeparately: true,
    },
  );
  (TRIGGERS as unknown as { type: string; label: string; fields: string[]; event: boolean; module?: string }[]).push({ type: "zz_table.reserved", label: `${TAG} a table is reserved`, fields: ["reservation"], event: true, module: "zz_tables" });
  ok("a module that waits to be installed is off without a row", modules.switchedOnFrom("zz_tables", new Map()) === false);
  ok("…and on once installed", modules.switchedOnFrom("zz_tables", new Map([["zz_tables", true]])) === true);
  ok("…and its pages answer “switched off” until then", decideModuleAccess(modules.getModuleDefinition("zz_tables")!, { entitled: true, switchedOn: false }, new Set()) === "switched-off");
}

/** "Every module" and the modules sold separately, on the workspace's side and the control plane's. */
function soldSeparately() {
  section("Sold separately");
  /* eslint-disable-next-line @typescript-eslint/no-require-imports */
  const ent = require("../src/lib/platform/entitlements") as typeof import("../src/lib/platform/entitlements");
  const sold = BEFORE_THE_MARKETPLACE.filter((k) => modules.getModuleDefinition(k)?.soldSeparately);
  ok("none of the modules from before is sold separately — Deskzo One keeps every one", sold.length === 0, sold);
  const all = { v: 1 as const, all: true, modules: [] as string[], seats: null, copilotTokens: null, customDomains: null, plans: [] };
  ok("“every module” leaves out one sold separately", !entitlements.moduleEntitled(all, "IN", "zz_rooms"));
  ok("…and has the rest, one waiting to be installed among them", entitlements.moduleEntitled(all, "IN", "items") && entitlements.moduleEntitled(all, "IN", "zz_tables"));
  ok("…and has it once it's listed", entitlements.moduleEntitled({ ...all, modules: ["zz_rooms"] }, "IN", "zz_rooms"));
  const realSold = modules.MODULE_REGISTRY.filter((m) => m.soldSeparately && !m.key.startsWith("zz_")).map((m) => m.key);
  ok("the installation's own workspace lists every real module sold separately", JSON.stringify(entitlements.UNRESTRICTED.modules) === JSON.stringify(realSold), entitlements.UNRESTRICTED.modules);

  const plan = (key: string, kind: "EDITION" | "ADDON" | "INTERNAL", allModules: boolean, listed: string[] = []) => ({
    quantity: 1,
    plan: { key, kind, allModules, seats: null, copilotTokens: null, customDomains: null, modules: listed.map((moduleKey) => ({ moduleKey })) },
  });
  const tenant = { country: "IN", seatOverride: null, copilotTokenOverride: null, customDomainOverride: null };
  const one = ent.entitlementsFrom(tenant, [plan("one", "EDITION", true)], []);
  const everyOther = modules.MODULE_REGISTRY.filter((m) => !m.soldSeparately && entitlements.soldIn(m, "IN")).map((m) => m.key).sort();
  ok("Deskzo One, worked out: every module but the one sold separately", one.all && JSON.stringify(one.modules) === JSON.stringify(everyOther), { got: one.modules.length, want: everyOther.length });
  ok("…so it isn't in Deskzo One", !entitlements.moduleEntitled(one, "IN", "zz_rooms"));
  const withAddOn = ent.entitlementsFrom(tenant, [plan("one", "EDITION", true), plan("addon-zz-rooms", "ADDON", false, ["zz_rooms"])], []);
  ok("…an add-on of it brings it", withAddOn.modules.includes("zz_rooms") && entitlements.moduleEntitled(withAddOn, "IN", "zz_rooms"));
  const granted = ent.entitlementsFrom(tenant, [plan("one", "EDITION", true)], [{ moduleKey: "zz_rooms", granted: true }]);
  ok("…and so does staff giving it", entitlements.moduleEntitled(granted, "IN", "zz_rooms"));
  const alone = ent.entitlementsFrom(tenant, [plan("crm", "EDITION", false, ["leads"]), plan("addon-zz-rooms", "ADDON", false, ["zz_rooms"])], []);
  ok("an add-on of it without what it needs brings nothing", !alone.modules.includes("zz_rooms"), alone.modules);
  const internal = ent.entitlementsFrom(tenant, [plan("internal", "INTERNAL", true)], []);
  ok("an internal plan of everything has it", entitlements.moduleEntitled(internal, "IN", "zz_rooms"));
}

async function main() {
  pure();
  const realUrl = process.env.DATABASE_URL;
  if (!realUrl) throw new Error("DATABASE_URL is not set.");
  const host = new URL(realUrl).hostname;
  const realName = new URL(realUrl).pathname.slice(1);

  section("A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so a scratch database may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  const name = `${realName}_marketplace`;
  const url = withDatabase(realUrl, name);
  const real = directClient(realUrl, { max: 1 });
  const countRows = () =>
    real.$queryRawUnsafe<{ n: bigint; on: bigint }[]>(`select count(*)::bigint as n, count(*) filter (where enabled)::bigint as on from "system_modules"`).then((r) => `${r[0]?.n}/${r[0]?.on}`, () => "not migrated");
  const realBefore = await countRows();
  const admin = directClient(withDatabase(realUrl, "postgres"), { max: 1 });
  let closeAll: (() => Promise<void>) | null = null;
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url }, timeout: 10 * 60 * 1000 });
    ok("built from the migrations", true);
    process.env.DATABASE_URL = url;
    process.env.CONTROL_DATABASE_URL = "";
    /* eslint-disable-next-line @typescript-eslint/no-require-imports */
    const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
    closeAll = () => db.$disconnect();
    addTheFixtureModules();
    soldSeparately();
    await run(url);
  } finally {
    await closeAll?.().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    const gone = await admin.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from pg_database where datname = '${name}'`);
    ok("the scratch database is dropped", Number(gone[0]?.n ?? 1) === 0);
    await admin.$disconnect();
  }

  section("The real workspace was not touched");
  const realAfter = await countRows();
  await real.$disconnect();
  ok("its module switches are as they were", realAfter === realBefore, { realBefore, realAfter });
  console.log(failures === 0 ? `\nAll ${passes} marketplace checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

/** A workspace on Deskzo One (every module), or on a plan of just these. */
const tenantOf = (dbUrl: string, planModules: string[] | "all") =>
  ({
    id: randomUUID(),
    slug: "zzmkt",
    name: "zzmkt",
    status: "ACTIVE" as const,
    dbUrl,
    primaryHost: "zzmkt.localhost",
    hosts: ["zzmkt.localhost"],
    source: "env" as const,
    isDefault: false,
    keyBundleCipher: null,
    country: "IN",
    timezone: "Asia/Kolkata",
    entitlements: { v: 1 as const, all: planModules === "all", modules: planModules === "all" ? [] : planModules, seats: null, copilotTokens: null, customDomains: null, plans: [] },
    holdReason: null,
  }) as unknown as Tenant;

async function run(url: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const actions = require("../src/actions/marketplace") as typeof import("../src/actions/marketplace");
  const { setModuleEnabled } = require("../src/actions/module") as typeof import("../src/actions/module");
  const { accessContextFor } = require("../src/lib/modules-access") as typeof import("../src/lib/modules-access");
  const { builderCatalog, triggersWaitingToInstall } = require("../src/lib/automate/catalog") as typeof import("../src/lib/automate/catalog");
  const { draftingSystemPrompt } = require("../src/lib/automate/ai/prompt") as typeof import("../src/lib/automate/ai/prompt");
  const { Marketplace } = require("../src/components/settings/marketplace") as typeof import("../src/components/settings/marketplace");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const ONE = tenantOf(url, "all");
  // As the control plane works a plan out: with what its modules need (src/lib/platform/entitlements.ts).
  const SMALL = tenantOf(url, [...withDependencies(["leads", "marketing", "booking"])]);
  const person = (key: string, extra: { isSuperAdmin?: boolean; role?: string } = {}) =>
    db.user.create({
      data: { name: `${TAG} ${key}`, email: `${key.toLowerCase()}${MAIL}`, passwordHash: "x".repeat(60), role: extra.role ?? "SALES", isSuperAdmin: extra.isSuperAdmin ?? false },
      select: { id: true, name: true, email: true, role: true },
    });
  const rowOf = async (key: string) => (await db.systemModule.findUnique({ where: { key } }))?.enabled ?? null;
  const audits = () => db.auditLog.findMany({ where: { entityType: "SystemModule" }, orderBy: { createdAt: "asc" }, select: { entityId: true, entityLabel: true, userId: true } });

  const { owner, rep } = await runAsTenant(ONE, async () => {
    section("Fixture");
    const owner = await person("Owner", { isSuperAdmin: true, role: "ADMIN" });
    const rep = await person("Rep");
    ok("an owner and a sales rep, on Deskzo One", !!owner.id && !!rep.id);
    return { owner, rep };
  });

  await runAsTenant(ONE, async () => {
    section("A software reseller on Deskzo One sees nothing it didn't install");
    browserUser = owner;
    const view = await actions.getMarketplace();
    const tables = view.modules.find((m) => m.key === "zz_tables");
    ok("the tables module is in the plan, and not installed", tables?.state === "available" && tables.price === "in-plan", tables);
    ok("the lead pipeline, never switched off, is installed", view.modules.find((m) => m.key === "leads")?.state === "installed");
    ok("Companies & Contacts is always on", view.modules.find((m) => m.key === "companies")?.state === "core");
    ok("Tasks is free with every plan", view.modules.find((m) => m.key === "tasks")?.price === "free");
    ok("the kitchen says the tables come with it", JSON.stringify(view.modules.find((m) => m.key === "zz_kitchen")?.installsWith.map((x) => x.key)) === JSON.stringify(["zz_tables"]));
    const rooms = view.modules.find((m) => m.key === "zz_rooms");
    ok("a module sold separately isn't in Deskzo One: paid, and Deskzo One isn't named as having it", rooms?.state === "not-in-plan" && rooms.price === "paid" && !rooms.comesWith.includes("Deskzo One"), rooms);
    ok("the owner may install; billing is theirs too", view.mayChange && view.mayBuy);
    const menu = await accessContextFor(owner.id);
    ok("the menu has no tables and no kitchen", !menu.openModules.includes("zz_tables") && !menu.openModules.includes("zz_kitchen"));
    ok("…and every module from before, as it was", BEFORE_THE_MARKETPLACE.every((k) => menu.openModules.includes(k)), BEFORE_THE_MARKETPLACE.filter((k) => !menu.openModules.includes(k)));
    const catalog = await builderCatalog(owner.id);
    const spec = catalog.triggers.find((t) => t.type === "zz_table.reserved");
    ok("Automate keeps its trigger for workflows that have it, but doesn't offer it", spec?.offered === false, spec);
    // A real module that also waits to be installed (Reservations, Phase 0 B) keeps its triggers back here too.
    const realWaiting = new Set(TRIGGERS.filter((t) => t.type !== "zz_table.reserved" && t.module && modules.getModuleDefinition(t.module)?.offUntilInstalled).map((t) => t.type));
    ok("…while every other trigger is offered", catalog.triggers.filter((t) => t.type !== "zz_table.reserved" && !realWaiting.has(t.type)).every((t) => t.offered === undefined));
    ok("…and a real module's that waits to be installed isn't either", catalog.triggers.filter((t) => realWaiting.has(t.type)).every((t) => t.offered === false), [...realWaiting]);
    const prompt = draftingSystemPrompt(new Set(["task.create"]), await triggersWaitingToInstall());
    ok("the AI drafting a workflow isn't told about it", !prompt.includes("zz_table.reserved") && prompt.includes("lead.created"));

    section("Who may install");
    browserUser = rep;
    const repView = await actions.getMarketplace();
    ok("a sales rep sees the marketplace but may not change it", repView.mayChange === false && repView.mayBuy === false);
    const refused = await actions.installModule("zz_tables");
    ok("…and installing is refused", !refused.ok && /can't change/.test(refused.error), refused);
    ok("…with nothing switched", (await rowOf("zz_tables")) === null);

    section("Installing");
    browserUser = owner;
    const off = await setModuleEnabled("items", false);
    ok("Items switched off first, to be brought back by what needs it", off.ok && (await rowOf("items")) === false);
    const before = (await audits()).length;
    const kitchen = await actions.installModule("zz_kitchen");
    ok("installing the kitchen brings the tables and Items along", kitchen.ok && JSON.stringify(kitchen.data.installed.map((x) => x.key).sort()) === JSON.stringify(["items", "zz_kitchen", "zz_tables"]), kitchen);
    ok("…each switched on", (await rowOf("zz_kitchen")) === true && (await rowOf("zz_tables")) === true && (await rowOf("items")) === true);
    const logged = (await audits()).slice(before);
    ok("…each recorded in the audit log, as the owner", logged.length === 3 && logged.every((a) => a.userId === owner.id && /installed from the Marketplace/.test(a.entityLabel)), logged);
    const menu2 = await accessContextFor(owner.id);
    ok("…and both in the menu now", menu2.openModules.includes("zz_tables") && menu2.openModules.includes("zz_kitchen"));
    ok("…and the trigger offered", (await builderCatalog(owner.id)).triggers.find((t) => t.type === "zz_table.reserved")?.offered === undefined);
    const again = await actions.installModule("zz_kitchen");
    ok("installing again does nothing, and records nothing", again.ok && again.data.installed.length === 0 && (await audits()).length === before + 3);
    // Any module still on the way (Reservations was the example until it was built, Phase 0 B).
    const soon = await actions.installModule(catalogue.SOON_MODULES[0]!.key);
    ok("a module on the way can't be installed", !soon.ok && /on the way/.test(soon.error), soon);
    const unknown = await actions.installModule("zz_nothing");
    ok("an unknown one is refused", !unknown.ok);
    const paid = await actions.installModule("zz_rooms");
    ok("one sold separately is refused on Deskzo One, and nothing switched", !paid.ok && /isn't in this workspace's plan/.test(paid.error) && (await rowOf("zz_rooms")) === null, paid);

    section("Taking away");
    const note = await db.stickyNote.create({ data: { body: `${TAG} kept`, ownerUserId: owner.id } });
    const notes = await actions.uninstallModule("notes");
    ok("Sticky Notes removed", notes.ok && notes.data.removed.some((x) => x.key === "notes") && (await rowOf("notes")) === false, notes);
    ok("…and its notes kept", (await db.stickyNote.count({ where: { id: note.id } })) === 1);
    const back = await actions.installModule("notes");
    ok("installed again, they're there", back.ok && (await rowOf("notes")) === true && (await db.stickyNote.count({ where: { id: note.id } })) === 1);
    const away = await actions.uninstallModule("zz_tables");
    ok("taking the tables away takes the kitchen, which needs them", away.ok && JSON.stringify(away.data.removed.map((x) => x.key).sort()) === JSON.stringify(["zz_kitchen", "zz_tables"]), away);
    ok("…and leaves Items, which only they needed", (await rowOf("items")) === true);
    ok("…and the menu without them again", !(await accessContextFor(owner.id)).openModules.includes("zz_tables"));
    const core = await actions.uninstallModule("companies");
    ok("a core module can't be taken away", !core.ok && /core/.test(core.error), core);
    const soonAway = await actions.uninstallModule(catalogue.SOON_MODULES[0]!.key);
    ok("nor one that isn't here yet", !soonAway.ok);

    section("An industry, on Deskzo One");
    await setModuleEnabled("feedback", false);
    await setModuleEnabled("site", false);
    const food = await actions.installIndustry("food_hospitality");
    // All but Loyalty & offers (Phase 0 C), which is sold separately and so not in Deskzo One.
    ok("Food & hospitality installs what it starts with that was off", food.ok && ["feedback", "site"].every((k) => food.data.installed.some((x) => x.key === k)) && food.data.notInPlan.every((x) => x.key === "loyalty"), food);
    ok("…switched on", (await rowOf("feedback")) === true && (await rowOf("site")) === true);
    const none = await actions.installIndustry("zz_nowhere");
    ok("an unknown industry is refused", !none.ok);

    section("The page");
    const html = textOf(await renderHtml(createElement(Marketplace, { view: await actions.getMarketplace() })));
    ok("it lists the industries", SITES_INDUSTRIES.every((label) => html.includes(label)), SITES_INDUSTRIES.filter((label) => !html.includes(label)));
    ok("it shows what's installed and what's on the way", html.includes("Installed") && html.includes("Coming soon") && html.includes("Menu & ordering"));
    ok("the tables, taken away, offer to be installed", html.includes(`${TAG} Tables`) && html.includes("Not installed"));
    const item = SETTINGS_ITEMS.find((i) => i.key === "marketplace");
    ok("Settings lists it, for settings managers", item?.href === "/settings/marketplace" && item.permission === "settings.manage", item);
    ok("its page is there", existsSync("src/app/(dashboard)/settings/marketplace/page.tsx"));
  });

  await runAsTenant(SMALL, async () => {
    section("A smaller plan");
    browserUser = owner;
    const view = await actions.getMarketplace();
    const payroll = view.modules.find((m) => m.key === "payroll");
    ok("Payroll isn't in the plan: paid, and it says what it comes with", payroll?.state === "not-in-plan" && payroll.price === "paid" && payroll.comesWith.includes("Deskzo People") && payroll.comesWith.at(-1) === "Deskzo One", payroll);
    ok("the tables aren't in it either", view.modules.find((m) => m.key === "zz_tables")?.state === "not-in-plan");
    const refused = await actions.installModule("payroll");
    ok("installing what the plan hasn't got is refused", !refused.ok && /isn't in this workspace's plan/.test(refused.error), refused);
    const kitchen = await actions.installModule("zz_kitchen");
    ok("…by name, when it's something a module needs", !kitchen.ok && /isn't in this workspace's plan/.test(kitchen.error), kitchen);
    ok("…and nothing is switched", (await rowOf("payroll")) === null);
    await setModuleEnabled("marketing", false);
    const food = await actions.installIndustry("food_hospitality");
    ok(
      "an industry installs what the plan has, and names the rest",
      food.ok && food.data.installed.some((x) => x.key === "marketing") && food.data.notInPlan.some((x) => x.key === "items") && !food.data.installed.some((x) => x.key === "items"),
      food,
    );
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
