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

// The editor's and the site's parts import style sheets, fonts and Next's navigation; none is needed to draw them here.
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
// The site's fonts come from Next's build; outside it, a class name for each will do.
const fonts = new Proxy({}, { get: (_, name) => () => ({ variable: `font-${String(name)}`, className: String(name), style: { fontFamily: String(name) } }) });
const realLoad = internals._load;
internals._load = function (this: unknown, request: string, parent: unknown, isMain: boolean) {
  if (request.endsWith(".css")) return {};
  if (request === "next/navigation") return navigation;
  if (request === "next/font/google") return fonts;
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

  await moreElements(draw, data);
  await siteExtras(draw, data);
  await lastOfElementor(draw, data);

  console.log(`\n${failures === 0 ? `All ${passes} website element checks passed.` : `${failures} of ${passes + failures} website element checks FAILED.`}`);
  process.exit(failures === 0 ? 0 : 1);
}

/**
 * The More group (owner, 6 Dec 2026: "build the remaining elementor features"; src/lib/sites/studio/more-sections.ts):
 * Countdown, Flip boxes, Animated heading, Picture with points, Share buttons, Table of contents, Price list and Video
 * playlist.
 *
 *   · each is in the More group with an icon no other section has, in Basic plans too, and a fresh one publishes as it
 *     is in a site with nothing else;
 *   · a countdown's date is read by its own pattern, as India time, and only a real date and time counts; the page is
 *     served with no ticking value and one sentence for screen readers;
 *   · a point's place is 0–100 per cent: one out of range is put in the middle by a save and never placed when drawn;
 *   · a playlist's videos are YouTube (privacy-enhanced) or Vimeo only, as the Video element's;
 *   · Deskzo AI never writes the facts: a countdown's date, a price list's prices, a playlist's videos, points' places.
 */
const MORE = ["countdown", "flipBoxes", "animatedHeadline", "hotspots", "shareButtons", "toc", "priceList", "videoPlaylist"] as const satisfies readonly SectionType[];

/** A site with one page and nothing on it but `sections`: no design's sections to lean on. */
function minimalDoc(sections: Section[]): Doc {
  return {
    v: 2,
    name: "A bakery",
    vertical: "bakery",
    tokens: {
      colors: { bg: "#fffaf3", surface: "#f4ece0", text: "#2b1d12", muted: "#6b5a4a", accent: "#8a3b12", onAccent: "#ffffff", line: "#e3d6c4" },
      fonts: { heading: "fraunces", body: "jakarta" },
      radius: "soft",
      buttons: "solid",
      scale: "m",
      eyebrowCase: "upper",
    },
    chrome: { header: { style: "bakery", announcement: "", showAnnouncement: false, action: null, sticky: true }, footer: { blurb: "", note: "", showHours: true } },
    pages: [{ id: "home", slug: "home", title: "Home", inNav: true, kind: "standard", seo: { title: "", description: "" }, sections }],
  };
}

type Draw = (s: Section, editing?: boolean) => Promise<string>;
type Data = import("../src/lib/sites/studio/data").SiteData;

async function moreElements(draw: Draw, data: Data) {
  const more = load("../src/lib/sites/studio/more-sections") as typeof import("../src/lib/sites/studio/more-sections");
  const widgets = load("../src/components/sites/studio/more-widgets") as typeof import("../src/components/sites/studio/more-widgets");
  const { sectionIcon } = load("../src/components/sites/studio/editor/navigator") as typeof import("../src/components/sites/studio/editor/navigator");
  const { LayoutGrid } = load("lucide-react") as typeof import("lucide-react");
  const { DemoProvider } = load("../src/components/sites/studio/demo/store") as typeof import("../src/components/sites/studio/demo/store");
  const { SectionView } = load("../src/components/sites/studio/sections") as typeof import("../src/components/sites/studio/sections");
  const label = (t: SectionType) => schema.sectionDef(t).label;

  section("More: in the library");
  const others = schema.SECTION_TYPES.filter((t) => !(MORE as readonly string[]).includes(t));
  for (const t of MORE) {
    const def = schema.sectionDef(t);
    ok(`${def.label}: in the More group, with an icon no other section has, in Basic plans too`, def.group === "More" && sectionIcon(t) !== LayoutGrid && others.every((o) => sectionIcon(o) !== sectionIcon(t)) && !editions.sectionIsPro(t));
  }
  ok("each More element's icon is its own", new Set(MORE.map((t) => sectionIcon(t))).size === MORE.length);
  ok("the More group is these eight", schema.SECTION_TYPES.filter((t) => schema.sectionDef(t).group === "More").length === MORE.length);
  ok("Call to action with a picture isn't a second section: Call to action already takes one", schema.sectionDef("cta").fields.some((f) => f.key === "image" && f.kind === "image") && !(schema.SECTION_TYPES as readonly string[]).includes("ctaPicture"));

  section("More: fresh from the library");
  for (const t of MORE) {
    const s = schema.freshSection(t);
    const checked = schema.checkSiteDoc(minimalDoc([s]), "publish");
    ok(`${label(t)}: a fresh one publishes as it is, in a site with nothing else`, checked.ok && checked.issues.length === 0 && isDeepStrictEqual(checked.value.pages[0]!.sections[0]!.props, s.props), checked.issues.length ? checked.issues : checked.value.pages[0]!.sections[0]!.props);
    ok(`${label(t)}: …and a draft save keeps it as it is`, isDeepStrictEqual(schema.checkSiteDoc(withSections([s]), "draft").value.pages[0]!.sections[1]!.props, s.props));
    let html = "";
    let threw: unknown = null;
    try {
      html = await draw(s, true);
    } catch (err) {
      threw = err;
    }
    ok(`${label(t)}: a fresh one draws in the editor`, !threw && html.includes(`data-type="${t}"`), threw ? String(threw) : "");
  }

  section("Countdown");
  const IST = (y: number, mo: number, d: number, h: number, mi: number) => Date.UTC(y, mo - 1, d, h, mi) - 330 * 60_000;
  const dates: [string, number | null][] = [
    ["2026-12-31T18:00", IST(2026, 12, 31, 18, 0)],
    ["2026-12-31 18:00", IST(2026, 12, 31, 18, 0)],
    [" 2027-01-01T00:00 ", Date.UTC(2026, 11, 31, 18, 30)],
    ["2028-02-29T09:30", IST(2028, 2, 29, 9, 30)],
    ["2027-02-29T09:30", null],
    ["2026-02-30T10:00", null],
    ["2026-04-31T10:00", null],
    ["2026-13-01T10:00", null],
    ["2026-12-00T10:00", null],
    ["2026-12-31T24:00", null],
    ["2026-12-31T18:60", null],
    ["2026-12-31T18:00Z", null],
    ["2026-12-31T18:00:00", null],
    ["2026-12-31T6:00", null],
    ["31/12/2026 18:00", null],
    ["2026-12-31", null],
    ["1999-12-31T23:59", null],
    ["", null],
  ];
  for (const [raw, want] of dates) ok(`"${raw}" → ${want === null ? "not a date and time" : new Date(want).toISOString()}`, more.countdownEnd(raw) === want, more.countdownEnd(raw));
  ok("the pattern is the whole of what's typed: nothing before or after it", more.COUNTDOWN_AT.test("2026-12-31T18:00") && !more.COUNTDOWN_AT.test("x2026-12-31T18:00") && !more.COUNTDOWN_AT.test("2026-12-31T18:00 x"));
  const typedLong = schema.checkSiteDoc(withSections([sec("cd", "countdown", { ...schema.freshSection("countdown").props, endsAt: "2026-12-31T18:00:00" })]), "draft").value.pages[0]!.sections[1]!.props.endsAt;
  ok("seconds typed after the minutes are cut off by a save, leaving a date and time that counts", typedLong === "2026-12-31T18:00" && more.countdownEnd(typedLong) !== null, typedLong);
  const freshAt = more.countdownParts(schema.freshSection("countdown").props.endsAt);
  const freshEnd = more.countdownEnd(schema.freshSection("countdown").props.endsAt);
  ok("a new countdown counts to two weeks ahead, at 10 in the morning", !!freshAt && freshAt.hour === 10 && freshAt.minute === 0 && freshEnd !== null && freshEnd - Date.now() > 13 * 86_400_000 && freshEnd - Date.now() < 15 * 86_400_000, freshAt);
  ok("Deskzo AI doesn't write a countdown's date, and may write its words", !ai.aiWritable(schema.sectionDef("countdown").fields.find((f) => f.key === "endsAt")!) && ai.aiWritable(schema.sectionDef("countdown").fields.find((f) => f.key === "over")!));

  const cd = await draw(sec("cd", "countdown", { eyebrow: "", heading: "Diwali hampers", intro: "", endsAt: "2026-12-31T18:00", over: "Orders are closed.", action: { label: "Order", href: "javascript:alert(1)" } }));
  ok("a countdown is served with no ticking value: dashes, and the date it counts to", (cd.match(/––/g) ?? []).length === 4 && cd.includes("Until Thursday 31 December 2026, 6:00 pm, India time"), cd.slice(0, 1200));
  ok("…its numbers are hidden from screen readers, which get a sentence instead", /<div aria-hidden="true" class="flex flex-wrap[^"]*">.*Days.*Seconds/s.test(cd) && cd.includes('<p class="sr-only"></p>'));
  ok("…and a button that goes nowhere safe isn't drawn", !cd.includes("javascript:") && !cd.includes(">Order<"));
  ok("the sentence says what's left as a person would, to the units that matter", widgets.leftInWords((3 * 1440 + 4 * 60 + 5) * 60_000 + 30_000) === "3 days, 4 hours left" && widgets.leftInWords(3 * 86_400_000) === "3 days left" && widgets.leftInWords(61 * 60_000) === "1 hour, 1 minute left" && widgets.leftInWords(5 * 60_000) === "5 minutes left" && widgets.leftInWords(59_000) === "Less than a minute left");
  const cdBad = sec("cb", "countdown", { heading: "Soon", endsAt: "31/12/2026" });
  ok("a date that isn't one shows no countdown on the site, and says how to write it in the editor", !(await draw(cdBad)).includes("Days") && (await draw(cdBad, true)).includes("like 2026-12-31T18:00"));

  section("Picture with points");
  const spotsField = schema.sectionDef("hotspots").fields.find((f) => f.key === "spots")!;
  const xField = spotsField.kind === "list" ? spotsField.fields.find((f) => f.key === "x")! : null;
  ok("a point's place is chosen from 0 to 100 per cent, in fives, the middle first", xField?.kind === "select" && xField.options.length === 21 && xField.options[0]!.value === "50" && xField.options.every((o) => Number(o.value) >= 0 && Number(o.value) <= 100 && Number(o.value) % 5 === 0));
  const outOfRange = schema.checkSiteDoc(withSections([sec("hs", "hotspots", { image: { media: PIC, alt: "The counter" }, spots: [{ label: "Far off", text: "", x: "140", y: "-5" }, { label: "Odd", text: "", x: "37", y: "abc" }, { label: "Right", text: "", x: "30", y: "70" }] })]), "draft").value.pages[0]!.sections[1]!.props.spots as { x: string; y: string }[];
  ok("a place out of range, or not in fives, is put in the middle by a save; one in range is kept", outOfRange[0]!.x === "50" && outOfRange[0]!.y === "50" && outOfRange[1]!.x === "50" && outOfRange[1]!.y === "50" && outOfRange[2]!.x === "30" && outOfRange[2]!.y === "70", outOfRange);
  // Drawn straight from what was given, as a design written elsewhere might hold it: the drawing's own guard.
  const rawSpots = sec("hs", "hotspots", { eyebrow: "", heading: "Our counter", intro: "", image: { media: PIC, alt: "The counter" }, spots: [{ label: "Far off", text: "Never placed", x: "140", y: "50" }, { label: "Sourdough", text: "Baked at six", x: "30", y: "70" }] });
  const rawDoc = withSections([rawSpots]);
  const rawCtx = { doc: rawDoc, data, page: rawDoc.pages[0]!, product: null, mode: "live" as const, base: "", editing: false, productBase: "/products" };
  const spotsHtml = await renderHtml(createElement(DemoProvider, { storeKey: "zz", mode: "live", vertical: "bakery", base: "" }, createElement(SectionView, { c: rawCtx, s: rawSpots, first: false })));
  ok("a point out of range isn't placed on the picture, but is still listed under it", !spotsHtml.includes("left:140%") && !spotsHtml.includes("Point 1: Far off") && spotsHtml.includes("Far off") && spotsHtml.includes("Never placed"), spotsHtml.slice(0, 1500));
  ok("a point in range is a button at its place, closed until chosen", spotsHtml.includes("left:30%;top:70%") && spotsHtml.includes('aria-label="Point 2: Sourdough"') && spotsHtml.includes('aria-expanded="false"'));
  ok("the points are listed under the picture in order, for screen readers and touch", /<ol aria-label="The points on the picture"[^>]*>.*Far off.*Sourdough.*Baked at six/s.test(spotsHtml));
  ok("Deskzo AI doesn't place the points", !ai.aiWritable(spotsField));

  section("Video playlist");
  const playlistOf = (videos: { title: string; video: string }[]) => sec("vp", "videoPlaylist", { eyebrow: "", heading: "Our kitchen", intro: "", videos });
  const badPlaylist = withSections([playlistOf([{ title: "Kneading", video: `https://youtu.be/${YT}` }, { title: "Elsewhere", video: "https://evil.example/clip" }, { title: "Nothing", video: "" }])]);
  const playIssues = issuesFor(badPlaylist, "vp");
  ok("publishing a playlist video that isn't YouTube or Vimeo says so, once", playIssues.filter((i) => i.message.includes("isn't a YouTube or Vimeo")).length === 1 && playIssues.some((i) => i.path.endsWith("videos[1].video")), playIssues);
  ok("…one with no address says it's empty", playIssues.some((i) => i.path.endsWith("videos[2].video") && i.message.includes("Video address is empty")));
  ok("…a draft keeps them as typed", (schema.checkSiteDoc(badPlaylist, "draft").value.pages[0]!.sections[1]!.props.videos as { video: string }[])[1]!.video === "https://evil.example/clip");
  ok("Deskzo AI doesn't choose the videos", !ai.aiWritable(schema.sectionDef("videoPlaylist").fields.find((f) => f.key === "videos")!));
  const playing = await draw(playlistOf([{ title: "Kneading", video: `https://youtu.be/${YT}` }, { title: "Elsewhere", video: "https://evil.example/clip" }, { title: "Shaping", video: "https://vimeo.com/76979871" }]));
  ok("one player: YouTube's privacy-enhanced one, framed lazily, sent the page's origin", (playing.match(/<iframe/g) ?? []).length === 1 && playing.includes(`src="https://www.youtube-nocookie.com/embed/${YT}?rel=0"`) && playing.includes('loading="lazy"') && playing.includes('referrerPolicy="strict-origin-when-cross-origin"') && playing.includes('title="Kneading (YouTube video)"'), playing.slice(0, 1500));
  ok("…with the videos that can play listed to choose from, and the one that can't left out", playing.includes("Shaping") && !playing.includes("Elsewhere") && playing.includes('aria-current="true"'));
  ok("…with no cover on the site, and one in the editor", !playing.includes('aria-hidden="true" class="absolute inset-0"></div>') && (await draw(playlistOf([{ title: "Kneading", video: `https://youtu.be/${YT}` }]), true)).includes('aria-hidden="true" class="absolute inset-0"'));
  ok("a playlist with nothing that plays draws no player on the site", !(await draw(playlistOf([{ title: "Elsewhere", video: "https://evil.example/clip" }]))).includes("<iframe"));

  section("The others");
  const flip = await draw(sec("fb", "flipBoxes", { heading: "", boxes: [{ icon: "cake", image: null, title: "Cakes", text: "For birthdays and weddings.", action: { label: "Order a cake", href: "/order" } }, { icon: "wheat", image: null, title: "Bread", text: "Baked every morning.", action: { label: "Bad", href: "javascript:alert(1)" } }] }));
  ok("flip boxes: both sides are on the page, the back's words and button too", flip.includes("Cakes") && flip.includes("For birthdays and weddings.") && flip.includes('href="/order"'));
  ok("…they turn on hover or keyboard focus, and fade instead for less motion", flip.includes("group-hover/flip:rotate-y-180") && flip.includes("group-focus-within/flip:rotate-y-180") && flip.includes("motion-reduce:group-hover/flip:opacity-100"));
  ok("…a box whose back has no button takes the keyboard's focus itself; a button that isn't one isn't drawn", (flip.match(/tabindex="0"/gi) ?? []).length === 1 && !flip.includes("javascript:"));
  ok("…in the editor both sides are shown, still", !(await draw(sec("fb", "flipBoxes", { boxes: [{ icon: "cake", title: "Cakes", text: "Hi", action: null }] }), true)).includes("rotate-y-180"));

  const headline = await draw(sec("ah", "animatedHeadline", { eyebrow: "", heading: "Fresh bread", words: ["every morning", "for every occasion", "baked here"], after: "", effect: "type" }));
  ok("an animated heading is one sentence with every word for screen readers", headline.includes('<span class="sr-only">Fresh bread every morning, for every occasion and baked here</span>'));
  ok("…served with the first words whole, and every word at once for less motion", headline.includes(">every morning<") && headline.includes('class="hidden motion-reduce:inline"'));
  ok("Deskzo AI may write an animated heading's words", ai.aiWritable(schema.sectionDef("animatedHeadline").fields.find((f) => f.key === "words")!));

  const share = await draw(sec("sh", "shareButtons", { heading: "Share this page", whatsapp: true, facebook: false, x: true, linkedin: true, email: true, copyLink: true }, { layout: "names" }));
  ok("share buttons: the ones switched on, with no address until the page is in the browser", share.includes("WhatsApp") && share.includes("LinkedIn") && share.includes("Copy link") && !share.includes("Facebook") && !share.includes("wa.me") && !share.includes("href="), share.slice(0, 1200));
  ok("…and somewhere to say the link was copied", share.includes('role="status"'));

  const tocDoc = await draw(sec("tc", "toc", { heading: "On this page", numbered: true }));
  const page = withSections([sec("tc", "toc", { heading: "On this page", numbered: true }), sec("fq", "faq", { heading: "Questions", items: [] }), { ...sec("hd", "text", { heading: "Hidden away", body: [] }), hidden: true }, sec("pl", "priceList", { heading: "", entries: [] }), sec("an", "animatedHeadline", { heading: "Made for", words: ["you", "everyone"] })]);
  const tocCtx = { doc: page, data, page: page.pages[0]!, product: null, mode: "live" as const, base: "", editing: false, productBase: "/products" };
  const tocHtml = await renderHtml(createElement(DemoProvider, { storeKey: "zz", mode: "live", vertical: "bakery", base: "" }, createElement(SectionView, { c: tocCtx, s: page.pages[0]!.sections[1]!, first: false })));
  ok("a table of contents links to this page's sections with a heading, by their ids", tocHtml.includes('href="#fq"') && tocHtml.includes(">Questions<") && tocHtml.includes('href="#an"') && tocHtml.includes("Made for you and everyone"), tocHtml);
  ok("…leaving out hidden ones, ones with no heading, and itself", !tocHtml.includes("Hidden away") && !tocHtml.includes('href="#pl"') && !tocHtml.includes('href="#tc"'));
  ok("…numbered when asked, in a navigation landmark", tocHtml.includes("<ol") && tocHtml.includes('<nav aria-label="On this page"') && tocDoc.includes("<nav"));

  const prices = await draw(sec("pr", "priceList", { eyebrow: "", heading: "Breads", intro: "", entries: [{ name: "Sourdough", price: "₹220", detail: "A 700 g loaf.", image: null, href: "" }, { name: "Focaccia", price: "₹180", detail: "", image: null, href: "javascript:alert(1)" }], note: "" }, { layout: "two" }));
  ok("a price list: name, dots and price on one line, the dots hidden from screen readers", /Sourdough<\/span><\/span><span aria-hidden="true" class="[^"]*border-dotted[^"]*"><\/span><span[^>]*>₹220</.test(prices) && prices.includes("A 700 g loaf."), prices.slice(0, 1500));
  ok("…in two columns when asked, and a link that isn't one is no link", prices.includes("@3xl:grid-cols-2") && !prices.includes("javascript:"));
  ok("Deskzo AI doesn't write a price list's prices", !ai.aiWritable(schema.sectionDef("priceList").fields.find((f) => f.key === "entries")!));
}

/**
 * Site-wide features and section effects (owner, 6 Dec 2026: "build the remaining elementor features"), and Website ›
 * Features (src/lib/sites/studio/features.ts):
 *
 *   · effects are kept only as the editor sets them: a second colour to fade to (Pro, as own colours are), a video that
 *     is YouTube or Vimeo by the time it is published, a shape along an edge, an entrance, a picture scrolling slower;
 *   · the footer's social links, the chat button and the cookie notice's link are kept as typed in a draft and checked
 *     on publishing; a link that isn't one is never drawn; WhatsApp opens a chat with the number;
 *   · popups: at most five, each for every page, the front page or a page the site has; drawn for visitors and the
 *     owner's preview only, never the editor or a design's picture;
 *   · the site's own 404 page and the coming-soon screen; Website › Features says where each feature is used.
 */
async function siteExtras(draw: Draw, data: Data) {
  const { StudioSite, notFoundPage } = load("../src/components/sites/studio/site") as typeof import("../src/components/sites/studio/site");
  const { bgVideoSrc } = load("../src/components/sites/studio/effects") as typeof import("../src/components/sites/studio/effects");
  const features = load("../src/lib/sites/studio/features") as typeof import("../src/lib/sites/studio/features");
  const { HEADING_WEIGHT } = load("../src/components/sites/studio/style") as typeof import("../src/components/sites/studio/style");
  const offline = load("../src/lib/sites/offline") as typeof import("../src/lib/sites/offline");

  section("Section effects");
  const styled = (style: Record<string, unknown>) => schema.checkSiteDoc(withSections([sec("fx", "text", schema.freshSection("text").props, style as Section["style"])]), "draft").value.pages[0]!.sections[1]!.style;
  ok("a second colour is kept, with its direction; Down is the default and isn't stored", isDeepStrictEqual(styled({ bg2: "#AABBCC", gradient: "corner" }), { bg2: "#aabbcc", gradient: "corner" }) && isDeepStrictEqual(styled({ bg2: "#aabbcc", gradient: "down" }), { bg2: "#aabbcc" }));
  ok("…and nothing that isn't a colour", isDeepStrictEqual(styled({ bg2: "red", gradient: "corner" }), {}));
  ok("shapes, their colour and an entrance are kept as chosen, anything else dropped", isDeepStrictEqual(styled({ shapeTop: "wave", shapeBottom: "nope", shapeTone: "surface", motion: "rise" }), { shapeTop: "wave", shapeTone: "surface", motion: "rise" }) && isDeepStrictEqual(styled({ motion: "spin" }), {}));
  ok("the slower-scrolling picture needs a picture", isDeepStrictEqual(styled({ parallax: true }), {}) && styled({ parallax: true, bgImage: { media: PIC, alt: "x" } }).parallax === true);
  ok("a background video keeps its darkening, as a picture does", styled({ bgVideo: `https://youtu.be/${YT}`, overlay: "strong" }).overlay === "strong");
  const badBg = withSections([sec("bv", "text", schema.freshSection("text").props, { bgVideo: "https://evil.example/clip.mp4" })]);
  ok("a background video that isn't YouTube or Vimeo: kept in a draft, refused on publishing", issuesFor(badBg, "bv", "draft").length === 0 && issuesFor(badBg, "bv").some((i) => i.message.includes("background video")));
  ok("a background video plays silent, looping and without controls from the privacy-enhanced player", bgVideoSrc(`https://youtu.be/${YT}`) === `https://www.youtube-nocookie.com/embed/${YT}?autoplay=1&mute=1&loop=1&playlist=${YT}&controls=0&playsinline=1&rel=0&disablekb=1&iv_load_policy=3`);
  ok("…Vimeo's as a background, and nothing for another address", bgVideoSrc("https://vimeo.com/76979871") === "https://player.vimeo.com/video/76979871?dnt=1&background=1" && bgVideoSrc("https://evil.example/v") === null);
  const before = withSections([sec("pro", "text", schema.freshSection("text").props)]);
  const after = withSections([sec("pro", "text", schema.freshSection("text").props, { bg2: "#112233" })]);
  ok("a second colour is Pro, as a section's own colours are", editions.editionProblems(before, after, "basic").some((p) => p.includes("own colours")) && editions.editionProblems(before, after, "pro").length === 0);

  const shaped = await draw(sec("sh", "text", schema.freshSection("text").props, { shapeBottom: "wave", motion: "fade" }));
  ok("a shape is drawn along the edge, out of screen readers' way, and the section waits to come in", shaped.includes('preserveAspectRatio="none"') && /<svg aria-hidden="true"/.test(shaped) && shaped.includes('data-motion="fade"'));
  const shapedEditing = await draw(sec("sh", "text", schema.freshSection("text").props, { motion: "fade" }), true);
  ok("…never in the editor, where every section stays put", !shapedEditing.includes("data-motion"));
  const video = await draw(sec("bv", "text", schema.freshSection("text").props, { bgVideo: `https://youtu.be/${YT}` }));
  ok("a background video isn't in the served page: it joins in the browser, from a tablet up, without reduced motion", !video.includes("<iframe"));
  ok("every font has its heading weight", schema.FONT_KEYS.every((f) => typeof HEADING_WEIGHT[f] === "number"));

  section("Site-wide");
  const base = template("bakery").doc as Doc;
  const site = (patch: Partial<Doc> & { chrome?: Doc["chrome"] }) => ({ ...structuredClone(base), ...patch }) as Doc;
  const withChrome = (footer: Partial<Doc["chrome"]["footer"]>, chat?: Doc["chrome"]["chat"]) => site({ chrome: { ...structuredClone(base.chrome), footer: { ...base.chrome.footer, ...footer }, ...(chat ? { chat } : {}) } });
  const social = withChrome({ social: [{ network: "instagram", href: "https://instagram.com/crumb" }, { network: "facebook", href: "javascript:alert(1)" }] });
  const socialIssues = schema.checkSiteDoc(social, "publish").issues.filter((i) => i.path.startsWith("chrome.footer.social"));
  ok("footer social links: a draft keeps them as typed; publishing names the one that can't be used", schema.checkSiteDoc(social, "draft").value.chrome.footer.social?.length === 2 && socialIssues.length === 1 && socialIssues[0]!.path === "chrome.footer.social.1.href");
  const live = async (doc: Doc, mode: "live" | "demo" | "edit" = "live", extra: Record<string, unknown> = {}, at?: ReturnType<typeof notFoundPage>) => {
    const clean = schema.checkSiteDoc(doc, "draft").value;
    return await renderHtml(createElement(StudioSite, { doc: clean, data, at: at ?? { page: clean.pages[0]!, product: null }, mode, storeKey: "zz", editing: mode === "edit", ...extra }));
  };
  const socialHtml = await live(social);
  ok("…the footer draws the one that is a link, never the other", socialHtml.includes('href="https://instagram.com/crumb"') && socialHtml.includes('aria-label="Instagram"') && !socialHtml.includes("javascript:"));

  const chat = withChrome({}, { kind: "whatsapp", number: "+91 98000 12345", message: "Hello, a cake please" });
  const chatHtml = await live(chat);
  ok("a WhatsApp button opens a chat with the number and the first message", chatHtml.includes('href="https://wa.me/919800012345?text=Hello%2C%20a%20cake%20please"') && chatHtml.includes("Chat with us on WhatsApp"));
  const call = await live(withChrome({}, { kind: "call", number: "080 4000 1234", message: "ignored" }));
  ok("a call button rings the number, and keeps no message", call.includes('href="tel:+08040001234"') && schema.checkSiteDoc(withChrome({}, { kind: "call", number: "080 4000 1234", message: "x" }), "draft").value.chrome.chat?.message === "");
  const badChat = withChrome({}, { kind: "whatsapp", number: "98", message: "" });
  ok("a number too short to dial: kept in a draft, not drawn, and publishing asks for it", schema.checkSiteDoc(badChat, "publish").issues.some((i) => i.path === "chrome.chat.number") && !(await live(badChat)).includes("wa.me"));

  const cookies = schema.checkSiteDoc(site({ cookies: { text: "", policy: "javascript:alert(1)" } }), "publish");
  ok("the cookie notice's link must be a link on publishing", cookies.issues.some((i) => i.path === "cookies.policy"));

  const pages = base.pages;
  const other = pages.find((p) => p.slug !== "home")!;
  const pop = (o: Partial<import("../src/lib/sites/studio/schema").Popup>) => ({ id: "p1", on: true, heading: "Fresh today", text: "Ten per cent off", image: null, action: { label: "See the menu", href: "/menu" }, when: "delay", delay: "5", where: "all", repeat: "once", look: "centre", ...o });
  const popped = schema.checkSiteDoc(site({ popups: [pop({ where: "gone" }), pop({ id: "p1", where: other.id }), pop({ id: "p3", on: true, heading: "" })] as Doc["popups"] }), "publish");
  ok("popups: a page that isn't there reads as every page; two with one id are told apart", popped.value.popups?.[0]?.where === "all" && popped.value.popups?.[1]?.where === other.id && popped.value.popups?.[1]?.id === "p1-x");
  ok("…one switched on needs its heading to publish", popped.issues.some((i) => i.path === "popups.2.heading"));
  ok("…at most five", schema.checkSiteDoc(site({ popups: Array.from({ length: 6 }, (_, i) => pop({ id: `p${i}` })) as Doc["popups"] }), "draft").value.popups?.length === 5);
  const popDoc = site({ popups: [pop({}), pop({ id: "p2", heading: "Only elsewhere", where: other.id })] as Doc["popups"] });
  const popLive = await live(popDoc);
  ok("on the site: the front page's popup is drawn, closed, as a dialog; another page's isn't", popLive.includes('class="studio-popup studio-popup-centre"') && popLive.includes("Fresh today") && !popLive.includes("Only elsewhere") && !/<dialog[^>]* open/.test(popLive));
  ok("…never in the editor or a design's picture", !(await live(popDoc, "edit")).includes("studio-popup") && !(await live(popDoc, "demo")).includes("studio-popup"));
  ok("…and in the owner's preview, to be checked", (await live(popDoc, "demo", { preview: true })).includes("Fresh today"));

  const nf = notFoundPage(site({ notFound: { heading: "Lost the crumbs", text: "" } }));
  ok("the 404 page: the site's own heading, Deskzo's words where none, and a way to the front page", nf.page.sections[0]!.props.heading === "Lost the crumbs" && nf.page.sections[0]!.props.intro === schema.NOT_FOUND_DEFAULT.text);
  const nfHtml = await live(base, "live", {}, notFoundPage(base));
  ok("…drawn with the header and footer and a button home", nfHtml.includes(schema.NOT_FOUND_DEFAULT.heading.replace("'", "&#x27;")) && nfHtml.includes("Go to the front page") && nfHtml.includes("<footer"));
  ok("…and an empty one isn't kept", schema.checkSiteDoc(site({ notFound: { heading: " ", text: "" } }), "draft").value.notFound === undefined);

  const soon = await live(base, "live", { offline: offline.offlineWords({ mode: "soon", heading: "", text: "" }) });
  ok("coming soon: the screen and the name, with no menu and no footer", soon.includes("Coming soon") && !soon.includes("<footer") && !soon.includes('aria-label="Main"'));
  ok("…and the offline setting is only one of its two screens", offline.cleanOffline({ mode: "soon", heading: "x" })?.mode === "soon" && offline.cleanOffline({ mode: "closed" }) === null && offline.cleanOffline(null) === null);

  section("Website › Features");
  const used = withSections([sec("u1", "map", schema.freshSection("map").props, { motion: "rise", shapeTop: "curve" })]);
  used.popups = [pop({}) as import("../src/lib/sites/studio/schema").Popup];
  const usage = features.featureUsage(schema.checkSiteDoc(used, "draft").value);
  const home = used.pages[0]!.title;
  ok("where a section kind is used: its pages", usage.get("map")?.includes(home) === true && !usage.has("countdown"));
  ok("…and the effects a page's sections have, and site-wide ones as the whole site", usage.get("motion")?.includes(home) === true && usage.get("shapes")?.includes(home) === true && isDeepStrictEqual(usage.get("popups"), ["Whole site"]));
  const rows = features.featureRows(schema.checkSiteDoc(used, "draft").value, ["countdown", "popups"]);
  const row = (k: string) => rows.find((r) => r.key === k)!;
  ok("every section kind and site-wide feature is listed once", new Set(rows.map((r) => r.key)).size === rows.length && rows.length === schema.SECTION_TYPES.length + features.SITE_FEATURES.length);
  ok("switched off: said so, and still in use where it is", row("countdown").off && row("countdown").usedOn.length === 0 && row("popups").off && row("popups").usedOn.length === 1);
  ok("the editor offers what is on, and what is off but already used where it is shown", features.offers([], "map") && !features.offers(["map"], "map") && features.offers(["map"], "map", true));
  ok("only known keys are switches", features.isFeatureKey("map") && features.isFeatureKey("chatButton") && !features.isFeatureKey("nope") && isDeepStrictEqual(offline.cleanFeatureKeys(["map", "map", "<x>", 3]), ["map"]));
}

/**
 * The rest of Elementor's list (owner, 6 Dec 2026: "build the remaining ones too"): sections that stay on screen, a
 * background slideshow, card lines and shadows, the site's own colours beyond seven, uploaded fonts, copying and pasting
 * a section's style, and sections saved to reuse.
 */
async function lastOfElementor(draw: Draw, data: Data) {
  const { StudioSite } = load("../src/components/sites/studio/site") as typeof import("../src/components/sites/studio/site");
  const style = load("../src/components/sites/studio/style") as typeof import("../src/components/sites/studio/style");
  const features = load("../src/lib/sites/studio/features") as typeof import("../src/lib/sites/studio/features");
  const clip = load("../src/lib/sites/studio/style-clipboard") as typeof import("../src/lib/sites/studio/style-clipboard");
  const fonts = load("../src/lib/sites/font-files") as typeof import("../src/lib/sites/font-files");
  const savedLib = load("../src/lib/sites/saved-sections") as typeof import("../src/lib/sites/saved-sections");
  const text = () => schema.freshSection("text").props;
  const styled = (st: Record<string, unknown>) => schema.checkSiteDoc(withSections([sec("fx", "text", text(), st as Section["style"])]), "draft").value.pages[0]!.sections[1]!.style;
  const pic = (n: number) => ({ media: "c" + String(n).repeat(24).slice(0, 24), alt: "x" });

  section("Stays on screen, slideshow");
  ok("staying at the top or bottom is kept, anything else dropped", styled({ sticky: "top" }).sticky === "top" && styled({ sticky: "bottom" }).sticky === "bottom" && styled({ sticky: "middle" }).sticky === undefined);
  const slides = styled({ bgImage: pic(1), bgSlides: [pic(2), { ...pic(3), alt: "said" }, { src: "javascript:alert(1)", alt: "" }, pic(4), pic(5), pic(6), pic(7)] }).bgSlides ?? [];
  ok("a slideshow keeps up to five more pictures, with no words for screen readers, and nothing that isn't a picture", slides.length === 5 && slides.every((x) => x.alt === "") && !JSON.stringify(slides).includes("javascript"));
  ok("…and needs the background picture it takes turns with", styled({ bgSlides: [pic(2)] }).bgSlides === undefined);
  const sticky = await draw(sec("st", "text", text(), { sticky: "top" }));
  ok("on the site a section that stays is marked so; in the editor it stays put", sticky.includes("studio-sticky-top") && !(await draw(sec("st", "text", text(), { sticky: "top" }), true)).includes("studio-sticky"));
  const show = await draw(sec("sl", "text", text(), { bgImage: pic(1), bgSlides: [pic(2), pic(3)] }));
  ok("on the site all the pictures are drawn, the first showing", (show.match(/class="studio-slide /g) ?? []).length === 3 && show.includes('style="opacity:1"') && (show.match(/style="opacity:0"/g) ?? []).length === 2);
  const showEditing = await draw(sec("sl", "text", text(), { bgImage: pic(1), bgSlides: [pic(2), pic(3)] }), true);
  ok("…in the editor, the first only", !showEditing.includes("studio-slide") && showEditing.includes(`/media/${pic(1).media}`) && !showEditing.includes(`/media/${pic(2).media}`));

  section("Your own colours");
  const withPalette = (palette: unknown, sections: Section[] = []) => {
    const d = withSections(sections);
    (d.tokens as unknown as Record<string, unknown>).palette = palette;
    return d;
  };
  const p1 = schema.checkSiteDoc(withPalette([{ id: "c2", name: "Leaf", hex: "#3B6E5A" }, { name: "", hex: "#112233" }, { id: "c2", name: "Twice", hex: "#000000" }]), "draft").value.tokens.palette ?? [];
  ok("each colour in its own slot, named, in lower case; one in a slot twice is dropped", isDeepStrictEqual(p1, [{ id: "c2", name: "Leaf", hex: "#3b6e5a" }, { id: "c1", name: "Colour 1", hex: "#112233" }]), p1);
  ok("a colour without a colour is asked for", schema.checkSiteDoc(withPalette([{ id: "c1", name: "Oops", hex: "green" }]), "draft").issues.some((i) => i.path === "tokens.palette.0.hex"));
  ok("a section's own colour may point at a slot; not at one that can't be", styled({ bg: "@C3", fg: "@c9", bg2: "@c1" }).bg === "@c3" && styled({ fg: "@c9" }).fg === undefined && styled({ bg2: "@c1" }).bg2 === "@c1");
  const tok = { palette: [{ id: "c3" as const, name: "Leaf", hex: "#3b6e5a" }] };
  ok("a slot reads as its colour now, a hex as itself, a slot taken away as nothing", schema.colourValue(tok, "@c3") === "#3b6e5a" && schema.colourValue(tok, "#ffffff") === "#ffffff" && schema.colourValue(tok, "@c4") === null);
  const leafDoc = schema.checkSiteDoc(withPalette([{ id: "c3", name: "Leaf", hex: "#3b6e5a" }]), "draft").value;
  const vars = style.toneVars(leafDoc, { bg: "@c3", bg2: "@c3" }) as Record<string, string>;
  ok("a section pointing at a slot is drawn in its colour, gradient too", vars["--s-bg"] === "#3b6e5a" && String(vars.background).includes("#3b6e5a"));
  ok("…and with the slot taken away, in its tone's", (style.toneVars({ ...leafDoc, tokens: { ...leafDoc.tokens, palette: undefined } }, { bg: "@c3" }) as Record<string, string>)["--s-bg"] === leafDoc.tokens.colors.bg);
  ok("pointing at a slot is a section's own colour: Pro", editions.editionProblems(withSections([sec("pro", "text", text())]), withSections([sec("pro", "text", text(), { bg: "@c1" })]), "basic").some((p) => p.includes("own colours")));

  section("Cards and fonts");
  const base = template("bakery").doc as Doc;
  const tokensWith = (patch: Record<string, unknown>) => schema.checkSiteDoc({ ...structuredClone(base), tokens: { ...structuredClone(base.tokens), ...patch } }, "draft").value;
  const cards = tokensWith({ cardBorder: true, cardShadow: "lifted" });
  ok("card lines and shadows are kept as chosen, anything else dropped", cards.tokens.cardBorder === true && cards.tokens.cardShadow === "lifted" && tokensWith({ cardBorder: "yes", cardShadow: "huge" }).tokens.cardBorder === undefined && tokensWith({ cardShadow: "huge" }).tokens.cardShadow === undefined);
  const root = (doc: Doc) => renderHtml(createElement(StudioSite, { doc, data, at: { page: doc.pages[0]!, product: null }, mode: "live", storeKey: "zz", editing: false }));
  const cardsHtml = await root(cards);
  ok("the site's root says so, with the line and the shadow", cardsHtml.includes("studio-cards") && cardsHtml.includes("--card-ring:inset 0 0 0 1px var(--s-line)") && cardsHtml.includes("--card-shadow:0 14px 36px"));
  ok("…and a design without them is drawn as before", !(await root(schema.checkSiteDoc(base, "draft").value)).includes("studio-cards"));
  const F = "c" + "f".repeat(24);
  const fontDoc = tokensWith({ customFonts: [{ id: "u1", name: "Brand Serif", media: F, weight: "600" }, { id: "u2", name: "Bad", media: "../../etc/passwd" }], fonts: { ...base.tokens.fonts, headingOwn: "u1", bodyOwn: "u2" } });
  ok("an uploaded font is kept with its file, a font whose file isn't one is dropped, and only a kept font can be used", fontDoc.tokens.customFonts?.length === 1 && fontDoc.tokens.fonts.headingOwn === "u1" && fontDoc.tokens.fonts.bodyOwn === undefined);
  const rv = style.rootVars(fontDoc) as Record<string, string>;
  ok("headings use it, the chosen font standing in, at its weight", rv["--f-h"] === `"dz-${F}", var(--font-${base.tokens.fonts.heading})` && rv["--f-h-w"] === "600" && rv["--f-b"] === `var(--font-${base.tokens.fonts.body})`);
  ok("its file is loaded from the site's own /media address", style.customFontCss(fontDoc) === `@font-face{font-family:"dz-${F}";src:url("/media/${F}");font-weight:600;font-style:normal;font-display:swap}` && (await root(fontDoc)).includes(`/media/${F}`));
  const bytes = (head: number[] | string) => Uint8Array.from([...(typeof head === "string" ? [...head].map((ch) => ch.charCodeAt(0)) : head), ...new Array(20).fill(0)]);
  ok("a font file is known by its first bytes: WOFF2, WOFF, OpenType, TrueType", fonts.sniffFont(bytes("wOF2")) === "font/woff2" && fonts.sniffFont(bytes("wOFF")) === "font/woff" && fonts.sniffFont(bytes("OTTO")) === "font/otf" && fonts.sniffFont(bytes([0, 1, 0, 0])) === "font/ttf");
  ok("…and a picture, a script or nothing isn't one", fonts.sniffFont(bytes([0x89, 0x50, 0x4e, 0x47])) === null && fonts.sniffFont(bytes("<svg")) === null && fonts.sniffFont(new Uint8Array(3)) === null);
  ok("a font is named from its file", fonts.fontNameFrom("C:\\fonts\\Brand_Serif-Bold.woff2") === "Brand Serif Bold" && fonts.fontNameFrom(".woff2") === "My font");

  section("Copy and paste style");
  const copied = { type: "text" as const, style: schema.cleanStyle("text", { tone: "accent", bg: "#112233", shapeTop: "wave", motion: "rise", sticky: "top", layout: "default" }) };
  const onto = (type: SectionType, st: Section["style"], opts: { pro: boolean; off: string[] }) => clip.pastedStyle(copied, { type, style: st }, opts);
  const same = onto("text", {}, { pro: true, off: [] });
  ok("pasted onto its own kind: everything, layout too", same.style.tone === "accent" && same.style.bg === "#112233" && same.style.shapeTop === "wave" && same.style.sticky === "top" && same.left.length === 0);
  const other = onto("faq", { layout: "twoColumn" }, { pro: true, off: [] });
  ok("onto another kind: its own layout stays", other.style.layout === "twoColumn" && other.style.tone === "accent");
  const basic = onto("text", { bg: "#abcdef" }, { pro: false, off: [] });
  ok("on Basic: no own colours pasted, the section's own kept, and it says so", basic.style.bg === "#abcdef" && basic.style.tone === "accent" && basic.left.some((l) => l.includes("Pro")));
  const offPaste = onto("text", {}, { pro: true, off: ["shapes", "sticky"] });
  ok("what Website › Features switched off isn't pasted, and it says so", offPaste.style.shapeTop === undefined && offPaste.style.sticky === undefined && offPaste.style.motion === "rise" && offPaste.left.length === 2);
  ok("what is kept on the device is read back as a style, anything else as nothing", clip.readCopiedStyle(JSON.stringify(copied))?.style.motion === "rise" && clip.readCopiedStyle("{") === null && clip.readCopiedStyle(JSON.stringify({ type: "nope", style: {} })) === null && clip.readCopiedStyle(null) === null);

  section("Saved sections");
  const raw = { id: "keep-me", type: "text", props: { ...text(), heading: "Our promise", junk: "<script>" }, style: { tone: "surface", spin: true }, hidden: true };
  const kept = savedLib.sectionToSave(raw);
  ok("a section is saved as a draft keeps it: its words and style, a new id, shown", !!kept && kept.type === "text" && kept.props.heading === "Our promise" && !("junk" in kept.props) && kept.style.tone === "surface" && !("spin" in kept.style) && kept.id !== "keep-me" && !("hidden" in kept));
  ok("anything that isn't a section isn't saved", savedLib.sectionToSave({ type: "nope" }) === null && savedLib.sectionToSave(null) === null && savedLib.sectionToSave("text") === null);
  ok("its name: as typed, or its heading", savedLib.savedName("  Promise band ", kept!) === "Promise band" && savedLib.savedName("", kept!) === "Our promise");

  section("Website › Features, again");
  const used = withPalette([{ id: "c1", name: "Leaf", hex: "#3b6e5a" }], [sec("u", "text", text(), { bg: "@c1", sticky: "bottom", bgImage: pic(1), bgSlides: [pic(2)] })]);
  used.tokens.cardShadow = "soft";
  const usage = features.featureUsage(schema.checkSiteDoc(used, "draft").value);
  const home = used.pages[0]!.title;
  ok("staying on screen, slideshows and own colours are found where they are used", ["sticky", "bgSlides", "palette"].every((k) => usage.get(k)?.includes(home)) && usage.get("cardStyle")?.[0] === "Whole site");
  ok("every new one has a row", ["sticky", "bgSlides", "palette", "customFonts", "cardStyle"].every((k) => features.isFeatureKey(k)));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
