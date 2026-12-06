import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { keepBytes } from "@/lib/storage/files";
import { PictureRefused, type PictureDb } from "@/lib/sites/pictures";

/**
 * Fonts a business uploads for its websites (owner, 6 Dec 2026, as Elementor's custom fonts): kept with the website
 * pictures (src/lib/sites/pictures.ts), so they are counted against the workspace's storage, served at /media/<id> in the
 * editor and, on a website's own host, only while what it has published uses them, and can't be deleted while a website
 * uses them. The pictures library lists images only, so fonts never show among the pictures.
 *
 *   · WOFF2, WOFF, TrueType and OpenType, told apart by their first bytes, never by the name or the browser's word.
 *   · 2 MB at most. The person uploading says the business holds a licence to use the font on a website.
 *   · The same file twice is one font (by SHA-256).
 */

export const FONT_MAX_BYTES = 2 * 1024 * 1024;
const FILE_KIND = "site-pictures";

export type FontMime = "font/woff2" | "font/woff" | "font/ttf" | "font/otf";

/** What kind of font file the bytes are, by their signature; null for anything else. */
export function sniffFont(bytes: Uint8Array): FontMime | null {
  if (bytes.byteLength < 12) return null;
  const tag = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
  if (tag === "wOF2") return "font/woff2";
  if (tag === "wOFF") return "font/woff";
  if (tag === "OTTO") return "font/otf";
  if (tag === "true" || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return "font/ttf";
  return null;
}

/** "Brand_Sans-Bold.woff2" → "Brand Sans Bold": what a new font is called in the editor. */
export function fontNameFrom(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? "";
  return (
    base
      .replace(/\.(woff2?|ttf|otf)$/i, "")
      .replace(/[_-]+/g, " ")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60) || "My font"
  );
}

export type FontRow = { id: string; name: string; mime: FontMime; size: number };

/** Keeps an uploaded font, or returns the same file kept before (`duplicate`). Throws `PictureRefused` in words for the person. */
export async function keepFont(client: PictureDb, file: { bytes: Uint8Array; filename: string }, byUserId: string | null): Promise<{ row: FontRow; duplicate: boolean }> {
  const { bytes } = file;
  if (bytes.byteLength === 0) throw new PictureRefused("That file is empty.");
  if (bytes.byteLength > FONT_MAX_BYTES) throw new PictureRefused("That font is larger than 2 MB. A WOFF2 file is usually much smaller.");
  const mime = sniffFont(bytes);
  if (!mime) throw new PictureRefused("That isn't a WOFF2, WOFF, TrueType or OpenType font.");
  const name = fontNameFrom(file.filename);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const select = { id: true, alt: true, mime: true, size: true } as const;
  const toRow = (r: { id: string; alt: string; mime: string; size: number }): FontRow => ({ id: r.id, name: r.alt || name, mime: r.mime as FontMime, size: r.size });
  const known = await client.sitePicture.findUnique({ where: { sha256 }, select });
  if (known) {
    if (!known.mime.startsWith("font/")) throw new PictureRefused("That file is already in your pictures.");
    return { row: toRow(known), duplicate: true };
  }
  const data = await keepBytes(FILE_KIND, bytes, mime);
  const filename = (file.filename.split(/[\\/]/).pop() ?? "font").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 120) || "font";
  try {
    const row = await client.sitePicture.create({ data: { filename, mime, size: bytes.byteLength, width: 0, height: 0, alt: name, sha256, data, createdById: byUserId }, select });
    return { row: toRow(row), duplicate: false };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const row = await client.sitePicture.findUnique({ where: { sha256 }, select });
      if (row) return { row: toRow(row), duplicate: true };
    }
    throw err;
  }
}
