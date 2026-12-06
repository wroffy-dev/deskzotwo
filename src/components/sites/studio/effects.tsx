import { videoEmbed, type Shape, type Tone } from "@/lib/sites/studio/schema";

/**
 * A section's effects (owner, 6 Dec 2026, as Elementor's): the shape along its top or bottom edge, and the address a
 * background video plays from. The video itself, and sections coming into view, are in ./site-extras.tsx.
 */

/**
 * Each shape is drawn for the bottom edge, 1200 × 120, filled where the next section's colour comes in; the top edge is
 * the same turned over. Stretched to the section's width, so a wave stays a wave on a phone.
 */
const ZIGZAG = `M0,120 L0,100 ${Array.from({ length: 24 }, (_, i) => `L${i * 50 + 25},${i % 2 ? 100 : 64} L${(i + 1) * 50},100`).join(" ")} L1200,120 Z`;
const SHAPE_PATH: Record<Shape, string> = {
  wave: "M0,64 C150,112 350,112 600,64 C850,16 1050,16 1200,64 L1200,120 L0,120 Z",
  curve: "M0,120 L0,104 Q600,-24 1200,104 L1200,120 Z",
  slant: "M0,120 L1200,8 L1200,120 Z",
  triangle: "M0,8 L600,112 L1200,8 L1200,120 L0,120 Z",
  zigzag: ZIGZAG,
  mountains: "M0,120 L0,84 L140,34 L290,92 L450,22 L600,88 L760,30 L910,96 L1060,40 L1200,82 L1200,120 Z",
};

const TONE_FILL: Record<Tone, string> = { base: "var(--c-bg)", surface: "var(--c-surface)", accent: "var(--c-accent)", inverse: "var(--c-text)" };

export function ShapeEdge({ shape, edge, tone = "base" }: { shape: Shape; edge: "top" | "bottom"; tone?: Tone }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1200 120"
      preserveAspectRatio="none"
      className={`pointer-events-none absolute inset-x-0 block h-8 w-full @3xl:h-12 @5xl:h-16 ${edge === "top" ? "top-0 -scale-y-100" : "bottom-0"}`}
    >
      <path d={SHAPE_PATH[shape]} fill={TONE_FILL[tone]} />
    </svg>
  );
}

/**
 * Where a background video plays from: silent, looping, without controls, from the privacy-enhanced players. Null
 * for an address that isn't a YouTube or Vimeo video.
 */
export function bgVideoSrc(raw: unknown): string | null {
  const v = videoEmbed(raw);
  if (!v) return null;
  if (v.provider === "vimeo") return `${v.embed}&background=1`;
  return `https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&mute=1&loop=1&playlist=${v.id}&controls=0&playsinline=1&rel=0&disablekb=1&iv_load_policy=3`;
}
