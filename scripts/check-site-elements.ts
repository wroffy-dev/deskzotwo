/**
 * check:site-elements — the website editor's basic elements (owner, 6 Dec 2026: "check all features Elementor has and
 * let's have all of them"; docs/notes/sites-elementor-gaps.md): Picture, Video, Map, Social links, Buttons, Space or
 * line, Numbers, Testimonials, Icon list, Logos, Tabs, Progress bars, Notice, Slideshow and Price table.
 *
 *   · each is in the library's Basic group with its own icon, in Basic plans as well as Pro, and starts as something
 *     the editor can show; a design that has none reads exactly as before;
 *   · a video address is only ever YouTube (privacy-enhanced) or Vimeo (Do Not Track); a link a visitor follows is
 *     one a site may hold; publishing says what's wrong with either, a draft keeps what was typed;
 *   · Deskzo AI never writes the facts: the video, the address, social pages, numbers, testimonials, bars, prices;
 *   · drawn: embeds lazily, sending the page's origin, with a cover in the editor; a link that isn't one is no link;
 *     testimonials with no stars; the price table's "Recommended" only where asked; numbers as written.
 *
 * Nothing to set up: no database.
 *
 *   npm run check:site-elements
 */
import Module from "node:module";
import { isDeepStrictEqual } from "node:util";
import { createElement } from "react";
import { renderHtml } from "./lib/render-html";

let failures = 0;
let passes = 0;
const ok = (label: string, pass: boolean, detail: unknown = "") => {
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${detail !== "" && !pass ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  if (pass) passes += 1;
  else failures += 1;
};
const section = (title: string) => console.log(`\n— ${title} —\n`);

// The editor's and the site's parts import style sheets and Next's navigation; neither is needed to draw them here.
const load = Module.createRequire(__filename);
const internals = Module as unknown as { _load(request: string, parent: unknown, isMain: boolean): unknown };
const navigation = {
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND_CALLED");
  },
  redirect: () => {
    throw new Error("REDIRECT_CALLED");
  },
};
const realLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request.endsWith(".css")) return {};
  if (request === "next/navigation") return navigation;
  return realLoad.call(this, request, parent, isMain);
};

const schema = load("../src/lib/sites/studio/schema") as typeof import("../src/lib/sites/studio/schema");
const ai = load("../src/lib/sites/studio/ai") as typeof import("../src/lib/sites/studio/ai");
const editions = load("../src/lib/sites/studio/editions") as typeof import("../src/lib/sites/studio/editions");
const { STUDIO_TEMPLATES } = load("../src/lib/sites/templates/studio") as typeof import("../src/lib/sites/templates/studio");

type Doc = import("../src/lib/sites/studio/schema").SiteDoc;
type Section = import("../src/lib/sites/studio/schema").Section;
type SectionType = import("../src/lib/sites/studio/schema").SectionType;

const ELEMENTS = ["picture", "video", "map", "socialLinks", "buttons", "divider", "stats", "testimonials", "iconList", "logos", "tabs", "progress", "notice", "slider", "priceTable"] as const satisfies readonly SectionType[];
const PIC = "c" + "a1b2c3d4e5f6g7h8i9j0k1l2".slice(0, 24);
const YT = "dQw4w9WgXcQ";

const template = (vertical: "bakery" | "clinic" | "store") => STUDIO_TEMPLATES.find((x) => x.doc.vertical === vertical)!;

/** The bakery's design with `sections` as its front page's, after its first. */
function withSections(sections: Section[]): Doc {
  const doc = structuredClone(template("bakery").doc) as Doc;
  doc.pages[0]!.sections = [doc.pages[0]!.sections[0]!, ...sections];
  return doc;
}
const sec = (id: string, type: SectionType, props: Record<string, unknown>, style: Section["style"] = {}): Section => ({ id, type, props, style });
const issuesFor = (doc: Doc, id: string, mode: "draft" | "publish" = "publish") => schema.checkSiteDoc(doc, mode).issues.filter((i) => i.blockId === id);

async function main() {
  section("In the library");
  const { sectionIcon } = load("../src/components/sites/studio/editor/navigator") as typeof import("../src/components/sites/studio/editor/navigator");
  const { LayoutGrid } = load("lucide-react") as typeof import("lucide-react");
  for (const t of ELEMENTS) {
    const def = schema.sectionDef(t);
    ok(`${def.label}: in the Basic group, with its own icon, in Basic plans too`, def.group === "Basic" && sectionIcon(t) !== LayoutGrid && !editions.sectionIsPro(t));
  }
  ok("each element's icon is its own", new Set(ELEMENTS.map((t) => sectionIcon(t))).size === ELEMENTS.length);
  ok("Pro is still only the sections that sell, book or show the catalogue", editions.PRO_SECTIONS.size === 10);

  section("Fresh from the library");
  for (const t of ELEMENTS) {
    const s = schema.freshSection(t);
    const doc = withSections([s]);
    const once = schema.checkSiteDoc(doc, "draft").value;
    ok(`${schema.sectionDef(t).label}: a fresh one is kept as it is by a draft save`, isDeepStrictEqual(once.pages[0]!.sections[1]!.props, s.props), once.pages[0]!.sections[1]!.props);
  }
  const designs = STUDIO_TEMPLATES.every((t) => isDeepStrictEqual(schema.checkSiteDoc(t.doc, "draft").value, t.doc));
  ok("every design reads exactly as before", designs);
  ok("a picture needs one chosen before publishing", schema.checkSiteDoc(withSections([{ ...schema.freshSection("picture"), id: "pic" }]), "publish").issues.some((i) => i.blockId === "pic" && i.message.includes("Picture is missing")));
  ok("a video needs its address before publishing", schema.checkSiteDoc(withSections([{ ...schema.freshSection("video"), id: "vid" }]), "publish").issues.some((i) => i.blockId === "vid" && i.message.includes("Video address is empty")));

  section("Videos");
  const cases: [string, string | null][] = [
    [`https://www.youtube.com/watch?v=${YT}`, `https://www.youtube-nocookie.com/embed/${YT}?rel=0`],
    [`youtube.com/watch?v=${YT}&t=90`, `https://www.youtube-nocookie.com/embed/${YT}?rel=0&start=90`],
    [`https://youtu.be/${YT}?t=1m30s`, `https://www.youtube-nocookie.com/embed/${YT}?rel=0&start=90`],
    [`https://www.youtube.com/shorts/${YT}`, `https://www.youtube-nocookie.com/embed/${YT}?rel=0`],
    [`https://m.youtube.com/embed/${YT}`, `https://www.youtube-nocookie.com/embed/${YT}?rel=0`],
    [`https://www.youtube-nocookie.com/embed/${YT}`, `https://www.youtube-nocookie.com/embed/${YT}?rel=0`],
    ["https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871?dnt=1"],
    ["https://vimeo.com/76979871/8272103f6e", "https://player.vimeo.com/video/76979871?dnt=1&h=8272103f6e"],
    ["https://player.vimeo.com/video/76979871?h=8272103f6e", "https://player.vimeo.com/video/76979871?dnt=1&h=8272103f6e"],
    ["https://www.youtube.com/watch?v=short", null],
    [`https://evil.example/watch?v=${YT}`, null],
    [`https://youtube.com.evil.example/watch?v=${YT}`, null],
    [`javascript:alert(1)//youtube.com/watch?v=${YT}`, null],
    ["https://vimeo.com/about", null],
    ["", null],
  ];
  for (const [url, want] of cases) ok(`${url || "(empty)"} → ${want ?? "refused"}`, (schema.videoEmbed(url)?.embed ?? null) === want, schema.videoEmbed(url));
  const badVideo = withSections([sec("vid", "video", { ...schema.freshSection("video").props, video: "https://evil.example/clip" })]);
  ok("publishing a video that isn't YouTube or Vimeo says so", issuesFor(badVideo, "vid").some((i) => i.message.includes("isn't a YouTube or Vimeo")));
  ok("…a draft keeps it as typed", schema.checkSiteDoc(badVideo, "draft").value.pages[0]!.sections[1]!.props.video === "https://evil.example/clip");

  section("Links");
  const links = withSections([
    sec("soc", "socialLinks", { eyebrow: "", heading: "", profiles: [{ network: "instagram", href: "javascript:alert(1)" }, { network: "email", href: "mailto:hello@bakery.in" }, { network: "nonsense", href: "https://instagram.com/bakery" }] }),
    sec("pic", "picture", { image: { media: PIC, alt: "Cakes" }, caption: "", href: "/menu" }),
  ]);
  const socIssues = issuesFor(links, "soc");
  ok("a link that isn't one is refused on publishing, once", socIssues.filter((i) => i.message.includes("link can't be used")).length === 1, socIssues);
  ok("an unknown network becomes the first, as any select does", schema.checkSiteDoc(links, "draft").value.pages[0]!.sections[1]!.props.profiles instanceof Array && (schema.checkSiteDoc(links, "draft").value.pages[0]!.sections[1]!.props.profiles as { network: string }[])[2]!.network === "instagram");
  ok("a picture linking to a page of the site is fine", issuesFor(links, "pic").length === 0, issuesFor(links, "pic"));

  section("Deskzo AI");
  const field = (t: SectionType, key: string) => schema.sectionDef(t).fields.find((f) => f.key === key)!;
  for (const [t, key] of [["video", "video"], ["map", "place"], ["socialLinks", "profiles"], ["stats", "numbers"], ["testimonials", "reviews"], ["progress", "bars"], ["priceTable", "plans"], ["logos", "logos"], ["slider", "slides"], ["buttons", "buttons"], ["picture", "image"]] as const) ok(`${schema.sectionDef(t).label}: Deskzo AI doesn't write "${field(t, key).label}"`, !ai.aiWritable(field(t, key)));
  for (const [t, key] of [["iconList", "items"], ["tabs", "tabs"], ["notice", "heading"], ["video", "heading"], ["testimonials", "heading"]] as const) ok(`${schema.sectionDef(t).label}: Deskzo AI may write "${field(t, key).label}"`, ai.aiWritable(field(t, key)));

  section("Drawn");
  const { DemoProvider } = load("../src/components/sites/studio/demo/store") as typeof import("../src/components/sites/studio/demo/store");
  const { SectionView } = load("../src/components/sites/studio/sections") as typeof import("../src/components/sites/studio/sections");
  const data = { ...structuredClone(template("bakery").data), sample: false };
  const draw = async (s: Section, editing = false) => {
    const doc = schema.checkSiteDoc(withSections([s]), "draft").value;
    const c = { doc, data, page: doc.pages[0]!, product: null, mode: "live" as const, base: "", editing, productBase: "/products" };
    return await renderHtml(createElement(DemoProvider, { storeKey: "zz", mode: "live", vertical: "bakery", base: "" }, createElement(SectionView, { c, s: doc.pages[0]!.sections[1]!, first: false })));
  };
  for (const t of ELEMENTS) {
    let html = "";
    let threw: unknown = null;
    try {
      html = await draw(schema.freshSection(t), true);
    } catch (err) {
      threw = err;
    }
    ok(`${schema.sectionDef(t).label}: a fresh one draws in the editor`, !threw && html.includes(`data-type="${t}"`), threw ? String(threw) : "");
  }

  const vid = await draw(sec("v1", "video", { eyebrow: "", heading: "Our kitchen", intro: "", video: `https://youtu.be/${YT}`, caption: "" }));
  ok("a video is YouTube's privacy-enhanced player, framed lazily, sent the page's origin", vid.includes(`src="https://www.youtube-nocookie.com/embed/${YT}?rel=0"`) && vid.includes('loading="lazy"') && vid.includes('referrerPolicy="strict-origin-when-cross-origin"') && vid.includes('title="Our kitchen (YouTube video)"'), vid.slice(0, 600));
  ok("…with no cover on the site, and one in the editor", !vid.includes('class="absolute inset-0"></div>') && (await draw(sec("v1", "video", { video: `https://youtu.be/${YT}` }), true)).includes('aria-hidden="true" class="absolute inset-0"'));
  ok("a video that isn't one draws nothing on the site", !(await draw(sec("v2", "video", { video: "https://evil.example/x" }))).includes("<iframe"));

  const mapHtml = await draw(sec("m1", "map", { place: "", height: "m" }));
  const address = data.business.address.join(", ");
  ok("a map with no place shows the business's address, with a link to open it", mapHtml.includes(`https://www.google.com/maps?q=${encodeURIComponent(address).replace(/&/g, "&amp;")}&amp;output=embed`) && mapHtml.includes("Open in Google Maps"), mapHtml.slice(0, 500));

  const soc = await draw(sec("s1", "socialLinks", { profiles: [{ network: "instagram", href: "javascript:alert(1)" }, { network: "whatsapp", href: "https://wa.me/919800000000" }] }));
  ok("a social link that isn't one isn't drawn; one that is opens in a new tab and names itself", !soc.includes("javascript:") && soc.includes('href="https://wa.me/919800000000"') && soc.includes('target="_blank"') && soc.includes("WhatsApp"), soc);

  const pic = await draw(sec("p1", "picture", { image: { media: PIC, alt: "Cakes" }, caption: "Fresh", href: "javascript:alert(1)" }));
  ok("a picture's link that isn't one is no link at all", pic.includes(`src="/media/${PIC}"`) && !pic.includes("<a ") && !pic.includes("javascript:"));

  const nums = await draw(sec("n1", "stats", { numbers: [{ value: "1,200+", label: "Cakes a week" }], countUp: true }));
  ok("numbers are served as written, for readers without scripts and for screen readers", (nums.match(/1,200\+/g) ?? []).length === 2 && nums.includes("Cakes a week"));

  const reviews = await draw(sec("t1", "testimonials", { heading: "Kind words", reviews: [{ quote: "Best bread in town.", name: "Asha", detail: "Indiranagar", photo: null }] }));
  ok("testimonials: their words and name, with no stars and no review markup", reviews.includes("Best bread in town.") && reviews.includes("Asha") && !reviews.includes("★") && !reviews.includes("itemprop") && !reviews.includes("Review"));

  const prices = await draw(sec("pt", "priceTable", { heading: "Prices", plans: [{ name: "Small", price: "₹499", period: "a cake", summary: "", features: "Serves 4\n\nCandles", action: null, featured: false }, { name: "Large", price: "₹999", period: "a cake", summary: "", features: "Serves 12", action: null, featured: true }] }));
  ok("the price table marks only the plan asked for, and lists what's included line by line", (prices.match(/Recommended/g) ?? []).length === 1 && prices.includes("Serves 4") && prices.includes("Candles") && prices.includes("₹999"));

  const tabsHtml = await draw(sec("tb", "tabs", { heading: "", tabs: [{ title: "Cakes", body: "Our cakes." }, { title: "Bread", body: "Our bread." }] }));
  ok("tabs: a tab list with the first shown and the rest hidden until chosen", tabsHtml.includes('role="tablist"') && tabsHtml.includes('aria-selected="true"') && /role="tabpanel"[^>]*hidden/.test(tabsHtml) && tabsHtml.includes("Our bread."));

  const slides = await draw(sec("sl", "slider", { slides: [{ image: { media: PIC, alt: "One" }, title: "First", text: "", action: { label: "Shop", href: "javascript:alert(1)" } }, { image: { media: PIC, alt: "Two" }, title: "", text: "", action: { label: "Menu", href: "/menu" } }], autoplay: true }));
  ok("a slideshow: Previous, Next and a dot a slide, and a Pause button when it moves on by itself", slides.includes("Previous slide") && slides.includes("Next slide") && slides.includes("Slide 2") && slides.includes("Pause the slideshow"));
  ok("…a slide's button that goes nowhere safe isn't drawn", !slides.includes("javascript:") && slides.includes('href="/menu"'));

  const bars = await draw(sec("pb", "progress", { bars: [{ label: "Baked today", percent: "70" }] }));
  ok("a progress bar says its share in words and fills to it", bars.includes("70%") && bars.includes("width:70%"));

  const notice = await draw(sec("nt", "notice", { kind: "warning", heading: "Closed on Monday", body: "", action: null }));
  ok("a notice says what kind it is to screen readers", notice.includes("Please note: ") && notice.includes("Closed on Monday"));

  const space = await draw(sec("dv", "divider", {}, { layout: "line" }));
  ok("a line is a separator", space.includes("<hr"));

  console.log(`\n${failures === 0 ? `All ${passes} website element checks passed.` : `${failures} of ${passes + failures} website element checks FAILED.`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
