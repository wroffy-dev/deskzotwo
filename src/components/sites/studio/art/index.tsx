import { mediaPath, type ImageRef } from "@/lib/sites/studio/schema";
import { BAKERY } from "@/components/sites/studio/art/bakery";
import { DENTAL } from "@/components/sites/studio/art/dental";
import { Defs, lin, type Drawing } from "@/components/sites/studio/art/kit";
import { SKIN } from "@/components/sites/studio/art/skin";

/**
 * The studio's own pictures, by key ("skin.serum", "dental.reception", "bakery.hero"), and the one component that draws
 * a picture whatever it is: a drawing, one of the business's uploaded pictures (served at /media/<id> on the site's
 * host and in the editor), or its own https picture. Pictures are cropped to fill their frame, keeping the part `focus`
 * names.
 */

const PLACEHOLDER: Drawing = (id) => (
  <>
    <Defs id={id}>{lin(`${id}-bg`, [[0, "#ece8e1"], [1, "#d8d1c6"]], 1, 1)}</Defs>
    <rect width="800" height="600" fill={`url(#${id}-bg)`} />
    <path d="M300,380 L380,290 L440,350 L480,310 L560,380 Z" fill="#c3bbae" />
    <circle cx={470} cy={250} r={26} fill="#c3bbae" />
  </>
);

const DRAWINGS: Record<string, Drawing> = { ...SKIN, ...DENTAL, ...BAKERY, "studio.placeholder": PLACEHOLDER };

/** The drawings an image field can choose from, grouped as the editor's picker shows them. */
export const ART_LIBRARY: { group: string; keys: string[] }[] = [
  { group: "Skincare", keys: Object.keys(SKIN).filter((k) => k !== "skin.placeholder") },
  { group: "Clinic", keys: Object.keys(DENTAL) },
  { group: "Bakery", keys: Object.keys(BAKERY) },
];

export const hasArt = (key: string) => Object.prototype.hasOwnProperty.call(DRAWINGS, key);

const ASPECT: Record<NonNullable<ImageRef["focus"]>, string> = {
  center: "xMidYMid slice",
  top: "xMidYMin slice",
  bottom: "xMidYMax slice",
  left: "xMinYMid slice",
  right: "xMaxYMid slice",
};
const POSITION: Record<NonNullable<ImageRef["focus"]>, string> = { center: "50% 50%", top: "50% 0%", bottom: "50% 100%", left: "0% 50%", right: "100% 50%" };

/**
 * A picture filling its box. The box gives the size (`className`); a drawing scales to cover it, an https picture is
 * `object-fit: cover`. With no picture, nothing is drawn — the box keeps its colour. `contain` shows all of it instead,
 * as a logo needs.
 */
export function Picture({ image, className, eager, decorative, contain }: { image: ImageRef | null | undefined; className?: string; eager?: boolean; decorative?: boolean; contain?: boolean }) {
  if (!image) return null;
  const focus = image.focus ?? "center";
  const alt = decorative ? "" : image.alt;
  if (image.art) {
    const draw = DRAWINGS[image.art] ?? PLACEHOLDER;
    const id = `art-${image.art.replace(/[^a-z0-9]/g, "-")}`;
    return (
      <svg viewBox="0 0 800 600" preserveAspectRatio={contain ? "xMidYMid meet" : ASPECT[focus]} className={className} role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true} focusable="false">
        {draw(id)}
      </svg>
    );
  }
  const src = image.media ? mediaPath(image.media) : image.src;
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- a business's own picture on its own site, from any https host; next/image would need every host allow-listed
    return <img src={src} alt={alt} className={className} style={{ objectFit: contain ? "contain" : "cover", objectPosition: POSITION[focus] }} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : "auto"} decoding={eager ? "sync" : "async"} />;
  }
  return null;
}
