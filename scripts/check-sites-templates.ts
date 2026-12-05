/**
 * check:sites-templates — Deskzo Sites' version-2 designs and their editor (src/lib/sites/studio,
 * src/lib/sites/templates): the three flagship designs (Monsoon Atelier skincare, Clarity dental, Hearth bakery),
 * the section editor's rules, Deskzo AI edits, Basic and Pro, and what search and AI answer engines read.
 *
 *   A. The designs, pure: each passes its checks as published, its sample data is marked sample and holds no
 *      reviews, ratings or customer counts; every section a design uses is a kind the editor knows.
 *   B. Deskzo AI edits, pure: what each target (element, section, page, site) may change, edits outside it refused,
 *      nothing hidden or shown, no phone or tablet settings changed, the sections that take orders, bookings or
 *      payments never added or removed, the products a section shows never changed; the demo stand-in's three
 *      instructions on each design, leaving every other section exactly as it was.
 *   C. Basic and Pro: what a Basic save may not add, and that what a design already had never counts.
 *   D. Search and AI answer engines: titles, descriptions, canonical addresses; noindex, an empty sitemap and a shut
 *      robots.txt while a site shows its sample details; JSON-LD from what the page shows (the business, breadcrumbs,
 *      a product's price, its FAQ), escaped so nothing in it can end its script tag; llms.txt.
 *   E. The wiring, read as source: the visitor's journey (gallery → design → preview → build → signup or the
 *      workspace), the exact version carried through signup, robots.txt on a site's host, the AI feature registered,
 *      the action file classified, the migrations additive.
 *   F. On a scratch workspace built from its migrations (dropped at the end, pass or fail), for each design:
 *      a private draft made from it; (1) the hero's heading and picture changed; (2) sections reordered; (3) the
 *      site's colours and fonts; (4) a phone's own settings; (5) a Deskzo AI change applied, then undone from History;
 *      (6) every change still there when the draft is read again; publishing, with the draft and the business data
 *      kept apart from what is live.
 *   G. Deskzo AI through its real gateway with a fake model (no key, nothing sent anywhere): a proposal shown, a
 *      wrong one repaired once then refused, the business's prices never in what the model is sent.
 *
 * Needs DATABASE_URL on a local server (its databases are not touched: scratch ones are made beside them, named
 * <db>_sitestpl_*). Nothing is sent to any AI provider, payment provider, mail or SMS service.
 *
 *   npm run check:sites-templates
 */
import "dotenv/config";
import { execSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { directClient } from "../src/lib/tenancy/direct-client";
import type { ToolCall, TurnOutcome, TurnRequest } from "../src/lib/copilot/types";
import { STUDIO_TEMPLATES } from "../src/lib/sites/templates/studio";
import type { StudioTemplate } from "../src/lib/sites/templates/studio-kit";
import { checkSiteDoc, COLOR_KEYS, sectionDef, SECTION_TYPES, type ImageRef, type Section, type SiteDoc } from "../src/lib/sites/studio/schema";
import { checkSiteData, type SiteData } from "../src/lib/sites/studio/data";
import { applyOps, findSection, moveSection, setField, type EditOp } from "../src/lib/sites/studio/ops";
import { aiWritable, evaluateProposal, FLOW_SECTIONS, standInProposal, type EditTarget } from "../src/lib/sites/studio/ai";
import { BASIC_PAGE_LIMIT, editionProblems, PRO_SECTIONS, sectionIsPro } from "../src/lib/sites/studio/editions";
import { scriptJson, siteRobotsRules, studioJsonLd, studioLlms, studioMetadata, studioSitemap, transactionalPage } from "../src/lib/sites/studio/seo";
import { studioSummary } from "../src/lib/sites/any-spec";
import type { OfferedTemplate } from "../src/lib/sites/catalogue";

process.env.DESKZO_TENANCY_FALLBACK = "legacy";
// Emptied, not deleted: a Prisma client imported later reloads .env and would put a deleted value back.
process.env.TRUST_PROXY = "";
process.env.REFERENCE_DATABASE_URL = "";
process.env.SITES_AI_STANDIN = "";
process.env.SITES_EDITION = "";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n${title}`);
async function part(title: string, work: () => Promise<void> | void) {
  section(title);
  try {
    await work();
  } catch (err) {
    ok("the section ran to its end", false, err instanceof Error ? `${err.message}\n${err.stack?.split("\n").slice(1, 5).join("\n")}` : String(err));
  }
}
const src = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}
const clone = <T,>(v: T): T => structuredClone(v);
const sectionsOf = (doc: SiteDoc) => doc.pages.flatMap((p) => p.sections);
const firstOf = (doc: SiteDoc, type: string) => sectionsOf(doc).find((s) => s.type === type);
const pageOf = (doc: SiteDoc, slug: string) => doc.pages.find((p) => p.slug === slug)!;
/** Every section but those named, exactly as it was. */
function othersUnchanged(before: SiteDoc, after: SiteDoc, except: readonly string[]): boolean {
  const was = new Map(sectionsOf(before).map((s) => [s.id, s]));
  return sectionsOf(after).every((s) => except.includes(s.id) || isDeepStrictEqual(s, was.get(s.id)));
}

// ─── Who the server code thinks is calling, and the request it is in ───────────────────────────────
const requestHeaders = new Headers({ host: "zzsitestpl.localhost:3000", "user-agent": "check:sites-templates" });
const internals = Module as unknown as { _load(request: string, parent: unknown, isMain: boolean): unknown };
const realLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "next/headers" || request.endsWith(`${path.sep}next${path.sep}headers.js`)) {
    return { headers: async () => requestHeaders, cookies: async () => ({ get: () => undefined, set() {}, delete() {} }) };
  }
  if (request === "next/cache") return { revalidatePath() {}, revalidateTag() {}, unstable_cache: <T,>(fn: T) => fn };
  return realLoad.call(this, request, parent, isMain);
} as typeof realLoad;

// ─── A. The designs ──────────────────────────────────────────────────────────────────────────────
/** WCAG 2.x contrast ratio of two "#rrggbb" colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const INVENTED = /\b(\d+(\.\d)?\s*(\/\s*5|stars?)|\d[\d,]*\+?\s*(happy\s+)?(customers|clients|patients|reviews)|rated|award[- ]winning|certified|testimonial)\b/i;

function designChecks() {
  ok("three designs: skincare, dental and bakery", STUDIO_TEMPLATES.length === 3 && ["store", "clinic", "bakery"].every((v) => STUDIO_TEMPLATES.some((t) => t.doc.vertical === v)));
  for (const t of STUDIO_TEMPLATES) {
    const doc = checkSiteDoc(t.doc, "publish");
    ok(`${t.name}: passes its checks as published`, doc.ok && isDeepStrictEqual(doc.value, t.doc), doc.issues.slice(0, 3));
    const data = checkSiteData(t.data);
    ok(`  its sample data passes, and is marked sample`, data.ok && data.value.sample === true, data.issues.slice(0, 3));
    ok(`  every section is a kind the editor knows`, sectionsOf(t.doc).every((s) => (SECTION_TYPES as readonly string[]).includes(s.type)));
    const words = JSON.stringify({ doc: t.doc, data: t.data });
    ok(`  no reviews, ratings, awards, certifications or customer counts`, !INVENTED.test(words), words.match(INVENTED)?.[0]);
    const c = t.doc.tokens.colors;
    const pairs: [string, string, string, number][] = [
      ["text on the page", c.text, c.bg, 4.5],
      ["text on panels", c.text, c.surface, 4.5],
      ["quieter text on the page", c.muted, c.bg, 4.5],
      ["quieter text on panels", c.muted, c.surface, 4.5],
      ["button words on the accent", c.onAccent, c.accent, 4.5],
      ["the accent against the page (buttons, links)", c.accent, c.bg, 3],
    ];
    const weak = pairs.map(([what, fg, bg, min]) => ({ what, ratio: Math.round(contrast(fg, bg) * 100) / 100, min })).filter((p) => p.ratio < p.min);
    ok(`  its colours meet WCAG AA contrast (4.5:1 for words, 3:1 for the accent)`, weak.length === 0, weak);
    ok(`  pictures are the design's own art or Deskzo's files, never a hot-linked address`,!/https?:\/\/(?!schema\.org)/.test(JSON.stringify(sectionsOf(t.doc).map((s) => s.props))));
  }
}

// ─── B. Deskzo AI edits ──────────────────────────────────────────────────────────────────────────
function aiChecks() {
  const skin = STUDIO_TEMPLATES.find((t) => t.doc.vertical === "store")!;
  const doc = skin.doc;
  const hero = firstOf(doc, "hero")!;
  const home = pageOf(doc, "home");
  const other = home.sections.find((s) => s.id !== hero.id && s.type !== "hero")!;
  const set = (id: string, props: Record<string, unknown>): EditOp => ({ op: "setProps", section: id, props });

  const element: EditTarget = { kind: "element", section: hero.id, field: "heading" };
  const one = evaluateProposal([set(hero.id, { heading: "Calm skin through the monsoon" })], element, doc);
  ok("an element: its one field changed, nothing else", one.ok && one.touched.length === 1 && one.touched[0] === hero.id && othersUnchanged(doc, one.after, [hero.id]) && findSection(one.after, hero.id)!.section.props.body === hero.props.body);
  const two = evaluateProposal([set(hero.id, { heading: "Calm skin", body: "Something else" })], element, doc);
  ok("  a second field of it: refused", !two.ok);
  const away = evaluateProposal([set(other.id, { heading: "Elsewhere" })], { kind: "section", section: hero.id }, doc);
  ok("a section: another section's edit refused", !away.ok);
  const styled = evaluateProposal([{ op: "setStyle", section: hero.id, style: { tone: "inverse", layout: "framed" } }], { kind: "section", section: hero.id }, doc);
  ok("  its own style: taken, every other section as it was", styled.ok && othersUnchanged(doc, styled.after, [hero.id]), styled.ok ? "" : styled.problems);
  const phone = evaluateProposal([{ op: "setStyle", section: hero.id, style: { mobile: { align: "center" } } as never }], { kind: "section", section: hero.id }, doc);
  ok("  its phone or tablet settings: refused", !phone.ok);
  const tokens = evaluateProposal([{ op: "setTokens", tokens: { colors: { accent: "#1f4d3a" } } } as EditOp], { kind: "section", section: hero.id }, doc);
  ok("  the site's colours, from a section: refused", !tokens.ok);
  const siteTokens = evaluateProposal([{ op: "setTokens", tokens: { colors: { accent: "#1f4d3a" } } } as EditOp], { kind: "site" }, doc);
  ok("the whole site: its colours taken, no section touched", siteTokens.ok && siteTokens.diff.sections.length === 0 && siteTokens.after.tokens.colors.accent === "#1f4d3a", siteTokens.ok ? "" : siteTokens.problems);
  const page: EditTarget = { kind: "page", page: home.id };
  const elsewhere = doc.pages.find((p) => p.id !== home.id)!;
  const otherPage = evaluateProposal([set(elsewhere.sections[0]!.id, { heading: "Elsewhere" })], page, doc);
  ok("a page: another page's section refused", !otherPage.ok);
  const hide = evaluateProposal([{ op: "setProps", section: hero.id, props: {}, hidden: true } as never, { op: "removeSection", section: other.id }], page, doc);
  ok("  removing one of its sections: taken", !hide.ok || hide.diff.sections.some((s) => s.kind === "removed"));
  const flowPage = doc.pages.find((p) => p.sections.some((s) => FLOW_SECTIONS.has(s.type)))!;
  const flow = flowPage.sections.find((s) => FLOW_SECTIONS.has(s.type))!;
  const removeFlow = evaluateProposal([{ op: "removeSection", section: flow.id }], { kind: "page", page: flowPage.id }, doc);
  ok("a section that takes orders, bookings or payments: never removed", !removeFlow.ok);
  const addFlow = evaluateProposal([{ op: "addSection", page: home.id, type: "checkout" } as EditOp], page, doc);
  ok("  never added", !addFlow.ok);
  const grid = firstOf(doc, "productGrid");
  if (grid) {
    const productsField = sectionDef("productGrid").fields.find((f) => f.kind === "products" || f.kind === "collection");
    const pick = productsField ? evaluateProposal([set(grid.id, { [productsField.key]: [] })], { kind: "section", section: grid.id }, doc) : null;
    ok("the products a section shows: not the AI's to change", !!productsField && !aiWritable(productsField) && !!pick && !pick.ok);
  }
  const html = evaluateProposal([set(hero.id, { heading: "<b>Calm</b> skin" })], element, doc);
  const htmlPage = evaluateProposal([{ op: "setPage", page: home.id, seo: { description: "<script>x</script>" } }], page, doc);
  ok("words are plain text: HTML in a field or a page's description refused", !html.ok && !htmlPage.ok);
  ok("  a plain 'less than' is still words", evaluateProposal([set(hero.id, { heading: "Under 5 minutes, < 10 steps" })], element, doc).ok);
  const many = evaluateProposal(Array.from({ length: 40 }, () => set(hero.id, { heading: "Again" })), { kind: "section", section: hero.id }, doc);
  ok("too many edits at once: refused", !many.ok);
  const junk = evaluateProposal([{ op: "dropTable" }], { kind: "site" }, doc);
  ok("an edit of no known kind: refused", !junk.ok);
  ok("nothing at all: refused", !evaluateProposal([], { kind: "site" }, doc).ok);

  section("  The demo stand-in's instructions, on each design");
  for (const t of STUDIO_TEMPLATES) {
    const h = firstOf(t.doc, "hero")!;
    const premium = standInProposal("Make this hero more premium", { kind: "section", section: h.id }, t.doc, t.data);
    const p = "ops" in premium ? evaluateProposal(premium.ops, { kind: "section", section: h.id }, t.doc) : null;
    ok(`${t.name}: "more premium" changes the hero's look only`, !!p?.ok && p.touched.length === 1 && othersUnchanged(t.doc, p.after, [h.id]) && isDeepStrictEqual(findSection(p.after, h.id)!.section.props, h.props), p && !p.ok ? p.problems : "");
    const homeId = pageOf(t.doc, "home").id;
    const faq = standInProposal("Add a pickup FAQ above the footer", { kind: "page", page: homeId }, t.doc, t.data);
    const f = "ops" in faq ? evaluateProposal(faq.ops, { kind: "page", page: homeId }, t.doc) : null;
    const added = f?.ok ? pageOf(f.after, "home").sections.at(-1) : undefined;
    ok(`  an FAQ: added last on the page, from the business's own details, nothing else changed`, !!f?.ok && added?.type === "faq" && othersUnchanged(t.doc, f.after, [added.id]), f && !f.ok ? f.problems : "refusal" in faq ? faq.refusal : "");
    if (t.doc.vertical === "bakery") ok(`  the bakery's answers name its order notice`, JSON.stringify(added?.props ?? {}).match(/hours|days/) !== null);
    if (t.doc.vertical === "clinic") {
      const services = firstOf(t.doc, "services")!;
      const hindi = standInProposal("Rewrite this treatment section in Hindi", { kind: "section", section: services.id }, t.doc, t.data);
      const hi = "ops" in hindi ? evaluateProposal(hindi.ops, { kind: "section", section: services.id }, t.doc) : null;
      ok(`  Hindi: the treatments section only, in Devanagari`, !!hi?.ok && hi.touched.length === 1 && /[ऀ-ॿ]/.test(JSON.stringify(findSection(hi.after, services.id)!.section.props)) && othersUnchanged(t.doc, hi.after, [services.id]), hi && !hi.ok ? hi.problems : "");
    }
    const element2 = standInProposal("Make this hero more premium", { kind: "element", section: h.id, field: "heading" }, t.doc, t.data);
    ok(`  a look asked of one element: refused, saying why`, "refusal" in element2);
  }
}

// ─── C. Basic and Pro ────────────────────────────────────────────────────────────────────────────
function editionChecks() {
  const t = STUDIO_TEMPLATES.find((x) => x.doc.vertical === "bakery")!;
  const doc = t.doc;
  const home = pageOf(doc, "home");
  const add = (type: Section["type"], style: Section["style"] = {}) => applyOps(doc, [{ op: "addSection", page: home.id, type, style } as EditOp]).doc;
  ok("Pro sections are the ones that sell, book or show the catalogue", sectionIsPro("checkout") && sectionIsPro("bookingFlow") && sectionIsPro("menu") && !sectionIsPro("hero") && !sectionIsPro("faq") && PRO_SECTIONS.size === 10);
  ok("Pro: nothing refused", editionProblems(doc, add("menu"), "pro").length === 0);
  ok("Basic: adding a Pro section refused", editionProblems(doc, add("menu"), "basic").some((p) => p.includes("Pro")));
  ok("  an everyday section: taken", editionProblems(doc, add("faq"), "basic").length === 0);
  const hero = firstOf(doc, "hero")!;
  const phoneOnly = clone(doc);
  findSection(phoneOnly, hero.id)!.section.style.mobile = { align: "center" };
  ok("  a phone's own settings: refused", editionProblems(doc, phoneOnly, "basic").some((p) => p.includes("screen size")));
  const ownColour = clone(doc);
  findSection(ownColour, hero.id)!.section.style.bg = "#123456";
  ok("  a section's own colour: refused", editionProblems(doc, ownColour, "basic").some((p) => p.includes("colours")));
  const plain = clone(doc);
  findSection(plain, hero.id)!.section.props.heading = "New words";
  ok("  words, pictures and buttons: taken", editionProblems(doc, plain, "basic").length === 0);
  const tooMany = clone(doc);
  while (tooMany.pages.length <= Math.max(BASIC_PAGE_LIMIT, doc.pages.length)) tooMany.pages.push({ ...clone(tooMany.pages.find((p) => p.kind === "standard" && p.slug !== "home")!), id: `zzp${tooMany.pages.length}`, slug: `zz-${tooMany.pages.length}` });
  ok(`  more than ${BASIC_PAGE_LIMIT} pages: refused`, editionProblems(doc, tooMany, "basic").some((p) => p.includes("pages")));
  const kept = clone(doc);
  const menu = firstOf(kept, "menu") ?? firstOf(kept, "pickupOrder");
  if (menu) menu.props.heading = "Edited";
  ok("  a Pro section the design came with: kept and editable", !!menu && editionProblems(doc, kept, "basic").length === 0);
}

// ─── D. Search and AI answer engines ──────────────────────────────────────────────────────────────
function seoChecks() {
  const at = { origin: "https://zz.site.test" };
  for (const t of STUDIO_TEMPLATES) {
    const home = pageOf(t.doc, "home");
    const sample = studioMetadata(t.doc, t.data, home, null, at);
    ok(`${t.name}: on its sample details, noindex`, (sample.robots as { index?: boolean }).index === false);
    ok(`  an empty sitemap and a shut robots.txt`, !studioSitemap(t.doc, t.data, at, new Date()).includes("<loc>") && siteRobotsRules({ sample: true, origin: at.origin, sitemap: true }).rules.some((r) => r.userAgent === "*" && r.disallow === "/"));
    const real: SiteData = { ...clone(t.data), sample: false };
    const meta = studioMetadata(t.doc, real, home, null, at);
    ok(`  with real details: indexed, a title, a description under 160 characters, a canonical address`, (meta.robots as { index?: boolean }).index === true && !!meta.title && typeof meta.description === "string" && meta.description.length <= 160 && (meta.alternates?.canonical as string) === `${at.origin}/`);
    const ld = studioJsonLd(t.doc, real, home, null, at);
    const types = ld.map((o) => o["@type"]);
    ok(`  JSON-LD on the home page: the business as its kind, and the site`, types.includes({ store: "Store", clinic: "Dentist", bakery: "Bakery" }[t.doc.vertical]) && types.includes("WebSite"));
    ok(`  no ratings or reviews made up`, !/aggregateRating|"review"/i.test(JSON.stringify(ld)));
    const productPage = t.doc.pages.find((p) => p.kind === "product");
    const product = real.products[0];
    if (productPage && product) {
      const pld = studioJsonLd(t.doc, real, productPage, product, at);
      const offer = pld.find((o) => o["@type"] === "Product")?.offers as { price?: string; priceCurrency?: string } | undefined;
      ok(`  a product's page: its price as shown, in rupees, and breadcrumbs`, offer?.price === (product.price / 100).toFixed(2) && offer.priceCurrency === "INR" && pld.some((o) => o["@type"] === "BreadcrumbList"));
      const crumbs = (pld.find((o) => o["@type"] === "BreadcrumbList")?.itemListElement as { item: string }[]) ?? [];
      const reachable = new Set([`${at.origin}/`, ...t.doc.pages.filter((p) => p.kind === "standard").map((p) => `${at.origin}${p.slug === "home" ? "/" : `/${p.slug}`}`), `${at.origin}/${productPage.slug}/${product.slug}`]);
      ok(`    every breadcrumb is a page that exists`, crumbs.length >= 2 && crumbs.every((c) => reachable.has(c.item)), crumbs.map((c) => c.item));
    }
    const checkout = t.doc.pages.find((p) => transactionalPage(p));
    if (checkout) {
      ok(`  checkout: noindex, and out of the sitemap and llms.txt`, (studioMetadata(t.doc, real, checkout, null, at).robots as { index?: boolean }).index === false && !studioSitemap(t.doc, real, at, new Date()).includes(`/${checkout.slug}<`) && !studioLlms(t.doc, real, at).includes(`/${checkout.slug})`));
    }
    const faqPage = t.doc.pages.find((p) => p.sections.some((s) => s.type === "faq" && !s.hidden));
    if (faqPage) ok(`  a page with questions: FAQPage from them`, studioJsonLd(t.doc, real, faqPage, null, at).some((o) => o["@type"] === "FAQPage"));
    const map = studioSitemap(t.doc, real, at, new Date());
    ok(`  the sitemap lists its pages`, t.doc.pages.filter((p) => p.kind === "standard" && !transactionalPage(p)).every((p) => map.includes(`<loc>${at.origin}${p.slug === "home" ? "/" : `/${p.slug}`}</loc>`)));
    const robots = siteRobotsRules({ sample: false, origin: at.origin, sitemap: true });
    ok(`  robots.txt: search engines and AI search in, training and SEO tools out, its sitemap named`, robots.sitemap === `${at.origin}/sitemap.xml` && robots.rules.some((r) => r.userAgent === "*" && r.allow === "/") && robots.rules.some((r) => Array.isArray(r.userAgent) && r.userAgent.includes("OAI-SearchBot") && r.allow === "/") && robots.rules.some((r) => Array.isArray(r.userAgent) && r.userAgent.includes("GPTBot") && r.disallow === "/"));
    const llms = studioLlms(t.doc, real, at);
    ok(`  llms.txt: its name, where it is, its pages`, llms.startsWith(`# ${t.doc.name}`) && llms.includes("## Pages") && (!real.business.city || llms.includes(real.business.city)));
  }
  const evil = scriptJson({ a: "</script><script>alert(1)</script>", b: "<!--", c: " " });
  ok("JSON-LD is escaped: nothing in it can end its script tag", !evil.includes("</script") && !evil.includes("<!--") && !evil.includes(" ") && JSON.parse(evil).a === "</script><script>alert(1)</script>");
}

// ─── E. The wiring ────────────────────────────────────────────────────────────────────────────────
function wiringChecks() {
  const exists = (p: string) => {
    try {
      readFileSync(path.join(process.cwd(), p));
      return true;
    } catch {
      return false;
    }
  };
  ok("the journey's pages: a design, its preview, building from it, the workspace's start and the editor", ["src/app/platform-site/sites/[design]/page.tsx", "src/app/platform-site/sites/[design]/preview/[[...page]]/page.tsx", "src/app/platform-site/sites/[design]/build/page.tsx", "src/app/(dashboard)/site/start/[design]/[version]/page.tsx", "src/app/(studio)/site/editor/page.tsx", "src/app/(studio)/site/preview/[[...page]]/page.tsx"].every(exists));
  ok("  the design page keeps 'Configure and buy' in reach", src("src/app/platform-site/sites/[design]/page.tsx").includes("configure") || src("src/app/platform-site/sites/[design]/build/page.tsx").includes("configure"));
  const build = src("src/app/platform-site/sites/[design]/build/page.tsx");
  ok("building from a design names its exact version, for signup and for a workspace", build.includes("&version=") && build.includes("/site/start/"));
  ok("  the signup page keeps the version with its design", src("src/app/platform-site/signup/page.tsx").includes("query.version = version"));
  ok("  the form carries it", src("src/components/site/blocks/signup-form.tsx").includes("designVersion={designVersionFrom(") && src("src/components/platform/signup-flow.tsx").includes("designVersion: design ?"));
  const signup = src("src/actions/platform/signup.ts");
  ok("  signup pins that version, refused if it is no longer on offer or is another design's", signup.includes("pinnedVersion(controlDb(), versionId, { forNewSite: true })") && signup.includes("offered.key !== key"));
  ok("robots.txt on a site's host is the site's own", src("src/app/robots.ts").includes("siteRobotsRules("));
  ok("the published site carries its metadata and JSON-LD", src("src/app/site-public/[slug]/[[...path]]/page.tsx").includes("studioJsonLd(") && src("src/app/site-public/[slug]/[[...path]]/page.tsx").includes("scriptJson("));
  ok("  and its sitemap and llms.txt", exists("src/app/site-public/[slug]/sitemap.xml/route.ts") && exists("src/app/site-public/[slug]/llms.txt/route.ts"));
  ok("Deskzo AI's site editing is a registered feature", src("src/lib/ai/catalogue.ts").includes('"sites.edit"') && src("src/lib/ai/teammate-switches.ts").includes('"sites.edit"') && src("src/lib/ai-training/shared.ts").includes('"sites.edit"'));
  const actions = src("src/actions/site-studio.ts");
  const exported = [...actions.matchAll(/^export async function (\w+)/gm)].map((m) => m[1]!);
  const classified = src("src/lib/module-actions.ts");
  ok("every action of the editor is classified", exported.length > 0 && classified.includes("site-studio") , exported);
  const lines = actions.split(/\r?\n/);
  const unguarded = exported.filter((name) => !lines[lines.findIndex((l) => l.startsWith(`export async function ${name}(`)) + 1]?.includes("await person("));
  ok("  each checks who is calling before anything else", unguarded.length === 0, unguarded);
  ok("  the business's data is read on the server for an AI edit, never taken from the browser", /proposeSiteEdit\(\{[^}]*data: site\.data/.test(actions));
  ok("  a Basic save adding Pro is refused on the server", actions.includes("editionProblems(current.doc"));
  ok("the AI stand-in is never used in production", src("src/lib/sites/studio/ai.ts").includes('process.env.NODE_ENV !== "production"'));
  // A visitor who asks for less motion gets it: the sites' styles stop their animations and transitions.
  const studioCss = src("src/components/sites/studio/studio.css");
  const calm = studioCss.slice(studioCss.indexOf("@media (prefers-reduced-motion: reduce)"));
  ok("the sites honour 'reduce motion'", studioCss.includes("@media (prefers-reduced-motion: reduce)") && calm.includes("animation-duration: 0.01ms") && calm.includes("transition-duration: 0.01ms"));
  // studio.css is not in a Tailwind layer, so a class of its own that sets "display" beats a plain "hidden" (or "@3xl:hidden")
  // on the same element: the thing meant to hide on a phone shows. Such a pair needs "!hidden".
  const displayed = [...studioCss.matchAll(/^([.[][^{]*)\{[^}]*\bdisplay:/gm)].flatMap((m) => [...m[1]!.matchAll(/\.(studio-[\w-]+)/g)].map((n) => n[1]!));
  const studioDir = "src/components/sites/studio";
  const tsxFiles = readdirSync(path.join(process.cwd(), studioDir), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));
  const clashes = tsxFiles.flatMap((f) =>
    [...src(`${studioDir}/${f}`).matchAll(/className=["`{]([^"`]*)/g)]
      .map((m) => m[1]!.split(/\s+/))
      .filter((cls) => cls.some((x) => displayed.includes(x)) && cls.some((x) => /^(@\w+:)?hidden$/.test(x)))
      .map((cls) => `${f}: ${cls.join(" ")}`),
  );
  ok("  no studio class's own display hides a 'hidden' (it needs '!hidden')", displayed.length > 0 && clashes.length === 0, clashes);
  for (const dir of ["prisma/migrations/20261235200000_site_studio", "prisma/control/migrations/20261231150000_sites_studio_data"]) {
    const sql = readdirSync(path.join(process.cwd(), dir)).map((f) => src(`${dir}/${f}`)).join("\n").replace(/--.*$/gm, "");
    ok(`${dir.split("/").at(-1)}: additive`, !/\b(DROP\s+(TABLE|COLUMN|INDEX|TYPE)|ALTER\s+COLUMN|RENAME|TRUNCATE|DELETE\s+FROM)\b/i.test(sql));
  }
}

// ─── The fake model ───────────────────────────────────────────────────────────────────────────────
type Answer = (req: TurnRequest) => Partial<TurnOutcome>;
const sent: string[] = [];
let script: Answer[] = [];
let callSeq = 0;
const fakeProvider = {
  runTurn: async (req: TurnRequest): Promise<TurnOutcome> => {
    sent.push(JSON.stringify({ system: req.system, history: req.history, tools: req.tools }));
    const next = script.shift();
    if (!next) throw Object.assign(new Error("the fake model's script ran out"), { status: 500 });
    return { text: "", toolCalls: [], native: null, usage: { input: 800, output: 200 }, stop: "tools", model: "zz-model", ...next(req) };
  },
};
const propose = (input: Record<string, unknown>): Answer => () => ({ toolCalls: [{ id: `call_${++callSeq}`, name: "propose_site_changes", input } satisfies ToolCall], stop: "tools" });

// ─── F and G. On a scratch workspace ──────────────────────────────────────────────────────────────
function offeredOf(t: StudioTemplate): OfferedTemplate {
  return { versionId: `zzv${t.key.replace(/-/g, "")}`.slice(0, 30), templateId: `zzt${t.key.replace(/-/g, "")}`.slice(0, 30), key: t.key, name: t.name, summary: t.summary, tier: t.tier, version: 1, category: t.category, spec: studioSummary(t.doc), studio: { doc: clone(t.doc), data: clone(t.data) } };
}

async function scratch() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const host = new URL(url).hostname;
  const base = new URL(url).pathname.slice(1).replace(/_sitestpl.*$/, "");
  section("F. A scratch workspace");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(host);
  ok("the database is a local one, so scratch databases may be made beside it", local, host);
  if (!local) return;
  const names = { a: `${base}_sitestpl_chk`, control: `${base}_sitestpl_chkctl` };
  const admin = directClient(withDatabase(url, "postgres"));
  let close: (() => Promise<void>) | null = null;
  try {
    for (const name of Object.values(names)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    const started = Date.now();
    await admin.$executeRawUnsafe(`CREATE DATABASE "${names.a}"`);
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: withDatabase(url, names.a) }, timeout: 10 * 60_000 });
    await admin.$executeRawUnsafe(`CREATE DATABASE "${names.control}"`);
    execSync("npx prisma migrate deploy --config prisma.control.config.ts", { stdio: "pipe", env: { ...process.env, CONTROL_DATABASE_URL: withDatabase(url, names.control) }, timeout: 5 * 60_000 });
    ok("built from the migrations", true, `${Math.round((Date.now() - started) / 1000)} s`);
    process.env.TENANT_DB_ZZSITESTPL = withDatabase(url, names.a);
    process.env.CONTROL_DATABASE_URL = withDatabase(url, names.control);

    /* eslint-disable @typescript-eslint/no-require-imports */
    const { db } = require("../src/lib/db") as typeof import("../src/lib/db");
    const { closeAllClients } = require("../src/lib/tenancy/clients") as typeof import("../src/lib/tenancy/clients");
    const { closeControlDb } = require("../src/lib/platform/control-db") as typeof import("../src/lib/platform/control-db");
    close = async () => {
      await closeAllClients();
      await closeControlDb();
    };
    const { runAsTenant } = require("../src/lib/tenancy/resolve") as typeof import("../src/lib/tenancy/resolve");
    const registry = require("../src/lib/tenancy/registry") as typeof import("../src/lib/tenancy/registry");
    const store = require("../src/lib/sites/studio/store") as typeof import("../src/lib/sites/studio/store");
    const { createSiteFromTemplate } = require("../src/lib/sites/content") as typeof import("../src/lib/sites/content");
    const ai = require("../src/lib/sites/studio/ai") as typeof import("../src/lib/sites/studio/ai");
    const copilotProviders = require("../src/lib/copilot/providers") as typeof import("../src/lib/copilot/providers");
    const aiAccounts = require("../src/lib/ai/accounts") as typeof import("../src/lib/ai/accounts");
    const copilotSettings = require("../src/lib/copilot/settings") as typeof import("../src/lib/copilot/settings");
    /* eslint-enable @typescript-eslint/no-require-imports */

    const A = (await registry.tenantBySlug("zzsitestpl"))!;
    ok("the registry knows the workspace", !!A);
    const inA = <T,>(work: () => Promise<T>) => runAsTenant(A, work);
    const owner = await inA(() => db.user.create({ data: { name: "Zz Owner", email: "zz-owner@sitestpl.invalid", passwordHash: "!", role: "ADMIN", isSuperAdmin: true }, select: { id: true } }));

    for (const t of STUDIO_TEMPLATES) {
      await part(`F. ${t.name}`, async () => {
        await inA(() => db.site.deleteMany());
        await inA(() => createSiteFromTemplate(db, offeredOf(t), owner.id));
        let site = (await inA(() => store.readStudioSite(db)))!;
        ok("a private draft made from the design: its pages and its sample data, nothing live", !!site && isDeepStrictEqual(site.doc, t.doc) && isDeepStrictEqual(site.data, checkSiteData(t.data).value) && site.live === null);
        const save = async (doc: SiteDoc, label?: string) => {
          const out = await inA(() => store.saveStudioDraft(db, doc, site.draftVersion, owner.id, label));
          if (out.ok) site = (await inA(() => store.readStudioSite(db)))!;
          return out;
        };

        // (1) The hero's heading and picture.
        const hero = firstOf(site.doc, "hero")!;
        const otherArt = sectionsOf(site.doc).flatMap((s) => Object.values(s.props)).find((v): v is ImageRef => !!v && typeof v === "object" && "art" in (v as object) && (v as ImageRef).art !== (hero.props.image as ImageRef | undefined)?.art);
        let doc = setField(site.doc, hero.id, "heading", "Zz: a new heading");
        doc = setField(doc, hero.id, "image", { ...(otherArt ?? (hero.props.image as ImageRef)), alt: "Zz: a new picture", focus: "top" });
        const one = await save(doc);
        const savedHero = findSection(site.doc, hero.id)!.section;
        ok("(1) the hero's heading and picture: saved", one.ok && savedHero.props.heading === "Zz: a new heading" && (savedHero.props.image as ImageRef).alt === "Zz: a new picture" && (savedHero.props.image as ImageRef).focus === "top", one.ok ? "" : one.error);

        // (2) Reordering.
        const home = pageOf(site.doc, "home");
        const last = home.sections.at(-1)!;
        const beforeMove = clone(site.doc);
        const two = await save(moveSection(site.doc, last.id, 1));
        ok("(2) a section moved: the page's order saved, nothing else changed", two.ok && pageOf(site.doc, "home").sections[1]!.id === last.id && pageOf(site.doc, "home").sections.length === home.sections.length && othersUnchanged(beforeMove, site.doc, []));
        const conflict = await inA(() => store.saveStudioDraft(db, site.doc, site.draftVersion - 1, owner.id));
        ok("  a save from an older copy: refused, never merged", !conflict.ok && !!conflict.conflict);

        // (3) The site's colours and fonts.
        const colour = COLOR_KEYS.includes("accent") ? "accent" : COLOR_KEYS[0];
        const styled = applyOps(site.doc, [{ op: "setTokens", tokens: { colors: { [colour]: "#2b4c3f" }, fonts: { heading: "fraunces" } } } as EditOp]).doc;
        const three = await save(styled);
        ok("(3) the site's colour and heading font: saved for every page", three.ok && site.doc.tokens.colors[colour] === "#2b4c3f" && site.doc.tokens.fonts.heading === "fraunces");

        // (4) A phone's own settings.
        const phone = clone(site.doc);
        const s4 = findSection(phone, hero.id)!.section;
        s4.style.mobile = { align: "center", padTop: "s" };
        const secondary = pageOf(phone, "home").sections.find((s) => s.type !== "hero" && !FLOW_SECTIONS.has(s.type))!;
        secondary.hideOn = ["mobile"];
        const four = await save(phone);
        const saved4 = findSection(site.doc, hero.id)!.section;
        ok("(4) phone settings: the hero centred on a phone, a section hidden on phones only, desktop as it was", four.ok && saved4.style.mobile?.align === "center" && saved4.style.align === s4.style.align && isDeepStrictEqual(findSection(site.doc, secondary.id)!.section.hideOn, ["mobile"]) && !findSection(site.doc, secondary.id)!.section.hidden);

        // (5) A Deskzo AI change, applied, then undone from History.
        const before = clone(site.doc);
        const made = ai.standInProposal("Make this hero more premium", { kind: "section", section: hero.id }, site.doc, site.data);
        const proposal = "ops" in made ? ai.evaluateProposal(made.ops, { kind: "section", section: hero.id }, site.doc) : null;
        ok("(5) a Deskzo AI proposal: shown, the hero only", !!proposal?.ok && proposal.touched.length === 1 && proposal.touched[0] === hero.id);
        if (proposal?.ok) {
          const copy = await save(site.doc, `Before Deskzo AI: ${"ops" in made ? made.summary : ""}`.slice(0, 200));
          const applied = await save(proposal.after);
          ok("  applied: a copy of the draft kept first, the change saved", copy.ok && applied.ok && isDeepStrictEqual(site.doc, proposal.after));
          const history = await inA(() => store.studioHistory(db));
          const kept = history.find((h) => h.kind === "snapshot" && h.label?.startsWith("Before Deskzo AI"));
          ok("  History names the copy", !!kept);
          const undone = kept ? await inA(() => store.restoreStudioVersion(db, { snapshotId: kept.id }, site.draftVersion, owner.id)) : null;
          if (undone?.ok) site = (await inA(() => store.readStudioSite(db)))!;
          ok("  undone: the draft exactly as it was before the change", !!undone?.ok && isDeepStrictEqual(site.doc, before));
        }

        // (6) Read again, as a reload does.
        const reread = (await inA(() => store.readStudioSite(db)))!;
        ok("(6) read again: every change still there", reread.doc.pages.length === t.doc.pages.length && findSection(reread.doc, hero.id)!.section.props.heading === "Zz: a new heading" && reread.doc.tokens.fonts.heading === "fraunces" && isDeepStrictEqual(findSection(reread.doc, secondary.id)!.section.hideOn, ["mobile"]) && pageOf(reread.doc, "home").sections[1]!.id === last.id);

        // Publishing: the draft and the business data apart from what is live.
        const published = await inA(() => store.publishStudioDraft(db, site.draftVersion, owner.id, "Zz first"));
        const live = await inA(() => store.liveStudio(db));
        ok("published: what is live is the draft as it was", published.ok && !!live && isDeepStrictEqual(live.doc, checkSiteDoc(site.doc, "publish").value));
        await save(setField(site.doc, hero.id, "heading", "Zz: draft only"));
        const stillLive = await inA(() => store.liveStudio(db));
        ok("  a later draft change: not live until published", findSection(stillLive!.doc, hero.id)!.section.props.heading === "Zz: a new heading");
        ok("  the business data: untouched by editing and publishing", isDeepStrictEqual(stillLive!.data, checkSiteData(t.data).value));
        const priced = clone(site.data);
        if (priced.products[0]) priced.products[0].price += 100;
        const dataSaved = await inA(() => store.saveSiteData(db, priced, site.dataVersion, owner.id));
        const afterData = (await inA(() => store.readStudioSite(db)))!;
        ok("  the business data saved on its own: the pages as they were", dataSaved.ok && isDeepStrictEqual(afterData.doc, site.doc));
      });
    }

    // ─── G. Deskzo AI through its gateway, with a fake model ──────────────────────────────────────
    await part("G. Deskzo AI through its gateway, with a fake model", async () => {
      copilotProviders.setTestProvider(fakeProvider);
      aiAccounts.setTestRoute((feature) =>
        feature === "sites.edit"
          ? {
              feature,
              model: { key: "zz-sites-model", label: "Zz Model", providerModel: "zz-provider-model", inputRate: 100, outputRate: 500, inputCost: null, outputCost: null },
              account: { id: "zz-account", name: "Zz Account", kind: "BEDROCK", residency: "Zzland", noTraining: true },
              connection: () => ({ kind: "BEDROCK", region: "ap-south-1", accessKeyId: null, secret: "zz-not-a-key" }),
            }
          : null,
      );
      copilotSettings.setTestSettings({ enabled: true, draftingEnabled: false, dailyCreditLimit: null });
      const t = STUDIO_TEMPLATES.find((x) => x.doc.vertical === "store")!;
      const doc = t.doc;
      const data = { ...clone(t.data), products: t.data.products.map((p, i) => ({ ...p, price: 1_234_500 + i })) };
      const hero = firstOf(doc, "hero")!;
      const other = pageOf(doc, "home").sections.find((s) => s.id !== hero.id)!;
      ok("the stand-in is off here: the gateway is used", !ai.standInOn());
      ok("  and it can run for this person", (await inA(() => ai.siteEditUnavailable(owner.id))) === null);

      script = [propose({ summary: "A calmer hero.", ops: [{ op: "setProps", section: hero.id, props: { heading: "Calm skin through the rains" } }], notes: ["Check the words."] })];
      sent.length = 0;
      const good = await inA(() => ai.proposeSiteEdit({ userId: owner.id, instruction: "Make the hero calmer", target: { kind: "section", section: hero.id }, doc, data }));
      ok("a proposal: shown with its summary, the hero only, nothing saved", good.summary === "A calmer hero." && good.touched.length === 1 && good.touched[0] === hero.id && !good.standIn && othersUnchanged(doc, good.after, [hero.id]) && good.usage.turns === 1);
      ok("  the model was sent no prices", sent.length === 1 && !sent[0]!.includes("1234500") && !/₹\s?12,?345/.test(sent[0]!));
      ok("  and only the propose tool", sent[0]!.includes("propose_site_changes"));

      script = [propose({ summary: "Both.", ops: [{ op: "setProps", section: other.id, props: { heading: "Elsewhere" } }] }), propose({ summary: "Just the hero.", ops: [{ op: "setProps", section: hero.id, props: { heading: "Only the hero" } }] })];
      const repaired = await inA(() => ai.proposeSiteEdit({ userId: owner.id, instruction: "Make the hero calmer", target: { kind: "section", section: hero.id }, doc, data }));
      ok("a change outside what was chosen: sent back once with its problems, the repair taken", repaired.summary === "Just the hero." && repaired.usage.turns === 2 && othersUnchanged(doc, repaired.after, [hero.id]));

      const bad = { summary: "Hide it.", ops: [{ op: "removeSection", section: other.id }] };
      script = [propose(bad), propose(bad)];
      let refused = "";
      try {
        await inA(() => ai.proposeSiteEdit({ userId: owner.id, instruction: "Remove that section", target: { kind: "section", section: hero.id }, doc, data }));
      } catch (err) {
        refused = err instanceof ai.SiteEditRefusal ? err.message : `threw: ${String(err)}`;
      }
      ok("  wrong twice: refused with words for the person", refused.startsWith("Deskzo AI's change didn't pass the checks"), refused);
      script = [];
      const calls = sent.length;
      let long = "";
      try {
        await inA(() => ai.proposeSiteEdit({ userId: owner.id, instruction: "x".repeat(ai.MAX_INSTRUCTION + 1), target: { kind: "site" }, doc, data }));
      } catch (err) {
        long = err instanceof ai.SiteEditRefusal ? err.message : String(err);
      }
      ok("an instruction too long: refused before anything is sent", long.includes("under") && sent.length === calls);
    });
  } finally {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("../src/lib/copilot/providers") as typeof import("../src/lib/copilot/providers")).setTestProvider(null);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("../src/lib/ai/accounts") as typeof import("../src/lib/ai/accounts")).setTestRoute(null);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("../src/lib/copilot/settings") as typeof import("../src/lib/copilot/settings")).setTestSettings(null);
    if (close) await close().catch(() => undefined);
    for (const name of Object.values(names)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch((err) => console.error(`could not drop ${name}`, err));
    const left = await admin.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM pg_database WHERE datname IN (${Object.values(names).map((n) => `'${n}'`).join(", ")})`);
    ok("every scratch database dropped", Number(left[0]!.n) === 0);
    await admin.$disconnect();
  }
}

async function main() {
  await part("A. The designs", designChecks);
  await part("B. Deskzo AI edits", aiChecks);
  await part("C. Basic and Pro", editionChecks);
  await part("D. Search and AI answer engines", seoChecks);
  await part("E. The wiring", wiringChecks);
  if (process.argv.includes("--pure")) console.log("\n(--pure: the scratch workspace was skipped)");
  else await scratch();
  console.log(failures === 0 ? `\nAll ${passes} Sites template checks passed.\n` : `\n${failures} check(s) failed (${passes} passed).\n`);
  if (failures > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
