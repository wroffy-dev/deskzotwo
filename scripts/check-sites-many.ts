/**
 * check:sites-many — more than one website per workspace, as many as its plan allows (owner, 6 Dec 2026).
 *
 *   · names (src/lib/sites/keys.ts): what an address name may be; the first website's key "site" and the platform's
 *     own names are kept; `?site=` and the preview paths;
 *   · addresses (src/lib/sites/host.ts): <workspace>.<SITES_DOMAIN> is the first website, <name>.<workspace>.<SITES_DOMAIN>
 *     another, anything deeper or made up is nobody's;
 *   · the plan (src/lib/entitlements.ts `websitesAllowed`, src/lib/sites/content.ts `siteWithinPlan`): entitlements from
 *     before websites were counted allow one; no limit means every one; a plan that drops keeps the first ones;
 *   · two websites in one scratch workspace database built from its migrations (src/lib/sites/content.ts): each made once
 *     under its own key, saved, published, rolled back and listed apart; the first keeps working with no key given.
 *
 * Needs DATABASE_URL on a local server (its databases are not touched: a scratch one is made beside them and dropped
 * at the end, pass or fail). `--no-db` runs the first three only.
 */
import { execSync } from "node:child_process";
import { directClient } from "../src/lib/tenancy/direct-client";
import { checkNewSiteKey, PRIMARY_SITE_KEY, siteHostLabel, siteKeyOf, sitePreviewBase, siteQuery } from "../src/lib/sites/keys";
import { classifySiteHost, siteRewritePath } from "../src/lib/sites/host";
import { CORE_ONLY, parseEntitlements, UNRESTRICTED, websitesAllowed } from "../src/lib/entitlements";
import { NOVA_DENTAL } from "../src/lib/sites/templates/nova-dental";
import type { OfferedTemplate } from "../src/lib/sites/catalogue";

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

function checkNames() {
  section("Names");
  ok("nothing named is the first website", siteKeyOf(undefined) === PRIMARY_SITE_KEY && siteKeyOf("") === PRIMARY_SITE_KEY);
  ok("a good name is taken as it is", siteKeyOf("bakery") === "bakery" && siteKeyOf("cafe-2") === "cafe-2");
  ok("a bad name is refused", siteKeyOf("Bakery") === null && siteKeyOf("../x") === null && siteKeyOf("a") === null && siteKeyOf(42) === null);
  ok("a new website's name is checked", checkNewSiteKey(" Bakery ").ok && !checkNewSiteKey("2shop").ok && !checkNewSiteKey("a--b").ok && !checkNewSiteKey("trailing-").ok);
  ok("the first website's key can't be taken again", !checkNewSiteKey("site").ok);
  ok("the platform's own names are kept", !checkNewSiteKey("www").ok && !checkNewSiteKey("admin").ok && !checkNewSiteKey("api").ok);
  ok("the first website needs no ?site=", siteQuery("site") === "" && siteQuery("bakery") === "?site=bakery");
  ok("each website has its own preview path", sitePreviewBase("site") === "/site/preview" && sitePreviewBase("bakery") === "/site/previews/bakery");
  ok("addresses: the workspace's own, then one under it", siteHostLabel("acme", "site") === "acme" && siteHostLabel("acme", "bakery") === "bakery.acme");
}

function checkHosts() {
  section("Addresses");
  const env = { ...process.env, SITES_DOMAIN: "deskzo.site", PLATFORM_DOMAIN: "deskzo.com" } as NodeJS.ProcessEnv;
  const at = (h: string) => classifySiteHost(h, env);
  ok("<workspace>.<domain> is the first website", JSON.stringify(at("acme.deskzo.site")) === JSON.stringify({ kind: "site", slug: "acme", siteKey: "site", host: "acme.deskzo.site" }));
  ok("<name>.<workspace>.<domain> is another", JSON.stringify(at("bakery.acme.deskzo.site")) === JSON.stringify({ kind: "site", slug: "acme", siteKey: "bakery", host: "bakery.acme.deskzo.site" }));
  ok("deeper is nobody's", at("x.bakery.acme.deskzo.site")?.kind === "siteRoot");
  ok("a name the platform keeps is nobody's", at("www.acme.deskzo.site")?.kind === "siteRoot" && at("site.acme.deskzo.site")?.kind === "siteRoot");
  ok("a platform host as the workspace is nobody's", at("bakery.admin.deskzo.site")?.kind === "siteRoot");
  ok("the bare domain and www are still the root", at("deskzo.site")?.kind === "siteRoot" && at("www.deskzo.site")?.kind === "siteRoot");
  ok("both are drawn from the workspace's folder", siteRewritePath("acme", "/menu") === "/site-public/acme/menu");
}

function checkPlan(content: typeof import("../src/lib/sites/content")) {
  section("The plan");
  ok("entitlements from before websites were counted allow one", websitesAllowed(parseEntitlements({ v: 1, all: false, modules: ["site"], seats: 5, copilotTokens: 0 })) === 1);
  ok("everything has no limit", websitesAllowed(UNRESTRICTED) === null);
  ok("core only allows one", websitesAllowed(CORE_ONLY) === 1);
  const list = [{ key: "site" }, { key: "bakery" }, { key: "careers" }];
  ok("the first is always within the plan", content.siteWithinPlan(list, "site", 1) && content.siteWithinPlan([], "site", 0));
  ok("another within the number is", content.siteWithinPlan(list, "bakery", 2) && !content.siteWithinPlan(list, "careers", 2));
  ok("no limit: every one made", content.siteWithinPlan(list, "careers", null) && !content.siteWithinPlan(list, "nothere", null));
  ok("a plan dropped to one keeps only the first", !content.siteWithinPlan(list, "bakery", 1));
}

async function checkDatabase(content: typeof import("../src/lib/sites/content")) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is needed.");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(new URL(url).hostname);
  if (!local) throw new Error("check:sites-many makes a scratch database, so it runs only against a local server.");
  const base = new URL(url).pathname.slice(1) || "deskzo";
  const name = `${base}_sitesmany`;
  const admin = directClient(withDatabase(url, "postgres"));
  let ws: ReturnType<typeof directClient> | null = null;
  try {
    section("Two websites in one workspace (scratch database)");
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: withDatabase(url, name) }, timeout: 10 * 60_000 });
    ws = directClient(withDatabase(url, name));
    const db = ws as unknown as import("../src/lib/sites/content").SiteDb;
    const template: OfferedTemplate = {
      versionId: "v-nova-1",
      templateId: "t-nova",
      key: "nova-dental",
      name: "Nova Dental Studio",
      summary: "",
      tier: "FREE",
      version: 1,
      category: { key: "dental", name: "Dental clinics" },
      spec: NOVA_DENTAL,
      studio: null,
    };

    const first = await content.createSiteFromTemplate(db, template, null);
    ok("the first website is made with the key \"site\"", first.key === "site" && first.name === null);
    const second = await content.createSiteFromTemplate(db, template, null, { key: "bakery", name: "Bakery" });
    ok("another is made under its own key and name", second.key === "bakery" && second.name === "Bakery" && second.id !== first.id);
    const again = await content.createSiteFromTemplate(db, template, null, { key: "bakery", name: "Other" });
    ok("making one again changes nothing", again.id === second.id && again.name === "Bakery");
    const list = await content.listSites(db);
    ok("the list: the first, then the others in the order made", list.map((s) => s.key).join(",") === "site,bakery");

    const renamed = { ...NOVA_DENTAL, name: "Bakery & Co" };
    const saved = await content.saveDraft(db, renamed, second.draftVersion, null, "bakery");
    ok("saving one website's draft", saved.ok);
    ok("…leaves the other's alone", (await content.readSite(db))?.draft.name === NOVA_DENTAL.name && (await content.readSite(db, "bakery"))?.draft.name === "Bakery & Co");
    ok("a save from an older copy of one is refused", !(await content.saveDraft(db, renamed, second.draftVersion, null, "bakery")).ok);
    ok("…while the other still saves from its own", (await content.saveDraft(db, NOVA_DENTAL, first.draftVersion, null)).ok);

    const pub = await content.publishDraft(db, second.draftVersion + 1, null, "first", "bakery");
    ok("publishing one website", pub.ok && pub.data.number === 1, pub);
    ok("…puts only that one live", (await content.liveSpec(db)) === null && (await content.liveSpec(db, "bakery"))?.spec.name === "Bakery & Co");
    const pub2 = await content.publishDraft(db, second.draftVersion + 1, null, "again", "bakery");
    ok("its revisions are numbered on their own", pub2.ok && pub2.data.number === 2, pub2);
    const pubFirst = await content.publishDraft(db, first.draftVersion + 1, null, "first's", "site");
    ok("the first website's revisions start at 1 too", pubFirst.ok && pubFirst.data.number === 1, pubFirst);
    const back = await content.rollback(db, "bakery");
    ok("rolling one back", back.ok && back.data.number === 1);
    ok("…doesn't move the other", (await content.listRevisions(db)).find((r) => r.live)?.number === 1 && (await content.listRevisions(db, 50, "bakery")).find((r) => r.live)?.number === 1);
    ok("a key that isn't there finds nothing", (await content.readSite(db, "nothere")) === null && (await content.liveSpec(db, "nothere")) === null);
    ok("both are listed as published", (await content.listSites(db)).every((s) => s.published));
  } finally {
    await ws?.$disconnect().catch(() => undefined);
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => undefined);
    await admin.$disconnect();
  }
}

async function main(): Promise<void> {
  checkNames();
  checkHosts();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const content = require("../src/lib/sites/content") as typeof import("../src/lib/sites/content");
  checkPlan(content);
  if (!process.argv.includes("--no-db")) await checkDatabase(content);
  console.log(failures ? `\n${failures} check(s) FAILED.` : "\nAll sites-many checks passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
