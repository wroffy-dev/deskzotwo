/**
 * The addresses and sizes of the designs' pictures (src/lib/sites/design-pictures.ts, which takes them): nothing of the
 * server here, so a component can build a picture's address without bringing the browser and the disk along.
 */

export type PictureDevice = "desktop" | "phone";

/** What the browser's window is for each, the device scale it shoots at, and the widths a picture is cut to. */
export const PICTURE_SHOT: Record<PictureDevice, { width: number; height: number; scale: number; widths: readonly number[] }> = {
  desktop: { width: 1280, height: 800, scale: 1.5, widths: [640, 960, 1920] },
  phone: { width: 390, height: 800, scale: 2, widths: [390, 780] },
};

/** A design's page, as its preview's address has it: "" for the front page, "treatments", "shop/serums". */
export const PICTURE_PAGE = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/;

export type PictureOf = { key: string; versionId: string };

export function isPictureDevice(value: string | null): value is PictureDevice {
  return value === "desktop" || value === "phone";
}

/**
 * The design's page with nothing of deskzo.com around it, for the browser to photograph. For a phone it is drawn in a
 * box a phone wide: a headless browser's window is never narrower than 500, though its picture is cut to the window
 * asked for, and a version-2 design lays itself out by the width of its own box.
 */
export const screenHref = (key: string, page = "", device: PictureDevice = "desktop") =>
  `/sites/${key}/screen${page ? `/${page}` : ""}${device === "phone" ? "?device=phone" : ""}`;

/**
 * How pictures are taken, as a number: raise it when that changes (the window, the scale, what the screen page shows),
 * and every picture is taken again under new addresses, as browsers keep the old ones for a year.
 */
export const PICTURE_RECIPE = "1";

/** A picture's address: the version and the recipe are in it, so it never changes for them. */
export function pictureSrc(d: PictureOf, page: string, device: PictureDevice, width: number): string {
  const q = new URLSearchParams({ v: d.versionId, r: PICTURE_RECIPE, device });
  if (page) q.set("page", page);
  q.set("w", String(width));
  return `/sites/${d.key}/picture?${q.toString()}`;
}

export function pictureSrcSet(d: PictureOf, page: string, device: PictureDevice): string {
  return PICTURE_SHOT[device].widths.map((w) => `${pictureSrc(d, page, device, w)} ${w}w`).join(", ");
}
