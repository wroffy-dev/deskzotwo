import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { TenantDb } from "@/lib/db";
import { sniffImage } from "@/lib/cms/media";
import { keepBytes, storedFile, StoredFileMissing } from "@/lib/storage/files";
import { mediaPath, PICTURE_ID } from "@/lib/sites/studio/schema";

/**
 * The workspace's website pictures (owner, 6 Dec 2026 — "logo, image… Elementor has but can't see in our editor"): what
 * the editor's "Your pictures" uploads and every picture field, the logo, the site icon and section backgrounds can use.
 * One library for all the workspace's websites.
 *
 *   · PNG, JPEG, WebP and GIF, told apart by their first bytes (src/lib/cms/media.ts `sniffImage`), never by the name or
 *     the type the browser claims. SVG (which can carry script) and everything else is refused.
 *   · 5 MB at most, counted against the workspace's storage; kept in the storage box when it has one.
 *   · The same file uploaded twice is one picture (by SHA-256): the second upload returns the first.
 *   · A picture a website uses — in its draft, its published version or its business details — can't be deleted; the
 *     refusal names the websites. Older versions in History that used one deleted since show no picture there.
 *
 * Served at /media/<id>: in the editor and its previews to people signed in (src/app/media/[id]/route.ts), and on a
 * website's own host only while what it has published uses it (src/app/site-public/[slug]/media/[id]/route.ts), so a
 * picture uploaded for a draft isn't public before it is published.
 */

export const PICTURE_MAX_BYTES = 5 * 1024 * 1024;
export const PICTURES_PER_PAGE = 60;
const FILE_KIND = "site-pictures";

export type PictureDb = Pick<TenantDb, "sitePicture" | "$queryRaw">;

export type PictureRow = { id: string; filename: string; mime: string; size: number; width: number; height: number; alt: string; createdAt: Date; url: string };

const ROW = { id: true, filename: true, mime: true, size: true, width: true, height: true, alt: true, createdAt: true } as const;
const toRow = (r: Omit<PictureRow, "url">): PictureRow => ({ ...r, url: mediaPath(r.id) });

/** An upload or change refused, in words for the person who made it. */
export class PictureRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PictureRefused";
  }
}

/** A file name as shown in the library: its last part, without control characters, at most 120 characters. */
function cleanFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120) || "picture";
}

/** "Shop front.jpg" → "Shop front": what a new picture's alt text starts as. */
function altFrom(filename: string): string {
  return filename
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/** Keeps an uploaded picture, or returns the same file kept before (`duplicate`). Throws `PictureRefused`. */
export async function keepPicture(client: PictureDb, file: { bytes: Uint8Array; filename: string; alt?: string }, byUserId: string | null): Promise<{ row: PictureRow; duplicate: boolean }> {
  const { bytes } = file;
  if (bytes.byteLength === 0) throw new PictureRefused("That file is empty.");
  if (bytes.byteLength > PICTURE_MAX_BYTES) throw new PictureRefused("That picture is larger than 5 MB. Save it smaller and try again.");
  const kind = sniffImage(bytes);
  if (!kind) throw new PictureRefused("That isn't a PNG, JPEG, WebP or GIF picture.");
  if (kind.width < 1 || kind.height < 1 || kind.width > 20000 || kind.height > 20000) throw new PictureRefused("That picture's size can't be read.");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const known = await client.sitePicture.findUnique({ where: { sha256 }, select: ROW });
  if (known) return { row: toRow(known), duplicate: true };

  const filename = cleanFilename(file.filename);
  const data = await keepBytes(FILE_KIND, bytes, kind.mime);
  try {
    const row = await client.sitePicture.create({
      data: { filename, mime: kind.mime, size: bytes.byteLength, width: kind.width, height: kind.height, alt: (file.alt ?? "").trim().slice(0, 200) || altFrom(filename), sha256, data, createdById: byUserId },
      select: ROW,
    });
    return { row: toRow(row), duplicate: false };
  } catch (err) {
    // The same file uploaded twice at once: the other upload kept it.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const row = await client.sitePicture.findUnique({ where: { sha256 }, select: ROW });
      if (row) return { row: toRow(row), duplicate: true };
    }
    throw err;
  }
}

/** The library, newest first, a page at a time; `q` matches the file name or what it shows. */
export async function listPictures(client: PictureDb, opts: { page?: number; q?: string } = {}): Promise<{ rows: PictureRow[]; total: number; page: number; pages: number }> {
  const page = Math.max(1, Math.min(10_000, Math.floor(opts.page ?? 1) || 1));
  const q = (opts.q ?? "").trim().slice(0, 80);
  // Pictures only: uploaded fonts (src/lib/sites/font-files.ts) are kept here too.
  const images: Prisma.SitePictureWhereInput = { mime: { startsWith: "image/" } };
  const where: Prisma.SitePictureWhereInput = q ? { AND: [images, { OR: [{ filename: { contains: q, mode: "insensitive" } }, { alt: { contains: q, mode: "insensitive" } }] }] } : images;
  const [rows, total] = await Promise.all([
    client.sitePicture.findMany({ where, select: ROW, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PICTURES_PER_PAGE, take: PICTURES_PER_PAGE }),
    client.sitePicture.count({ where }),
  ]);
  return { rows: rows.map(toRow), total, page, pages: Math.max(1, Math.ceil(total / PICTURES_PER_PAGE)) };
}

/** A picture's bytes and type, for the routes that serve it. Null for no such picture, or one the storage box lost. */
export async function pictureFile(client: PictureDb, id: string): Promise<{ bytes: Buffer; mime: string; sha256: string } | null> {
  if (!PICTURE_ID.test(id)) return null;
  const row = await client.sitePicture.findUnique({ where: { id }, select: { data: true, mime: true, sha256: true } });
  if (!row) return null;
  try {
    const file = await storedFile(row.data, row.mime);
    return file ? { bytes: file.bytes, mime: row.mime, sha256: row.sha256 } : null;
  } catch (err) {
    if (err instanceof StoredFileMissing) return null;
    throw err;
  }
}

/** Whether a site document or business data uses the picture: it holds `"media":"<id>"`. */
export function usesPicture(value: unknown, id: string): boolean {
  return PICTURE_ID.test(id) && JSON.stringify(value ?? null).includes(`"media":"${id}"`);
}

/** The websites (their keys) whose draft, published version or business details use the picture. */
export async function pictureUses(client: PictureDb, id: string): Promise<string[]> {
  if (!PICTURE_ID.test(id)) return [];
  // jsonb prints `"media": "<id>"` with a space; the id is letters and digits only (checked above), so it is safe here.
  const pattern = `"media": ?"${id}"`;
  const rows = await client.$queryRaw<{ key: string }[]>`
    SELECT s."key" FROM "sites" s
    LEFT JOIN "site_revisions" r ON r."id" = s."liveRevisionId"
    LEFT JOIN "site_data" d ON d."siteId" = s."id"
    WHERE s."draft"::text ~ ${pattern} OR r."spec"::text ~ ${pattern} OR d."data"::text ~ ${pattern}
    ORDER BY s."key"`;
  return rows.map((r) => r.key);
}

/** Changes what a picture shows, as offered for its next uses; where it is already used keeps its own words. */
export async function describePicture(client: PictureDb, id: string, alt: string): Promise<PictureRow> {
  if (!PICTURE_ID.test(id)) throw new PictureRefused("That picture isn't in your pictures any more.");
  const found = await client.sitePicture.findUnique({ where: { id }, select: { id: true } });
  if (!found) throw new PictureRefused("That picture isn't in your pictures any more.");
  const row = await client.sitePicture.update({ where: { id }, data: { alt: alt.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200) }, select: ROW });
  return toRow(row);
}

/** Deletes a picture no website uses. Throws `PictureRefused`, naming the websites, while one does. */
export async function deletePicture(client: PictureDb, id: string, siteLabel: (key: string) => string = (k) => k): Promise<void> {
  if (!PICTURE_ID.test(id)) throw new PictureRefused("That picture isn't in your pictures any more.");
  const uses = await pictureUses(client, id);
  if (uses.length) {
    const names = uses.map(siteLabel);
    throw new PictureRefused(`It's used on ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`}. Take it off there first.`);
  }
  await client.sitePicture.deleteMany({ where: { id } });
}
