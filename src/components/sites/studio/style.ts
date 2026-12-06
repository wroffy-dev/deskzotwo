import type { CSSProperties } from "react";
import { colourValue, customFontFamily, type Align, type CustomFont, type Device, type FontKey, type Gradient, type HeadingSize, type Section, type SectionStyle, type SiteDoc, type Space, type Tone, type Width } from "@/lib/sites/studio/schema";

/**
 * How the studio renderer turns tokens and section styles into classes and CSS variables.
 *
 * Screens are told apart by the width of the site's own box, not the browser window (CSS container queries on the
 * site's root, `@container`): a phone frame in the editor or the preview is laid out as a phone, though the window is
 * wide. Mobile is under 48rem (768 px), tablet 48–64rem, desktop 64rem (1024 px) and up — Tailwind's `@3xl` and `@5xl`.
 *
 * Every class here is written out whole, so Tailwind finds it in this file.
 */

const PT: Record<Space, string> = { none: "pt-0", s: "pt-6", m: "pt-10", l: "pt-14", xl: "pt-20" };
const PT_T: Record<Space, string> = { none: "@3xl:pt-0", s: "@3xl:pt-8", m: "@3xl:pt-12", l: "@3xl:pt-16", xl: "@3xl:pt-24" };
const PT_D: Record<Space, string> = { none: "@5xl:pt-0", s: "@5xl:pt-8", m: "@5xl:pt-14", l: "@5xl:pt-20", xl: "@5xl:pt-32" };
const PB: Record<Space, string> = { none: "pb-0", s: "pb-6", m: "pb-10", l: "pb-14", xl: "pb-20" };
const PB_T: Record<Space, string> = { none: "@3xl:pb-0", s: "@3xl:pb-8", m: "@3xl:pb-12", l: "@3xl:pb-16", xl: "@3xl:pb-24" };
const PB_D: Record<Space, string> = { none: "@5xl:pb-0", s: "@5xl:pb-8", m: "@5xl:pb-14", l: "@5xl:pb-20", xl: "@5xl:pb-32" };

const ALIGN: Record<Align, string> = { start: "text-left", center: "text-center" };
const ALIGN_T: Record<Align, string> = { start: "@3xl:text-left", center: "@3xl:text-center" };
const ALIGN_D: Record<Align, string> = { start: "@5xl:text-left", center: "@5xl:text-center" };

/** Heading sizes from smallest to largest; a section's size and the site's scale pick one. */
const H = ["text-2xl", "text-3xl", "text-4xl", "text-[2.6rem] leading-[1.08]", "text-5xl", "text-6xl"];
const H_T = ["@3xl:text-3xl", "@3xl:text-4xl", "@3xl:text-5xl", "@3xl:text-[3.4rem] @3xl:leading-[1.05]", "@3xl:text-6xl", "@3xl:text-7xl"];
const H_D = ["@5xl:text-3xl", "@5xl:text-[2.6rem]", "@5xl:text-5xl", "@5xl:text-6xl", "@5xl:text-7xl", "@5xl:text-[5.5rem] @5xl:leading-[1]"];
const SIZE_INDEX: Record<HeadingSize, number> = { s: 0, m: 1, l: 2, xl: 3 };
const SCALE_SHIFT = { s: -1, m: 0, l: 1 } as const;

const WIDTH: Record<Width, string> = { narrow: "max-w-3xl", normal: "max-w-6xl", wide: "max-w-[90rem]", full: "max-w-none" };

const HIDE_ON: Record<Device, string> = { mobile: "@max-3xl:hidden", tablet: "@3xl:@max-5xl:hidden", desktop: "@5xl:hidden" };
/** The opposite: shown only where the section is hidden (the editor's "hidden on mobile" marker). */
const ONLY_ON: Record<Device, string> = { mobile: "hidden @max-3xl:flex", tablet: "hidden @3xl:@max-5xl:flex", desktop: "hidden @5xl:flex" };

export function padClasses(style: SectionStyle, fallback: { top: Space; bottom: Space }): string {
  const top = style.padTop ?? fallback.top;
  const bottom = style.padBottom ?? fallback.bottom;
  const mTop = style.mobile?.padTop ?? style.tablet?.padTop ?? top;
  const mBottom = style.mobile?.padBottom ?? style.tablet?.padBottom ?? bottom;
  const tTop = style.tablet?.padTop ?? top;
  const tBottom = style.tablet?.padBottom ?? bottom;
  return [PT[mTop], PT_T[tTop], PT_D[top], PB[mBottom], PB_T[tBottom], PB_D[bottom]].join(" ");
}

const JUSTIFY: Record<Align, string> = { start: "justify-start", center: "justify-center" };
const JUSTIFY_T: Record<Align, string> = { start: "@3xl:justify-start", center: "@3xl:justify-center" };
const JUSTIFY_D: Record<Align, string> = { start: "@5xl:justify-start", center: "@5xl:justify-center" };
const BLOCK: Record<Align, string> = { start: "mr-auto", center: "mx-auto" };
const BLOCK_T: Record<Align, string> = { start: "@3xl:ml-0 @3xl:mr-auto", center: "@3xl:mx-auto" };
const BLOCK_D: Record<Align, string> = { start: "@5xl:ml-0 @5xl:mr-auto", center: "@5xl:mx-auto" };

function aligned(style: SectionStyle, fallback: Align): [Align, Align, Align] {
  const d = style.align ?? fallback;
  const t = style.tablet?.align ?? d;
  const m = style.mobile?.align ?? t;
  return [m, t, d];
}

export function alignClasses(style: SectionStyle, fallback: Align): string {
  const [m, t, d] = aligned(style, fallback);
  return [ALIGN[m], ALIGN_T[t], ALIGN_D[d]].join(" ");
}

/** For a row of buttons: to the start or the centre, as the section's text is on each screen. */
export function justifyClasses(style: SectionStyle, fallback: Align): string {
  const [m, t, d] = aligned(style, fallback);
  return [JUSTIFY[m], JUSTIFY_T[t], JUSTIFY_D[d]].join(" ");
}

/** For a block narrower than its section (a paragraph): at the start or in the middle, with the text. */
export function blockClasses(style: SectionStyle, fallback: Align): string {
  const [m, t, d] = aligned(style, fallback);
  return [BLOCK[m], BLOCK_T[t], BLOCK_D[d]].join(" ");
}

/** Whether the section's text is centred on the desktop (for layouts that arrange themselves around it). */
export const isCentered = (style: SectionStyle, fallback: Align) => (style.align ?? fallback) === "center";

export function headingClasses(doc: SiteDoc, style: SectionStyle, fallback: HeadingSize): string {
  const shift = SCALE_SHIFT[doc.tokens.scale];
  const at = (s: HeadingSize) => Math.max(0, Math.min(H.length - 1, SIZE_INDEX[s] + shift + 1));
  const d = style.headingSize ?? fallback;
  const t = style.tablet?.headingSize ?? d;
  const m = style.mobile?.headingSize ?? (style.tablet?.headingSize ?? (SIZE_INDEX[d] >= 2 ? (["s", "m", "l", "xl"] as const)[SIZE_INDEX[d] - 1]! : d));
  return [H[at(m)], H_T[at(t)], H_D[at(d)]].join(" ");
}

export const widthClass = (w: Width | undefined, fallback: Width = "normal") => WIDTH[w ?? fallback];

export const hideClasses = (s: Pick<Section, "hideOn">) => (s.hideOn ?? []).map((d) => HIDE_ON[d]).join(" ");
/** In the editor a section hidden on a screen stays in view there, faded, so it can still be selected. */
const FADE_ON: Record<Device, string> = { mobile: "@max-3xl:opacity-40", tablet: "@3xl:@max-5xl:opacity-40", desktop: "@5xl:opacity-40" };
export const fadeClasses = (s: Pick<Section, "hideOn">) => (s.hideOn ?? []).map((d) => FADE_ON[d]).join(" ");
export const onlyOnClasses = (d: Device) => ONLY_ON[d];

/** How heavy headings are in each font, so a light serif and a sturdy sans both read as headings. */
export const HEADING_WEIGHT: Record<FontKey, number> = { cormorant: 500, jost: 500, jakarta: 700, fraunces: 500, dmsans: 600, playfair: 600, lora: 600, merriweather: 700, montserrat: 600, poppins: 600, inter: 650, nunito: 700, hind: 600, system: 650, georgia: 400 };

/** The colours a section is drawn in, as CSS variables its insides use (`var(--s-bg)` and so on). */
export function toneVars(doc: SiteDoc, style: SectionStyle, fallback: Tone = "base"): CSSProperties {
  const c = doc.tokens.colors;
  const tone = style.tone ?? fallback;
  let v: Record<string, string>;
  switch (tone) {
    case "surface":
      v = { bg: c.surface, fg: c.text, muted: c.muted, line: c.line, card: c.bg, accent: c.accent, onAccent: c.onAccent };
      break;
    case "accent":
      v = { bg: c.accent, fg: c.onAccent, muted: `color-mix(in srgb, ${c.onAccent} 78%, ${c.accent})`, line: `color-mix(in srgb, ${c.onAccent} 28%, ${c.accent})`, card: `color-mix(in srgb, ${c.onAccent} 10%, ${c.accent})`, accent: c.onAccent, onAccent: c.accent };
      break;
    case "inverse":
      v = { bg: c.text, fg: c.bg, muted: `color-mix(in srgb, ${c.bg} 72%, ${c.text})`, line: `color-mix(in srgb, ${c.bg} 22%, ${c.text})`, card: `color-mix(in srgb, ${c.bg} 8%, ${c.text})`, accent: c.bg, onAccent: c.text };
      break;
    default:
      v = { bg: c.bg, fg: c.text, muted: c.muted, line: c.line, card: c.surface, accent: c.accent, onAccent: c.onAccent };
  }
  // A section's own colours: hex, or one of the site's own colours by its slot, as it is now (a slot taken away: the tone's).
  const bg = colourValue(doc.tokens, style.bg);
  const fg = colourValue(doc.tokens, style.fg);
  const bg2 = colourValue(doc.tokens, style.bg2);
  if (bg) {
    v.bg = bg;
    v.card = `color-mix(in srgb, ${v.fg} 6%, ${bg})`;
  }
  // A background picture or video (owner, 6 Dec 2026) darkened by its overlay: light words over it, a dark colour while
  // it loads (and where the video doesn't play and there is no picture: on a phone).
  if ((style.bgImage || style.bgVideo) && (style.overlay ?? "medium") !== "none") {
    if (!bg) v.bg = c.text;
    v.fg = "#ffffff";
    v.muted = "rgba(255, 255, 255, 0.82)";
    v.line = "rgba(255, 255, 255, 0.3)";
    v.card = "rgba(0, 0, 0, 0.32)";
  }
  if (fg) {
    v.fg = fg;
    v.muted = `color-mix(in srgb, ${fg} 75%, ${v.bg})`;
    v.line = `color-mix(in srgb, ${fg} 22%, ${v.bg})`;
  }
  return {
    "--s-bg": v.bg,
    "--s-fg": v.fg,
    "--s-muted": v.muted,
    "--s-line": v.line,
    "--s-card": v.card,
    "--s-accent": v.accent,
    "--s-on-accent": v.onAccent,
    ...(style.headingFont ? { "--f-h": `var(--font-${style.headingFont})`, "--f-h-w": String(HEADING_WEIGHT[style.headingFont]) } : {}),
    // Two colours (owner, 6 Dec 2026): the background fades from the section's own to the second.
    background: bg2 ? `linear-gradient(${GRADIENT_DIRECTION[style.gradient ?? "down"]}, ${v.bg}, ${bg2})` : "var(--s-bg)",
    color: "var(--s-fg)",
  } as CSSProperties;
}

const GRADIENT_DIRECTION: Record<Gradient, string> = { down: "180deg", across: "90deg", corner: "135deg" };

/** The site's own variables: colours, fonts and corners, set on its root. */
export function rootVars(doc: SiteDoc): CSSProperties {
  const t = doc.tokens;
  const r = t.radius === "none" ? "0px" : t.radius === "soft" ? "10px" : "22px";
  const rb = t.buttons === "pill" ? "999px" : t.radius === "none" ? "0px" : t.radius === "soft" ? "8px" : "14px";
  const headingOwn = t.customFonts?.find((f) => f.id === t.fonts.headingOwn);
  const bodyOwn = t.customFonts?.find((f) => f.id === t.fonts.bodyOwn);
  return {
    "--c-bg": t.colors.bg,
    "--c-surface": t.colors.surface,
    "--c-text": t.colors.text,
    "--c-muted": t.colors.muted,
    "--c-accent": t.colors.accent,
    "--c-on-accent": t.colors.onAccent,
    "--c-line": t.colors.line,
    "--f-h": ownFont(headingOwn, t.fonts.heading),
    "--f-b": ownFont(bodyOwn, t.fonts.body),
    "--f-h-w": headingOwn ? headingOwn.weight : String(HEADING_WEIGHT[t.fonts.heading]),
    "--r": r,
    "--rb": rb,
    "--r-img": t.radius === "none" ? "0px" : t.radius === "soft" ? "8px" : "20px",
    // Cards (owner, 6 Dec 2026): a line around them and a shadow, as the site's design says (studio.css .studio-cards).
    ...(t.cardBorder || t.cardShadow ? { "--card-ring": t.cardBorder ? "inset 0 0 0 1px var(--s-line)" : "0 0 #0000", "--card-shadow": t.cardShadow ? CARD_SHADOW[t.cardShadow] : "0 0 #0000" } : {}),
    background: "var(--c-bg)",
    color: "var(--c-text)",
    fontFamily: "var(--f-b)",
  } as CSSProperties;
}

const CARD_SHADOW = { soft: "0 2px 10px rgba(0, 0, 0, 0.07)", lifted: "0 14px 36px -10px rgba(0, 0, 0, 0.22)" } as const;

/** An uploaded font, with the chosen Google or system font standing in while it loads and wherever it can't. */
const ownFont = (own: CustomFont | undefined, fallback: FontKey) => (own ? `"${customFontFamily(own)}", var(--font-${fallback})` : `var(--font-${fallback})`);

/** The @font-face rules for the site's uploaded fonts: each file is served at /media/<id>, ids letters and digits only. */
export function customFontCss(doc: SiteDoc): string {
  return (doc.tokens.customFonts ?? []).map((f) => `@font-face{font-family:"${customFontFamily(f)}";src:url("/media/${f.media}");font-weight:${f.weight};font-style:normal;font-display:swap}`).join("");
}
