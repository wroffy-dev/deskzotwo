/**
 * check:sites-console — the console's "Sites catalogue" (src/app/platform-console/(console)/sites): staff manage
 * the Deskzo Sites designs from the console, as the plan has it ("the console decides",
 * docs/notes/sites-plan-review.md).
 *
 *   · the wiring, read as source and as data: the page in the console's table for every staff member, its
 *     actions and loaders in the internal API's (with their roles), the action file classified, the key rule
 *     the same as the catalogue's, the audit log's words and links for every `sites.*` entry;
 *   · then, on a scratch control plane built from its migrations (dropped at the end, pass or fail), with staff
 *     of all five roles signed in by a session made here:
 *       – support, billing and read-only staff are refused every change, and nothing changes;
 *       – categories and designs: added, keys checked and kept, names, tiers, places, off sale and on again, each
 *         in the audit log under the staff member — and what a new customer can have follows;
 *       – versions: a draft pasted as JSON or copied (only from the same design), bad JSON and bad websites
 *         refused in words, a draft replaced or deleted, a draft that isn't ready refused at publishing, publishing
 *         retiring the one before, a published version left alone by every action, a signup holding the old
 *         version told it changed while a site made from it keeps it;
 *       – the loaders, and the pages as each role sees them: the buttons for owners and admins only, a version's
 *         website drawn with its links kept inside the console, drafts included, and one that can't be drawn.
 *
 * Needs DATABASE_URL on a local server (its databases are not touched: a scratch one is made beside them) and
 * PLATFORM_MASTER_KEY. No mail leaves and no password is typed: staff are signed in by a session row.
 *
 *   npm run check:sites-console
 */
import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { directClient } from "../src/lib/tenancy/direct-client";
import { NOVA_DENTAL } from "../src/lib/sites/templates/nova-dental";

process.env.DESKZO_TENANCY_FALLBACK = "legacy";
// Emptied, not deleted: a Prisma client imported later reloads .env and would put a deleted value back.
process.env.TRUST_PROXY = "";
process.env.PLATFORM_CONSOLE_IP_ALLOWLIST = "";
process.env.REFERENCE_DATABASE_URL = "";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n${title}`);
async function part(title: string, work: () => Promise<void>) {
  section(title);
  try {
    await work();
  } catch (err) {
    ok("the section ran to its end", false, err instanceof Error ? `${err.message}\n${err.stack?.split("\n").slice(1, 5).join("\n")}` : String(err));
  }
}
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const HOUR = 3_600_000;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
// Read with "\n" line endings: on Windows, git (core.autocrlf) checks files out with CRLF, and the patterns below
// are written for "\n".
const src = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8").replace(/\r\n/g, "\n");
function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

// ─── A request, as the console sees one ──────────────────────────────────────────────────────────
const jar = new Map<string, string>();
const requestHeaders = new Headers({ host: "admin.localhost:3000", "user-agent": "check:sites-console" });
const internals = Module as unknown as { _load(request: string, parent: { filename?: string } | undefined, isMain: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: { filename?: string } | undefined, isMain: boolean) {
  if (request === "next/headers" || request.endsWith(`${path.sep}next${path.sep}headers.js`)) {
    return {
      headers: async () => requestHeaders,
      cookies: async () => ({
        get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
        set: (name: string, value: string) => void jar.set(name, value),
        delete: (name: string) => void jar.delete(name),
      }),
    };
  }
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {} };
  if (request === "next/navigation") {
    return {
      redirect: (to: string) => {
        throw new Error(`redirect ${to}`);
      },
      notFound: () => {
        throw new Error("notFound");
      },
      useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {} }),
      usePathname: () => "/sites",
      useSearchParams: () => new URLSearchParams(),
    };
  }
  if (request === "@/lib/auth") return { auth: async () => null, signIn: async () => {}, signOut: async () => {} };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

type Page = (props: never) => Promise<unknown>;
async function resolveAsync(node: unknown): Promise<unknown> {
  if (Array.isArray(node)) return Promise.all(node.map(resolveAsync));
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<{ children?: unknown }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") {
    return resolveAsync(await (el.type as (p: unknown) => Promise<unknown>)(el.props));
  }
  if (el.props && "children" in el.props) {
    const kids = await resolveAsync(el.props.children);
    return Array.isArray(kids) ? cloneElement(el, undefined, ...(kids as ReactNode[])) : cloneElement(el, undefined, kids as ReactNode);
  }
  return el;
}
async function render(page: Page, params: Record<string, unknown> = {}): Promise<string> {
  const el = await page({ params: Promise.resolve(params), searchParams: Promise.resolve({}) } as never);
  return renderToStaticMarkup((await resolveAsync(el)) as ReactElement);
}
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
async function thrown(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
    return "";
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

// The app's modules are required inside main, after the stubs above are in place and the scratch database is set.
/* eslint-disable @typescript-eslint/no-require-imports */
async function main(): Promise<void> {
  // ─── A. The wiring ─────────────────────────────────────────────────────────────────────────────
  await part("A. The wiring", async () => {
    const nav = require("../src/lib/console-shared/nav") as typeof import("../src/lib/console-shared/nav");
    const page = nav.CONSOLE_PAGES.find((p) => p.key === "sites");
    ok("the console lists Sites catalogue, under Revenue, for every staff member", !!page && page.href === "/sites" && page.group === "revenue" && page.inNav && nav.PAGE_ROLES.sites === undefined);
    ok("  /sites and everything under it belong to it", nav.activePageKey("/sites") === "sites" && nav.activePageKey("/sites/nova-dental/v/2/treatments") === "sites");
    ok("  its icon is drawn", /LayoutTemplate,\n/.test(src("src/components/console/shell/nav-icons.tsx")) && /\| "LayoutTemplate"/.test(src("src/lib/console-shared/nav.ts")));

    // The operation table is read as source, as check:internal-api reads it: loading it loads every console module.
    const ops = src("src/lib/internal-api/ops.ts");
    const actions = [...src("src/actions/platform/console-sites.ts").matchAll(/^export async function (\w+)/gm)].map((m) => m[1]);
    ok("every Sites action is in the internal API, as an action", actions.length === 11 && /import \* as act_console_sites from "@\/actions\/platform\/console-sites";/.test(ops) && /\.\.\.actionsOf\("console-sites", act_console_sites\),/.test(ops), actions);
    ok(
      "its three loaders are, with the page's roles (every staff member)",
      /import \* as lib_sites_console_data from "@\/lib\/sites\/console-data";/.test(ops) &&
        /\.\.\.loadersOf\(lib_sites_console_data, \["sitesCatalogueBoard", "siteDesignDetail", "siteVersionView"\], pages\("sites"\)\),/.test(ops),
    );
    const loaderModule = require("../src/lib/sites/console-data") as Record<string, unknown>;
    ok("  and each of them is a function the module exports", ["sitesCatalogueBoard", "siteDesignDetail", "siteVersionView"].every((n) => typeof loaderModule[n] === "function"));
    const exported = [...src("src/actions/platform/console-sites.ts").matchAll(/export async function (\w+)\([\s\S]*?\{\n\s*return asStaff\((\w+)/g)].map((m) => m[2]);
    ok("every action checks for owners and admins first", exported.length === 11 && exported.every((r) => r === "MANAGERS"), exported);
    ok("the action file is classified (check:module-guards)", /"platform\/console-sites\.ts": "platform"/.test(src("src/lib/module-actions.ts")));

    const shared = require("../src/lib/console-shared/sites") as typeof import("../src/lib/console-shared/sites");
    const cat = require("../src/lib/sites/catalogue") as typeof import("../src/lib/sites/catalogue");
    ok("a key is shaped as the catalogue's own rule has it", shared.SITE_KEY.source === cat.TEMPLATE_KEY.source);
    ok("  the words for a bad key", shared.siteKeyProblem("Nova Dental", 60)?.includes("Lower-case") === true && shared.siteKeyProblem("a".repeat(61), 60)?.includes("60") === true && shared.siteKeyProblem("nova-dental", 60) === null);
    // A design's address is /sites/<key>, beside the site's own pages there: a key that is one of their folders would never open.
    const own = readdirSync(path.join(process.cwd(), "src/app/platform-site/sites"), { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith("[") && !e.name.startsWith("(")).map((e) => e.name);
    ok("every page folder under /sites is a reserved design key", own.length > 0 && own.every((f) => (shared.RESERVED_DESIGN_KEYS as readonly string[]).includes(f)), own);
    ok("console-shared/sites.ts imports nothing but types — client-safe", src("src/lib/console-shared/sites.ts").split("\n").filter((l) => l.startsWith("import ")).every((l) => l.startsWith("import type ")));
    ok("where a design stands", shared.designStateOf({ active: false, categoryActive: true, offeredVersion: 2 }) === "off-sale" && shared.designStateOf({ active: true, categoryActive: false, offeredVersion: 2 }) === "category-off-sale" && shared.designStateOf({ active: true, categoryActive: true, offeredVersion: null }) === "no-version" && shared.designStateOf({ active: true, categoryActive: true, offeredVersion: 1 }) === "on-offer");

    const labels = require("../src/lib/console-shared/labels") as typeof import("../src/lib/console-shared/labels");
    const kinds = ["sites.category.add", "sites.category.update", "sites.category.sale", "sites.design.add", "sites.design.update", "sites.design.sale", "sites.design.price", "sites.version.add", "sites.version.replace", "sites.version.delete", "sites.version.publish"];
    ok("every sites.* entry has its own title in the audit log", kinds.every((k) => labels.auditLabel(k, {}).title !== k));
    ok("  under Console", kinds.every((k) => labels.categoryOf(k) === "console"));
    ok("  on sale and off sale read differently", labels.auditLabel("sites.design.sale", { onSale: true }).title === "Sites design put on sale" && labels.auditLabel("sites.design.sale", { onSale: false }).title === "Sites design taken off sale");
    ok("  a publish says which version, and which it retired", labels.auditSummary("sites.version.publish", { key: "nova-dental", version: 3, retired: 2 }, null as never) === "nova-dental · version 3 · version 2 retired");
    ok("  and leads to the design", labels.auditHref("sites.version.publish", { key: "nova-dental" }, null) === "/sites/nova-dental" && labels.auditHref("sites.category.add", { key: "dental" }, null) === "/sites" && labels.auditHref("sites.design.add", { key: "../x" }, null) === "/sites");
  });

  // ─── B. On a scratch control plane ─────────────────────────────────────────────────────────────
  const url = process.env.DATABASE_URL;
  if (!url || !process.env.PLATFORM_MASTER_KEY) throw new Error("DATABASE_URL and PLATFORM_MASTER_KEY are needed.");
  if (!["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(new URL(url).hostname)) throw new Error("not a local database");
  const controlName = `${new URL(url).pathname.slice(1)}_sitesconsole_control`;
  const controlUrl = withDatabase(url, controlName);
  const admin = directClient(withDatabase(url, "postgres"));
  let cleanup: (() => Promise<void>) | null = null;
  try {
    section("B. A scratch control plane");
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${controlName}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${controlName}"`);
    execSync("npx prisma migrate deploy --config prisma.control.config.ts", { stdio: "pipe", env: { ...process.env, CONTROL_DATABASE_URL: controlUrl }, timeout: 5 * 60_000 });
    process.env.CONTROL_DATABASE_URL = controlUrl;

    const { controlDb, closeControlDb } = require("../src/lib/platform/control-db") as typeof import("../src/lib/platform/control-db");
    const staffLib = require("../src/lib/platform/staff") as typeof import("../src/lib/platform/staff");
    const act = require("../src/actions/platform/console-sites") as typeof import("../src/actions/platform/console-sites");
    const data = require("../src/lib/sites/console-data") as typeof import("../src/lib/sites/console-data");
    const cat = require("../src/lib/sites/catalogue") as typeof import("../src/lib/sites/catalogue");
    const pageAt = (file: string) => (require(`../src/app/platform-console/(console)/${file}`) as { default: Page }).default;
    const boardPage = pageAt("sites/page");
    const designPage = pageAt("sites/[key]/page");
    const versionPage = pageAt("sites/[key]/v/[version]/[[...page]]/page");
    cleanup = async () => {
      await closeControlDb();
    };
    const control = controlDb();
    const applied = await control.$queryRaw<{ name: string }[]>`SELECT "migration_name"::text AS "name" FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL`;
    ok("built from its migrations — the Sites catalogue's among them", applied.some((r) => r.name === "20261231060000_sites_catalogue"));

    const actAs = async (userId: string) => {
      const token = randomBytes(32).toString("base64url");
      await control.platformSession.create({ data: { id: sha256(token), userId, expiresAt: new Date(Date.now() + HOUR), mfaAt: new Date(), userAgent: "check:sites-console" } });
      jar.set("deskzo-console", token);
    };
    const addStaff = async (email: string, name: string, role: "OWNER" | "ADMIN" | "SUPPORT" | "BILLING" | "READONLY") => (await staffLib.createStaff({ email, name, role }, "script:check:sites-console")).id;
    const ids = {
      owner: await addStaff("owner@zzsc.example", "Zz Sites Owner", "OWNER"),
      admin: await addStaff("admin@zzsc.example", "Zz Sites Admin", "ADMIN"),
      support: await addStaff("support@zzsc.example", "Zz Sites Support", "SUPPORT"),
      billing: await addStaff("billing@zzsc.example", "Zz Sites Billing", "BILLING"),
      readonly: await addStaff("readonly@zzsc.example", "Zz Sites Readonly", "READONLY"),
    };
    const audits = (action: string) => control.platformAuditLog.findMany({ where: { action }, orderBy: { at: "asc" }, select: { actor: true, detail: true } });
    const why = (r: { ok: boolean; error?: string }) => (r.ok ? "" : (r.error ?? ""));
    const NOVA = JSON.stringify(NOVA_DENTAL);

    // What the rest of the run works on.
    let dentalId = "";
    let novaId = "";
    let v1 = "";
    let v2 = "";
    let v3 = "";

    await part("B1. Only owners and admins change the catalogue", async () => {
      const seeded = await control.siteTemplateCategory.create({ data: { key: "zz-seeded", name: "Zz seeded" } });
      const tpl = await control.siteTemplate.create({ data: { key: "zz-seeded-design", name: "Zz seeded design", categoryId: seeded.id } });
      const draft = await cat.addDraftVersion(control, tpl.id, NOVA_DENTAL, "script:check");
      if (!draft.ok) throw new Error("seeding a draft failed");
      for (const role of ["support", "billing", "readonly"] as const) {
        await actAs(ids[role]);
        const tries = await Promise.all([
          act.consoleAddSiteCategory({ key: "zz-nope", name: "Nope" }),
          act.consoleUpdateSiteCategory({ id: seeded.id, name: "Changed" }),
          act.consoleSetSiteCategoryOnSale({ id: seeded.id, onSale: false }),
          act.consoleAddSiteDesign({ key: "zz-nope", name: "Nope", categoryId: seeded.id, tier: "FREE" }),
          act.consoleUpdateSiteDesign({ id: tpl.id, name: "Changed", categoryId: seeded.id, tier: "PREMIUM" }),
          act.consoleSetSiteDesignOnSale({ id: tpl.id, onSale: false }),
          act.consoleSetSiteDesignPrice({ id: tpl.id, rupees: "999" }),
          act.consoleAddSiteVersion({ designId: tpl.id, json: NOVA }),
          act.consoleReplaceSiteDraft({ versionId: draft.versionId, json: NOVA }),
          act.consolePublishSiteVersion(draft.versionId),
          act.consoleDeleteSiteDraft(draft.versionId),
        ]);
        ok(`${role}: all eleven refused`, tries.every((t) => !t.ok), tries.map(why));
      }
      const after = await control.siteTemplateVersion.findMany({ where: { templateId: tpl.id } });
      const cat2 = await control.siteTemplateCategory.findUnique({ where: { id: seeded.id } });
      const tpl2 = await control.siteTemplate.findUnique({ where: { id: tpl.id } });
      ok("  and nothing changed", after.length === 1 && after[0].status === "DRAFT" && cat2?.name === "Zz seeded" && cat2.active && tpl2?.tier === "FREE" && tpl2.active && (await control.siteTemplateCategory.count({ where: { key: "zz-nope" } })) === 0);
      ok("  nor was anything written to the audit log", (await control.platformAuditLog.count({ where: { action: { startsWith: "sites." } } })) === 0);
      await control.siteTemplateVersion.deleteMany({ where: { templateId: tpl.id } });
      await control.siteTemplate.delete({ where: { id: tpl.id } });
      await control.siteTemplateCategory.delete({ where: { id: seeded.id } });
    });

    await part("B2. Categories", async () => {
      await actAs(ids.owner);
      ok("a bad key is refused, in words", why(await act.consoleAddSiteCategory({ key: "Dental Clinics", name: "Dental clinics" })).includes("Lower-case"));
      ok("a name of one letter is refused", why(await act.consoleAddSiteCategory({ key: "dental", name: "D" })).includes("name"));
      const added = await act.consoleAddSiteCategory({ key: "  Dental ", name: "Dental   clinics", sortOrder: 10 });
      ok("added: key trimmed and lower-cased, spaces in the name closed up", added.ok && added.data.key === "dental", why(added));
      dentalId = added.ok ? added.data.id : "";
      const row = await control.siteTemplateCategory.findUnique({ where: { id: dentalId } });
      ok("  on sale, in its place", row?.name === "Dental clinics" && row.active && row.sortOrder === 10);
      ok("the same key twice is refused", why(await act.consoleAddSiteCategory({ key: "dental", name: "Dentists" })).includes("already"));
      await actAs(ids.admin);
      const renamed = await act.consoleUpdateSiteCategory({ id: dentalId, name: "Dental clinics & orthodontists", sortOrder: 5 });
      ok("an admin renames and moves it; its key stays", renamed.ok && (await control.siteTemplateCategory.findUnique({ where: { id: dentalId } }))?.key === "dental", why(renamed));
      const same = await act.consoleUpdateSiteCategory({ id: dentalId, name: "Dental clinics & orthodontists", sortOrder: 5 });
      ok("  saving it unchanged writes no audit entry", same.ok && (await audits("sites.category.update")).length === 1);
      const entry = (await audits("sites.category.update"))[0];
      ok("  the entry names the admin, the key, the old name", entry?.actor === ids.admin && (entry.detail as { key?: string; was?: string }).key === "dental" && (entry.detail as { was?: string }).was === "Dental clinics");
      ok("an unknown category is 'no longer exists'", why(await act.consoleUpdateSiteCategory({ id: "zzunknown", name: "X y" })).includes("no longer exists"));
      const add = (await audits("sites.category.add"))[0];
      ok("adding it is in the audit log, under the owner", add?.actor === ids.owner && (add.detail as { key?: string }).key === "dental");
    });

    await part("B3. Designs", async () => {
      await actAs(ids.owner);
      ok("an unknown category is refused", why(await act.consoleAddSiteDesign({ key: "nova-dental", name: "Nova", categoryId: "zzunknown", tier: "FREE" })).includes("Choose a category"));
      ok("a tier that isn't free or premium is refused", why(await act.consoleAddSiteDesign({ key: "nova-dental", name: "Nova", categoryId: dentalId, tier: "GOLD" as never })).includes("free or premium"));
      ok("a key with a slash is refused", why(await act.consoleAddSiteDesign({ key: "nova/dental", name: "Nova", categoryId: dentalId, tier: "FREE" })).includes("Key"));
      const added = await act.consoleAddSiteDesign({ key: "nova-dental", name: "Nova Dental Studio", summary: "Family practice  with online booking.", categoryId: dentalId, tier: "FREE", sortOrder: 10 });
      ok("added", added.ok, why(added));
      novaId = added.ok ? added.data.id : "";
      ok("  the same key twice is refused", why(await act.consoleAddSiteDesign({ key: "nova-dental", name: "Nova 2", categoryId: dentalId, tier: "FREE" })).includes("already"));
      ok("  with no version it can't be bought", (await thrown(() => cat.templateForNewSite(control, "nova-dental"))).includes("no longer available"));
      const board = await data.sitesCatalogueBoard();
      ok("  the board says: nothing published", board.designs[0]?.state === "no-version" && board.counts.onOffer === 0 && board.categories[0]?.designs === 1);
      const premium = await act.consoleUpdateSiteDesign({ id: novaId, name: "Nova Dental Studio", summary: "Family practice with online booking.", categoryId: dentalId, tier: "PREMIUM", sortOrder: 10 });
      ok("made premium", premium.ok && (await control.siteTemplate.findUnique({ where: { id: novaId } }))?.tier === "PREMIUM", why(premium));
      const update = (await audits("sites.design.update")).at(-1)?.detail as Record<string, unknown> | undefined;
      ok("  the entry says only what changed", update?.key === "nova-dental" && update.tier === "PREMIUM" && !("name" in update) && !("category" in update));
      await act.consoleUpdateSiteDesign({ id: novaId, name: "Nova Dental Studio", summary: "Family practice with online booking.", categoryId: dentalId, tier: "FREE", sortOrder: 10 });
      ok("an unknown design is 'no longer exists'", why(await act.consoleSetSiteDesignOnSale({ id: "zzunknown", onSale: false })).includes("no longer exists"));
    });

    await part("B4. Versions: drafts", async () => {
      await actAs(ids.owner);
      ok("neither a copy nor a website is refused", why(await act.consoleAddSiteVersion({ designId: novaId })).includes("one of the two"));
      ok("bad JSON is refused, saying so", why(await act.consoleAddSiteVersion({ designId: novaId, json: "{ not json" })).includes("isn't valid JSON"));
      const noHome = clone(NOVA_DENTAL);
      noHome.pages = noHome.pages.filter((p) => p.slug !== "home");
      const refused = why(await act.consoleAddSiteVersion({ designId: novaId, json: JSON.stringify(noHome) }));
      ok("a website with no front page is refused, saying where", refused.includes("problems") && refused.includes("front page"), refused);
      ok("too much text is refused before it is read", why(await act.consoleAddSiteVersion({ designId: novaId, json: `"${"x".repeat(1_000_001)}"` })).includes("more than"));
      const first = await act.consoleAddSiteVersion({ designId: novaId, json: NOVA, note: "First version" });
      ok("a website pasted as JSON: version 1, a draft", first.ok && first.data.version === 1, why(first));
      v1 = first.ok ? first.data.id : "";
      const row = await control.siteTemplateVersion.findUnique({ where: { id: v1 } });
      ok("  made by the owner, as staff:<id>", row?.status === "DRAFT" && row.createdBy === `staff:${ids.owner}` && row.note === "First version");
      const copy = await act.consoleAddSiteVersion({ designId: novaId, fromVersionId: v1 });
      ok("a copy of it: version 2, with its own note", copy.ok && copy.data.version === 2 && (await control.siteTemplateVersion.findUnique({ where: { id: copy.data.id } }))?.note === "Copy of version 1", why(copy));
      v2 = copy.ok ? copy.data.id : "";
      ok("both together are refused", why(await act.consoleAddSiteVersion({ designId: novaId, fromVersionId: v1, json: NOVA })).includes("one of the two"));
      const other = await control.siteTemplate.create({ data: { key: "zz-other", name: "Zz other", categoryId: dentalId } });
      ok("a copy of another design's version is refused", why(await act.consoleAddSiteVersion({ designId: other.id, fromVersionId: v1 })).includes("isn't one of this design's"));
      await control.siteTemplate.delete({ where: { id: other.id } });

      const unnamed = clone(NOVA_DENTAL);
      unnamed.name = "";
      const replaced = await act.consoleReplaceSiteDraft({ versionId: v2, json: JSON.stringify(unnamed), note: "No name yet" });
      ok("a draft's website replaced — one a draft may be, though not published", replaced.ok && (await control.siteTemplateVersion.findUnique({ where: { id: v2 } }))?.note === "No name yet", why(replaced));
      ok("  a replacement that isn't a website is refused", why(await act.consoleReplaceSiteDraft({ versionId: v2, json: "[]" })).includes("problems"));
      const detail = await data.siteDesignDetail("nova-dental");
      const d2 = detail?.versions.find((v) => v.version === 2);
      ok("the loader: newest first, version 2 not ready, saying why", detail?.versions[0]?.version === 2 && d2?.publishReady === false && d2.issues.some((i) => i.path === "name") && detail.versions[1]?.publishReady === true);
      ok("  and who made it, by name", d2?.createdByName === "Zz Sites Owner");
      const notReady = await act.consolePublishSiteVersion(v2);
      ok("publishing it is refused, saying what it lacks", why(notReady).includes("isn't ready") && why(notReady).includes("name"), why(notReady));
      const third = await act.consoleAddSiteVersion({ designId: novaId, json: NOVA, note: "To delete" });
      v3 = third.ok ? third.data.id : "";
      const deleted = await act.consoleDeleteSiteDraft(v3);
      ok("a draft deleted", deleted.ok && !(await control.siteTemplateVersion.findUnique({ where: { id: v3 } })), why(deleted));
      ok("  twice: 'no longer exists'", why(await act.consoleDeleteSiteDraft(v3)).includes("no longer exists"));
      ok("  each in the audit log", (await audits("sites.version.add")).length === 3 && (await audits("sites.version.replace")).length === 1 && (await audits("sites.version.delete")).length === 1);
    });

    await part("B5. Versions: publishing", async () => {
      await actAs(ids.admin);
      const published = await act.consolePublishSiteVersion(v1);
      ok("an admin publishes version 1", published.ok && published.data.version === 1 && published.data.retired === null && published.data.onOffer, why(published));
      ok("  a new site gets it", (await cat.templateForNewSite(control, "nova-dental")).version === 1);
      ok("  twice is refused", !(await act.consolePublishSiteVersion(v1)).ok);
      ok("a published version can't be replaced", why(await act.consoleReplaceSiteDraft({ versionId: v1, json: NOVA })).includes("Only a draft"));
      ok("  nor deleted", why(await act.consoleDeleteSiteDraft(v1)).includes("Only a draft"));
      const fixed = await act.consoleReplaceSiteDraft({ versionId: v2, json: NOVA, note: "Named again" });
      ok("version 2 fixed", fixed.ok, why(fixed));
      const second = await act.consolePublishSiteVersion(v2);
      ok("publishing version 2 retires version 1", second.ok && second.data.retired === 1 && (await control.siteTemplateVersion.findUnique({ where: { id: v1 } }))?.status === "RETIRED", why(second));
      const entry = (await audits("sites.version.publish")).at(-1);
      ok("  the entry: the admin, the version, the one retired", entry?.actor === ids.admin && (entry.detail as { version?: number; retired?: number }).version === 2 && (entry.detail as { retired?: number }).retired === 1);
      ok("a signup still holding version 1 is told the design changed", (await thrown(() => cat.pinnedVersion(control, v1, { forNewSite: true }))).includes("updated"));
      ok("  a site made from it keeps it", (await cat.pinnedVersion(control, v1, { forNewSite: false })).version === 1);
      ok("a retired version stays: not replaced, not deleted", why(await act.consoleReplaceSiteDraft({ versionId: v1, json: NOVA })).includes("Only a draft") && why(await act.consoleDeleteSiteDraft(v1)).includes("Only a draft"));
      const sql = await thrown(() => control.$executeRawUnsafe(`UPDATE "site_template_versions" SET "spec" = '{}'::jsonb WHERE "id" = '${v2}'`));
      ok("and the database still refuses a change to a published one", sql.includes("cannot be changed"));
    });

    await part("B6. On sale and off", async () => {
      await actAs(ids.owner);
      const off = await act.consoleSetSiteDesignOnSale({ id: novaId, onSale: false });
      ok("the design off sale: it can't be bought, and isn't listed", off.ok && (await thrown(() => cat.templateForNewSite(control, "nova-dental"))).includes("no longer available") && (await cat.catalogueCards(control)).every((c) => c.templates.length === 0), why(off));
      ok("  a site made from it keeps its version", (await cat.pinnedVersion(control, v2, { forNewSite: false })).version === 2);
      ok("  off twice is refused", why(await act.consoleSetSiteDesignOnSale({ id: novaId, onSale: false })).includes("already"));
      ok("  the board says so", (await data.sitesCatalogueBoard()).designs[0]?.state === "off-sale");
      await act.consoleSetSiteDesignOnSale({ id: novaId, onSale: true });
      ok("on sale again: version 2 is offered", (await cat.templateForNewSite(control, "nova-dental")).version === 2);
      const catOff = await act.consoleSetSiteCategoryOnSale({ id: dentalId, onSale: false });
      ok("the category off sale takes it with it", catOff.ok && catOff.data.designs === 1 && (await thrown(() => cat.templateForNewSite(control, "nova-dental"))).includes("no longer available"), why(catOff));
      ok("  the board says so", (await data.sitesCatalogueBoard()).designs[0]?.state === "category-off-sale");
      const designSale = await audits("sites.design.sale");
      const catSale = await audits("sites.category.sale");
      ok("  each in the audit log, on sale or off", designSale.length === 2 && (designSale[0].detail as { onSale?: boolean }).onSale === false && (designSale[1].detail as { onSale?: boolean }).onSale === true && (catSale[0]?.detail as { designs?: number }).designs === 1);
      await act.consoleSetSiteCategoryOnSale({ id: dentalId, onSale: true });
      const board = await data.sitesCatalogueBoard();
      ok("back on sale: on offer, version 2", board.designs[0]?.state === "on-offer" && board.designs[0].offeredVersion === 2 && board.counts.onOffer === 1 && board.categories[0]?.onOffer === 1);
      ok("deskzo.com/sites lists it again", (await cat.catalogueCards(control))[0]?.templates[0]?.key === "nova-dental");
    });

    await part("B7. The pages, as each role sees them", async () => {
      // A draft for the pages to show, and one whose website can't even be drawn (written behind the actions' back).
      await actAs(ids.owner);
      const draft = await act.consoleAddSiteVersion({ designId: novaId, fromVersionId: v2, note: "Zz waiting draft" });
      const broken = await act.consoleAddSiteVersion({ designId: novaId, json: NOVA, note: "Zz broken" });
      if (!draft.ok || !broken.ok) throw new Error("making the page's drafts failed");
      await control.$executeRawUnsafe(`UPDATE "site_template_versions" SET "spec" = '{"v":1}'::jsonb WHERE "id" = '${broken.data.id}'`);

      const pages: Record<string, { board: string; design: string }> = {};
      for (const role of ["owner", "admin", "support", "billing", "readonly"] as const) {
        await actAs(ids[role]);
        pages[role] = { board: textOf(await render(boardPage)), design: textOf(await render(designPage, { key: "nova-dental" })) };
      }
      const owner = pages.owner;
      ok("the board: the design, its state, its version, its category", owner.board.includes("Nova Dental Studio") && owner.board.includes("On offer") && owner.board.includes("v2") && owner.board.includes("Dental clinics & orthodontists"));
      ok("  owners and admins get the buttons", ["owner", "admin"].every((r) => pages[r].board.includes("New design") && pages[r].board.includes("New category") && pages[r].design.includes("New version") && pages[r].design.includes("Take off sale")));
      ok("  support, billing and read-only staff read the same, without them", ["support", "billing", "readonly"].every((r) => pages[r].board.includes("Nova Dental Studio") && !pages[r].board.includes("New design") && !pages[r].design.includes("New version") && !pages[r].design.includes("Take off sale") && pages[r].design.includes("Zz waiting draft")));
      ok("the design page: every version, newest first, with its status", owner.design.indexOf(`v${broken.data.version}`) < owner.design.indexOf("v2") && owner.design.includes("Retired") && owner.design.includes("Published") && owner.design.includes("Draft"));
      ok("  and where it lives", owner.design.includes("deskzo.com/sites/nova-dental"));
      ok("an unknown design is not found", (await thrown(() => render(designPage, { key: "zz-nothing" }))) === "notFound");

      await actAs(ids.readonly);
      const front = await render(versionPage, { key: "nova-dental", version: "2" });
      ok("a version's page draws its website, for any staff member", textOf(front).includes(NOVA_DENTAL.name) && front.includes('href="/sites/nova-dental/v/2/'));
      const inner = NOVA_DENTAL.pages.find((p) => p.slug !== "home")!;
      const innerHtml = textOf(await render(versionPage, { key: "nova-dental", version: "2", page: inner.slug.split("/") }));
      ok("  its other pages too", innerHtml.includes(inner.doc.title));
      ok("  a page it doesn't have is not found", (await thrown(() => render(versionPage, { key: "nova-dental", version: "2", page: ["zz-nowhere"] }))) === "notFound");
      ok("  and its JSON, to copy", textOf(front).includes("Its website, as JSON") && front.includes("&quot;pages&quot;"));
      const draftHtml = textOf(await render(versionPage, { key: "nova-dental", version: String(draft.data.version) }));
      ok("a draft is drawn as well", draftHtml.includes("Draft") && draftHtml.includes(NOVA_DENTAL.name));
      const brokenHtml = textOf(await render(versionPage, { key: "nova-dental", version: String(broken.data.version) }));
      ok("one that can't be drawn says so, and what it lacks", brokenHtml.includes("can't be drawn") && brokenHtml.includes("Not ready to publish"));
      ok("a version that doesn't exist is not found", (await thrown(() => render(versionPage, { key: "nova-dental", version: "99" }))) === "notFound" && (await thrown(() => render(versionPage, { key: "nova-dental", version: "x" }))) === "notFound");
      const view = await data.siteVersionView("nova-dental", 1);
      ok("the loader: a retired version, its maker, its JSON", view?.version.status === "RETIRED" && view.version.createdByName === "Zz Sites Owner" && JSON.parse(view.json).name === NOVA_DENTAL.name);
    });
  } finally {
    if (cleanup) await cleanup().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${controlName}" WITH (FORCE)`).catch((err) => console.error("could not drop the scratch control plane", err));
    await admin.$disconnect();
  }

  console.log(failures === 0 ? `\nAll ${passes} Sites console checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
}

main()
  .then(() => process.exit(failures === 0 ? 0 : 1))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
