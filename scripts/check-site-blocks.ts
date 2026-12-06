/**
 * check:site-blocks — a business website's own blocks and its customer messages (Phase 0 D, 5 Dec 2026:
 * src/lib/sites/block-modules.ts, src/lib/digital-menu, src/lib/whatsapp-uses/catalogue.ts, src/lib/msg91/uses.ts).
 *
 *   · the format: a site takes booking, menu, plans and an enquiry form, checked like every other block (a plan needs a
 *     name and a price, a display is one of its two); a CMS page refuses all four;
 *   · which module each needs, and that one this build doesn't know (Reservations, before Phase 0 B) counts as not
 *     installed, even where everything known is;
 *   · the drawing: in the editor's preview every block shows a sample; on the live site a block whose module isn't
 *     installed is left out, a booking goes to /reserve/<page> on the workspace's own address, a form shows only while
 *     it's open, the menu shows what's on it now (veg marks, prices, sold out) and nothing at all when it's empty; text
 *     stays text;
 *   · the Digital menu on a scratch workspace database built from the migrations (<db>_phase0d): an item on it once, in
 *     its category's order, a retired item never shown, taken off with the item;
 *   · customer messages: the eight uses, on WhatsApp and SMS, each a Meta utility template and a DLT one, with as many
 *     values as blanks, shown only with a module behind them — so a workspace with none sees exactly the uses it saw;
 *   · the studio's (version-2 sites') business sections, Reservations and Digital menu (6 Dec 2026): kept as written,
 *     offered only with their module, a sample on a design's picture, the live page or menu on the site, left out of the
 *     site when there's nothing to show (with the editor saying why), and nothing read for a page without them.
 *
 * Nothing is sent: no message, no request to any outside service. Needs DATABASE_URL on a local server; its databases
 * aren't touched (the scratch one is made beside them and dropped at the end, pass or fail).
 *
 *   npm run check:site-blocks
 */
import "dotenv/config";
import Module from "node:module";
import { execSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SiteBlock } from "../src/components/site/blocks/types";
import type { SitePage, WebsiteSpec } from "../src/lib/sites/spec";
import type { MenuSection, SiteLive } from "../src/lib/sites/block-modules";
import type { MenuRow } from "../src/lib/digital-menu/menu";
import type { Json } from "../src/components/sites/field-editor";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n${title}`);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

// Every module "available" to the workspace, as far as the access check goes: what's left out then is only what this
// build doesn't know. Nothing here reaches a tenant's database.
const internals = Module as unknown as { _load(r: string, p: unknown, m: boolean): unknown };
const originalLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request === "@/lib/modules-access" || request.endsWith("/lib/modules-access")) return { moduleAvailableForTenant: async () => true };
  // The studio's parts import style sheets and Next's navigation; neither is needed to draw them here.
  if (request.endsWith(".css")) return {};
  if (request === "next/navigation") return { useRouter: () => ({ push() {}, refresh() {}, replace() {}, back() {}, prefetch() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() };
  return originalLoad.call(this, request, parent, isMain);
} as typeof originalLoad;

/* eslint-disable @typescript-eslint/no-require-imports */
const { checkWebsiteSpec } = require("../src/lib/sites/spec") as typeof import("../src/lib/sites/spec");
const { checkPageDocument } = require("../src/lib/cms/validate") as typeof import("../src/lib/cms/validate");
const types = require("../src/components/site/blocks/types") as typeof import("../src/components/site/blocks/types");
const { NOVA_DENTAL } = require("../src/lib/sites/templates/nova-dental") as typeof import("../src/lib/sites/templates/nova-dental");
const bm = require("../src/lib/sites/block-modules") as typeof import("../src/lib/sites/block-modules");
const { getModuleDefinition } = require("../src/lib/modules") as typeof import("../src/lib/modules");
const { SiteView } = require("../src/components/sites/render") as typeof import("../src/components/sites/render");
const { withStarter } = require("../src/components/sites/field-editor") as typeof import("../src/components/sites/field-editor");
const menuLib = require("../src/lib/digital-menu/menu") as typeof import("../src/lib/digital-menu/menu");
const wa = require("../src/lib/whatsapp-uses/catalogue") as typeof import("../src/lib/whatsapp-uses/catalogue");
const sms = require("../src/lib/msg91/uses") as typeof import("../src/lib/msg91/uses");
const { templateVariables } = require("../src/lib/msg91/api") as typeof import("../src/lib/msg91/api");
/* eslint-enable @typescript-eslint/no-require-imports */

const NEW_BLOCKS: SiteBlock[] = [
  { id: "book", type: "booking", props: { heading: "Book a table", page: "dinner", display: "button", label: "Book a table" } },
  { id: "menu", type: "menu", props: { heading: "Our menu", categories: [] } },
  { id: "plans", type: "plans", props: { heading: "Memberships", items: [{ name: "Monthly", price: "₹1,500", period: "a month", features: ["Gym floor", "Two classes a week"], highlight: true }] } },
  { id: "enquire", type: "enquiryForm", props: { heading: "Ask us", form: "enquiry", display: "embed" } },
];

function siteWith(blocks: SiteBlock[]): WebsiteSpec {
  const spec = clone(NOVA_DENTAL) as WebsiteSpec;
  spec.pages[0].doc.blocks = [...spec.pages[0].doc.blocks, ...clone(blocks)];
  return spec;
}

function checkFormat(): void {
  section("The format");
  const all = checkWebsiteSpec(siteWith(NEW_BLOCKS), "publish");
  ok("a site with all four passes as published", all.ok, all.ok ? "" : all.issues.slice(0, 4));
  ok("they're a site's blocks and not the CMS's", types.SITE_ONLY_BLOCK_TYPES.every((t) => !types.CMS_BLOCK_TYPES.includes(t)) && types.SITE_ONLY_BLOCK_TYPES.every((t) => types.BLOCK_TYPES.includes(t)));

  const noPlans = clone(NEW_BLOCKS);
  (noPlans[2].props as { items: unknown[] }).items = [];
  const np = checkWebsiteSpec(siteWith(noPlans), "publish");
  ok("plans with no plan in them can't be published", !np.ok);

  const noPrice = clone(NEW_BLOCKS);
  (noPrice[2].props as { items: { price?: string }[] }).items[0].price = "";
  const npr = checkWebsiteSpec(siteWith(noPrice), "publish");
  ok("a plan without a price is refused", !npr.ok && npr.issues.some((i) => i.path.includes("price")), npr.ok ? "passed" : npr.issues);

  const badDisplay = clone(NEW_BLOCKS);
  (badDisplay[0].props as { display: string }).display = "popup";
  const bd = checkWebsiteSpec(siteWith(badDisplay), "draft");
  ok("a booking shown any way but a button or a frame is refused", !bd.ok && bd.issues.some((i) => i.path.includes("display")), bd.ok ? "passed" : bd.issues);

  const noForm = clone(NEW_BLOCKS);
  (noForm[3].props as { form: string }).form = "";
  const nf = checkWebsiteSpec(siteWith(noForm), "publish");
  ok("an enquiry form with no form chosen can't be published", !nf.ok && nf.issues.some((i) => i.path.includes("form")), nf.ok ? "passed" : nf.issues);
  ok("… but can be saved as a draft", checkWebsiteSpec(siteWith(noForm), "draft").ok);

  const tooMany = clone(NEW_BLOCKS);
  (tooMany[1].props as { categories: string[] }).categories = Array.from({ length: 31 }, (_, i) => `C${i}`);
  ok("a menu naming more than 30 categories is refused", !checkWebsiteSpec(siteWith(tooMany), "draft").ok);

  const stranger = clone(NEW_BLOCKS);
  (stranger[0].props as Record<string, unknown>).script = "<script>alert(1)</script>";
  const st = checkWebsiteSpec(siteWith(stranger), "draft");
  ok("a field a block doesn't have is refused or dropped", !st.ok || !("script" in (st.value.pages[0].doc.blocks.find((b) => b.id === "book")!.props as object)));

  const cmsDoc = { ...clone(NOVA_DENTAL.pages[0].doc), blocks: clone(NEW_BLOCKS) };
  const cms = checkPageDocument(cmsDoc, "draft");
  ok("a CMS page refuses all four", !cms.ok && NEW_BLOCKS.every((_, i) => cms.issues.some((x) => x.path.startsWith(`blocks[${i}]`))), cms.ok ? "passed" : cms.issues.slice(0, 4));
}

async function checkModules(): Promise<void> {
  section("Which module each block needs");
  ok("booking → Reservations, menu → Digital menu, enquiry form → Forms; plans none", bm.blockModule("booking") === "reservations" && bm.blockModule("menu") === "digital_menu" && bm.blockModule("enquiryForm") === "forms" && bm.blockModule("plans") === null);
  ok("an old block needs none", ["hero", "faq", "cta", "richText"].every((t) => bm.blockModule(t) === null));
  const none = new Set<string>();
  ok("with nothing installed, only plans of the four shows", bm.blockShown("plans", none) && !bm.blockShown("booking", none) && !bm.blockShown("menu", none) && !bm.blockShown("enquiryForm", none));
  ok("installed, it shows", bm.blockShown("menu", new Set(["digital_menu"])) && bm.blockShown("enquiryForm", new Set(["forms"])));
  const menuDef = getModuleDefinition("digital_menu");
  ok("Digital menu: in every plan, off until installed, needs Items", !!menuDef && menuDef.inEveryPlan === true && menuDef.offUntilInstalled === true && (menuDef.requires ?? []).includes("items"));
  ok("Forms is a module of this build", !!getModuleDefinition("forms"));

  /* eslint-disable @typescript-eslint/no-require-imports */
  const { installedBlockModules } = require("../src/lib/sites/live-blocks") as typeof import("../src/lib/sites/live-blocks");
  const { installedUseModules } = require("../src/lib/whatsapp-uses/server") as typeof import("../src/lib/whatsapp-uses/server");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const blocks = await installedBlockModules();
  const known = (k: string) => !!getModuleDefinition(k);
  ok(
    "a module this build doesn't know counts as not installed, though everything known is",
    blocks.has("digital_menu") && blocks.has("forms") && [...blocks].every(known) && (known("reservations") || !blocks.has("reservations")),
    [...blocks],
  );
  const uses = await installedUseModules();
  ok("… and so for the customer messages' modules", [...uses].every(known), [...uses]);
}

const ORIGIN = "https://acme.example.test";
const MENU: MenuSection[] = [
  {
    category: "Starters",
    dishes: [
      { name: "Paneer tikka", description: "Char-grilled", price: "₹280.00", diet: "VEG", soldOut: false },
      { name: "Chicken 65", description: null, price: "₹320.00", diet: "NON_VEG", soldOut: true },
    ],
  },
  { category: "Desserts", dishes: [{ name: "<b>Kulfi</b>", description: null, price: null, diet: "EGG", soldOut: false }] },
];

function draw(blocks: SiteBlock[], live: SiteLive | null): string {
  const spec = siteWith([]);
  const page: SitePage = { ...spec.pages[0], doc: { ...spec.pages[0].doc, blocks } };
  return renderToStaticMarkup(createElement(SiteView, { spec, page, live }));
}

function checkDrawing(): void {
  section("How they're drawn");
  const preview = draw(NEW_BLOCKS, null);
  ok("in the editor's preview, all four show", ["Book a table", "Our menu", "Memberships", "Ask us"].every((h) => preview.includes(h)));
  ok("… the booking names the reservation page it will open", preview.includes("/reserve/dinner"));
  ok("… the menu shows a sample of its own, not anybody's dishes", preview.includes("Your dishes show here") && !preview.includes("Paneer"));
  ok("… the plan shows its name, price and features", preview.includes("Monthly") && preview.includes("₹1,500") && preview.includes("Two classes a week"));

  const allOn: SiteLive = { origin: ORIGIN, installed: ["reservations", "digital_menu", "forms"], menu: MENU, forms: { enquiry: "Enquiry" } };
  const live = draw(NEW_BLOCKS, allOn);
  ok("live, the booking button goes to the workspace's own /reserve/<page>", live.includes(`href="${ORIGIN}/reserve/dinner"`));
  const framed = clone(NEW_BLOCKS);
  (framed[0].props as { display: string }).display = "embed";
  ok("… or frames it", draw(framed, allOn).includes(`src="${ORIGIN}/reserve/dinner"`));
  ok("live, the enquiry form is framed from /forms/<form>?embed=1", live.includes(`src="${ORIGIN}/forms/enquiry?embed=1"`));
  ok("live, the menu shows what's on it, with prices and veg marks", live.includes("Paneer tikka") && live.includes("₹280.00") && live.includes("Veg") && live.includes("Non-veg"));
  ok("… a sold-out dish says so", live.includes("Sold out"));
  ok("… and a dish's name stays text", live.includes("&lt;b&gt;Kulfi&lt;/b&gt;") && !live.includes("<b>Kulfi</b>"));
  ok("live, nothing on a site is a sample", !live.includes("/reserve/your-page") && !live.includes("shows here"));

  const noneOn: SiteLive = { origin: ORIGIN, installed: [], menu: null, forms: {} };
  const bare = draw(NEW_BLOCKS, noneOn);
  ok("live with no module installed, booking, menu and form are left out", !bare.includes("Book a table") && !bare.includes("Our menu") && !bare.includes("Ask us"));
  ok("… plans, which need none, stay", bare.includes("Memberships"));
  const old = draw(clone(NOVA_DENTAL.pages[0].doc.blocks), noneOn);
  ok("a page of only old blocks draws the same live as in the preview", old === draw(clone(NOVA_DENTAL.pages[0].doc.blocks), null));

  const closed = draw(NEW_BLOCKS, { ...allOn, forms: {} });
  ok("a form that isn't open leaves nothing behind", !closed.includes("/forms/enquiry") && !closed.includes("Ask us"));
  const noPage = clone(NEW_BLOCKS);
  (noPage[0].props as { page: string }).page = "";
  ok("a booking with no page named isn't on the live site", !draw(noPage, allOn).includes("Book a table"));
  const sneaky = clone(NEW_BLOCKS);
  (sneaky[0].props as { page: string }).page = "../admin";
  (sneaky[3].props as { form: string }).form = "x?y=1";
  const sn = draw(sneaky, { ...allOn, forms: { "x?y=1": "Bad" } });
  ok("a page or form address that isn't lower-case words is never linked", !sn.includes("/reserve/../admin") && !sn.includes("/forms/x?y=1"));
  ok("an empty menu draws no heading", !draw(NEW_BLOCKS, { ...allOn, menu: [] }).includes("Our menu"));

  const picked = clone(NEW_BLOCKS);
  Object.assign(picked[1].props, { categories: ["desserts"] });
  const pk = draw(picked, allOn);
  ok("a menu naming categories shows only those", pk.includes("Kulfi") && !pk.includes("Paneer tikka"));
  // Through the save's check first, as the editor's ticks are: a check keeps only a ticked box, so these must be ticks
  // that hide (an unticked "show prices" was lost on saving, found in the browser on 6 Dec).
  const unpriced = clone(NEW_BLOCKS);
  Object.assign(unpriced[1].props, { hidePrices: true, hideSoldOut: true });
  const saved = checkWebsiteSpec(siteWith(unpriced), "draft");
  const savedMenu = saved.ok ? saved.value.pages[0].doc.blocks.find((b) => b.id === "menu") : undefined;
  ok("prices and sold-out dishes left off are still left off once saved", !!savedMenu && (savedMenu.props as { hidePrices?: boolean; hideSoldOut?: boolean }).hidePrices === true && (savedMenu.props as { hideSoldOut?: boolean }).hideSoldOut === true, saved.ok ? savedMenu?.props : saved.issues);
  const up = savedMenu ? draw([savedMenu], allOn) : "";
  ok("… and drawn that way", up.includes("Paneer tikka") && !up.includes("₹280.00") && !up.includes("Chicken 65"));
  const shownByDefault = draw([NEW_BLOCKS[1]!], allOn);
  ok("… left as they start, prices show and a sold-out dish shows, marked", shownByDefault.includes("₹280.00") && shownByDefault.includes("Chicken 65") && shownByDefault.includes("Sold out"));

  section("The menu's sections");
  const s1 = bm.sectionsForBlock(MENU, { categories: ["DESSERTS", "starters"] });
  ok("named categories in the order named, case aside", s1.map((s) => s.category).join() === "Desserts,Starters");
  const s2 = bm.sectionsForBlock(MENU, { hideSoldOut: true });
  ok("sold-out dishes left out when asked", s2[0]!.dishes.length === 1 && s2[0]!.dishes[0]!.name === "Paneer tikka");
  ok("a category left empty goes too", bm.sectionsForBlock([{ category: "X", dishes: [MENU[0]!.dishes[1]!] }], { hideSoldOut: true }).length === 0);
  ok("sold-out dishes stay unless asked", bm.sectionsForBlock(MENU, {})[0]!.dishes.length === 2);

  section("The editor's fields after a save");
  // What the site editor starts a Plans section with (NEW_SECTION in src/components/sites/site-editor.tsx).
  const starter = { heading: "Plans", intro: "", items: [{ name: "", price: "", period: "", features: [""], highlight: false, link: { label: "", href: "" } }], note: "" };
  const stored: Json = { heading: "Gym", eyebrow: "Join", items: [{ name: "Monthly", price: "₹1,500", features: ["Gym floor"], highlight: true }, { name: "Yearly", price: "₹15,000" }] };
  const back = withStarter(starter, stored) as typeof starter & { eyebrow?: string };
  ok("a plan's dropped fields come back blank, under every plan", back.items.length === 2 && back.items.every((i) => i.period === "" && i.link?.href === "" && typeof i.highlight === "boolean") && back.items[1]!.features.join() === "", back);
  ok("… what the block holds wins, and its other fields stay", back.heading === "Gym" && back.items[0]!.highlight === true && back.items[0]!.features.join() === "Gym floor" && back.eyebrow === "Join" && back.intro === "" && back.note === "", back);
  const menuBack = withStarter({ heading: "Our menu", categories: [], hidePrices: false, hideSoldOut: false }, { heading: "Our menu", hideSoldOut: true }) as Record<string, unknown>;
  ok("… an unticked box comes back unticked, a ticked one stays ticked", menuBack.hidePrices === false && menuBack.hideSoldOut === true && Array.isArray(menuBack.categories));
  ok("no categories named: every one", bm.sectionsForBlock(MENU, { categories: [" "] }).length === 2);

  const row = (over: Partial<MenuRow>): MenuRow => ({ id: "r", itemId: "i", name: "Dish", category: "Mains", description: null, price: 100, diet: null, soldOut: false, position: 0, active: true, ...over });
  const secs = menuLib.menuSections(
    [row({ name: "Zz", position: 0 }), row({ name: "Aa", position: 1 }), row({ name: "Gone", active: false }), row({ name: "Free", category: null, price: 0 }), row({ name: "Bb", category: "Breads" })],
    (n) => `Rs ${n}`,
  );
  ok("by category, then place, then name; no category last", secs.map((s) => `${s.category}:${s.dishes.map((d) => d.name).join("/")}`).join(" ") === `Breads:Bb Mains:Zz/Aa ${menuLib.NO_CATEGORY}:Free`, secs);
  ok("a retired item never shows; no price is no price", !JSON.stringify(secs).includes("Gone") && secs.at(-1)!.dishes[0]!.price === null && secs[0]!.dishes[0]!.price === "Rs 100");
}

function checkMessages(): void {
  section("Customer messages");
  const KEYS = ["booking.confirmed", "booking.reminder", "booking.cancelled", "deposit.received", "order.ready", "points.earned", "membership.expiring", "fee.due"] as const;
  ok("the eight are WhatsApp uses", KEYS.every((k) => wa.isUseKey(k)) && wa.CUSTOMER_USE_KEYS.length === KEYS.length);
  ok("… and SMS ones", KEYS.every((k) => sms.isSmsUseKey(k)));
  for (const key of KEYS) {
    const use = wa.whatsappUseDefinition(key);
    const blanks = [...new Set([...use.sample.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
    const smsUse = sms.smsUseDefinition(key);
    const vars = templateVariables(smsUse.sample);
    ok(
      `${key}: a Meta utility template, automatic, of a module, with a blank for each value and an SMS sample (DLT) with one each`,
      use.group === "customers" &&
        use.metaCategory === "UTILITY" &&
        use.automatic &&
        !use.document &&
        !!use.modules?.length &&
        blanks.length === use.values.length &&
        blanks.every((b, i) => b === i + 1) &&
        vars.length === use.values.length &&
        smsUse.sample.endsWith("- YOURCO") &&
        JSON.stringify(smsUse.modules) === JSON.stringify(use.modules),
      { blanks, values: use.values.length, vars },
    );
  }
  const none = new Set<string>();
  const before = wa.USES.filter((u) => u.group !== "customers").map((u) => u.key);
  ok("a workspace with no such module sees exactly the uses it saw", JSON.stringify(wa.USES.filter((u) => wa.isUseShown(u, none)).map((u) => u.key)) === JSON.stringify(before));
  const smsBefore = sms.SMS_USES.map((u) => u.key).filter((k) => !(KEYS as readonly string[]).includes(k));
  ok("… on SMS too", JSON.stringify(sms.SMS_USES.filter((u) => wa.isUseShown(u, none)).map((u) => u.key)) === JSON.stringify(smsBefore));
  const loyalty = new Set(["loyalty"]);
  ok("with Loyalty installed, 'points earned' shows and no booking message does", wa.isUseShown(wa.whatsappUseDefinition("points.earned"), loyalty) && !wa.isUseShown(wa.whatsappUseDefinition("booking.confirmed"), loyalty));
  ok("with Reservations, Service bookings or Rooms, the booking messages show", ["reservations", "service_bookings", "rooms"].every((m) => wa.isUseShown(wa.whatsappUseDefinition("booking.reminder"), new Set([m]))));
  ok("a customer message can't be switched on without an approved template", !!wa.templateProblem(wa.whatsappUseDefinition("order.ready"), null));
  ok("… nor with fewer values than its template's blanks", !!wa.templateProblem(wa.whatsappUseDefinition("fee.due"), { name: "t", headerFormat: null, blanks: 7 }));
  ok("… nor an SMS one without an approved DLT template", !!sms.smsTemplateProblem(sms.smsUseDefinition("fee.due"), null));
}

async function checkDatabase(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is needed.");
  const local = ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(new URL(url).hostname);
  if (!local) throw new Error("check:site-blocks makes a scratch database, so it runs only against a local server.");
  const base = new URL(url).pathname.slice(1) || "deskzo";
  const name = `${base}_phase0d`;
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { directClient } = require("../src/lib/tenancy/direct-client") as typeof import("../src/lib/tenancy/direct-client");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const admin = directClient(withDatabase(url, "postgres"));
  let ws: ReturnType<typeof directClient> | null = null;
  try {
    section(`The Digital menu, on a scratch workspace (${name})`);
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: withDatabase(url, name) }, timeout: 15 * 60_000 });
    ok("built from the migrations", true);
    ws = directClient(withDatabase(url, name));

    const role = (await ws.role.findFirst({ select: { key: true } }))?.key ?? (await ws.role.create({ data: { key: "zz_check", name: "Zz check" } })).key;
    const user = await ws.user.create({ data: { name: "Zz Menu", email: "zz-menu@example.test", passwordHash: "-", role } });
    const item = (n: string, category: string | null, price: number, active = true) =>
      ws!.item.create({ data: { name: n, sku: `ZZ-${n.replace(/\W/g, "").toUpperCase()}`, type: "GOOD", sellingPrice: price, category, active, createdById: user.id } });
    const [dosa, idli, lassi, old] = await Promise.all([item("Masala dosa", "South Indian", 120), item("Idli", "South Indian", 60), item("Lassi", "Drinks", 80), item("Old dish", "Drinks", 90, false)]);
    await ws.digitalMenuItem.createMany({
      data: [
        { itemId: dosa.id, diet: "VEG", position: 2 },
        { itemId: idli.id, diet: "VEG", position: 1, soldOut: true },
        { itemId: lassi.id, position: 0 },
        { itemId: old.id, diet: "NON_VEG" },
      ],
    });
    const again = await ws.digitalMenuItem.createMany({ data: [{ itemId: dosa.id }], skipDuplicates: true });
    ok("an item is on the menu once", again.count === 0 && (await ws.digitalMenuItem.count()) === 4);

    const rows = await menuLib.menuRows(ws);
    ok("the Menu page lists all four, retired one included", rows.length === 4 && rows.some((r) => r.name === "Old dish" && !r.active));
    const live = menuLib.menuSections(rows, (n) => `₹${n}`);
    ok(
      "the site's menu: by category, in their places, the retired item left out",
      live.map((s) => `${s.category}:${s.dishes.map((d) => d.name).join("/")}`).join(" ") === "Drinks:Lassi South Indian:Idli/Masala dosa",
      live,
    );
    ok("… prices are the item's own, sold out and veg as marked", live[1]!.dishes[1]!.price === "₹120" && live[1]!.dishes[0]!.soldOut && live[1]!.dishes[0]!.diet === "VEG" && live[0]!.dishes[0]!.diet === null);

    await ws.item.update({ where: { id: dosa.id }, data: { sellingPrice: 140, name: "Masala dosa (large)" } });
    const after = menuLib.menuSections(await menuLib.menuRows(ws), (n) => `₹${n}`);
    ok("change the item, and the menu changes with it", after[1]!.dishes.some((d) => d.name === "Masala dosa (large)" && d.price === "₹140"));

    await ws.item.delete({ where: { id: lassi.id } });
    ok("an item deleted goes off the menu with it", (await ws.digitalMenuItem.count()) === 3);
    await ws.digitalMenuItem.deleteMany({ where: { itemId: idli.id } });
    ok("taking a dish off leaves the item", (await ws.item.count({ where: { id: idli.id } })) === 1);
    const notThere = await ws.digitalMenuItem.create({ data: { itemId: "no-such-item" } }).then(
      () => false,
      () => true,
    );
    ok("a menu row needs a real item", notThere);
  } finally {
    await ws?.$disconnect().catch(() => {});
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.$disconnect().catch(() => {});
  }
}

// ─── Version 2: the studio's business sections ───────────────────────────────────────────────────────────────

async function checkStudio(): Promise<void> {
  section("The studio's business sections (version-2 sites)");
  /* eslint-disable @typescript-eslint/no-require-imports */
  const schema = require("../src/lib/sites/studio/schema") as typeof import("../src/lib/sites/studio/schema");
  const biz = require("../src/lib/sites/studio/business-sections") as typeof import("../src/lib/sites/studio/business-sections");
  const editions = require("../src/lib/sites/studio/editions") as typeof import("../src/lib/sites/studio/editions");
  const { STUDIO_TEMPLATES } = require("../src/lib/sites/templates/studio") as typeof import("../src/lib/sites/templates/studio");
  const { sectionIcon } = require("../src/components/sites/studio/editor/navigator") as typeof import("../src/components/sites/studio/editor/navigator");
  const { DemoProvider } = require("../src/components/sites/studio/demo/store") as typeof import("../src/components/sites/studio/demo/store");
  const { SectionView } = require("../src/components/sites/studio/sections") as typeof import("../src/components/sites/studio/sections");
  const { studioPageLive } = require("../src/lib/sites/live-blocks") as typeof import("../src/lib/sites/live-blocks");
  const { renderHtml } = require("./lib/render-html") as typeof import("./lib/render-html");
  /* eslint-enable @typescript-eslint/no-require-imports */
  type Doc = import("../src/lib/sites/studio/schema").SiteDoc;
  type Sec = import("../src/lib/sites/studio/schema").Section;

  const bakery = STUDIO_TEMPLATES.find((t) => t.doc.vertical === "bakery")!;
  const withSections = (sections: Sec[]): Doc => {
    const doc = structuredClone(bakery.doc) as Doc;
    doc.pages[0]!.sections = [doc.pages[0]!.sections[0]!, ...sections];
    return doc;
  };
  const kept = (s: Sec) => schema.checkSiteDoc(withSections([s]), "draft").value.pages[0]!.sections[1]!.props;

  for (const t of ["reservation", "digitalMenu"] as const) {
    const def = schema.sectionDef(t);
    ok(`${def.label}: a section the studio knows, under "Your modules", with its own icon, in Basic plans too`, schema.isSectionType(t) && def.group === "Your modules" && sectionIcon(t) !== sectionIcon("none") && !editions.sectionIsPro(t));
    const s = schema.freshSection(t);
    ok(`${def.label}: a fresh one is kept as it is by a draft save`, isDeepStrictEqual(kept(s), s.props), kept(s));
  }
  ok("Pro is still only the sections that sell, book or show the catalogue", editions.PRO_SECTIONS.size === 10);
  ok("every design reads exactly as before", STUDIO_TEMPLATES.every((t) => isDeepStrictEqual(schema.checkSiteDoc(t.doc, "draft").value, t.doc)));

  const resv = (props: Record<string, unknown>): Sec => ({ ...schema.freshSection("reservation"), id: "rs", props: { ...schema.freshSection("reservation").props, ...props } });
  const dm = (props: Record<string, unknown>): Sec => ({ ...schema.freshSection("digitalMenu"), id: "dm", props: { ...schema.freshSection("digitalMenu").props, ...props } });
  const menuKept = kept(dm({ hidePrices: true, hideSoldOut: false, categories: ["Starters", "Desserts"] }));
  ok("a menu section keeps its ticks either way, and its categories in order", menuKept.hidePrices === true && menuKept.hideSoldOut === false && isDeepStrictEqual(menuKept.categories, ["Starters", "Desserts"]), menuKept);
  ok("a reservation section's display is one of its two", kept(resv({ display: "popup" })).display === "button" && kept(resv({ display: "embed" })).display === "embed");
  /* eslint-disable-next-line @typescript-eslint/no-require-imports */
  const { Field } = require("../src/components/sites/studio/editor/fields") as typeof import("../src/components/sites/studio/editor/fields");
  const categoriesDef = schema.sectionDef("digitalMenu").fields.find((f) => f.key === "categories")!;
  const env = { doc: bakery.doc, data: bakery.data, openItem: null };
  const categoriesField = await renderHtml(createElement(Field, { def: categoriesDef, value: ["Starters"], path: "categories", env, onChange: () => {} }));
  ok(
    "in the editor, the menu's categories are added and named as categories, each in a one-line box, with the field's help shown",
    categoriesField.includes("Add a category") && categoriesField.includes('aria-label="Remove category 1"') && categoriesField.includes("Leave it empty for the whole menu") && !categoriesField.includes("paragraph") && /<input[^>]*aria-label="Only these categories, in this order: category 1"/.test(categoriesField) && !categoriesField.includes("<textarea"),
    categoriesField.slice(0, 600),
  );
  const paragraphs = await renderHtml(createElement(Field, { def: schema.sectionDef("text").fields.find((f) => f.kind === "lines")!, value: ["Hello"], path: "body", env, onChange: () => {} }));
  ok("… and another section's paragraphs are still paragraphs, in boxes of several lines", paragraphs.includes("Add a paragraph") && paragraphs.includes('aria-label="Remove paragraph 1"') && paragraphs.includes("<textarea"));
  const resvField = (key: string) => schema.sectionDef("reservation").fields.find((f) => f.key === key)!;
  const pageField = await renderHtml(createElement(Field, { def: resvField("page"), value: "dinner", path: "page", env, onChange: () => {} }));
  ok(
    "in the editor, the reservation page is chosen from a list, keeping the page already chosen while the list is read",
    pageField.includes("<select") && !pageField.includes("<input") && pageField.includes('<option value="dinner"') && pageField.includes(">/reserve/dinner</option>") && pageField.includes("Reading your pages"),
    pageField.slice(0, 600),
  );
  ok("… and its other words are still typed", (await renderHtml(createElement(Field, { def: resvField("label"), value: "Book", path: "label", env, onChange: () => {} }))).includes("<input"));

  ok("each needs its module; every other section needs none", biz.sectionModule("reservation") === "reservations" && biz.sectionModule("digitalMenu") === "digital_menu" && biz.sectionModule("hero") === null);
  ok(
    "… and is offered only where that module is installed",
    biz.sectionInstalled("reservation", ["reservations"]) && !biz.sectionInstalled("reservation", ["digital_menu"]) && biz.sectionInstalled("digitalMenu", new Set(["digital_menu"])) && biz.sectionInstalled("hero", []),
  );
  ok("… a module the first editor's blocks name too, so the same check finds it installed", Object.values(biz.BUSINESS_SECTION_MODULE).every((k) => Object.values(bm.SITE_BLOCK_MODULE).includes(k)));
  ok("a page without them, or with them hidden, reads nothing for them", (await studioPageLive([{ type: "hero" }, { type: "reservation", hidden: true }])) === null);

  const data = { ...structuredClone(bakery.data), sample: false };
  const draw = async (s: Sec, business: SiteLive | null, editing = false) => {
    const doc = schema.checkSiteDoc(withSections([s]), "draft").value;
    const c = { doc, data, page: doc.pages[0]!, product: null, mode: "live" as const, base: "", editing, productBase: "/products", business };
    return renderHtml(createElement(DemoProvider, { storeKey: "zz", mode: "live", vertical: "bakery", base: "" }, createElement(SectionView, { c, s: doc.pages[0]!.sections[1]!, first: false })));
  };
  const LIVE: SiteLive = { origin: ORIGIN, installed: ["reservations", "digital_menu"], menu: MENU, forms: {}, reservationPages: { dinner: "Dinner" } };
  const NONE: SiteLive = { ...LIVE, installed: [], menu: null, reservationPages: {} };

  const sampleR = await draw(resv({ page: "" }), null);
  ok("on a design's picture, a reservation section shows its button, leading nowhere", sampleR.includes("Book a table") && !sampleR.includes("href="), sampleR.slice(0, 400));
  const sampleM = await draw(dm({}), null);
  ok("… and a menu section the sample dishes", sampleM.includes("Your dishes show here") && sampleM.includes("Sold out"));

  ok("on the site, the button goes to /reserve/<page> on the workspace's own address", (await draw(resv({ page: "dinner" }), LIVE)).includes(`href="${ORIGIN}/reserve/dinner"`));
  const framed = await draw(resv({ page: "dinner", display: "embed" }), LIVE);
  ok("… or it is the page itself, framed lazily, named by its title", framed.includes(`src="${ORIGIN}/reserve/dinner?embed=1"`) && framed.includes('loading="lazy"') && framed.includes('title="Dinner"') && !framed.includes('class="absolute inset-0"'), framed.slice(0, 600));
  ok("… covered in the editor, so a click selects the section", (await draw(resv({ page: "dinner", display: "embed" }), LIVE, true)).includes('aria-hidden="true" class="absolute inset-0"'));
  ok("a page that isn't open, or isn't an address, leaves the section out of the site", !(await draw(resv({ page: "lunch" }), LIVE)).includes("Book a table") && !(await draw(resv({ page: "../x" }), { ...LIVE, reservationPages: { "../x": "X" } })).includes("Book a table"));
  const closedEdit = await draw(resv({ page: "lunch" }), LIVE, true);
  ok("… and the editor says why, naming the open ones", closedEdit.includes("/reserve/lunch") && closedEdit.includes("dinner"), closedEdit.slice(0, 600));
  ok("without Reservations the site leaves it out", !(await draw(resv({ page: "dinner" }), NONE)).includes("Book a table"));
  ok("… and the editor says to install it", (await draw(resv({ page: "dinner" }), NONE, true)).includes("Reservations isn"));

  const m = await draw(dm({}), LIVE);
  ok("the menu shows what's on it now: categories in order, prices, marks, sold out", m.indexOf("Starters") > -1 && m.indexOf("Starters") < m.indexOf("Desserts") && m.includes("₹280.00") && m.includes("Contains egg") && m.includes(">Veg<") && m.includes("Sold out"), m.slice(0, 600));
  ok("… text stays text", m.includes("&lt;b&gt;Kulfi&lt;/b&gt;") && !m.includes("<b>Kulfi"));
  const picked = await draw(dm({ categories: ["desserts"], hidePrices: true }), LIVE);
  ok("… only the categories named, prices left off when asked", picked.includes("Kulfi") && !picked.includes("Starters") && !picked.includes("₹"));
  const inStock = await draw(dm({ hideSoldOut: true }), LIVE);
  ok("… sold-out dishes left out when asked", !inStock.includes("Chicken 65") && inStock.includes("Paneer tikka"));
  ok("an empty menu shows nothing on the site", !(await draw(dm({}), { ...LIVE, menu: [] })).includes("Our menu"));
  ok("… and the editor says where dishes come from", (await draw(dm({}), { ...LIVE, menu: [] }, true)).includes("Dishes you add in Digital menu"));
  ok("without Digital menu the site leaves it out", !(await draw(dm({}), NONE)).includes("Our menu"));
}

async function main(): Promise<void> {
  checkFormat();
  await checkModules();
  checkDrawing();
  await checkStudio();
  checkMessages();
  if (process.argv.includes("--no-db")) console.log("\n(the scratch database part skipped: --no-db)");
  else await checkDatabase();
  console.log(`\n${failures ? `${failures} FAILED` : "all passed"} (${passes} ok)`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
