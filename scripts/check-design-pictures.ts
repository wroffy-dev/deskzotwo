/**
 * check:design-pictures — the designs' pictures on deskzo.com/sites (src/lib/sites/design-pictures.ts): a screenshot of
 * a design's page, taken by the server's own headless browser and kept on disk, in place of the website drawn small,
 * whose sample headings, words and links search engines read as the Sites page's own.
 *
 *   A. Addresses: a picture's carries the version, the recipe, the page and a width the pages use; a page's path is the preview's
 *      shape and nothing else.
 *   B. Taking one, with a stand-in browser: it opens the design's screen page on the public site's configured address
 *      (on the internal one, with host rules, behind a proxy), at the window and scale for the device; the shot is cut
 *      to each width as WebP; a picture asked for twice, or by several at once, is taken once; anything that isn't a
 *      design's picture, or a shot that isn't a PNG, is refused and nothing is kept. The stand-in is a picture too.
 *   C. The wiring, read as source: the screen page is kept out of search and shows the design alone; the route takes
 *      only the version on offer and its own pages, keeps a picture for a year, and stands in rather than breaking;
 *      the thumbnails show pictures where there's a browser.
 *
 * No database, no browser, no network.
 *
 *   npx tsx scripts/check-design-pictures.ts
 */
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";

process.env.PLATFORM_DOMAIN = "deskzo-check.com";
delete process.env.PLATFORM_PORT;
delete process.env.INTERNAL_APP_URL;
delete process.env.SITES_DESIGN_PICTURES;
const cache = mkdtempSync(path.join(tmpdir(), "check-design-pictures-"));
process.env.SITES_PICTURE_CACHE = cache;

let passes = 0;
let failures = 0;
function ok(label: string, pass: boolean, detail: unknown = "") {
  if (pass) passes += 1;
  else failures += 1;
  console.log(`${pass ? "  ok  " : " FAIL "} ${label}${!pass && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
}
const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

async function main() {
  const pics = await import("@/lib/sites/design-pictures");
  // Importing reads .env, which may set these again: empty means unset where they're read.
  process.env.PLATFORM_PORT = "";
  process.env.INTERNAL_APP_URL = "";
  process.env.SITES_DESIGN_PICTURES = "";
  const { designPicture, isPictureDevice, PICTURE_PAGE, PICTURE_RECIPE, PICTURE_SHOT, pictureSrc, pictureSrcSet, PictureError, picturesOn, screenHref, setTestPictureShooter, standInPicture } = pics;
  const atelier = { key: "atelier-skincare", versionId: "cmver0atelier01" };
  /** Where a design version's pictures are kept, under the recipe they were taken with. */
  const keptAt = (key: string, versionId: string, file = "") => path.join(cache, `r${PICTURE_RECIPE}`, key, versionId, file);

  console.log("\nA. Addresses");
  ok("a picture's address holds the version, recipe, device, page and width", pictureSrc(atelier, "shop", "desktop", 960) === `/sites/atelier-skincare/picture?v=cmver0atelier01&r=${PICTURE_RECIPE}&device=desktop&page=shop&w=960`, pictureSrc(atelier, "shop", "desktop", 960));
  ok("the front page has no page in it", pictureSrc(atelier, "", "phone", 390) === `/sites/atelier-skincare/picture?v=cmver0atelier01&r=${PICTURE_RECIPE}&device=phone&w=390`);
  ok("a srcset offers every width for the device", pictureSrcSet(atelier, "", "desktop").split(", ").map((s) => s.split(" ")[1]).join(",") === "640w,960w,1920w");
  ok("the screen page's address", screenHref("atelier-skincare") === "/sites/atelier-skincare/screen" && screenHref("atelier-skincare", "shop/serums") === "/sites/atelier-skincare/screen/shop/serums");
  ok("a phone's screen page says so, as a headless window is never under 500 wide", screenHref("atelier-skincare", "shop", "phone") === "/sites/atelier-skincare/screen/shop?device=phone" && screenHref("atelier-skincare", "", "phone") === "/sites/atelier-skincare/screen?device=phone");
  ok("a page's path is the preview's shape", ["", "treatments", "shop/serums", "about-us"].every((p) => PICTURE_PAGE.test(p)));
  ok("and nothing else", ["../etc", "a//b", "/shop", "Shop", "shop.html", "shop/", "a b", "~x"].every((p) => !PICTURE_PAGE.test(p)));
  ok("only desktop and phone", isPictureDevice("desktop") && isPictureDevice("phone") && !isPictureDevice("tablet") && !isPictureDevice(null));
  ok("the phone is shot at twice its size, the desktop at one and a half", PICTURE_SHOT.phone.scale === 2 && PICTURE_SHOT.desktop.scale === 1.5 && PICTURE_SHOT.desktop.width === 1280 && PICTURE_SHOT.phone.width === 390);

  console.log("\nB. Taking one, with a stand-in browser");
  const shots: { url: string; width: number; height: number; scale: number; hostRules: string | null }[] = [];
  let shotBody: () => Promise<Buffer> = async () => Buffer.alloc(0);
  setTestPictureShooter(async (url, shot) => {
    shots.push({ url, ...shot });
    await new Promise((r) => setTimeout(r, 20));
    return shotBody();
  });
  const png = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#d9e4ff" } }).png().toBuffer();
  shotBody = () => png(1920, 1200);
  ok("pictures are on with a browser", picturesOn());
  process.env.SITES_DESIGN_PICTURES = "off";
  ok("and off with SITES_DESIGN_PICTURES=off", !picturesOn());
  delete process.env.SITES_DESIGN_PICTURES;

  const first = await designPicture({ ...atelier, page: "", device: "desktop", width: 960 });
  const meta = await sharp(first).metadata();
  ok("the shot is cut to the width asked for, as WebP", meta.format === "webp" && meta.width === 960, meta);
  ok("it opened the design's screen page on the public site's address", shots[0]?.url === "https://deskzo-check.com/sites/atelier-skincare/screen", shots[0]?.url);
  ok("at the desktop's window and scale, with no host rules", shots[0]?.width === 1280 && shots[0]?.height === 800 && shots[0]?.scale === 1.5 && shots[0]?.hostRules === null);
  await designPicture({ ...atelier, page: "", device: "desktop", width: 960 });
  await designPicture({ ...atelier, page: "", device: "desktop", width: 1920 });
  ok("asked again, or at another width, it isn't taken again", shots.length === 1, shots.length);
  const kept = readdirSync(keptAt("atelier-skincare", "cmver0atelier01")).sort();
  ok("it is kept under the recipe, the design and its version", kept.join(",") === "desktop-home-1920.webp,desktop-home-960.webp,desktop-home.png", kept);

  shots.length = 0;
  shotBody = () => png(780, 1600);
  const together = await Promise.all([390, 780, 390].map((width) => designPicture({ ...atelier, page: "shop/serums", device: "phone", width })));
  ok("asked for by several at once, it is taken once", shots.length === 1 && together.length === 3, shots.length);
  ok("a phone's page, at the phone's window and scale", shots[0]?.url === "https://deskzo-check.com/sites/atelier-skincare/screen/shop/serums?device=phone" && shots[0]?.width === 390 && shots[0]?.scale === 2, shots[0]);
  ok("a page's path is kept in one file name", existsSync(keptAt("atelier-skincare", "cmver0atelier01", "phone-shop~serums.png")));

  shots.length = 0;
  process.env.INTERNAL_APP_URL = "http://127.0.0.1:3000";
  await designPicture({ key: "hearth-bakery", versionId: "cmver0hearth01", page: "", device: "phone", width: 390 });
  ok("behind a proxy, the internal address with host rules", shots[0]?.url === "http://deskzo-check.com:3000/sites/hearth-bakery/screen?device=phone" && shots[0]?.hostRules === "MAP deskzo-check.com 127.0.0.1", shots[0]);
  delete process.env.INTERNAL_APP_URL;

  const refused = async (d: Parameters<typeof designPicture>[0]) => {
    try {
      await designPicture(d);
      return false;
    } catch (e) {
      return e instanceof PictureError;
    }
  };
  shots.length = 0;
  ok("a key that isn't a design's is refused", await refused({ key: "../etc", versionId: "v1", page: "", device: "desktop", width: 960 }));
  ok("so is a version that isn't one", await refused({ key: "atelier-skincare", versionId: "v/../1", page: "", device: "desktop", width: 960 }));
  ok("a page that isn't one", await refused({ key: "atelier-skincare", versionId: "v1", page: "../../x", device: "desktop", width: 960 }));
  ok("and a width the pages don't use", await refused({ key: "atelier-skincare", versionId: "v1", page: "", device: "desktop", width: 4000 }));
  ok("none of them reached the browser", shots.length === 0, shots.length);

  shotBody = async () => Buffer.from("<html>not a picture</html>");
  ok("a shot that isn't a PNG is refused", await refused({ key: "clarity-dental", versionId: "cmver0clarity1", page: "", device: "desktop", width: 640 }));
  ok("and nothing is kept for it", !existsSync(keptAt("clarity-dental", "cmver0clarity1", "desktop-home.png")));
  shotBody = () => png(1920, 1200);
  ok("so the next ask tries again", (await sharp(await designPicture({ key: "clarity-dental", versionId: "cmver0clarity1", page: "", device: "desktop", width: 640 })).metadata()).width === 640);
  setTestPictureShooter(null);

  const standIn = await sharp(await standInPicture({ name: "Hearth <Bakery>", accent: "#b23f27" }, "desktop", 960)).metadata();
  ok("the stand-in is a picture at the width asked for", standIn.format === "webp" && standIn.width === 960, standIn);

  console.log("\nC. The wiring");
  const screen = read("src/app/platform-site/sites/[design]/screen/[[...page]]/page.tsx");
  ok("the screen page is kept out of search", screen.includes("robots: { index: false, follow: false }"));
  ok("and shows the design alone", screen.includes('id="design-screen"') && screen.includes("body *:not(:has(#design-screen)):not(#design-screen):not(#design-screen *) { display: none !important; }"));
  const route = read("src/app/platform-site/sites/[design]/picture/route.ts");
  ok("the route takes only devices, pages and widths the pages use", route.includes("!isPictureDevice(device)") && route.includes("!PICTURE_PAGE.test(page)") && route.includes("!PICTURE_SHOT[device].widths.includes(width)"));
  ok("only the design's own pages", route.includes("resolvePath(t.studio.doc, page)") && route.includes("pageAt(t.spec, page)"));
  ok("an older version's or recipe's address moves to the one on offer", /if \(q\.get\("v"\) !== t\.versionId \|\| q\.get\("r"\) !== PICTURE_RECIPE\) \{\s*return new Response\(null, \{ status: 302/.test(route));
  ok("a phone's screen page draws the design a phone wide", screen.includes('device === "phone" ? PICTURE_SHOT.phone.width'));
  ok("a picture is kept for a year, the stand-in for a minute", route.includes('"public, max-age=31536000, immutable"') && route.includes('"public, max-age=60"'));
  const shot = read("src/components/sites/gallery/design-shot.tsx");
  ok("the thumbnails show pictures where there's a browser", shot.includes("picturesOn()") && shot.includes("<DesignPicture "));
  ok("and the design's own page too", read("src/app/platform-site/sites/[design]/page.tsx").includes('<DesignPicture design={t} device="desktop"'));
  const picture = read("src/components/sites/gallery/design-picture.tsx");
  ok("a picture has its alt text, size and lazy loading", picture.includes("alt={label}") && picture.includes("width={shot.width}") && picture.includes('loading={eager ? "eager" : "lazy"}'));
  ok("the picture's addresses don't bring the server along", !read("src/lib/sites/design-picture-src.ts").includes("import "));
}

main()
  .catch((e) => {
    failures += 1;
    console.error(e);
  })
  .finally(() => {
    rmSync(cache, { recursive: true, force: true });
    console.log(`\n${passes} passed, ${failures} failed`);
    process.exit(failures ? 1 : 0);
  });
