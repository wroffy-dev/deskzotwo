import { styleFeatures, type SiteFeatureKey } from "@/lib/sites/studio/features";
import { cleanStyle, COLOUR_REF, SECTION_TYPES, type SectionStyle, type SectionType } from "@/lib/sites/studio/schema";

/**
 * Copy and paste a section's style (owner, 6 Dec 2026, as Elementor's): its background, colours, effects, width, type and
 * space, from one section onto another, on any page or any of the workspace's websites. Kept on the device, in the
 * browser's storage, until something else is copied.
 *
 * Pasting keeps the section's own layout where the kinds differ (layouts are each kind's own), leaves out a section's
 * own colours and heading font where Pro isn't open, and anything Website › Features switched off. What was left out is
 * named, so the editor can say so.
 */

export const STYLE_CLIPBOARD_KEY = "deskzo-studio:copied-style";

export type CopiedStyle = { type: SectionType; style: SectionStyle };

/** What was kept, or null for anything that isn't a copied style. */
export function readCopiedStyle(raw: string | null): CopiedStyle | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { type?: unknown; style?: unknown };
    if (typeof o.type !== "string" || !(SECTION_TYPES as readonly string[]).includes(o.type)) return null;
    const type = o.type as SectionType;
    return { type, style: cleanStyle(type, o.style) };
  } catch {
    return null;
  }
}

/** Which style keys each Website › Features effect sets. */
const FEATURE_KEYS: Partial<Record<SiteFeatureKey, (keyof SectionStyle)[]>> = {
  bgPicture: ["bgImage", "bgSlides", "parallax"],
  gradient: ["bg2", "gradient"],
  bgVideo: ["bgVideo"],
  shapes: ["shapeTop", "shapeBottom", "shapeTone"],
  motion: ["motion"],
  parallax: ["parallax"],
  bgSlides: ["bgSlides"],
  sticky: ["sticky"],
};

const PRO_KEYS: (keyof SectionStyle)[] = ["bg", "fg", "bg2", "gradient", "headingFont"];

/** The style a section gets when `copied` is pasted onto it, and what was left out, in words. */
export function pastedStyle(copied: CopiedStyle, target: { type: SectionType; style: SectionStyle }, opts: { pro: boolean; off: readonly string[] }): { style: SectionStyle; left: string[] } {
  const next: Record<string, unknown> = { ...copied.style };
  const left: string[] = [];
  delete next.layout;
  if (copied.type === target.type && copied.style.layout) next.layout = copied.style.layout;
  else if (target.style.layout) next.layout = target.style.layout;
  if (!opts.pro && PRO_KEYS.some((k) => next[k] !== undefined)) {
    for (const k of PRO_KEYS) {
      delete next[k];
      if (target.style[k] !== undefined) next[k] = target.style[k];
    }
    left.push("its own colours and heading font, which are in Pro plans");
  }
  for (const f of styleFeatures(next as SectionStyle)) {
    if (!opts.off.includes(f)) continue;
    if (f === "palette") {
      for (const k of ["bg", "fg", "bg2"] as const) if (typeof next[k] === "string" && COLOUR_REF.test(next[k] as string)) delete next[k];
    } else for (const k of FEATURE_KEYS[f] ?? []) delete next[k];
    left.push(OFF_WORDS[f] ?? f);
  }
  if (!next.bgImage && !next.bgVideo) delete next.overlay;
  return { style: cleanStyle(target.type, next), left };
}

const OFF_WORDS: Partial<Record<SiteFeatureKey, string>> = {
  bgPicture: "the background picture",
  gradient: "the second colour",
  bgVideo: "the background video",
  shapes: "the shapes",
  motion: "the entrance",
  parallax: "the scrolling effect",
  bgSlides: "the slideshow",
  sticky: "staying on screen",
  palette: "your own colours",
};
