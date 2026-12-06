/**
 * check:site-pictures — the website editor's logo, site icon, uploaded pictures and background pictures (owner, 6 Dec
 * 2026: "logo, image, and other features in elementor have but cant see in our editor").
 *
 *   · a picture may be an uploaded one (`media`), kept by the checks as it is; a logo is never a drawing; the site icon
 *     is only an uploaded picture; a design written before any of this still reads, with them filled in;
 *   · the header shows the logo in each of its three styles, with the name beside it or as its words; the footer too
 *     when asked; a section's background picture is drawn behind it, darkened, with light words over it;
 *   · search engines and link previews: the site icon, the share picture and the logo, at full addresses;
 *
 * The rest builds a scratch workspace database beside the real one, and checks that:
 *   · an upload is kept only if its bytes are a PNG, JPEG, WebP or GIF of 5 MB at most, and the same file twice is one;
 *   · a picture a website uses can't be deleted, and the refusal says where; one nobody uses can;
 *   · only somebody who may edit the website uploads or deletes;
 *   · /media/<id> answers in the editor to people signed in, and on a website's host only for what it has published.
 *
 * Needs DATABASE_URL on a local server (the scratch database is made beside it and dropped at the end, pass or fail).
 *
 *   npm run check:site-pictures
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { createElement, type ReactElement } from "react";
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

const TAG = "ZZPIC";
const ORIGIN = "http://zzpic.deskzo.test";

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
  headers: async () => new Headers({ host: "zzpic.localhost:3000" }),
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

/* eslint-disable @typescript-eslint/no-require-imports */
const schema = require("../src/lib/sites/studio/schema") as typeof import("../src/lib/sites/studio/schema");
const { STUDIO_TEMPLATES } = require("../src/lib/sites/templates/studio") as typeof import("../src/lib/sites/templates/studio");
/* eslint-enable @typescript-eslint/no-require-imports */

type Doc = import("../src/lib/sites/studio/schema").SiteDoc;

const PIC = "c" + "a1b2c3d4e5f6g7h8i9j0k1l2".slice(0, 24);
const PIC2 = "c" + "zz9y8x7w6v5u4t3s2r1q0p9o".slice(0, 24);
const template = (vertical: "bakery" | "clinic" | "store") => STUDIO_TEMPLATES.find((x) => x.doc.vertical === vertical)!;
const bakeryData = () => ({ ...structuredClone(template("bakery").data), sample: false });

/** A design with the logo, icon and a background picture set, as the editor would leave it. */
function dressed(vertical: "bakery" | "clinic" | "store" = "bakery", header: Record<string, unknown> = {}, footer: Record<string, unknown> = {}): Doc {
  const doc = structuredClone(template(vertical).doc) as Doc;
  doc.chrome.header = { ...doc.chrome.header, logo: { media: PIC, alt: "" }, logoSize: "l", showName: true, ...header };
  doc.chrome.footer = { ...doc.chrome.footer, ...footer };
  doc.icon = { media: PIC2, alt: "" };
  return doc;
}

// A real 1 × 1 PNG; anything appended after its end keeps it a PNG with other bytes.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const pngWith = (tag: string) => new Uint8Array(Buffer.concat([PNG, Buffer.from(tag)]));

// ── Without a database ──────────────────────────────────────────────────────────────────────────

async function pure() {
  section("What a picture may be");
  ok("an uploaded picture is kept by its id", JSON.stringify(schema.cleanImage({ media: PIC, alt: "Shop", focus: "top" })) === JSON.stringify({ media: PIC, alt: "Shop", focus: "top" }));
  ok("an id that isn't one is dropped", schema.cleanImage({ media: "../../etc", alt: "" }) === null && schema.cleanImage({ media: "C" + "A".repeat(24), alt: "" }) === null);
  ok("and served at /media/<id>", schema.mediaPath(PIC) === `/media/${PIC}`);
  ok("“media” is an address no page may take", schema.slugProblem("media") !== null && schema.slugProblem("media/x") !== null);

  section("Logo, icon and background in a site's document");
  const old = structuredClone(template("bakery").doc) as Doc;
  delete old.icon;
  delete old.chrome.header.logo;
  delete old.chrome.header.logoSize;
  delete old.chrome.header.showName;
  delete old.chrome.footer.showLogo;
  const read = schema.checkSiteDoc(old, "draft").value;
  ok("a design written before them reads back exactly as it was", isDeepStrictEqual(read, old), read.chrome);
  const cleared = schema.checkSiteDoc(dressed("bakery", { logo: null, logoSize: "l", showName: false }, { showLogo: true }), "draft").value;
  ok("with the logo taken off, its settings go with it", isDeepStrictEqual(cleared.chrome.header, old.chrome.header) && isDeepStrictEqual(cleared.chrome.footer, old.chrome.footer), cleared.chrome);
  const kept = schema.checkSiteDoc(dressed("bakery", { logo: { media: PIC, alt: "anything", focus: "left" } }), "publish");
  ok("a logo is kept, without crop or words of its own", JSON.stringify(kept.value.chrome.header.logo) === JSON.stringify({ media: PIC, alt: "" }) && kept.value.chrome.header.logoSize === "l", kept.value.chrome.header);
  ok("…and the site with it passes the publish checks", kept.ok, kept.issues);
  ok("a logo at an https address is kept", schema.checkSiteDoc(dressed("bakery", { logo: { src: "https://cdn.example.com/logo.png", alt: "" } }), "draft").value.chrome.header.logo?.src === "https://cdn.example.com/logo.png");
  ok("a drawing isn't a logo", schema.checkSiteDoc(dressed("bakery", { logo: { art: "bakery.hero", alt: "" } }), "draft").value.chrome.header.logo == null);
  ok("a logo size that isn't one is Medium (none kept)", schema.checkSiteDoc(dressed("bakery", { logoSize: "huge" }), "draft").value.chrome.header.logoSize === undefined);
  ok("the site icon is kept when it's an uploaded picture", schema.checkSiteDoc(dressed(), "draft").value.icon?.media === PIC2);
  ok("…and dropped when it's an address or a drawing", schema.checkSiteDoc({ ...dressed(), icon: { src: "https://x.example/i.png", alt: "" } }, "draft").value.icon == null && schema.checkSiteDoc({ ...dressed(), icon: { art: "bakery.hero", alt: "" } }, "draft").value.icon == null);
  const st = schema.cleanStyle("hero", { bgImage: { media: PIC, alt: "words", focus: "top" }, overlay: "strong" });
  ok("a section's background picture is kept, with no words, and its overlay", st.bgImage?.media === PIC && st.bgImage.alt === "" && st.bgImage.focus === "top" && st.overlay === "strong", st);
  ok("an overlay without a picture is dropped; one that isn't one too", schema.cleanStyle("hero", { overlay: "strong" }).overlay === undefined && schema.cleanStyle("hero", { bgImage: { media: PIC, alt: "" }, overlay: "pitch" }).overlay === undefined);

  section("Drawn");
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { DemoProvider } = require("../src/components/sites/studio/demo/store") as typeof import("../src/components/sites/studio/demo/store");
  const { SiteHeader, SiteFooter } = require("../src/components/sites/studio/chrome") as typeof import("../src/components/sites/studio/chrome");
  const { SectionView } = require("../src/components/sites/studio/sections") as typeof import("../src/components/sites/studio/sections");
  const { Picture } = require("../src/components/sites/studio/art") as typeof import("../src/components/sites/studio/art");
  const { toneVars } = require("../src/components/sites/studio/style") as typeof import("../src/components/sites/studio/style");
  /* eslint-enable @typescript-eslint/no-require-imports */
  ok("an uploaded picture is an <img> at /media/<id>", (await renderHtml(createElement(Picture, { image: { media: PIC, alt: "Our shop" }, className: "h-1" }))).includes(`src="/media/${PIC}"`));
  const draw = async (doc: Doc, el: (c: import("../src/components/sites/studio/ui").Ctx) => ReactElement) => {
    const vertical = doc.vertical;
    const c = { doc: schema.checkSiteDoc(doc, "draft").value, data: { ...structuredClone(template(vertical).data), sample: false }, page: doc.pages[0]!, product: null, mode: "live" as const, base: "", editing: false, productBase: "/products" };
    return await renderHtml(createElement(DemoProvider, { storeKey: "zz", mode: "live", vertical, base: "" }, el(c)));
  };
  for (const v of ["bakery", "clinic", "store"] as const) {
    const named = await draw(dressed(v), (c) => createElement(SiteHeader, { c }));
    const name = template(v).doc.name;
    ok(`${v}: the logo is in the header, the name beside it`, named.includes(`src="/media/${PIC}"`) && named.includes('alt=""') && named.includes(name.replace(/&/g, "&amp;")));
    const alone = await draw(dressed(v, { showName: false }), (c) => createElement(SiteHeader, { c }));
    ok(`${v}: without the name, the logo's words are the name`, alone.includes(`alt="${name.replace(/&/g, "&amp;").replace(/'/g, "&#x27;")}"`), alone.slice(0, 400));
  }
  ok("with no logo, the header is as it was", !(await draw(structuredClone(template("bakery").doc) as Doc, (c) => createElement(SiteHeader, { c }))).includes("/media/"));
  ok("the footer shows the logo only when asked", !(await draw(dressed(), (c) => createElement(SiteFooter, { c }))).includes("/media/") && (await draw(dressed("bakery", {}, { showLogo: true }), (c) => createElement(SiteFooter, { c }))).includes(`src="/media/${PIC}"`));
  const doc = dressed();
  const s = { ...doc.pages[0]!.sections[0]!, style: { bgImage: { media: PIC, alt: "" }, overlay: "strong" as const } };
  const html = await draw(doc, (c) => createElement(SectionView, { c, s, first: false }));
  ok("a section's background picture is drawn behind it, hidden from screen readers", html.includes('aria-hidden="true"') && html.includes(`src="/media/${PIC}"`) && html.includes("rgba(0, 0, 0, 0.65)"));
  const vars = toneVars(doc, { bgImage: { media: PIC, alt: "" } }) as Record<string, string>;
  ok("…with light words over it; none darkening keeps the section's colours", vars["--s-fg"] === "#ffffff" && (toneVars(doc, { bgImage: { media: PIC, alt: "" }, overlay: "none" }) as Record<string, string>)["--s-fg"] === doc.tokens.colors.text);

  section("Search engines and link previews");
  /* eslint-disable @typescript-eslint/no-require-imports */
  const seo = require("../src/lib/sites/studio/seo") as typeof import("../src/lib/sites/studio/seo");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const at = { origin: ORIGIN };
  const checked = schema.checkSiteDoc(dressed(), "draft").value;
  const meta = seo.studioMetadata(checked, bakeryData(), checked.pages[0]!, null, at);
  ok("the site icon is the browser tab's", JSON.stringify(meta.icons) === JSON.stringify({ icon: [{ url: `/media/${PIC2}` }], apple: [{ url: `/media/${PIC2}` }] }), meta.icons);
  ok("no icon: none at all, never Deskzo's", JSON.stringify(seo.studioMetadata(schema.checkSiteDoc(template("bakery").doc, "draft").value, bakeryData(), template("bakery").doc.pages[0]!, null, at).icons) === "[]");
  const og = (meta.openGraph as { images?: { url: string }[] } | undefined)?.images?.[0]?.url;
  ok("a link to the page shows a picture of the business, at its full address", og === `${ORIGIN}/media/${PIC}`, og);
  const ld = seo.studioJsonLd(checked, bakeryData(), checked.pages[0]!, null, at);
  ok("the business's structured data has its logo", (ld[0] as { logo?: string }).logo === `${ORIGIN}/media/${PIC}`, ld[0]);
  ok("a drawing is never offered as the business's picture", seo.pictureUrl(ORIGIN, { art: "bakery.hero", alt: "" }) === null && seo.pictureUrl(ORIGIN, { src: "https://x.example/a.jpg", alt: "" }) === "https://x.example/a.jpg");
}

// ── With a scratch database ─────────────────────────────────────────────────────────────────────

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
  const scratchName = `${realName}_sitepics`;
  const scratchUrl = withDatabase(realUrl, scratchName);
  const real = directClient(realUrl, { max: 1 });
  const realBefore = await real.sitePicture.count().catch(() => -1);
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
  const realAfter = await real.sitePicture.count().catch(() => -1);
  await real.$disconnect();
  ok("its website pictures are as they were", realAfter === realBefore, { realBefore, realAfter });
  console.log(failures === 0 ? `\nAll ${passes} website picture checks passed.\n` : `\n${failures} check(s) FAILED (${passes} passed).\n`);
  process.exit(failures === 0 ? 0 : 1);
}

type Tenant = Parameters<typeof import("../src/lib/tenancy/resolve").runAsTenant>[0];

async function run(scratchUrl: string) {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
  const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
  const store = require("../src/lib/sites/studio/store") as typeof import("../src/lib/sites/studio/store");
  const pictures = require("../src/lib/sites/pictures") as typeof import("../src/lib/sites/pictures");
  const actions = require("../src/actions/site-pictures") as typeof import("../src/actions/site-pictures");
  const editorRoute = require("../src/app/media/[id]/route") as typeof import("../src/app/media/[id]/route");
  const publicRoute = require("../src/app/site-public/[slug]/media/[id]/route") as typeof import("../src/app/site-public/[slug]/media/[id]/route");
  /* eslint-enable @typescript-eslint/no-require-imports */

  const tenant = {
    id: randomUUID(),
    slug: "zzpic",
    name: "zzpic",
    status: "ACTIVE" as const,
    dbUrl: scratchUrl,
    primaryHost: "zzpic.localhost",
    hosts: ["zzpic.localhost"],
    source: "env" as const,
    isDefault: false,
    keyBundleCipher: null,
    country: "IN",
    timezone: "Asia/Kolkata",
    entitlements: { v: 1 as const, all: true, modules: [], seats: null, copilotTokens: null, customDomains: null, plans: [] },
    holdReason: null,
  } as unknown as Tenant;

  const upload = (bytes: Uint8Array, name = "Shop front.png") => {
    const form = new FormData();
    form.set("file", new File([bytes], name, { type: "image/png" }));
    return actions.uploadSitePicture(form);
  };
  const fromEditor = (id: string) => editorRoute.GET(new Request(`http://zzpic.localhost/media/${id}`), { params: Promise.resolve({ id }) });
  const fromSite = (id: string) => publicRoute.GET(new Request(`${ORIGIN}/media/${id}`), { params: Promise.resolve({ slug: "zzpic", id }) });

  await runAsTenant(tenant, async () => {
    section("Fixture");
    const user = (key: string, extra: { isSuperAdmin?: boolean; role?: string } = {}) =>
      db.user.create({
        data: { name: `${TAG} ${key}`, email: `${TAG.toLowerCase()}-${key.toLowerCase()}@example.test`, passwordHash: "!", role: extra.role ?? "PROFILE", isSuperAdmin: extra.isSuperAdmin ?? false },
        select: { id: true, name: true, email: true, role: true },
      });
    const owner = await user("Owner", { isSuperAdmin: true, role: "ADMIN" });
    const rep = await user("Rep", { role: "SALES" });
    ok("an owner and a rep", !!owner.id && !!rep.id);

    section("Uploading");
    actor = rep;
    const refused = await upload(pngWith("rep"));
    ok("somebody who can't edit the website can't upload", !refused.ok);
    actor = owner;
    const first = await upload(pngWith("one"), "Shop_front-2026.png");
    ok("a PNG is kept, its size read from its bytes", first.ok && first.data.row.mime === "image/png" && first.data.row.width === 1 && first.data.row.height === 1 && !first.data.duplicate, first);
    const id = first.ok ? first.data.row.id : "";
    ok("…named as it was, its words from its name, at /media/<id>", first.ok && first.data.row.filename === "Shop_front-2026.png" && first.data.row.alt === "Shop front 2026" && first.data.row.url === `/media/${id}` && schema.PICTURE_ID.test(id), first.ok ? first.data.row : first);
    const again = await upload(pngWith("one"), "copy.png");
    ok("the same file again is the same picture", again.ok && again.data.duplicate && again.data.row.id === id && (await db.sitePicture.count()) === 1);
    const svg = await upload(new Uint8Array(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), "logo.svg");
    ok("an SVG is refused (it can carry script)", !svg.ok && /PNG, JPEG, WebP or GIF/.test(svg.error), svg);
    const fake = await upload(new Uint8Array(Buffer.from("GIF89 not really a picture at all")), "fake.gif");
    ok("a file named as a picture that isn't one is refused", !fake.ok);
    const big = await upload(new Uint8Array(Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)])), "huge.png");
    ok("one larger than 5 MB is refused", !big.ok && /5 MB/.test(big.error), big);
    const second = await upload(pngWith("two"), "Team.png");
    const id2 = second.ok ? second.data.row.id : "";
    const list = await actions.loadSitePictures({});
    ok("the library lists them, newest first", list.ok && list.data.total === 2 && list.data.rows[0]?.id === id2 && list.data.rows[1]?.id === id, list);
    const described = await actions.describeSitePicture(id, "Our shop on MG Road");
    ok("what a picture shows can be changed", described.ok && described.data.alt === "Our shop on MG Road");

    section("Served");
    actor = null;
    ok("in the editor, not to somebody signed out", (await fromEditor(id)).status === 404);
    actor = owner;
    const shown = await fromEditor(id);
    const body = Buffer.from(await shown.arrayBuffer());
    ok("in the editor, to somebody signed in: the file, as kept", shown.status === 200 && body.equals(Buffer.from(pngWith("one"))) && shown.headers.get("content-type") === "image/png");
    ok("…never sniffed, never run, cached privately", shown.headers.get("x-content-type-options") === "nosniff" && shown.headers.get("content-security-policy") === "default-src 'none'; sandbox" && (shown.headers.get("cache-control") ?? "").startsWith("private"));
    ok("an id that isn't one: 404", (await fromEditor("../../etc/passwd")).status === 404 && (await fromEditor(PIC)).status === 404);

    const t = template("bakery");
    const doc = structuredClone(t.doc) as Doc;
    doc.chrome.header = { ...doc.chrome.header, logo: { media: id, alt: "" } };
    await db.site.create({ data: { key: "site", templateVersionId: "zz-version", templateKey: t.key, templateVersion: 1, draft: doc as object, data: { create: { data: bakeryData() as object } } } });
    live = null;
    ok("on a website's host before it's published: 404", (await fromSite(id)).status === 404);
    const published = await store.publishStudioDraft(db, 1, owner.id);
    ok("published with the logo", published.ok, published);
    const liveNow = await store.liveStudio(db, "site");
    live = { kind: "studio", origin: ORIGIN, tenant, key: "site", searchHidden: false, ...liveNow };
    const pub = await fromSite(id);
    ok("on the website's host once it's published: the file, cacheable for good", pub.status === 200 && (pub.headers.get("cache-control") ?? "").includes("immutable") && pub.headers.get("content-security-policy") === "default-src 'none'; sandbox");
    ok("…but not a picture it doesn't use, though it's the workspace's", (await fromSite(id2)).status === 404);

    section("Deleting");
    const inUse = await actions.deleteSitePicture(id);
    ok("a picture a website uses can't be deleted, and the refusal says where", !inUse.ok && inUse.error.includes(doc.name) && (await db.sitePicture.count()) === 2, inUse);
    ok("…found in its draft, its published version or its business details", JSON.stringify(await pictures.pictureUses(db, id)) === JSON.stringify(["site"]) && (await pictures.pictureUses(db, id2)).length === 0);
    actor = rep;
    ok("somebody who can't edit the website can't delete", !(await actions.deleteSitePicture(id2)).ok);
    actor = owner;
    const gone = await actions.deleteSitePicture(id2);
    ok("one nobody uses is deleted", gone.ok && (await db.sitePicture.count()) === 1 && (await fromEditor(id2)).status === 404);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
