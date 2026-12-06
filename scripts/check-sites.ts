/**
 * check:sites — Deskzo Sites' first slice (docs/notes/sites-plan-review.md): the website format, the
 * template catalogue and a workspace's own site.
 *
 *   · the format (src/lib/sites/spec.ts): the seeded template passes as published; deskzo.com-only things
 *     (a "sign up to Deskzo" button, a product preview) are refused; a page needs a front page, sensible and
 *     unique addresses, a colour; unknown block types and links that aren't web addresses are refused;
 *     text is cleaned;
 *   · the catalogue (src/lib/sites/catalogue.ts) on a scratch control plane built from its migrations:
 *     a new site gets the newest published version; a template or category off sale can't be newly bought;
 *     a published version can't be changed, even by hand in SQL; publishing retires the one before; a site
 *     made from an older version keeps it, while a signup holding the older one is told it changed;
 *   · a workspace's site (src/lib/sites/content.ts) on a scratch workspace database built from its migrations:
 *     made once from a template; a save from an older copy is refused; a draft that isn't ready can be saved
 *     but not published; publishing freezes a revision (SQL can't change it); rollback and restore;
 *   · two workspaces: each database holds only its own site, so the second can't see the first's.
 *
 * Needs DATABASE_URL on a local server (its databases are not touched: scratch ones are made beside them
 * and dropped at the end, pass or fail).
 */
import { execSync } from "node:child_process";
import { directClient } from "../src/lib/tenancy/direct-client";
import { checkWebsiteSpec, navOf, pageAt, type WebsiteSpec } from "../src/lib/sites/spec";
import { NOVA_DENTAL } from "../src/lib/sites/templates/nova-dental";
import { classifySiteHost, siteRewritePath, sitesDomain } from "../src/lib/sites/host";

let failures = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (!pass) failures += 1;
};
const section = (title: string) => console.log(`\n${title}`);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}
async function thrown(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
    return "";
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

function checkFormat(): void {
  section("The website format");
  const nova = checkWebsiteSpec(NOVA_DENTAL, "publish");
  ok("the seeded template passes as published", nova.ok, nova.ok ? "" : nova.issues.slice(0, 3));
  if (nova.ok) {
    ok("its front page is found at / and at home", pageAt(nova.value, "/")?.slug === "home" && pageAt(nova.value, "home")?.slug === "home");
    ok("the menu starts with the front page", navOf(nova.value)[0]?.href === "/");
  }

  const signup = clone(NOVA_DENTAL) as WebsiteSpec;
  (signup.pages[0].doc.blocks[0].props as { primary: unknown }).primary = { kind: "signup" };
  const s = checkWebsiteSpec(signup, "publish");
  ok("a 'sign up to Deskzo' button is refused", !s.ok && s.issues.some((i) => i.message.includes("must be a link")), s.ok ? "passed" : s.issues);

  const preview = clone(NOVA_DENTAL) as WebsiteSpec;
  (preview.pages[0].doc.blocks[0].props as { media: unknown }).media = { kind: "preview", preview: "pipeline" };
  const p = checkWebsiteSpec(preview, "publish");
  ok("a Deskzo product preview is refused", !p.ok && p.issues.some((i) => i.message.includes("own images")), p.ok ? "passed" : p.issues);

  const noHome = clone(NOVA_DENTAL) as WebsiteSpec;
  noHome.pages = noHome.pages.filter((pg) => pg.slug !== "home");
  const h = checkWebsiteSpec(noHome, "draft");
  ok("a site with no front page is refused, even as a draft", !h.ok && h.issues.some((i) => i.message.includes("front page")));

  const dup = clone(NOVA_DENTAL) as WebsiteSpec;
  dup.pages[2].slug = "treatments";
  const d = checkWebsiteSpec(dup, "draft");
  ok("two pages at one address are refused", !d.ok && d.issues.some((i) => i.message.includes("Two pages")));

  const badSlug = clone(NOVA_DENTAL) as WebsiteSpec;
  badSlug.pages[1].slug = "../Admin";
  const b = checkWebsiteSpec(badSlug, "draft");
  ok("an address that isn't lower-case words is refused", !b.ok && b.issues.some((i) => i.path === "pages[1].slug"));

  const reserved = clone(NOVA_DENTAL) as WebsiteSpec;
  reserved.pages[1].slug = "media/x";
  const r = checkWebsiteSpec(reserved, "draft");
  ok("an address the site itself uses is refused", !r.ok && r.issues.some((i) => i.message.includes("used by the site")));

  const colour = clone(NOVA_DENTAL) as WebsiteSpec;
  colour.theme.accent = "red; background:url(x)";
  const c = checkWebsiteSpec(colour, "draft");
  ok("a colour that isn't #rrggbb is refused", !c.ok && c.issues.some((i) => i.path === "theme.accent"));

  const js = clone(NOVA_DENTAL) as WebsiteSpec;
  (js.pages[0].doc.blocks[0].props as { primary: unknown }).primary = { kind: "link", label: "Go", href: "javascript:alert(1)" };
  const j = checkWebsiteSpec(js, "draft");
  ok("a javascript: link is refused", !j.ok);

  const unknown = clone(NOVA_DENTAL) as unknown as { pages: { doc: { blocks: unknown[] } }[] };
  unknown.pages[0].doc.blocks.push({ id: "x1", type: "pricingTable", props: {} });
  const u = checkWebsiteSpec(unknown, "draft");
  ok("a deskzo.com-only block (pricing table) is refused", !u.ok && u.issues.some((i) => i.message.includes("can't be used here")));

  const dirty = clone(NOVA_DENTAL) as WebsiteSpec;
  dirty.name = "Smile\u0000 Care <b>Dental</b>";
  const t = checkWebsiteSpec(dirty, "draft");
  ok("control characters are taken out of text; markup stays text, never HTML", t.ok && t.value.name === "Smile Care <b>Dental</b>");

  const half = clone(NOVA_DENTAL) as WebsiteSpec;
  (half.pages[0].doc.blocks[0].props as { heading: string }).heading = "";
  ok("a half-written block passes as a draft", checkWebsiteSpec(half, "draft").ok);
  ok("… and not as published", !checkWebsiteSpec(half, "publish").ok);
}

function checkHosts(): void {
  section("Sites' addresses");
  const env = { SITES_DOMAIN: "deskzo.site", PLATFORM_DOMAIN: "deskzo.com" } as unknown as NodeJS.ProcessEnv;
  const at = (h: string) => classifySiteHost(h, env);
  ok("a workspace's site address is that workspace's", JSON.stringify(at("smilecare.deskzo.site")) === JSON.stringify({ kind: "site", slug: "smilecare", siteKey: "site", host: "smilecare.deskzo.site" }));
  ok("the bare domain and www. are nobody's site", at("deskzo.site")?.kind === "siteRoot" && at("www.deskzo.site")?.kind === "siteRoot");
  ok("a platform name (admin.) is nobody's site", at("admin.deskzo.site")?.kind === "siteRoot");
  // Two labels deep is another of a workspace's websites (check:sites-many); three is nobody's.
  ok("three labels deep is nobody's site", at("a.b.c.deskzo.site")?.kind === "siteRoot");
  ok("the CRM's addresses are not sites'", at("smilecare.deskzo.com") === null && at("deskzo.com") === null);
  ok("a look-alike domain is not ours", at("smilecare.evildeskzo.site") === null && at("deskzo.site.evil.com") === null);
  ok("unset, no host is a site's", classifySiteHost("smilecare.deskzo.site", {} as NodeJS.ProcessEnv) === null);
  ok("set to the CRM's own domain, it is refused", sitesDomain({ SITES_DOMAIN: "deskzo.com", PLATFORM_DOMAIN: "deskzo.com" } as unknown as NodeJS.ProcessEnv) === null);
  ok("… or under it", sitesDomain({ SITES_DOMAIN: "sites.deskzo.com", PLATFORM_DOMAIN: "deskzo.com" } as unknown as NodeJS.ProcessEnv) === null);
  ok("the rewrite keeps the page's path", siteRewritePath("smilecare", "/") === "/site-public/smilecare" && siteRewritePath("smilecare", "/treatments/") === "/site-public/smilecare/treatments");
}

async function main(): Promise<void> {
  checkFormat();
  checkHosts();

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is needed.");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(new URL(url).hostname);
  if (!local) throw new Error("check:sites makes scratch databases, so it runs only against a local server.");
  const base = new URL(url).pathname.slice(1) || "deskzo";
  const names = { control: `${base}_sitescheck_control`, a: `${base}_sitescheck_a`, b: `${base}_sitescheck_b` };
  const admin = directClient(withDatabase(url, "postgres"));
  const clients: { $disconnect: () => Promise<void> }[] = [];
  try {
    section("Scratch databases, from the migrations");
    for (const name of Object.values(names)) {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    }
    const controlUrl = withDatabase(url, names.control);
    execSync("npx prisma migrate deploy --config prisma.control.config.ts", { stdio: "pipe", env: { ...process.env, CONTROL_DATABASE_URL: controlUrl }, timeout: 5 * 60_000 });
    for (const n of [names.a, names.b]) execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: withDatabase(url, n) }, timeout: 10 * 60_000 });
    ok("one control plane and two workspaces built", true);
    process.env.CONTROL_DATABASE_URL = controlUrl;

    /* eslint-disable @typescript-eslint/no-require-imports */
    const { controlDb } = require("../src/lib/platform/control-db") as typeof import("../src/lib/platform/control-db");
    const cat = require("../src/lib/sites/catalogue") as typeof import("../src/lib/sites/catalogue");
    const content = require("../src/lib/sites/content") as typeof import("../src/lib/sites/content");
    /* eslint-enable @typescript-eslint/no-require-imports */
    const control = controlDb();
    clients.push(control);

    section("The catalogue");
    const category = await control.siteTemplateCategory.create({ data: { key: "dental", name: "Dental clinics" } });
    const template = await control.siteTemplate.create({ data: { key: "nova-dental", name: "Nova Dental Studio", categoryId: category.id } });
    ok("a template with no published version can't be bought", (await thrown(() => cat.templateForNewSite(control, "nova-dental"))).includes("no longer available"));
    const v1 = await cat.addDraftVersion(control, template.id, NOVA_DENTAL, "script:check-sites");
    ok("a draft version is added as version 1", v1.ok && v1.version === 1);
    if (!v1.ok) throw new Error("no version");
    ok("a draft is never offered", (await thrown(() => cat.pinnedVersion(control, v1.versionId, { forNewSite: true }))).includes("no longer available"));
    ok("publishing it works", (await cat.publishVersion(control, v1.versionId)).ok);
    const offered1 = await cat.templateForNewSite(control, "nova-dental");
    ok("a new site gets version 1", offered1.version === 1 && offered1.versionId === v1.versionId);
    ok("a published version can't be published again", !(await cat.publishVersion(control, v1.versionId)).ok);
    const sqlEdit = await thrown(() => control.$executeRawUnsafe(`UPDATE "site_template_versions" SET "spec" = '{}'::jsonb WHERE "id" = '${v1.versionId}'`));
    ok("a published version can't be changed, even in SQL", sqlEdit.includes("cannot be changed"), sqlEdit);
    const backToDraft = await thrown(() => control.$executeRawUnsafe(`UPDATE "site_template_versions" SET "status" = 'DRAFT' WHERE "id" = '${v1.versionId}'`));
    ok("… nor sent back to draft", backToDraft.includes("back to draft"), backToDraft);

    const changed = clone(NOVA_DENTAL) as WebsiteSpec;
    (changed.pages[0].doc.blocks[0].props as { heading: string }).heading = "Version two's heading";
    const v2 = await cat.addDraftVersion(control, template.id, changed, "script:check-sites");
    ok("the next version is 2", v2.ok && v2.version === 2);
    if (!v2.ok) throw new Error("no version 2");
    ok("publishing version 2 works", (await cat.publishVersion(control, v2.versionId)).ok);
    const statuses = await control.siteTemplateVersion.findMany({ where: { templateId: template.id }, orderBy: { version: "asc" }, select: { status: true } });
    ok("… and retires version 1, so one is on offer", statuses.map((x) => x.status).join(",") === "RETIRED,PUBLISHED");
    ok("a new site now gets version 2", (await cat.templateForNewSite(control, "nova-dental")).version === 2);
    ok("a signup still holding version 1 is told the design changed", (await thrown(() => cat.pinnedVersion(control, v1.versionId, { forNewSite: true }))).includes("updated"));
    const kept = await cat.pinnedVersion(control, v1.versionId, { forNewSite: false });
    ok("a site made from version 1 keeps it", kept.version === 1 && (kept.spec.pages[0].doc.blocks[0].props as { heading: string }).heading === NOVA_DENTAL.pages[0].doc.blocks[0].props.heading);
    const revive = await thrown(() => control.$executeRawUnsafe(`UPDATE "site_template_versions" SET "status" = 'PUBLISHED' WHERE "id" = '${v1.versionId}'`));
    ok("a retired version can't be offered again", revive.includes("retired"), revive);

    await control.siteTemplate.update({ where: { id: template.id }, data: { active: false } });
    ok("a template off sale can't be newly bought", (await thrown(() => cat.templateForNewSite(control, "nova-dental"))).includes("no longer available"));
    ok("… and isn't listed", (await cat.offeredCatalogue(control)).every((c) => c.templates.length === 0));
    ok("… but a site made from it keeps its version", (await cat.pinnedVersion(control, v2.versionId, { forNewSite: false })).version === 2);
    await control.siteTemplate.update({ where: { id: template.id }, data: { active: true } });
    await control.siteTemplateCategory.update({ where: { id: category.id }, data: { active: false } });
    ok("a template in a category off sale can't be newly bought", (await thrown(() => cat.templateForNewSite(control, "nova-dental"))).includes("no longer available"));
    await control.siteTemplateCategory.update({ where: { id: category.id }, data: { active: true } });
    ok("an address that isn't a template key is refused before any query", (await thrown(() => cat.templateForNewSite(control, "x'; drop table"))).includes("no longer available"));
    const cards = await cat.catalogueCards(control);
    const card = cards[0]?.templates[0];
    ok("the marketplace card is drawn from the design itself: its colour, heading, button and first cards", card?.accent === "#0369a1" && card.headline === "Version two's heading" && card.action === "Book an appointment" && card.highlights.join() === "Check-ups,Aligners,Kids' dentistry" && card.pages === 3);
    ok("\"Use this design\" signs up for Sites with that design", cat.designSignupHref("nova-dental") === "/signup?product=sites&design=nova-dental");
    const listed = await cat.offeredCatalogue(control);
    ok("the catalogue lists the template at its newest version", listed[0]?.templates[0]?.key === "nova-dental" && listed[0]?.templates[0]?.version === 2);

    section("A workspace's site");
    const wsA = directClient(withDatabase(url, names.a));
    const wsB = directClient(withDatabase(url, names.b));
    clients.push(wsA, wsB);
    const A = wsA as unknown as import("../src/lib/sites/content").SiteDb;
    const B = wsB as unknown as import("../src/lib/sites/content").SiteDb;
    const offered = await cat.templateForNewSite(control, "nova-dental");
    const made = await content.createSiteFromTemplate(A, offered, "user-a");
    ok("the site is made from the template version, pinned", made.template.key === "nova-dental" && made.template.version === 2 && made.draftVersion === 1 && !made.live);
    const again = await content.createSiteFromTemplate(A, offered, "user-a");
    ok("making it again changes nothing", again.id === made.id && (await wsA.site.count()) === 1);

    const edited = clone(made.draft);
    edited.name = "Smile Care Dental";
    const saved = await content.saveDraft(A, edited, 1, "user-a");
    ok("a save from the current copy works", saved.ok && saved.data.draftVersion === 2);
    const stale = await content.saveDraft(A, edited, 1, "user-b");
    ok("a save from an older copy is refused, not merged", !stale.ok && stale.conflict?.draftVersion === 2);
    const broken = clone(edited);
    (broken.pages[0].doc.blocks[0].props as { heading: string }).heading = "";
    const half = await content.saveDraft(A, broken, 2, "user-a");
    ok("a half-written draft can be saved", half.ok);
    const notReady = await content.publishDraft(A, 3, "user-a");
    ok("… but not published", !notReady.ok && !!notReady.issues?.length);
    const fixed = await content.saveDraft(A, edited, 3, "user-a");
    ok("fixed and saved", fixed.ok);
    const wrongCopy = await content.publishDraft(A, 3, "user-a");
    ok("publishing a copy other than the one saved is refused", !wrongCopy.ok && !!wrongCopy.conflict);
    const pub1 = await content.publishDraft(A, 4, "user-a", "First");
    ok("publishing makes revision 1 live", pub1.ok && pub1.data.number === 1 && (await content.liveSpec(A))?.spec.name === "Smile Care Dental");
    const revSql = await thrown(() => wsA.$executeRawUnsafe(`UPDATE "site_revisions" SET "spec" = '{}'::jsonb`));
    ok("a published revision can't be changed, even in SQL", revSql.includes("cannot be changed"), revSql);

    const second = clone(edited);
    second.name = "Smile Care Dental, Baner";
    await content.saveDraft(A, second, 4, "user-a");
    const pub2 = await content.publishDraft(A, 5, "user-a");
    ok("publishing again makes revision 2 live", pub2.ok && pub2.data.number === 2 && (await content.liveSpec(A))?.spec.name === "Smile Care Dental, Baner");
    const back = await content.rollback(A);
    ok("rollback puts revision 1 back live", back.ok && back.data.number === 1 && (await content.liveSpec(A))?.revisionId === (pub1.ok ? pub1.data.revisionId : ""));
    const forward = await content.rollback(A);
    ok("… and rolling back again returns to revision 2", forward.ok && forward.data.number === 2);
    const revisions = await content.listRevisions(A);
    ok("history lists both, newest first, with the live one marked", revisions.map((r) => `${r.number}${r.live ? "*" : ""}`).join(",") === "2*,1");
    const restored = await content.restoreToDraft(A, pub1.ok ? pub1.data.revisionId : "", 5, "user-a");
    const afterRestore = await content.readSite(A);
    ok("restore copies a revision into the draft, and leaves the live site alone", restored.ok && afterRestore?.draft.name === "Smile Care Dental" && (await content.liveSpec(A))?.number === 2);

    section("Two workspaces");
    ok("the second workspace has no site of its own yet", (await content.readSite(B)) === null && (await content.liveSpec(B)) === null);
    ok("… and the first's revisions aren't in its database", (await wsB.siteRevision.count()) === 0);
    const foreign = await content.restoreToDraft(B, pub1.ok ? pub1.data.revisionId : "", 1, "user-b");
    ok("… so it can't restore the first's revision", !foreign.ok);
  } finally {
    for (const c of clients) await c.$disconnect().catch(() => {});
    for (const name of Object.values(names)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.$disconnect();
  }

  console.log(failures ? `\n${failures} check(s) failed.` : "\nAll Sites checks passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
