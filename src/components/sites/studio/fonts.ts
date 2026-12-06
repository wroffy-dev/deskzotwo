import { Cormorant_Garamond, DM_Sans, Fraunces, Hind, Inter, Jost, Lora, Merriweather, Montserrat, Nunito, Playfair_Display, Plus_Jakarta_Sans, Poppins } from "next/font/google";

/**
 * The fonts a version-2 site can use (src/lib/sites/studio/schema.ts FONT_KEYS), served by Next from this app — the
 * visitor's browser never calls a font service. All are under the SIL Open Font License. Each sets a CSS variable
 * (`--font-<key>`) on the site's root; the site's tokens pick which one headings and text use. Devanagari and other
 * scripts fall back to the device's own fonts.
 *
 * None is preloaded (owner, 5 Dec 2026: top page speed): a site uses one or two of these, and preloading all five
 * families on every page would fetch a dozen files it never shows. The browser fetches only the ones the page's text
 * uses; meanwhile the text shows at once in a size-matched fallback (Next's adjusted fallback), so nothing jumps.
 */

const cormorant = Cormorant_Garamond({ subsets: ["latin"], weight: ["400", "500", "600", "700"], style: ["normal", "italic"], variable: "--font-cormorant", display: "swap", preload: false });
const jost = Jost({ subsets: ["latin"], variable: "--font-jost", display: "swap", preload: false });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap", preload: false });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", display: "swap", preload: false, axes: ["SOFT", "opsz"] });
const dmsans = DM_Sans({ subsets: ["latin"], variable: "--font-dmsans", display: "swap", preload: false });
// More fonts (owner, 6 Dec 2026, as Elementor's Google fonts). Hind and Poppins carry Devanagari, so Hindi reads in them too.
const playfair = Playfair_Display({ subsets: ["latin"], variable: "--font-playfair", display: "swap", preload: false });
const lora = Lora({ subsets: ["latin"], style: ["normal", "italic"], variable: "--font-lora", display: "swap", preload: false });
const merriweather = Merriweather({ subsets: ["latin"], variable: "--font-merriweather", display: "swap", preload: false });
const montserrat = Montserrat({ subsets: ["latin"], variable: "--font-montserrat", display: "swap", preload: false });
const poppins = Poppins({ subsets: ["latin", "devanagari"], weight: ["400", "500", "600", "700"], variable: "--font-poppins", display: "swap", preload: false });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap", preload: false });
const nunito = Nunito({ subsets: ["latin"], variable: "--font-nunito", display: "swap", preload: false });
const hind = Hind({ subsets: ["latin", "devanagari"], weight: ["400", "500", "600", "700"], variable: "--font-hind", display: "swap", preload: false });

/** The classes that define every font's variable — on the site's root. */
export const FONT_VARIABLES = [cormorant, jost, jakarta, fraunces, dmsans, playfair, lora, merriweather, montserrat, poppins, inter, nunito, hind].map((f) => f.variable).join(" ");

/** The two that aren't downloaded: the device's own. */
export const SYSTEM_FONT_VARS = {
  "--font-system": "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans Devanagari', 'Nirmala UI', sans-serif",
  "--font-georgia": "Georgia, 'Times New Roman', 'Noto Serif Devanagari', serif",
} as const;
