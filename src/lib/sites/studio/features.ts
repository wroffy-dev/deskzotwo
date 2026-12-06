import { COLOUR_REF, SECTION_TYPES, sectionDef, type SectionDef, type SectionStyle, type SiteDoc } from "@/lib/sites/studio/schema";

/**
 * Website › Features (owner, 6 Dec 2026: "the website admin should have an option to disable the features which are of
 * no use… show me used and not in use so it's easy to decide which to keep on and off"): every kind of section the
 * editor's library offers, and every site-wide setting and section effect, each with where the site uses it.
 *
 * Switched off (src/lib/sites/site-switches.ts `featuresOff`), a feature leaves the editor: the library doesn't offer
 * the section, the side panel doesn't show the setting. Where it is already used it stays, on the site and in the
 * editor, until it is taken away there — switching off never changes a page.
 */

export type SiteFeatureKey =
  | "popups"
  | "chatButton"
  | "cookieNotice"
  | "footerSocial"
  | "notFoundPage"
  | "palette"
  | "customFonts"
  | "cardStyle"
  | "gradient"
  | "bgVideo"
  | "bgPicture"
  | "bgSlides"
  | "shapes"
  | "motion"
  | "parallax"
  | "sticky";

export type FeatureGroup = "Site-wide" | "Section effects" | SectionDef["group"];

export const SITE_FEATURES: readonly { key: SiteFeatureKey; label: string; description: string; group: "Site-wide" | "Section effects" }[] = [
  { key: "popups", label: "Popups", description: "Boxes that open over the page: after a few seconds, half way down, or as a visitor goes to leave.", group: "Site-wide" },
  { key: "chatButton", label: "WhatsApp or call button", description: "A round button in the corner of every page that opens a WhatsApp chat or rings you.", group: "Site-wide" },
  { key: "cookieNotice", label: "Cookie notice", description: "A note along the bottom about what the site keeps on visitors' devices, until they say OK.", group: "Site-wide" },
  { key: "footerSocial", label: "Social links in the footer", description: "Your Instagram, Facebook, YouTube and other pages, as small marks in the footer.", group: "Site-wide" },
  { key: "notFoundPage", label: "Your own 404 page", description: "Your words on the page visitors see at an address the site doesn't have.", group: "Site-wide" },
  { key: "palette", label: "Your own colours", description: "Up to eight colours of your own beyond the design's seven, for sections' own colours; change one and it changes everywhere.", group: "Site-wide" },
  { key: "customFonts", label: "Uploaded fonts", description: "Your own font files for headings or text, where you hold a licence to use them on a website.", group: "Site-wide" },
  { key: "cardStyle", label: "Card lines and shadows", description: "A line around cards and a shadow under them, across the whole site.", group: "Site-wide" },
  { key: "bgPicture", label: "Background pictures", description: "A picture behind a section's words, darkened so they stay readable.", group: "Section effects" },
  { key: "gradient", label: "Two-colour backgrounds", description: "A section's background fading from one colour to another (Pro).", group: "Section effects" },
  { key: "bgVideo", label: "Video backgrounds", description: "A silent YouTube or Vimeo video playing behind a section's words.", group: "Section effects" },
  { key: "shapes", label: "Shape dividers", description: "A wave, curve or slant along a section's top or bottom edge.", group: "Section effects" },
  { key: "motion", label: "Entrance animations", description: "Sections fading, rising or sliding in as visitors scroll to them.", group: "Section effects" },
  { key: "parallax", label: "Scrolling effect", description: "A section's background picture moving slower than the page.", group: "Section effects" },
  { key: "bgSlides", label: "Background slideshows", description: "Several background pictures taking turns behind a section's words.", group: "Section effects" },
  { key: "sticky", label: "Sections that stay on screen", description: "A section staying at the top or bottom of the screen while the page scrolls, from a tablet up.", group: "Section effects" },
];

/** The effects a section's style uses, by their Website › Features keys. */
export function styleFeatures(style: SectionStyle): SiteFeatureKey[] {
  const out: SiteFeatureKey[] = [];
  if (style.bgImage) out.push("bgPicture");
  if (style.bg2) out.push("gradient");
  if (style.bgVideo) out.push("bgVideo");
  if (style.shapeTop || style.shapeBottom) out.push("shapes");
  if (style.motion) out.push("motion");
  if (style.parallax) out.push("parallax");
  if (style.bgSlides?.length) out.push("bgSlides");
  if (style.sticky) out.push("sticky");
  if ([style.bg, style.fg, style.bg2].some((v) => !!v && COLOUR_REF.test(v))) out.push("palette");
  return out;
}

const SITE_KEYS = new Set<string>(SITE_FEATURES.map((f) => f.key));

/** Whether a key is one Website › Features knows: a section kind or a site-wide feature. */
export const isFeatureKey = (k: string) => SITE_KEYS.has(k) || (SECTION_TYPES as readonly string[]).includes(k);

export type FeatureRow = {
  key: string;
  label: string;
  description: string;
  group: FeatureGroup;
  /** Where the site uses it: page titles, or "Whole site" for a site-wide one that is set up. Empty: not used. */
  usedOn: string[];
  off: boolean;
};

/** Where each feature is used in a site: its pages' titles, or "Whole site". */
export function featureUsage(doc: SiteDoc): Map<string, string[]> {
  const used = new Map<string, Set<string>>();
  const add = (key: string, where: string) => {
    const set = used.get(key) ?? new Set<string>();
    set.add(where);
    used.set(key, set);
  };
  for (const page of doc.pages) {
    const where = page.title || page.slug;
    for (const s of page.sections) {
      add(s.type, where);
      for (const k of styleFeatures(s.style)) add(k, where);
    }
  }
  if (doc.tokens.palette?.length) add("palette", "Whole site");
  if (doc.tokens.customFonts?.length) add("customFonts", "Whole site");
  if (doc.tokens.cardBorder || doc.tokens.cardShadow) add("cardStyle", "Whole site");
  if ((doc.popups ?? []).some((p) => p.on)) add("popups", "Whole site");
  if (doc.chrome.chat) add("chatButton", "Whole site");
  if (doc.cookies) add("cookieNotice", "Whole site");
  if ((doc.chrome.footer.social ?? []).length) add("footerSocial", "Whole site");
  if (doc.notFound) add("notFoundPage", "Whole site");
  return new Map([...used].map(([k, v]) => [k, [...v]]));
}

/**
 * Every feature, in the library's order, with where it is used and whether it is switched off. `offered`: whether a
 * section kind can be offered at all here (a module's section only where the module is installed).
 */
export function featureRows(doc: SiteDoc, off: readonly string[], offered: (type: string) => boolean = () => true): FeatureRow[] {
  const used = featureUsage(doc);
  const site: FeatureRow[] = SITE_FEATURES.map((f) => ({ ...f, usedOn: used.get(f.key) ?? [], off: off.includes(f.key) }));
  const sections: FeatureRow[] = SECTION_TYPES.filter((t) => offered(t)).map((t) => {
    const def = sectionDef(t);
    return { key: t, label: def.label, description: def.description, group: def.group, usedOn: used.get(t) ?? [], off: off.includes(t) };
  });
  return [...site, ...sections];
}

/** Whether the editor offers it: on, or already used where it is being shown (so it can still be changed or taken away). */
export const offers = (off: readonly string[] | undefined, key: string, inUse = false) => inUse || !off?.includes(key);
