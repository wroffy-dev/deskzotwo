import { PICTURE_SHOT, pictureSrc, pictureSrcSet, type PictureDevice, type PictureOf } from "@/lib/sites/design-picture-src";

/** What a picture is shown at, roughly, where a page doesn't say: a card in a grid on a computer, the width on a phone. */
const SIZES: Record<PictureDevice, string> = {
  desktop: "(min-width: 1024px) 40vw, (min-width: 640px) 60vw, 100vw",
  phone: "(min-width: 640px) 200px, 40vw",
};

/**
 * A picture of a design's page (src/lib/sites/design-pictures.ts) in the box its drawn thumbnail had: `height` of the
 * window's width shows, from the top. Lazy, except the one a page opens on (`eager`), which is its largest picture.
 */
export function DesignPicture({
  design,
  page = "",
  device,
  label,
  height,
  sizes,
  eager = false,
}: {
  design: PictureOf;
  page?: string;
  device: PictureDevice;
  /** The alt text: what the picture shows. */
  label: string;
  height?: number;
  sizes?: string;
  eager?: boolean;
}) {
  const shot = PICTURE_SHOT[device];
  const h = height ?? shot.height;
  return (
    <div className="relative w-full overflow-hidden" style={{ aspectRatio: `${shot.width} / ${h}` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the picture route makes its own widths (srcSet); next/image would cut them again */}
      <img
        src={pictureSrc(design, page, device, shot.widths[1] ?? shot.widths[0]!)}
        srcSet={pictureSrcSet(design, page, device)}
        sizes={sizes ?? SIZES[device]}
        alt={label}
        width={shot.width}
        height={h}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : undefined}
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover object-top"
      />
    </div>
  );
}
