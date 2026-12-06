import { execFile } from "child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import sharp from "sharp";
import { findBrowser } from "@/lib/documents/pdf";
import { PICTURE_PAGE, PICTURE_RECIPE, PICTURE_SHOT, screenHref, type PictureDevice, type PictureOf } from "@/lib/sites/design-picture-src";
import { platformDomain, protocolFor } from "@/lib/tenancy/host";
import { renderTargetAt } from "@/lib/tenancy/render-target";

/**
 * Pictures of the designs on deskzo.com/sites: a screenshot of the design's own page, taken by this server's headless
 * browser (the one that prints PDFs, src/lib/documents/pdf.ts) and kept on disk, instead of the website itself drawn
 * small in the page. A drawn thumbnail put the design's sample headings, words and links into every Sites page's HTML,
 * where search engines read them as the page's own; a picture is one image with its alt text.
 *
 * The browser opens the design's screen page (src/app/platform-site/sites/[design]/screen: the page at full size, with
 * nothing of deskzo.com around it) on the public site's configured address — never one from a request's Host header —
 * and the picture is cut to each width the pages ask for (src/app/platform-site/sites/[design]/picture/route.ts).
 * Pictures are named by the design's version on offer (its `versionId`), so a new version gets new ones and an address
 * with the version in it can be kept by browsers for a year. Without a browser the pages draw the website as before
 * (`picturesOn`).
 */

export { isPictureDevice, PICTURE_PAGE, PICTURE_RECIPE, PICTURE_SHOT, pictureSrc, pictureSrcSet, screenHref, type PictureDevice, type PictureOf } from "@/lib/sites/design-picture-src";

const VERSION_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** As src/lib/sites/catalogue.ts `TEMPLATE_KEY`: the key is part of a file's path here. */
const DESIGN_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// ─── Taking a picture ────────────────────────────────────────────────────────────────────────────

export class PictureError extends Error {}

/** For check scripts: a stand-in browser returning a PNG, so a suite never needs Chrome or a running server. */
type Shooter = (url: string, shot: { width: number; height: number; scale: number; hostRules: string | null }) => Promise<Buffer>;
let testShooter: Shooter | null = null;
export function setTestPictureShooter(shooter: Shooter | null) {
  testShooter = shooter;
}

/** Whether the pages show pictures: a browser to take them, unless SITES_DESIGN_PICTURES=off. */
export function picturesOn(): boolean {
  if (process.env.SITES_DESIGN_PICTURES?.trim() === "off") return false;
  return testShooter !== null || findBrowser() !== null;
}

const SHOT_TIMEOUT_MS = 30_000;
/** Pictures are taken one or two at a time, apart from the PDFs' own queue: a cold page of designs waits its turn. */
const MAX_SHOOTING = 2;
let shooting = 0;
const queue: (() => void)[] = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (shooting >= MAX_SHOOTING) await new Promise<void>((resolve) => queue.push(resolve));
  else shooting += 1;
  try {
    return await work();
  } finally {
    const next = queue.shift();
    if (next) next();
    else shooting -= 1;
  }
}

/** The public site's own address, from configuration: <PLATFORM_DOMAIN>[:PLATFORM_PORT] (as src/lib/platform/site-content.ts `siteOrigin`). */
function publicOrigin(): string {
  const port = process.env.PLATFORM_PORT?.trim();
  const host = `${platformDomain()}${port ? `:${port}` : ""}`;
  return `${protocolFor(host)}://${host}`;
}

async function shoot(key: string, page: string, device: PictureDevice): Promise<Buffer> {
  const { width, height, scale } = PICTURE_SHOT[device];
  const target = renderTargetAt(publicOrigin(), screenHref(key, page, device));
  if (testShooter) return testShooter(target.url, { width, height, scale, hostRules: target.hostRules });
  const browser = findBrowser();
  if (!browser) throw new PictureError("No browser on this server to take the picture.");
  const work = mkdtempSync(path.join(tmpdir(), "deskzo-shot-"));
  const out = path.join(work, "shot.png");
  try {
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--hide-scrollbars",
      "--force-prefers-reduced-motion",
      `--user-data-dir=${path.join(work, "profile")}`,
      `--window-size=${width},${height}`,
      `--force-device-scale-factor=${scale}`,
      // Time in the page runs ahead, so its pictures and fonts load and its effects settle before the shot.
      "--virtual-time-budget=8000",
      ...(process.env.PDF_BROWSER_NO_SANDBOX === "true" ? ["--no-sandbox"] : []),
      ...(target.hostRules ? [`--host-resolver-rules=${target.hostRules}`] : []),
      `--screenshot=${out}`,
      target.url,
    ];
    await new Promise<void>((resolve, reject) => {
      execFile(browser, args, { timeout: SHOT_TIMEOUT_MS, windowsHide: true }, (error) =>
        error ? reject(new PictureError(error.killed ? "The browser took too long." : "The browser couldn't take the picture.")) : resolve(),
      );
    });
    if (!existsSync(out)) throw new PictureError("The browser finished without a picture.");
    return readFileSync(out);
  } finally {
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      /* the OS cleans its temp directory */
    }
  }
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function cacheDir(): string {
  return process.env.SITES_PICTURE_CACHE?.trim() || path.join(tmpdir(), "deskzo-design-pictures");
}

/** Written beside, then moved into place: a picture being written is never read half-done. */
function keep(file: string, bytes: Buffer) {
  mkdirSync(path.dirname(file), { recursive: true });
  const part = `${file}.${process.pid}.${Date.now()}.part`;
  writeFileSync(part, bytes);
  renameSync(part, file);
}

/** One shot at a time for each picture, however many visitors ask for it at once. */
const taking = new Map<string, Promise<Buffer>>();

/**
 * The picture of a design's page at one of its widths, as WebP: from disk, or the browser's shot cut to that width.
 * `page` must be one of the design's pages and `width` one of PICTURE_SHOT's (the route checks both); throws
 * PictureError when the browser can't take it.
 */
export async function designPicture(d: PictureOf & { page: string; device: PictureDevice; width: number }): Promise<Buffer> {
  if (
    !DESIGN_KEY.test(d.key) ||
    d.key.length > 60 ||
    !VERSION_ID.test(d.versionId) ||
    !PICTURE_PAGE.test(d.page) ||
    d.page.length > 120 ||
    !PICTURE_SHOT[d.device].widths.includes(d.width)
  ) {
    throw new PictureError("Not a picture of a design.");
  }
  const stem = path.join(cacheDir(), `r${PICTURE_RECIPE}`, d.key, d.versionId, `${d.device}-${d.page ? d.page.replace(/\//g, "~") : "home"}`);
  const cut = `${stem}-${d.width}.webp`;
  if (existsSync(cut)) return readFileSync(cut);
  const master = `${stem}.png`;
  if (!existsSync(master)) {
    let pending = taking.get(master);
    if (!pending) {
      pending = inTurn(() => shoot(d.key, d.page, d.device))
        .then((png) => {
          if (!png.subarray(0, 8).equals(PNG)) throw new PictureError("What the browser made isn't a picture.");
          keep(master, png);
          return png;
        })
        .finally(() => taking.delete(master));
      taking.set(master, pending);
    }
    await pending;
  }
  const webp = await sharp(readFileSync(master)).resize({ width: d.width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
  keep(cut, webp);
  return webp;
}

/** What shows when the browser can't take a picture: the design's colour and name, never a broken image. */
export async function standInPicture(d: { name: string; accent: string }, device: PictureDevice, width: number): Promise<Buffer> {
  const shot = PICTURE_SHOT[device];
  const w = shot.width;
  const h = shot.height;
  const accent = /^#[0-9a-f]{6}$/i.test(d.accent) ? d.accent : "#334155";
  const name = d.name.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`).slice(0, 60);
  const size = device === "phone" ? 34 : 64;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<rect width="${w}" height="${h}" fill="#ffffff"/><rect width="${w}" height="${h}" fill="${accent}" fill-opacity="0.12"/>
<rect x="${w * 0.08}" y="${h * 0.42}" width="${w * 0.2}" height="10" rx="5" fill="${accent}"/>
<text x="${w * 0.08}" y="${h * 0.36}" font-family="Inter, Arial, Helvetica, sans-serif" font-size="${size}" font-weight="700" fill="${accent}">${name}</text>
</svg>`;
  return sharp(Buffer.from(svg), { density: 72 * shot.scale }).resize({ width: Math.min(width, w * shot.scale) }).webp({ quality: 80 }).toBuffer();
}
