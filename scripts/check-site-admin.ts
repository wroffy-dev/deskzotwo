/**
 * check:site-admin — the website's own section of the menu (owner, 6 Dec 2026: "what will be the website admin panel
 * that customer will manage the website from? its settings, leads etc.. website should be a separate menu not under
 * marketing").
 *
 *   · the menu: Website is a section of its own under CRM, not inside Marketing — Overview for whoever edits or
 *     publishes, Enquiries and Settings for whoever publishes;
 *   · the enquiry form (src/lib/sites/enquiry-form.ts): what a visitor sends, read and checked the same in the browser
 *     and on the server; the editor's new section, not Pro, kept by Deskzo AI; drawn as a real form with a trap field;
 *   · search engines (Website › Settings): a hidden website says noindex and lists nothing in its sitemap;
 *   · its address (src/lib/sites/host.ts `publicSiteUrl`);
 *
 * The rest builds a scratch workspace database beside the real one, and checks that:
 *   · /enquiry.json on a site's host takes only its own published form's enquiries, from its own origin, as JSON; a
 *     filled trap or a form sent within moments is answered as kept and nothing is;
 *   · an enquiry becomes a lead marked Website, kept once however often it's sent, with the lead it made; to the person
 *     Website › Settings names; a limit per sender;
 *   · Overview, Enquiries and Settings: who may see and change what.
 *
 * Needs DATABASE_URL on a local server (the scratch database is made beside it and dropped at the end, pass or fail).
 *
 *   npm run check:site-admin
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
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

const TAG = "ZZSITE";
const ORIGIN = "http://zzsite.deskzo.test";

// ── Who the code thinks is calling, and the published site it finds ─────────────────────────────

let actor: { id: string; name: string; email: string; role: string } | null = null;
let live: unknown = null;

const load = Module.createRequire(__filename);
const internals = Module as unknown as {
  _load(request: string, parent: unknown, isMain: boolean): unknown;
  _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
};
class UnauthorizedError extends Error {}
const session = {
  requireUser: async () => {
    if (!actor) throw new Error("The check called an action without saying who was calling it.");
    return actor;
  },
  currentUser: async () => actor,
  viewAsContext: async () => null,
  refuseWhileViewingAs: async () => null,
  UnauthorizedError,
};
const navigation = {
  notFound: () => {
    throw new Error("NOT_FOUND_CALLED");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT_CALLED ${to}`);
  },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => "/site",
  useSearchParams: () => new URLSearchParams(),
};
const nextCache = { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn };
const nextHeaders = {
  headers: async () => new Headers({ host: "zzsite.localhost:3000" }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {}, getAll: () => [] }),
};
const liveSite = { findLiveSite: async () => live, siteOrigin: () => ORIGIN };
const byName = new Map<string, unknown>([
  ["next/cache", nextCache],
  ["next/navigation", navigation],
  ["next/headers", nextHeaders],
  ["@/lib/session", session],
  ["@/lib/sites/live-site", liveSite],
]);
const byFile = new Map<string, unknown>([
  [load.resolve("next/cache"), nextCache],
  [load.resolve("next/navigation"), navigation],
  [load.resolve("next/headers"), nextHeaders],
  [load.resolve("../src/lib/session"), session],
  [load.resolve("../src/lib/sites/live-site"), liveSite],
]);
const realLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request.endsWith(".css")) return {};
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
const form = require("../src/lib/sites/enquiry-form") as typeof import("../src/lib/sites/enquiry-form");
const schema = require("../src/lib/sites/studio/schema") as typeof import("../src/lib/sites/studio/schema");
const { STUDIO_TEMPLATES } = require("../src/lib/sites/templates/studio") as typeof import("../src/lib/sites/templates/studio");
/* eslint-enable @typescript-eslint/no-require-imports */

type Doc = import("../src/lib/sites/studio/schema").SiteDoc;

/** The bakery's design with an enquiry form on its first page (and the sample details replaced). */
function docWithForm(extra: Record<string, unknown> = {}, hidden = false): Doc {
  const t = STUDIO_TEMPLATES.find((x) => x.doc.vertical === "bakery")!;
  const doc = structuredClone(t.doc) as Doc;
  doc.pages[0]!.sections.push({ id: "enquiry", type: "enquiryForm", props: { ...schema.SECTIONS.enquiryForm.fresh(), ...extra }, style: {}, ...(hidden ? { hidden: true } : {}) });
  return doc;
}
const bakeryData = () => ({ ...structuredClone(STUDIO_TEMPLATES.find((x) => x.doc.vertical === "bakery")!.data), sample: false });

// ── Without a database ──────────────────────────────────────────────────────────────────────────

async function pure() {
  section("The menu");
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { buildNavigation, navHeadingOf, navGroupIcon } = require("../src/lib/navigation") as typeof import("../src/lib/navigation");
  const { getModuleDefinition } = require("../src/lib/modules") as typeof import("../src/lib/modules");
  /* eslint-enable @typescript-eslint/no-require-imports */
  ok("Website is a section of its own", getModuleDefinition("site")?.navGroup === "Website");
  ok("under CRM, with an icon of its own", navHeadingOf("Website") === "CRM" && navGroupIcon("Website") !== navGroupIcon("Marketing"));
  const both = buildNavigation({ openModules: ["site", "marketing"], permissions: ["site.edit", "site.publish", "marketing.manage"], country: "IN" });
  const web = both.find((s) => s.group === "Website");
  ok("a publisher sees Overview, Business details, Enquiries, Orders, Bookings, Settings and Features, in that order", JSON.stringify(web?.items.map((i) => `${i.label} ${i.href}`)) === JSON.stringify(["Overview /site", "Business details /site/business", "Enquiries /site/enquiries", "Orders /site/orders", "Bookings /site/bookings", "Settings /site/settings", "Features /site/features"]), web);
  ok("…and Marketing has no website link", !both.find((s) => s.group === "Marketing")?.items.some((i) => i.href.startsWith("/site")));
  const order = both.map((s) => s.group);
  ok("it comes after Marketing", order.indexOf("Website") === order.indexOf("Marketing") + 1, order);
  const editor = buildNavigation({ openModules: ["site"], permissions: ["site.edit"], country: "IN" });
  ok("somebody who only edits sees the Overview and Business details", JSON.stringify(editor.find((s) => s.group === "Website")?.items.map((i) => i.href)) === JSON.stringify(["/site", "/site/business"]));
  ok("somebody with neither sees no Website", !buildNavigation({ openModules: ["site"], permissions: [], country: "IN" }).some((s) => s.group === "Website"));

  section("What the form sends");
  ok("not JSON, or not an object, isn't a form", form.readEnquiryBody("nope") === null && form.readEnquiryBody("[1]") === null && form.readEnquiryBody("null") === null);
  const read = form.readEnquiryBody(JSON.stringify({ name: "  Asha  ", phone: " 98765 43210 ", email: " Asha@Example.COM ", message: "Hi\u0007 there", section: "enquiry", page: "/contact/", website: "", shownMs: 5000.7 }))!;
  ok("trimmed, the email lower-cased, control characters dropped", read.name === "Asha" && read.phone === "98765 43210" && read.email === "asha@example.com" && read.message === "Hi there", read);
  ok("the page without its slashes, the time whole", read.page === "contact" && read.section === "enquiry" && read.shownMs === 5000);
  const odd = form.readEnquiryBody(JSON.stringify({ section: "../x y", page: "UPPER/../", shownMs: "soon" }))!;
  ok("a section or page that isn't one is read as nothing", odd.section === "" && odd.page === "" && odd.shownMs === 0, odd);
  const errs = (f: Partial<import("../src/lib/sites/enquiry-form").EnquiryFields>, askMessage = true) => form.enquiryErrors({ name: "", phone: "", email: "", message: "", ...f }, { askMessage });
  ok("a name is needed", !!errs({ phone: "9876543210" }).name);
  ok("a phone or an email is needed", !!errs({ name: "A" }).phone && !errs({ name: "A", email: "a@b.co" }).phone && !errs({ name: "A", phone: "+91 98765-43210" }).phone);
  ok("a phone that isn't one is said so", !!errs({ name: "A", phone: "call me" }).phone && !!errs({ name: "A", phone: "12345" }).phone);
  ok("an email that isn't one is said so", !!errs({ name: "A", email: "asha@" }).email);
  ok("a message too long is said so, when it's asked", !!errs({ name: "A", email: "a@b.co", message: "x".repeat(2001) }).message && !errs({ name: "A", email: "a@b.co", message: "x".repeat(2001) }, false).message);
  ok("the address no page can have", form.ENQUIRY_PATH === "/enquiry.json" && !/^\/[a-z0-9-/]*$/.test(form.ENQUIRY_PATH));

  section("The editor's Enquiry form section");
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { PRO_SECTIONS } = require("../src/lib/sites/studio/editions") as typeof import("../src/lib/sites/studio/editions");
  const { FLOW_SECTIONS } = require("../src/lib/sites/studio/ai") as typeof import("../src/lib/sites/studio/ai");
  const { studioAbilities } = require("../src/lib/sites/catalogue") as typeof import("../src/lib/sites/catalogue");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const def = schema.SECTIONS.enquiryForm;
  ok("one on a page at most, among the Action sections", def.single === true && def.group === "Action");
  ok("in Basic as well as Pro", !PRO_SECTIONS.has("enquiryForm"));
  ok("Deskzo AI may change its words, never take it away", FLOW_SECTIONS.has("enquiryForm"));
  const doc = docWithForm();
  const checked = schema.checkSiteDoc(doc, "publish");
  ok("a site with one passes the publish checks", checked.ok, checked.issues);
  ok("…keeping its settings", JSON.stringify(checked.value.pages[0]!.sections.find((s) => s.id === "enquiry")?.props) === JSON.stringify(def.fresh()), checked.value.pages[0]!.sections.find((s) => s.id === "enquiry"));
  ok("a design with one says it has an enquiry form", studioAbilities(doc).includes("Enquiry form"));

  section("The form, drawn");
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { DemoProvider } = require("../src/components/sites/studio/demo/store") as typeof import("../src/components/sites/studio/demo/store");
  const { SectionView } = require("../src/components/sites/studio/sections") as typeof import("../src/components/sites/studio/sections");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const page = doc.pages[0]!;
  const s = page.sections.find((x) => x.id === "enquiry")!;
  const draw = (mode: "live" | "demo" | "edit", sec = s) =>
    renderHtml(
      createElement(
        DemoProvider,
        { storeKey: "zz", mode, vertical: "bakery", base: "" },
        createElement(SectionView, { c: { doc, data: bakeryData(), page, product: null, mode, base: "", editing: mode === "edit", productBase: "/products" }, s: sec, first: false }),
      ),
    );
  const liveHtml = await draw("live");
  ok("its heading, the fields and the button", /Send us a message/.test(textOf(liveHtml)) && /Your name/.test(liveHtml) && /How can we help\?/.test(liveHtml) && /type="submit"[^>]*>Send</.test(liveHtml), textOf(liveHtml).slice(0, 300));
  ok("a trap field out of reach of people", /name="website"[^>]*tabindex="-1"|tabindex="-1"[^>]*name="website"/i.test(liveHtml) && /aria-hidden="true"[^>]*class="absolute -left-\[10000px\]/.test(liveHtml));
  ok("it says what the details are for", /We use these details only to reply to you\./.test(textOf(liveHtml)));
  ok("in the editor nothing in it can be used", /<fieldset disabled/.test(await draw("edit")));
  const noMessage = await draw("live", { ...s, props: { ...s.props, askMessage: false } });
  ok("without asking what they need, no message box", !/How can we help/.test(noMessage));
  const split = await draw("live", { ...s, style: { layout: "split" } });
  ok("beside the business's phone and email", split.includes(`tel:${bakeryData().business.phone.replace(/\s/g, "")}`) && split.includes(`mailto:${bakeryData().business.email}`), textOf(split).slice(0, 300));

  section("Search engines");
  /* eslint-disable @typescript-eslint/no-require-imports */
  const seo = require("../src/lib/sites/studio/seo") as typeof import("../src/lib/sites/studio/seo");
  const { publicSiteUrl } = require("../src/lib/sites/host") as typeof import("../src/lib/sites/host");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const at = { origin: "https://acme.deskzo.site" };
  const shown = seo.studioMetadata(doc, bakeryData(), page, null, at);
  const hidden = seo.studioMetadata(doc, bakeryData(), page, null, at, { searchHidden: true });
  ok("shown: its pages may be indexed", (shown.robots as { index?: boolean })?.index === true);
  ok("hidden: noindex", (hidden.robots as { index?: boolean })?.index === false);
  ok("hidden: an empty sitemap", /<loc>/.test(seo.studioSitemap(doc, bakeryData(), at, new Date())) && !/<loc>/.test(seo.studioSitemap(doc, bakeryData(), at, new Date(), { searchHidden: true })));

  section("Its address");
  const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
  ok("the workspace's own", publicSiteUrl("acme", "site", env({ SITES_DOMAIN: "deskzo.site", PLATFORM_DOMAIN: "deskzo.com" })) === "https://acme.deskzo.site");
  ok("another website's under it", publicSiteUrl("acme", "bakery", env({ SITES_DOMAIN: "deskzo.site", PLATFORM_DOMAIN: "deskzo.com" })) === "https://bakery.acme.deskzo.site");
  ok("none where Sites is off", publicSiteUrl("acme", "site", env({})) === null);
  ok("on a development server, with its port", publicSiteUrl("acme", "site", env({ SITES_DOMAIN: "localhost", PLATFORM_PORT: "3007" })) === "http://acme.localhost:3007");
}

// ── The scratch database ────────────────────────────────────────────────────────────────────────

async function main() {
  await pure();
  const realUrl = process.env.DATABASE_URL;
  if (!realUrl) throw new Error("DATABASE_URL is not set.");
  const host = new URL(realUrl).hostname;
  const realName = new URL(realUrl).pathname.slice(1);

  section("A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so a scratch database may be made beside it", local, host);
  if (!local) throw new Error("not a local database");
  const scratchName = `${realName}_siteadmin`;
  const scratchUrl = withDatabase(realUrl, scratchName);
  const real = directClient(realUrl, { max: 1 });
  const realBefore = await real.siteEnquiry.count().catch(() => -1);
  const admin = directClient(withDatabase(realUrl, "postgres"), { max: 1 });
  let closeAll: (() => Promise<void>) | null = null;
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${scratchName}"`);
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: scratchUrl }, timeout: 10 * 60 * 1000 });
    ok("built from the migrations", true);
    process.env.DATABASE_URL = scratchUrl;
    process.env.CONTROL_DATABASE_URL = "";
    process.env.SITES_DOMAIN = "deskzo.test";
    process.env.TRUST_PROXY = "1";
    process.env.TRUST_PROXY_HOPS = "1";
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
    /* eslint-enable @typescript-eslint/no-require-imports */
    closeAll = () => db.$disconnect();
    await run(scratchUrl);
  } finally {
    await closeAll?.().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`).catch(() => {});
    const gone = await admin.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint as n from pg_database where datname = '${scratchName}'`);
    ok("the scratch database is dropped", Number(gone[0]?.n ?? 1) === 0);
    await admin.$disconnect();
  }

  section("The real workspace was not touched");
  const realAfter = await real.siteEnquiry.count().catch(() => -1);
  await real.$disconnect();
  ok("its website enquiries are as they were", realAfter === realBefore, { realBefore, realAfter });
  console.log(failures === 0 ? `\nAll ${passes} website admin checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

async function run(scratchUrl: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const store = require("../src/lib/sites/studio/store") as typeof import("../src/lib/sites/studio/store");
  const enquiries = require("../src/lib/sites/enquiries") as typeof import("../src/lib/sites/enquiries");
  const actions = require("../src/actions/site-admin") as typeof import("../src/actions/site-admin");
  const route = require("../src/app/site-public/[slug]/enquiry.json/route") as typeof import("../src/app/site-public/[slug]/enquiry.json/route");
  const { EnquiryList } = require("../src/components/sites/admin/enquiry-list") as typeof import("../src/components/sites/admin/enquiry-list");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const tenant = {
    id: randomUUID(),
    slug: "zzsite",
    name: "zzsite",
    status: "ACTIVE" as const,
    dbUrl: scratchUrl,
    primaryHost: "zzsite.localhost",
    hosts: ["zzsite.localhost"],
    source: "env" as const,
    isDefault: false,
    keyBundleCipher: null,
    country: "IN",
    timezone: "Asia/Kolkata",
    entitlements: { v: 1 as const, all: true, modules: [], seats: null, copilotTokens: null, customDomains: null, plans: [] },
    holdReason: null,
  } as unknown as Tenant;

  const doc = docWithForm();
  const data = bakeryData();
  const liveOf = (d: Doc = doc) => ({ kind: "studio", origin: ORIGIN, tenant, key: "site", searchHidden: false, doc: d, data, revisionId: "r1", number: 1, publishedAt: new Date() });
  let n = 0;
  const visitor = (extra: Record<string, unknown> = {}) => {
    n += 1;
    return { name: `${TAG} Visitor ${n}`, phone: `98765 4${String(n).padStart(4, "0")}`, email: "", message: `Do you make eggless cakes? (${n})`, section: "enquiry", page: "", website: "", shownMs: 8_000, ...extra };
  };
  const post = (body: unknown, opts: { origin?: string | null; type?: string; ip?: string; raw?: string } = {}) => {
    const headers: Record<string, string> = { "content-type": opts.type ?? "application/json", "x-forwarded-for": opts.ip ?? "198.51.100.7" };
    if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
    return route.POST(new Request(`${ORIGIN}/enquiry.json`, { method: "POST", body: opts.raw ?? JSON.stringify(body), headers }), { params: Promise.resolve({ slug: "zzsite" }) });
  };
  const rows = () => db.siteEnquiry.count();

  await runAsTenant(tenant, async () => {
    section("Fixture");
    const user = (key: string, extra: { isSuperAdmin?: boolean; role?: string } = {}) =>
      db.user.create({
        data: { name: `${TAG} ${key}`, email: `${TAG.toLowerCase()}-${key.toLowerCase()}@example.test`, passwordHash: "!", role: extra.role ?? "PROFILE", isSuperAdmin: extra.isSuperAdmin ?? false },
        select: { id: true, name: true, email: true, role: true },
      });
    const owner = await user("Owner", { isSuperAdmin: true, role: "ADMIN" });
    const rep = await user("Rep", { role: "SALES" });
    const t = STUDIO_TEMPLATES.find((x) => x.doc.vertical === "bakery")!;
    await db.site.create({
      data: { key: "site", templateVersionId: "zz-version", templateKey: t.key, templateVersion: 1, draft: doc as object, data: { create: { data: data as object } } },
    });
    const published = await store.publishStudioDraft(db, 1, owner.id);
    ok("an owner, a rep, and a published bakery website with an enquiry form", !!owner.id && !!rep.id && published.ok, published);

    section("Who may come to /enquiry.json");
    live = null;
    ok("a host with no published site: 404", (await post(visitor())).status === 404);
    live = liveOf();
    ok("another website's page: 403", (await post(visitor(), { origin: "https://elsewhere.example" })).status === 403);
    ok("not JSON: 415", (await post(visitor(), { type: "text/plain" })).status === 415);
    ok("JSON that isn't a form: 400", (await post(null, { raw: "{nope" })).status === 400);
    ok("too long: 413", (await post(null, { raw: JSON.stringify({ ...visitor(), message: "x".repeat(9_000) }) })).status === 413);
    ok("a form that isn't on the page: 404", (await post(visitor({ section: "nothere" }))).status === 404 && (await post(visitor({ page: "nothere" }))).status === 404);
    live = liveOf(docWithForm({}, true));
    ok("a hidden one: 404", (await post(visitor())).status === 404);
    live = liveOf();
    ok("nothing was kept for any of them", (await rows()) === 0);

    section("Scripts");
    const trap = await post(visitor({ website: "http://spam.example" }));
    ok("the trap filled: answered as kept", trap.status === 200 && (await trap.json()).ok === true);
    const quick = await post(visitor({ shownMs: 400 }));
    ok("sent within moments: answered as kept", quick.status === 200);
    ok("…and neither is kept, nor made a lead", (await rows()) === 0 && (await db.lead.count()) === 0);

    section("What the visitor is told to fix");
    const bad = await post(visitor({ name: "", phone: "", email: "asha@" }));
    const badBody = await bad.json();
    ok("400 with each field's words", bad.status === 400 && !!badBody.errors?.name && !!badBody.errors?.email, badBody);

    section("An enquiry");
    const first = visitor({ email: "asha@gmail.com" });
    const sent = await post(first);
    ok("200", sent.status === 200 && (await sent.json()).ok === true);
    const kept = await db.siteEnquiry.findMany();
    ok("kept once, for this website and page, with the lead it made", kept.length === 1 && kept[0]!.siteKey === "site" && kept[0]!.sectionId === "enquiry" && kept[0]!.page === "" && kept[0]!.outcome === "created" && !!kept[0]!.leadId, kept);
    ok("the sender's address is never kept, only a digest", !JSON.stringify(kept).includes("198.51.100.7") && (kept[0]?.senderHash.length ?? 0) > 20);
    const lead = await db.lead.findUnique({ where: { id: kept[0]!.leadId! }, select: { source: true, sourceDetail: true, title: true, ownerUserId: true, sourcedByUserId: true } });
    ok("a lead marked Website, through this website", lead?.source === "WEBSITE" && /Website · /.test(lead.sourceDetail ?? "") && lead.sourceDetail!.includes(doc.name), lead);
    ok("titled as a website enquiry, raised by nobody", /^Website enquiry — /.test(lead?.title ?? "") && lead?.sourcedByUserId === null, lead);
    const again = await post(first);
    ok("the same again the same day: 200, and kept once", again.status === 200 && (await rows()) === 1 && (await db.lead.count({ where: { source: "WEBSITE" } })) === 1);
    const quiet = await post(visitor({ message: "should vanish" }), {});
    ok("another from the same visitor is another enquiry", quiet.status === 200 && (await rows()) === 2);
    live = liveOf(docWithForm({ askMessage: false }));
    await post(visitor({ message: "not asked for" }));
    ok("a form that doesn't ask for a message keeps none", (await db.siteEnquiry.findFirst({ orderBy: { receivedAt: "desc" } }))?.message === null);
    live = liveOf();

    section("A limit per sender");
    const ip = "203.0.113.50";
    const answers: number[] = [];
    for (let i = 0; i < 6; i += 1) answers.push((await post(visitor(), { ip })).status);
    ok("five an hour from one address, then 429", JSON.stringify(answers) === JSON.stringify([200, 200, 200, 200, 200, 429]), answers);
    ok("another address isn't held up", (await post(visitor(), { ip: "203.0.113.51" })).status === 200);

    section("Overview, Enquiries and Settings");
    actor = rep;
    const repView = await actions.loadSiteAdmin().catch(() => "refused");
    ok("a rep who neither edits nor publishes gets nothing", repView === null || repView === "refused", repView);
    const repList = await actions.loadSiteEnquiries(undefined, 1).catch(() => ({ ok: false as const, error: "refused" }));
    ok("…nor the enquiries", !repList.ok);
    const repSave = await actions.saveSiteSettings(undefined, { name: "x", enquiryOwnerUserId: null, searchHidden: true }).catch(() => ({ ok: false as const, error: "refused" }));
    ok("…nor may change the settings", !repSave.ok && (await db.site.findUniqueOrThrow({ where: { key: "site" } })).searchHidden === false);

    actor = owner;
    const view = await actions.loadSiteAdmin();
    ok("the owner sees the website: made in the editor, published, at its address", !!view && view.studio && view.published && view.mayPublish && !!view.address?.includes("zzsite.deskzo.test") && view.leadsOn, view);
    const list = await actions.loadSiteEnquiries(undefined, 1);
    ok("…and its enquiries, newest first, with their leads", list.ok && list.data.total === (await rows()) && list.data.rows[0]!.receivedAt >= list.data.rows[list.data.rows.length - 1]!.receivedAt && list.data.rows.some((r) => !!r.lead), list.ok ? list.data.total : list);
    const summary = await actions.loadEnquirySummary(undefined);
    ok("the Overview's counts", !!summary && summary.week === summary.total && summary.total === (await rows()) && summary.latest.length === 5, summary && { week: summary.week, total: summary.total });

    ok("a name too long is refused", !(await actions.saveSiteSettings(undefined, { name: "x".repeat(81), enquiryOwnerUserId: null, searchHidden: false })).ok);
    ok("somebody who doesn't work here can't be chosen", !(await actions.saveSiteSettings(undefined, { name: "", enquiryOwnerUserId: "nobody", searchHidden: false })).ok);
    const saved = await actions.saveSiteSettings(undefined, { name: " Zz Bakery ", enquiryOwnerUserId: rep.id, searchHidden: true });
    const row = await db.site.findUniqueOrThrow({ where: { key: "site" } });
    ok("saved: the name, who enquiries go to, kept out of search", saved.ok && row.name === "Zz Bakery" && row.enquiryOwnerUserId === rep.id && row.searchHidden, row);
    ok("…and written to the audit log", (await db.auditLog.count({ where: { entityType: "Site", entityLabel: { contains: "hidden from search engines" } } })) === 1);

    await post(visitor({ email: "rahul@gmail.com" }), { ip: "203.0.113.60" });
    const toRep = await db.siteEnquiry.findFirst({ where: { email: "rahul@gmail.com" }, select: { leadId: true } });
    const repLead = toRep?.leadId ? await db.lead.findUnique({ where: { id: toRep.leadId }, select: { ownerUserId: true } }) : null;
    ok("the next enquiry's lead goes to the person chosen", repLead?.ownerUserId === rep.id, repLead);

    section("The list, drawn");
    const latest = await enquiries.siteEnquiries("site", 1);
    const html = await renderHtml(createElement(EnquiryList, { rows: latest.rows }));
    const words = textOf(html);
    ok("who, how to reach them, what they said", words.includes(first.name) && html.includes(`tel:${first.phone.replace(/\D/g, "")}`) && html.includes("mailto:asha@gmail.com") && words.includes(first.message), words.slice(0, 300));
    ok("what happened, and a link to the lead", words.includes("Lead made") && /href="\/leads\/[^"]+"/.test(html) && words.includes("Open the lead"));
    ok("from which page", words.includes("From the home page"));
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
