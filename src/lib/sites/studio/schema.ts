import type { CmsIssue } from "@/lib/cms/types";
import type { ValidationMode } from "@/lib/cms/validate";
import { PAGE_SLUG, PAGE_SLUG_MAX_DEPTH, PAGE_SLUG_MAX_LENGTH } from "@/lib/cms/validate";
import { BUSINESS_SECTIONS } from "@/lib/sites/studio/business-sections";
import { MORE_SECTIONS } from "@/lib/sites/studio/more-sections";

/**
 * A Deskzo Sites website, version 2: the page and section schema the studio editor, the renderer and Deskzo AI all
 * read and write (src/components/sites/studio). Version 1 (src/lib/sites/spec.ts) is the marketing CMS's blocks with
 * one colour and one font; it stays as it is for the sites already made from it.
 *
 * What version 2 adds:
 *   · brand tokens: the site's colours, two fonts, corners, button shape and type scale, set once for the site;
 *   · sections from one registry (`SECTIONS`), each with its fields, its layouts and what a new one starts with;
 *   · a style on each section that overrides the tokens there (background, text colour, spacing, alignment, width,
 *     layout, heading size and font), with spacing, alignment and heading size settable per screen size;
 *   · per-screen visibility (desktop, tablet, mobile), and hiding a section everywhere without deleting it;
 *   · a product page: one design every product is shown with, at /<page>/<product>.
 *
 * What it does not hold: products, prices, stock, treatments, dentists, opening hours, booking and pickup times. Those
 * are the business's data (./data.ts), kept and saved apart, so rolling the pages back never touches them, and a section
 * only points at them by id. Orders and appointments are kept nowhere here at all.
 *
 * Pure: no database and nothing server-only, so the editor checks in the browser what the server checks again.
 */

export const DOC_VERSION = 2 as const;

// ─── Tokens ───────────────────────────────────────────────────────────────────────────────────────────────

/** More Google fonts (owner, 6 Dec 2026, as Elementor's): Hind and Poppins also have Devanagari, for Hindi. */
export const FONT_KEYS = ["cormorant", "jost", "jakarta", "fraunces", "dmsans", "playfair", "lora", "merriweather", "montserrat", "poppins", "inter", "nunito", "hind", "system", "georgia"] as const;
export type FontKey = (typeof FONT_KEYS)[number];
export const FONT_LABELS: Record<FontKey, string> = {
  cormorant: "Cormorant (high-contrast serif)",
  jost: "Jost (geometric sans)",
  jakarta: "Plus Jakarta Sans (clear sans)",
  fraunces: "Fraunces (soft serif)",
  dmsans: "DM Sans (friendly sans)",
  playfair: "Playfair Display (elegant serif)",
  lora: "Lora (bookish serif)",
  merriweather: "Merriweather (sturdy serif)",
  montserrat: "Montserrat (wide sans)",
  poppins: "Poppins (round sans, with Hindi)",
  inter: "Inter (plain sans)",
  nunito: "Nunito (soft sans)",
  hind: "Hind (sans, with Hindi)",
  system: "The device's own sans",
  georgia: "Georgia (classic serif)",
};

export const COLOR_KEYS = ["bg", "surface", "text", "muted", "accent", "onAccent", "line"] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];
export const COLOR_LABELS: Record<ColorKey, string> = {
  bg: "Page background",
  surface: "Panels and cards",
  text: "Text",
  muted: "Quiet text",
  accent: "Brand colour (buttons)",
  onAccent: "Text on brand colour",
  line: "Lines and borders",
};

export type Tokens = {
  colors: Record<ColorKey, string>;
  /** `headingOwn`/`bodyOwn`: an uploaded font (`customFonts`) used instead, `heading`/`body` standing in while it loads. */
  fonts: { heading: FontKey; body: FontKey; headingOwn?: CustomFontId; bodyOwn?: CustomFontId };
  /** Corners of buttons, cards and pictures. */
  radius: "none" | "soft" | "round";
  /** Buttons: filled, outlined, or filled and fully rounded. */
  buttons: "solid" | "outline" | "pill";
  /** How large headings are, site-wide. */
  scale: "s" | "m" | "l";
  /** Small labels above headings in capitals and spaced out, or as written. */
  eyebrowCase: "upper" | "normal";
  /**
   * The site's own colours beyond the seven (owner, 6 Dec 2026, as Elementor's global colours): up to eight, named, each
   * in a slot a section's own colours point at ("@c3"), so changing one here changes it wherever it is used.
   */
  palette?: PaletteColour[];
  /** Cards (testimonials, prices, boxes): a line around them and how much shadow. Neither: flat, as designs are drawn. */
  cardBorder?: true;
  cardShadow?: CardShadow;
  /** Fonts the business uploaded (owner, 6 Dec 2026), at most four; `fonts.headingOwn`/`bodyOwn` name one to use. */
  customFonts?: CustomFont[];
};

export const PALETTE_IDS = ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"] as const;
export type PaletteId = (typeof PALETTE_IDS)[number];
export type PaletteColour = { id: PaletteId; name: string; hex: string };
export const MAX_PALETTE = PALETTE_IDS.length;
/** A section's own colour: "#rrggbb", or one of the site's own colours by its slot ("@c3"). */
export const COLOUR_REF = /^@c[1-8]$/;
/** What a section's own colour is now: its hex, or its slot's; null where the slot has been taken away. */
export function colourValue(tokens: Pick<Tokens, "palette">, value: string | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith("@")) return value;
  return tokens.palette?.find((c) => `@${c.id}` === value)?.hex ?? null;
}

export const CARD_SHADOWS = ["soft", "lifted"] as const;
export type CardShadow = (typeof CARD_SHADOWS)[number];

export const CUSTOM_FONT_IDS = ["u1", "u2", "u3", "u4"] as const;
export type CustomFontId = (typeof CUSTOM_FONT_IDS)[number];
/** An uploaded font: its name in the editor, the file (an id in the website pictures library) and its weight. */
export type CustomFont = { id: CustomFontId; name: string; media: string; weight: "400" | "500" | "600" | "700" };
export const CUSTOM_FONT_WEIGHTS = ["400", "500", "600", "700"] as const;
/** The CSS family a custom font is drawn with: its file's id, so two sites' fonts never mix. */
export const customFontFamily = (f: Pick<CustomFont, "media">) => `dz-${f.media}`;

// ─── Images ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A picture: one of Deskzo's own drawings (`art`, src/components/sites/studio/art), one the business uploaded to its
 * pictures (`media`, an id in src/lib/sites/pictures.ts, owner 6 Dec 2026), or one at an https address. `focus` says
 * which part to keep when it is cropped to fit.
 */
export type ImageRef = { art?: string; media?: string; src?: string; alt: string; focus?: "center" | "top" | "bottom" | "left" | "right" };
export const IMAGE_FOCUS = ["center", "top", "bottom", "left", "right"] as const;

/** An uploaded picture's id (a cuid), and where the site serves it: /media/<id> on its own host and in the editor. */
export const PICTURE_ID = /^c[a-z0-9]{20,32}$/;
export const mediaPath = (id: string) => `/media/${id}`;

export type Action = { label: string; href: string };

// ─── Fields ────────────────────────────────────────────────────────────────────────────────────────────────

export type FieldDef =
  /** `check`: on publishing, a link must be one a site may hold (`cleanHref`), a video a YouTube or Vimeo address (`videoEmbed`).
   *  `pick`: the editor offers the workspace's own to choose from (its reservation pages, by address), still kept as text. */
  | { key: string; label: string; kind: "text"; max: number; required?: boolean; multiline?: boolean; help?: string; check?: "href" | "video"; pick?: "reservationPage" }
  /** `itemLabel`: what one row is called ("category"), for the add button and the rows' names; a paragraph when absent.
   *  `oneLine`: each row is a one-line box (a name), not a paragraph's. */
  | { key: string; label: string; kind: "lines"; max: number; maxItems: number; help?: string; itemLabel?: string; oneLine?: true }
  | { key: string; label: string; kind: "image"; required?: boolean }
  | { key: string; label: string; kind: "action"; required?: boolean }
  | { key: string; label: string; kind: "select"; options: readonly { value: string; label: string }[] }
  | { key: string; label: string; kind: "toggle" }
  | { key: string; label: string; kind: "icon" }
  /** Points at the business's data (./data.ts) by id: one product, several, a collection, treatments or people. */
  | { key: string; label: string; kind: "product" | "collection" | "person" }
  | { key: string; label: string; kind: "products" | "services" | "people"; maxItems: number; help?: string }
  | { key: string; label: string; kind: "list"; itemLabel: string; maxItems: number; minItems?: number; fields: readonly FieldDef[] };

/** Where a "Social links" section can point. */
export const SOCIAL_NETWORKS = ["instagram", "facebook", "youtube", "x", "linkedin", "whatsapp", "pinterest", "threads", "google", "website", "email", "phone"] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];
export const SOCIAL_LABELS: Record<SocialNetwork, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  youtube: "YouTube",
  x: "X",
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
  pinterest: "Pinterest",
  threads: "Threads",
  google: "Google",
  website: "Website",
  email: "Email",
  phone: "Phone",
};

/**
 * A YouTube or Vimeo address as the player to embed (owner, 6 Dec 2026 — Elementor's Video): YouTube's
 * privacy-enhanced player (youtube-nocookie.com, no cookies until it plays) and Vimeo's with Do Not Track. Watch,
 * share, Shorts, live and embed addresses are understood, with a start time (`t=90`, `t=1m30s`). Null for anything
 * else: no other site's page is ever framed.
 */
export function videoEmbed(raw: unknown): { provider: "youtube" | "vimeo"; id: string; embed: string; watch: string } | null {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text || text.length > 300) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com" || host === "music.youtube.com") {
    const id = host === "youtu.be" ? parts[0] : parts[0] === "watch" || parts.length === 0 ? url.searchParams.get("v") : ["embed", "shorts", "live", "v"].includes(parts[0] ?? "") ? parts[1] : null;
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
    const t = url.searchParams.get("t") ?? url.searchParams.get("start") ?? "";
    const hms = /^(?:(\d{1,2})h)?(?:(\d{1,3})m)?(?:(\d{1,5})s?)?$/.exec(t);
    const start = t && hms ? Number(hms[1] ?? 0) * 3600 + Number(hms[2] ?? 0) * 60 + Number(hms[3] ?? 0) : 0;
    const at = start > 0 && start < 86400 ? start : 0;
    return { provider: "youtube", id, embed: `https://www.youtube-nocookie.com/embed/${id}?rel=0${at ? `&start=${at}` : ""}`, watch: `https://www.youtube.com/watch?v=${id}${at ? `&t=${at}` : ""}` };
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const at = parts.findIndex((p) => /^\d{5,12}$/.test(p));
    if (at < 0) return null;
    const id = parts[at]!;
    const hash = url.searchParams.get("h") ?? (parts[at + 1] && /^[a-f0-9]{6,20}$/i.test(parts[at + 1]!) ? parts[at + 1]! : "");
    const h = /^[a-f0-9]{6,20}$/i.test(hash) ? hash : "";
    return { provider: "vimeo", id, embed: `https://player.vimeo.com/video/${id}?dnt=1${h ? `&h=${h}` : ""}`, watch: `https://vimeo.com/${id}${h ? `/${h}` : ""}` };
  }
  return null;
}

export const ICONS = ["sparkles", "leaf", "droplet", "sun", "moon", "shield", "clock", "calendar", "map-pin", "phone", "heart", "smile", "baby", "truck", "rotate-ccw", "gift", "cake", "wheat", "check", "accessibility", "wallet", "flask", "hand", "coffee"] as const;
export type IconKey = (typeof ICONS)[number];

// ─── Sections ──────────────────────────────────────────────────────────────────────────────────────────────

export const DEVICES = ["desktop", "tablet", "mobile"] as const;
export type Device = (typeof DEVICES)[number];

export const SPACES = ["none", "s", "m", "l", "xl"] as const;
export type Space = (typeof SPACES)[number];
export const TONES = ["base", "surface", "accent", "inverse"] as const;
export type Tone = (typeof TONES)[number];
export const WIDTHS = ["narrow", "normal", "wide", "full"] as const;
export type Width = (typeof WIDTHS)[number];
export const ALIGNS = ["start", "center"] as const;
export type Align = (typeof ALIGNS)[number];
export const HEADING_SIZES = ["s", "m", "l", "xl"] as const;
export type HeadingSize = (typeof HEADING_SIZES)[number];

/** How much a background picture is darkened, so words over it stay readable. */
export const OVERLAYS = ["none", "light", "medium", "strong"] as const;
export type Overlay = (typeof OVERLAYS)[number];

/** Which way a two-colour background fades. */
export const GRADIENTS = ["down", "across", "corner"] as const;
export type Gradient = (typeof GRADIENTS)[number];
/** A shape along a section's top or bottom edge (Elementor's shape dividers). */
export const SHAPES = ["wave", "curve", "slant", "triangle", "zigzag", "mountains"] as const;
export type Shape = (typeof SHAPES)[number];
/** How a section comes into view the first time (Elementor's entrance animations). */
export const MOTIONS = ["fade", "rise", "zoom", "left", "right"] as const;
export type Motion = (typeof MOTIONS)[number];
export const STICKY = ["top", "bottom"] as const;
export type Sticky = (typeof STICKY)[number];
/** Pictures a background slideshow may add to the background picture. */
export const MAX_BG_SLIDES = 5;

/** What may differ on a smaller screen: set for tablet or mobile, it wins there. */
export type ResponsiveStyle = { padTop?: Space; padBottom?: Space; align?: Align; headingSize?: HeadingSize };

export type SectionStyle = ResponsiveStyle & {
  tone?: Tone;
  /** "#rrggbb", over the tone's own. */
  bg?: string;
  fg?: string;
  width?: Width;
  /** One of the section's own layouts (`SECTIONS[type].layouts`). */
  layout?: string;
  headingFont?: FontKey;
  /** A picture behind the whole section (owner, 6 Dec 2026), darkened by `overlay` (default "medium"). */
  bgImage?: ImageRef;
  overlay?: Overlay;
  /**
   * Effects (owner, 6 Dec 2026, as Elementor's): a second colour the background fades to (`gradient` its direction;
   * Pro, as a section's own colours are); a YouTube or Vimeo video playing silently behind the section, the background
   * picture standing in for it on phones and for people who asked for less motion; a shape along the top or bottom edge
   * in one of the site's tones; how the section first comes into view; the background picture scrolling slower.
   */
  bg2?: string;
  gradient?: Gradient;
  bgVideo?: string;
  shapeTop?: Shape;
  shapeBottom?: Shape;
  shapeTone?: Tone;
  motion?: Motion;
  parallax?: true;
  /**
   * (owner, 6 Dec 2026, as Elementor's) More pictures that take turns with the background picture, a few seconds each —
   * never for people who asked for less motion, nor in the editor; and the section staying on screen at the top or the
   * bottom while the page scrolls, from a tablet up.
   */
  bgSlides?: ImageRef[];
  sticky?: Sticky;
  tablet?: ResponsiveStyle;
  mobile?: ResponsiveStyle;
};

export type Section = {
  /** Stable for the section's whole life: a move, an edit or an AI change keeps it. */
  id: string;
  type: SectionType;
  props: Record<string, unknown>;
  style: SectionStyle;
  /** Hidden everywhere (kept, not shown). */
  hidden?: boolean;
  /** Hidden on these screens only. */
  hideOn?: Device[];
};

export type PageKind = "standard" | "product";

export type DocPage = {
  id: string;
  /** "home" for the front page; otherwise its address. A product page's address is the start of its products' ("products" → /products/<product>). */
  slug: string;
  title: string;
  inNav: boolean;
  kind: PageKind;
  seo: { title: string; description: string };
  sections: Section[];
};

export type HeaderStyle = "editorial" | "clinic" | "bakery";
export const LOGO_SIZES = ["s", "m", "l"] as const;
export type LogoSize = (typeof LOGO_SIZES)[number];
/**
 * The header and footer. The logo (owner, 6 Dec 2026, as Elementor's Site Identity) stands where the name was, at
 * `logoSize` (Medium when absent), with the name beside it unless `showName` is false; the footer shows it too while
 * `footer.showLogo` is. `checkSiteDoc` keeps each only when it differs from that, so a design written before them
 * reads back exactly as it was.
 */
export type SiteChrome = {
  header: { style: HeaderStyle; announcement: string; showAnnouncement: boolean; action: Action | null; sticky: boolean; logo?: ImageRef | null; logoSize?: LogoSize; showName?: boolean };
  footer: { blurb: string; note: string; showHours: boolean; showLogo?: boolean; social?: SocialLink[] };
  chat?: ChatButton;
};

/** One of the footer's links to the business elsewhere (owner, 6 Dec 2026, as Elementor's social icons in a footer). */
export type SocialLink = { network: SocialNetwork; href: string };
export const MAX_FOOTER_SOCIAL = 12;

/**
 * A button in the corner of every page (owner, 6 Dec 2026, as Elementor's floating buttons): WhatsApp opens a chat
 * with the number, the first message written for the visitor; Call rings it. The number as typed, digits checked on
 * publishing.
 */
export type ChatButton = { kind: "whatsapp" | "call"; number: string; message: string };
export const CHAT_KINDS = ["whatsapp", "call"] as const;

/** A phone number's digits, with the country's code: 7 to 15 of them, or null. */
export function phoneDigits(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[\s().-]/g, "").replace(/^\+/, "");
  return /^\d{7,15}$/.test(digits) ? digits : null;
}

/** The notice about what the site keeps on a visitor's device, at the bottom of the page until they say OK. */
export type CookieNotice = { text: string; policy: string };
export const COOKIE_TEXT = "This website keeps a few things on your device so it works, like what is in your bag. Nothing here tracks you.";

/** What a visitor sees at an address the site doesn't have. */
export type NotFoundPage = { heading: string; text: string };
export const NOT_FOUND_DEFAULT: NotFoundPage = { heading: "This page isn't here", text: "The address may have changed. Try the front page, or the menu above." };

/**
 * A box that opens over the page (owner, 6 Dec 2026, as Elementor's popups with display conditions): after a few
 * seconds, half way down the page, or as the visitor goes to leave; on every page, the front page or one page; once
 * for each visitor, once a visit or every time. `look`: a box in the middle, a card in a corner, or a bar along the
 * bottom. Never in the editor or a design's picture; in the owner's preview it opens every time, to be seen.
 */
export const POPUP_WHEN = ["delay", "scroll", "exit"] as const;
export const POPUP_DELAYS = ["0", "3", "5", "10", "20", "30"] as const;
export const POPUP_REPEAT = ["once", "visit", "always"] as const;
export const POPUP_LOOKS = ["centre", "corner", "bar"] as const;
export type Popup = {
  id: string;
  on: boolean;
  heading: string;
  text: string;
  image: ImageRef | null;
  action: Action | null;
  when: (typeof POPUP_WHEN)[number];
  delay: (typeof POPUP_DELAYS)[number];
  /** "all", "home", or a page's id. */
  where: string;
  repeat: (typeof POPUP_REPEAT)[number];
  look: (typeof POPUP_LOOKS)[number];
};
export const MAX_POPUPS = 5;

/** What the site does for its visitors: a shop (bag and delivery), a clinic (appointments), a bakery (orders to collect). */
export type Vertical = "store" | "clinic" | "bakery";
export const VERTICALS: readonly Vertical[] = ["store", "clinic", "bakery"];

export type SiteDoc = {
  v: typeof DOC_VERSION;
  name: string;
  vertical: Vertical;
  tokens: Tokens;
  chrome: SiteChrome;
  /** The site's icon in browser tabs and on phones' home screens: an uploaded picture, square at best. */
  icon?: ImageRef | null;
  /** Shown while set (./schema.ts CookieNotice). */
  cookies?: CookieNotice;
  /** Its own words for a missing page; Deskzo's otherwise. */
  notFound?: NotFoundPage;
  popups?: Popup[];
  pages: DocPage[];
};

const LAYOUT = (...pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));
const A = (label: string, href: string): Action => ({ label, href });

/**
 * Every section a version-2 site can hold. `fields` drive the editor's Content panel, the checks and what Deskzo AI
 * may change; `layouts` are the section's own arrangements (the first is its default); `fresh` is what a section
 * added from the library starts with. `only` limits a section to one kind of page.
 */
export type SectionDef = {
  type: string;
  label: string;
  description: string;
  group: "Intro" | "Basic" | "More" | "Shop" | "Clinic" | "Bakery" | "Story" | "Help" | "Action" | "Your modules";
  fields: readonly FieldDef[];
  layouts: readonly { value: string; label: string }[];
  fresh: () => Record<string, unknown>;
  only?: PageKind;
  /** At most one on a page (a checkout, a booking form). */
  single?: true;
};

const heading = (label = "Heading", max = 140): FieldDef => ({ key: "heading", label, kind: "text", max });
const eyebrow: FieldDef = { key: "eyebrow", label: "Small label above", kind: "text", max: 60 };
const intro: FieldDef = { key: "intro", label: "Introduction", kind: "text", max: 400, multiline: true };

export const SECTIONS = {
  hero: {
    type: "hero",
    label: "Hero",
    description: "The first thing visitors see: a big heading, a picture and the main buttons.",
    group: "Intro",
    fields: [
      eyebrow,
      { key: "heading", label: "Heading", kind: "text", max: 120, required: true },
      { key: "body", label: "Text", kind: "text", max: 300, multiline: true },
      { key: "primary", label: "Main button", kind: "action" },
      { key: "secondary", label: "Second button", kind: "action" },
      { key: "image", label: "Picture", kind: "image" },
      { key: "note", label: "Small print", kind: "text", max: 160 },
    ],
    layouts: LAYOUT(["fullbleed", "Picture fills, words over it"], ["split", "Words beside the picture"], ["framed", "Picture in a frame, words beside"], ["minimal", "Words only, centred"]),
    fresh: () => ({ eyebrow: "", heading: "A heading that says what you do", body: "", primary: A("Get in touch", "/"), secondary: null, image: null, note: "" }),
  },
  pageIntro: {
    type: "pageIntro",
    label: "Page heading",
    description: "A page's title, a line about it and, if you like, a picture.",
    group: "Intro",
    fields: [eyebrow, { key: "heading", label: "Heading", kind: "text", max: 120, required: true }, intro, { key: "image", label: "Picture", kind: "image" }],
    layouts: LAYOUT(["plain", "Words only"], ["image", "With a picture"]),
    fresh: () => ({ eyebrow: "", heading: "Page title", intro: "", image: null }),
  },
  productGrid: {
    type: "productGrid",
    label: "Products",
    description: "Products from your shop: chosen ones, a collection, or all of them, with prices from your product list.",
    group: "Shop",
    fields: [
      eyebrow,
      heading(),
      intro,
      { key: "collection", label: "From the collection", kind: "collection" },
      { key: "products", label: "Or these products", kind: "products", maxItems: 12, help: "Leave empty to show the collection, or every product." },
      { key: "limit", label: "How many at most", kind: "select", options: LAYOUT(["4", "4"], ["6", "6"], ["8", "8"], ["12", "12"]) },
      { key: "filters", label: "Let visitors filter and sort", kind: "toggle" },
      { key: "action", label: "Button under the products", kind: "action" },
    ],
    layouts: LAYOUT(["grid", "Grid"], ["feature", "One large, the rest beside it"], ["rail", "A row that scrolls"]),
    fresh: () => ({ eyebrow: "", heading: "Shop", intro: "", collection: "", products: [], limit: "8", filters: false, action: null }),
  },
  collectionTiles: {
    type: "collectionTiles",
    label: "Collections or occasions",
    description: "Pictures that lead to a collection, a page or an occasion.",
    group: "Shop",
    fields: [
      eyebrow,
      heading(),
      intro,
      {
        key: "items",
        label: "Tiles",
        kind: "list",
        itemLabel: "Tile",
        maxItems: 8,
        minItems: 1,
        fields: [
          { key: "title", label: "Title", kind: "text", max: 60, required: true },
          { key: "text", label: "Line", kind: "text", max: 140 },
          { key: "image", label: "Picture", kind: "image" },
          { key: "href", label: "Goes to", kind: "text", max: 300 },
        ],
      },
    ],
    layouts: LAYOUT(["tiles", "Words over pictures"], ["cards", "Words under pictures"]),
    fresh: () => ({ eyebrow: "", heading: "Collections", intro: "", items: [{ title: "A collection", text: "", image: null, href: "/" }] }),
  },
  routine: {
    type: "routine",
    label: "Routine",
    description: "Steps in order, each with the product that does it — a skincare routine, a set.",
    group: "Shop",
    fields: [
      eyebrow,
      heading(),
      intro,
      {
        key: "steps",
        label: "Steps",
        kind: "list",
        itemLabel: "Step",
        maxItems: 6,
        minItems: 1,
        fields: [
          { key: "label", label: "Step", kind: "text", max: 40, required: true },
          { key: "product", label: "Product", kind: "product" },
          { key: "note", label: "How to use it", kind: "text", max: 200 },
        ],
      },
      { key: "action", label: "Button", kind: "action" },
    ],
    layouts: LAYOUT(["steps", "Steps across"], ["list", "Steps down, with pictures"]),
    fresh: () => ({ eyebrow: "", heading: "Your routine", intro: "", steps: [{ label: "Step 1", product: "", note: "" }], action: null }),
  },
  productDetail: {
    type: "productDetail",
    label: "Product details",
    description: "The product's pictures, price, options and Add to bag. Shows whichever product the page is opened for.",
    group: "Shop",
    only: "product",
    single: true,
    fields: [
      { key: "addLabel", label: "Add button", kind: "text", max: 40, required: true },
      { key: "deliveryNote", label: "Delivery and returns line", kind: "text", max: 200 },
      { key: "showDetails", label: "Show the product's details list", kind: "toggle" },
    ],
    layouts: LAYOUT(["gallery", "Pictures beside the details"], ["stacked", "Picture above the details"]),
    fresh: () => ({ addLabel: "Add to bag", deliveryNote: "", showDetails: true }),
  },
  checkout: {
    type: "checkout",
    label: "Checkout",
    description: "The bag, delivery and a review before the order. On a demo it ends in a sample confirmation and takes no payment.",
    group: "Shop",
    single: true,
    fields: [heading("Heading", 80), { key: "note", label: "Note under the order button", kind: "text", max: 240 }],
    layouts: LAYOUT(["default", "Form with a summary beside it"]),
    fresh: () => ({ heading: "Checkout", note: "" }),
  },
  promise: {
    type: "promise",
    label: "Promises",
    description: "A short row of what customers can count on: delivery, returns, help.",
    group: "Shop",
    fields: [
      heading("Heading (optional)"),
      {
        key: "items",
        label: "Promises",
        kind: "list",
        itemLabel: "Promise",
        maxItems: 6,
        minItems: 1,
        fields: [
          { key: "icon", label: "Icon", kind: "icon" },
          { key: "title", label: "Title", kind: "text", max: 60, required: true },
          { key: "text", label: "Line", kind: "text", max: 160 },
        ],
      },
    ],
    layouts: LAYOUT(["row", "In a row"], ["grid", "In a grid"]),
    fresh: () => ({ heading: "", items: [{ icon: "check", title: "A promise", text: "" }] }),
  },
  services: {
    type: "services",
    label: "Treatments and services",
    description: "Your treatments or services, with how long they take and their starting price, from your list.",
    group: "Clinic",
    fields: [eyebrow, heading(), intro, { key: "services", label: "Only these", kind: "services", maxItems: 24, help: "Leave empty to show them all." }, { key: "showPrices", label: "Show starting prices", kind: "toggle" }, { key: "action", label: "Button", kind: "action" }],
    layouts: LAYOUT(["cards", "Cards"], ["list", "A list, by kind"]),
    fresh: () => ({ eyebrow: "", heading: "Treatments", intro: "", services: [], showPrices: true, action: null }),
  },
  team: {
    type: "team",
    label: "Team",
    description: "The people who look after your customers, from your team list.",
    group: "Clinic",
    fields: [eyebrow, heading(), intro, { key: "people", label: "Only these people", kind: "people", maxItems: 12, help: "Leave empty to show everybody." }, { key: "showBio", label: "Show each person's introduction", kind: "toggle" }],
    layouts: LAYOUT(["cards", "Cards"], ["row", "Side by side"]),
    fresh: () => ({ eyebrow: "", heading: "Our team", intro: "", people: [], showBio: true }),
  },
  visit: {
    type: "visit",
    label: "Address and hours",
    description: "Where you are, when you're open, and how to get there, from your business details.",
    group: "Clinic",
    fields: [eyebrow, heading(), intro, { key: "showMap", label: "Show the area drawing", kind: "toggle" }, { key: "action", label: "Button", kind: "action" }],
    layouts: LAYOUT(["split", "Details beside a drawing"], ["cards", "Details in cards"]),
    fresh: () => ({ eyebrow: "", heading: "Visit us", intro: "", showMap: true, action: null }),
  },
  bookingFlow: {
    type: "bookingFlow",
    label: "Appointment booking",
    description: "Treatment, dentist, day and time, then the patient's details. On a demo it ends in a sample confirmation and books nothing.",
    group: "Clinic",
    single: true,
    fields: [heading("Heading", 80), intro, { key: "note", label: "Note before confirming", kind: "text", max: 240 }],
    layouts: LAYOUT(["default", "Steps with a summary"]),
    fresh: () => ({ heading: "Book an appointment", intro: "", note: "" }),
  },
  menu: {
    type: "menu",
    label: "Menu",
    description: "What you bake or sell, with pictures and prices, by category, from your product list.",
    group: "Bakery",
    fields: [eyebrow, heading(), intro, { key: "collection", label: "Only this category or occasion", kind: "collection" }, { key: "chips", label: "Let visitors pick a category", kind: "toggle" }, { key: "limit", label: "How many at most", kind: "select", options: LAYOUT(["4", "4"], ["6", "6"], ["8", "8"], ["24", "All"]) }, { key: "action", label: "Button", kind: "action" }],
    layouts: LAYOUT(["grid", "Pictures in a grid"], ["list", "A menu list"]),
    fresh: () => ({ eyebrow: "", heading: "Menu", intro: "", collection: "", chips: true, limit: "24", action: null }),
  },
  pickupOrder: {
    type: "pickupOrder",
    label: "Order for pickup",
    description: "The basket, a pickup day and time (with the notice each item needs), and contact details. On a demo it ends in a sample confirmation.",
    group: "Bakery",
    single: true,
    fields: [heading("Heading", 80), intro, { key: "note", label: "Note before confirming", kind: "text", max: 240 }],
    layouts: LAYOUT(["default", "Steps with the basket beside"]),
    fresh: () => ({ heading: "Your order", intro: "", note: "" }),
  },
  story: {
    type: "story",
    label: "Picture and text",
    description: "A picture beside a few paragraphs: your story, your approach, your kitchen.",
    group: "Story",
    fields: [eyebrow, heading(), { key: "body", label: "Paragraphs", kind: "lines", max: 600, maxItems: 5 }, { key: "image", label: "Picture", kind: "image" }, { key: "action", label: "Button", kind: "action" }],
    layouts: LAYOUT(["imageRight", "Picture on the right"], ["imageLeft", "Picture on the left"], ["overlap", "Words over the picture's edge"]),
    fresh: () => ({ eyebrow: "", heading: "Our story", body: ["A few words about how you work."], image: null, action: null }),
  },
  features: {
    type: "features",
    label: "Cards",
    description: "Short points with a title each: services, reasons, ingredients.",
    group: "Story",
    fields: [
      eyebrow,
      heading(),
      intro,
      {
        key: "items",
        label: "Cards",
        kind: "list",
        itemLabel: "Card",
        maxItems: 9,
        minItems: 1,
        fields: [
          { key: "icon", label: "Icon", kind: "icon" },
          { key: "title", label: "Title", kind: "text", max: 80, required: true },
          { key: "text", label: "Text", kind: "text", max: 280, multiline: true },
          { key: "href", label: "Goes to (optional)", kind: "text", max: 300 },
        ],
      },
      { key: "columns", label: "Columns on a wide screen", kind: "select", options: LAYOUT(["2", "2"], ["3", "3"], ["4", "4"]) },
    ],
    layouts: LAYOUT(["cards", "Cards"], ["list", "A list"], ["numbered", "Numbered"]),
    fresh: () => ({ eyebrow: "", heading: "Why us", intro: "", items: [{ icon: "check", title: "A point", text: "", href: "" }], columns: "3" }),
  },
  steps: {
    type: "steps",
    label: "Steps",
    description: "How something works, in order: booking, ordering, a first visit.",
    group: "Story",
    fields: [eyebrow, heading(), intro, { key: "items", label: "Steps", kind: "list", itemLabel: "Step", maxItems: 6, minItems: 1, fields: [{ key: "title", label: "Title", kind: "text", max: 80, required: true }, { key: "text", label: "Text", kind: "text", max: 240, multiline: true }] }],
    layouts: LAYOUT(["row", "Across"], ["column", "Down"]),
    fresh: () => ({ eyebrow: "", heading: "How it works", intro: "", items: [{ title: "First", text: "" }] }),
  },
  gallery: {
    type: "gallery",
    label: "Gallery",
    description: "A few pictures together.",
    group: "Story",
    fields: [eyebrow, heading(), { key: "images", label: "Pictures", kind: "list", itemLabel: "Picture", maxItems: 8, minItems: 1, fields: [{ key: "image", label: "Picture", kind: "image", required: true }, { key: "caption", label: "Caption", kind: "text", max: 120 }] }],
    layouts: LAYOUT(["mosaic", "Mosaic"], ["row", "In a row"]),
    fresh: () => ({ eyebrow: "", heading: "", images: [] }),
  },
  quote: {
    type: "quote",
    label: "A note in your words",
    description: "A short note from the owner or the team, signed. Not for reviews: those must be real and the reviewer's own.",
    group: "Story",
    fields: [{ key: "text", label: "Note", kind: "text", max: 400, multiline: true, required: true }, { key: "by", label: "Signed", kind: "text", max: 80 }, { key: "image", label: "Picture", kind: "image" }],
    layouts: LAYOUT(["centered", "Centred"], ["side", "Beside a picture"]),
    fresh: () => ({ text: "A few words from you.", by: "", image: null }),
  },
  text: {
    type: "text",
    label: "Text",
    description: "Headed paragraphs: a policy, care instructions, anything longer.",
    group: "Story",
    fields: [heading(), { key: "body", label: "Paragraphs", kind: "lines", max: 1200, maxItems: 12 }],
    layouts: LAYOUT(["default", "One column"]),
    fresh: () => ({ heading: "", body: [""] }),
  },
  faq: {
    type: "faq",
    label: "Questions and answers",
    description: "The questions people ask before they buy, book or order.",
    group: "Help",
    fields: [eyebrow, heading(), intro, { key: "items", label: "Questions", kind: "list", itemLabel: "Question", maxItems: 16, minItems: 1, fields: [{ key: "q", label: "Question", kind: "text", max: 200, required: true }, { key: "a", label: "Answer", kind: "text", max: 800, multiline: true, required: true }] }],
    layouts: LAYOUT(["accordion", "Open one at a time"], ["twoColumn", "Heading beside the questions"]),
    fresh: () => ({ eyebrow: "", heading: "Questions", intro: "", items: [{ q: "A question people ask?", a: "The answer." }] }),
  },
  // Owner, 6 Dec 2026 (Website › Enquiries, src/lib/sites/enquiries.ts): on the published site what it sends becomes a
  // lead; in a preview it ends in a sample confirmation and sends nothing.
  enquiryForm: {
    type: "enquiryForm",
    label: "Enquiry form",
    description: "Name, phone or email, and a message. On the published site each one becomes a lead and is listed in Website › Enquiries.",
    group: "Action",
    single: true,
    fields: [
      eyebrow,
      heading("Heading", 100),
      intro,
      { key: "askMessage", label: "Ask what they need", kind: "toggle" },
      { key: "button", label: "Button words", kind: "text", max: 40 },
      { key: "thanks", label: "After sending", kind: "text", max: 240, multiline: true, help: "What visitors read once it's sent." },
    ],
    layouts: LAYOUT(["card", "A form in a card"], ["split", "Beside your contact details"]),
    fresh: () => ({ eyebrow: "", heading: "Send us a message", intro: "Leave your number or email and we'll get back to you.", askMessage: true, button: "Send", thanks: "" }),
  },
  cta: {
    type: "cta",
    label: "Call to action",
    description: "A band that asks for the one thing you want visitors to do.",
    group: "Action",
    fields: [{ key: "heading", label: "Heading", kind: "text", max: 120, required: true }, { key: "body", label: "Text", kind: "text", max: 240, multiline: true }, { key: "primary", label: "Button", kind: "action" }, { key: "secondary", label: "Second button", kind: "action" }, { key: "image", label: "Picture", kind: "image" }],
    layouts: LAYOUT(["band", "A coloured band"], ["card", "A card"], ["split", "Beside a picture"]),
    fresh: () => ({ heading: "Ready when you are", body: "", primary: A("Get in touch", "/"), secondary: null, image: null }),
  },

  // Elementor's basic elements (owner, 6 Dec 2026 — "check all features Elementor has and let's have all of them";
  // docs/notes/sites-elementor-gaps.md). Drawn by src/components/sites/studio/elements.tsx.
  picture: {
    type: "picture",
    label: "Picture",
    description: "One picture on its own, with a caption and, if you like, a link.",
    group: "Basic",
    fields: [
      { key: "image", label: "Picture", kind: "image", required: true },
      { key: "caption", label: "Caption", kind: "text", max: 200 },
      { key: "href", label: "Goes to when clicked (optional)", kind: "text", max: 300, check: "href", help: "A page of your site, like /about, or a full address." },
    ],
    layouts: LAYOUT(["contained", "Across the page"], ["banner", "A wide strip"], ["small", "Small, in the middle"]),
    fresh: () => ({ image: null, caption: "", href: "" }),
  },
  video: {
    type: "video",
    label: "Video",
    description: "A YouTube or Vimeo video, played on the page. YouTube's privacy-enhanced player sets no cookies until it plays.",
    group: "Basic",
    fields: [
      eyebrow,
      heading(),
      intro,
      { key: "video", label: "Video address", kind: "text", max: 300, required: true, check: "video", help: "Copy it from YouTube or Vimeo: Share, then Copy link." },
      { key: "caption", label: "Caption", kind: "text", max: 200 },
    ],
    layouts: LAYOUT(["wide", "Under the words"], ["side", "Beside the words"]),
    fresh: () => ({ eyebrow: "", heading: "", intro: "", video: "", caption: "" }),
  },
  map: {
    type: "map",
    label: "Map",
    description: "A Google map of where you are, with a link for directions.",
    group: "Basic",
    fields: [
      eyebrow,
      heading(),
      intro,
      { key: "place", label: "Address or place", kind: "text", max: 300, help: "Leave it empty to show the address in your business details." },
      { key: "height", label: "Height", kind: "select", options: LAYOUT(["m", "Medium"], ["s", "Short"], ["l", "Tall"]) },
    ],
    layouts: LAYOUT(["wide", "Across the page"], ["side", "Beside the words"]),
    fresh: () => ({ eyebrow: "", heading: "Find us", intro: "", place: "", height: "m" }),
  },
  socialLinks: {
    type: "socialLinks",
    label: "Social links",
    description: "Links to your pages on Instagram, Facebook, YouTube, WhatsApp and the like.",
    group: "Basic",
    fields: [
      eyebrow,
      heading("Heading (optional)"),
      {
        key: "profiles",
        label: "Links",
        kind: "list",
        itemLabel: "Link",
        maxItems: 12,
        minItems: 1,
        fields: [
          { key: "network", label: "Where", kind: "select", options: SOCIAL_NETWORKS.map((n) => ({ value: n, label: SOCIAL_LABELS[n] })) },
          { key: "href", label: "Address", kind: "text", max: 300, required: true, check: "href", help: "The full address, like https://instagram.com/yourshop. Email: mailto:you@shop.in. Phone: tel:+919800000000." },
        ],
      },
    ],
    layouts: LAYOUT(["icons", "Round icons"], ["names", "Icons with names"]),
    fresh: () => ({ eyebrow: "", heading: "", profiles: [{ network: "instagram", href: "" }] }),
  },
  buttons: {
    type: "buttons",
    label: "Buttons",
    description: "One button or a few in a row, each going to a page or an address.",
    group: "Basic",
    fields: [
      {
        key: "buttons",
        label: "Buttons",
        kind: "list",
        itemLabel: "Button",
        maxItems: 4,
        minItems: 1,
        fields: [
          { key: "action", label: "Button", kind: "action", required: true },
          { key: "look", label: "Look", kind: "select", options: LAYOUT(["filled", "Filled"], ["outline", "Outlined"]) },
        ],
      },
    ],
    layouts: LAYOUT(["row", "In a row"], ["stack", "One under another"]),
    fresh: () => ({ buttons: [{ action: A("Get in touch", "/"), look: "filled" }] }),
  },
  divider: {
    type: "divider",
    label: "Space or line",
    description: "Room between sections, with a line or without. Make it taller or shorter under Style, Space.",
    group: "Basic",
    fields: [],
    layouts: LAYOUT(["space", "Space only"], ["line", "A line"], ["short", "A short line in the middle"], ["dots", "Three dots"]),
    fresh: () => ({}),
  },
  stats: {
    type: "stats",
    label: "Numbers",
    description: "A few numbers that say something true about you: years open, customers served. They count up as they come into view.",
    group: "Basic",
    fields: [
      eyebrow,
      heading("Heading (optional)"),
      {
        key: "numbers",
        label: "Numbers",
        kind: "list",
        itemLabel: "Number",
        maxItems: 6,
        minItems: 1,
        fields: [
          { key: "value", label: "Number", kind: "text", max: 20, required: true, help: "As it should read: 12, 1,200+, 98%, 4.8." },
          { key: "label", label: "What it counts", kind: "text", max: 80, required: true },
        ],
      },
      { key: "countUp", label: "Count up as they come into view", kind: "toggle" },
    ],
    layouts: LAYOUT(["row", "In a row"], ["cards", "On cards"]),
    fresh: () => ({ eyebrow: "", heading: "", numbers: [{ value: "10", label: "Years open" }], countUp: true }),
  },
  testimonials: {
    type: "testimonials",
    label: "Testimonials",
    description: "What customers said about you, in their own words. Only real words from real customers, shown with their permission.",
    group: "Basic",
    fields: [
      eyebrow,
      heading(),
      {
        key: "reviews",
        label: "Testimonials",
        kind: "list",
        itemLabel: "Testimonial",
        maxItems: 9,
        minItems: 1,
        fields: [
          { key: "quote", label: "What they said", kind: "text", max: 600, multiline: true, required: true },
          { key: "name", label: "Their name", kind: "text", max: 80, required: true },
          { key: "detail", label: "A line about them", kind: "text", max: 80, help: "Where they're from, or what they came for." },
          { key: "photo", label: "Their photo", kind: "image" },
        ],
      },
    ],
    layouts: LAYOUT(["cards", "Cards side by side"], ["stack", "One under another"], ["rail", "A row that scrolls"]),
    fresh: () => ({ eyebrow: "", heading: "What customers say", reviews: [{ quote: "", name: "", detail: "", photo: null }] }),
  },
  iconList: {
    type: "iconList",
    label: "Icon list",
    description: "Short lines, each with an icon: what's included, why choose you, opening details.",
    group: "Basic",
    fields: [
      eyebrow,
      heading("Heading (optional)"),
      {
        key: "items",
        label: "Lines",
        kind: "list",
        itemLabel: "Line",
        maxItems: 16,
        minItems: 1,
        fields: [
          { key: "icon", label: "Icon", kind: "icon" },
          { key: "text", label: "Line", kind: "text", max: 160, required: true },
          { key: "href", label: "Goes to (optional)", kind: "text", max: 300, check: "href" },
        ],
      },
    ],
    layouts: LAYOUT(["one", "One column"], ["two", "Two columns"], ["inline", "In a row"]),
    fresh: () => ({ eyebrow: "", heading: "", items: [{ icon: "check", text: "A line", href: "" }] }),
  },
  logos: {
    type: "logos",
    label: "Logos",
    description: "Logos of brands you stock, clients you work for or places that featured you.",
    group: "Basic",
    fields: [
      eyebrow,
      heading("Heading (optional)"),
      {
        key: "logos",
        label: "Logos",
        kind: "list",
        itemLabel: "Logo",
        maxItems: 12,
        minItems: 1,
        fields: [
          { key: "image", label: "Logo", kind: "image", required: true },
          { key: "href", label: "Goes to (optional)", kind: "text", max: 300, check: "href" },
        ],
      },
      { key: "grey", label: "In grey until pointed at", kind: "toggle" },
    ],
    layouts: LAYOUT(["row", "In a row"], ["grid", "In a grid"]),
    fresh: () => ({ eyebrow: "", heading: "", logos: [{ image: null, href: "" }], grey: false }),
  },
  tabs: {
    type: "tabs",
    label: "Tabs",
    description: "Several pieces of text in one place, one shown at a time: visitors pick a tab to read it.",
    group: "Basic",
    fields: [
      eyebrow,
      heading(),
      {
        key: "tabs",
        label: "Tabs",
        kind: "list",
        itemLabel: "Tab",
        maxItems: 8,
        minItems: 1,
        fields: [
          { key: "title", label: "Tab name", kind: "text", max: 40, required: true },
          { key: "body", label: "Text", kind: "text", max: 2000, multiline: true, required: true },
        ],
      },
    ],
    layouts: LAYOUT(["top", "Tabs above"], ["side", "Tabs beside"]),
    fresh: () => ({ eyebrow: "", heading: "", tabs: [{ title: "First tab", body: "" }] }),
  },
  progress: {
    type: "progress",
    label: "Progress bars",
    description: "Bars that fill to a share: how far a project is, or how much of something.",
    group: "Basic",
    fields: [
      eyebrow,
      heading("Heading (optional)"),
      {
        key: "bars",
        label: "Bars",
        kind: "list",
        itemLabel: "Bar",
        maxItems: 10,
        minItems: 1,
        fields: [
          { key: "label", label: "Label", kind: "text", max: 60, required: true },
          { key: "percent", label: "How full", kind: "select", options: Array.from({ length: 20 }, (_, i) => String((i + 1) * 5)).map((v) => ({ value: v, label: `${v}%` })) },
        ],
      },
    ],
    layouts: LAYOUT(["bars", "Bars"], ["thin", "Thin bars"]),
    fresh: () => ({ eyebrow: "", heading: "", bars: [{ label: "A bar", percent: "50" }] }),
  },
  notice: {
    type: "notice",
    label: "Notice",
    description: "A box that stands out: a holiday closure, a change of hours, an offer.",
    group: "Basic",
    fields: [
      { key: "kind", label: "Kind", kind: "select", options: LAYOUT(["info", "For information"], ["success", "Good news"], ["warning", "Please note"], ["important", "Important"]) },
      { key: "heading", label: "Heading", kind: "text", max: 120, required: true },
      { key: "body", label: "Text", kind: "text", max: 400, multiline: true },
      { key: "action", label: "Button", kind: "action" },
    ],
    layouts: LAYOUT(["box", "A box"], ["bar", "A band across"]),
    fresh: () => ({ kind: "info", heading: "A notice", body: "", action: null }),
  },
  slider: {
    type: "slider",
    label: "Slideshow",
    description: "Pictures one after another, each with words and a button if you like. Visitors move through them; they can also move on by themselves.",
    group: "Basic",
    fields: [
      {
        key: "slides",
        label: "Slides",
        kind: "list",
        itemLabel: "Slide",
        maxItems: 8,
        minItems: 1,
        fields: [
          { key: "image", label: "Picture", kind: "image", required: true },
          { key: "title", label: "Heading", kind: "text", max: 120 },
          { key: "text", label: "Text", kind: "text", max: 240, multiline: true },
          { key: "action", label: "Button", kind: "action" },
        ],
      },
      { key: "autoplay", label: "Move on by itself every few seconds", kind: "toggle" },
    ],
    layouts: LAYOUT(["wide", "Across the page"], ["contained", "Inside the page"]),
    fresh: () => ({ slides: [{ image: null, title: "", text: "", action: null }], autoplay: false }),
  },
  priceTable: {
    type: "priceTable",
    label: "Price table",
    description: "Plans or packages side by side, each with its price, what's included and a button.",
    group: "Basic",
    fields: [
      eyebrow,
      heading(),
      intro,
      {
        key: "plans",
        label: "Plans",
        kind: "list",
        itemLabel: "Plan",
        maxItems: 4,
        minItems: 1,
        fields: [
          { key: "name", label: "Name", kind: "text", max: 40, required: true },
          { key: "price", label: "Price", kind: "text", max: 30, required: true, help: "As it should read: ₹1,499, From ₹999, Free." },
          { key: "period", label: "For", kind: "text", max: 30, help: "A month, a session, once. Leave empty for none." },
          { key: "summary", label: "A line about it", kind: "text", max: 160 },
          { key: "features", label: "What's included", kind: "text", max: 800, multiline: true, help: "One on each line." },
          { key: "action", label: "Button", kind: "action" },
          { key: "featured", label: "Mark it as the one to pick", kind: "toggle" },
        ],
      },
      { key: "note", label: "Small print", kind: "text", max: 200 },
    ],
    layouts: LAYOUT(["cards", "Cards side by side"], ["list", "A list"]),
    fresh: () => ({ eyebrow: "", heading: "Prices", intro: "", plans: [{ name: "Basic", price: "", period: "", summary: "", features: "", action: null, featured: false }], note: "" }),
  },
  /** Reservations and Digital menu, shown only where the module is installed (./business-sections.ts). */
  ...BUSINESS_SECTIONS,
  /** Elementor Pro's elements (./more-sections.ts). */
  ...MORE_SECTIONS,
} as const satisfies Record<string, SectionDef>;

export type SectionType = keyof typeof SECTIONS;
export const SECTION_TYPES = Object.keys(SECTIONS) as SectionType[];
export const isSectionType = (v: unknown): v is SectionType => typeof v === "string" && Object.prototype.hasOwnProperty.call(SECTIONS, v);
export const sectionDef = (type: SectionType): SectionDef => SECTIONS[type] as SectionDef;

// ─── Checking ──────────────────────────────────────────────────────────────────────────────────────────────

export const MAX_PAGES = 30;
export const MAX_SECTIONS = 40;
const HEX = /^#[0-9a-f]{6}$/;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(CONTROL, "").trim().slice(0, max) : "");
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : undefined);

/** A link a site may hold: one of its own paths or #anchors, https or http, a mailto:, a tel:. Null otherwise. */
export function cleanHref(raw: unknown): string | null {
  const href = typeof raw === "string" ? raw.trim() : "";
  if (!href || href.length > 300 || /[\s\u0000-\u001f\\]/.test(href)) return null;
  if (href.startsWith("/")) return href.startsWith("//") ? null : href;
  if (href.startsWith("#")) return /^#[a-z][a-z0-9-]{0,47}$/.test(href) ? href : null;
  if (/^tel:\+?[0-9 -]{6,20}$/.test(href)) return href;
  if (/^mailto:[^\s@?#]+@[^\s@?#]+\.[^\s@?#]+$/i.test(href)) return href;
  try {
    const url = new URL(href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export const ART_KEY = /^[a-z]+\.[a-z0-9-]{1,40}$/;

export function cleanImage(raw: unknown): ImageRef | null {
  if (!isObj(raw)) return null;
  const alt = str(raw.alt, 200);
  const focus = oneOf(raw.focus, IMAGE_FOCUS);
  if (typeof raw.art === "string" && ART_KEY.test(raw.art)) return { art: raw.art, alt, ...(focus ? { focus } : {}) };
  if (typeof raw.media === "string" && PICTURE_ID.test(raw.media)) return { media: raw.media, alt, ...(focus ? { focus } : {}) };
  const src = typeof raw.src === "string" ? raw.src.trim() : "";
  if (src && src.length <= 1000 && /^https:\/\/[^\s"'<>\\]+$/.test(src)) {
    try {
      new URL(src);
      return { src, alt, ...(focus ? { focus } : {}) };
    } catch {
      return null;
    }
  }
  return null;
}

function cleanField(f: FieldDef, raw: unknown, mode: ValidationMode, path: string, issues: CmsIssue[], sectionId: string): unknown {
  const issue = (message: string) => issues.push({ path, message, blockId: sectionId });
  switch (f.kind) {
    case "text": {
      const v = f.multiline ? (typeof raw === "string" ? raw.replace(CONTROL, "").replace(/\r\n?/g, "\n").trim().slice(0, f.max) : "") : str(raw, f.max).replace(/\n/g, " ");
      if (f.required && !v && mode === "publish") issue(`${f.label} is empty.`);
      if (v && mode === "publish" && f.check === "href" && !cleanHref(v)) issue("This link can't be used. Give a page of the site, like /about, or a full address starting https://.");
      if (v && mode === "publish" && f.check === "video" && !videoEmbed(v)) issue("That isn't a YouTube or Vimeo video address. On the video, choose Share, then Copy link.");
      return v;
    }
    case "lines": {
      const list = Array.isArray(raw) ? raw.slice(0, f.maxItems).map((l) => (typeof l === "string" ? l.replace(CONTROL, "").trim().slice(0, f.max) : "")) : [];
      return mode === "publish" ? list.filter(Boolean) : list;
    }
    case "image": {
      const img = cleanImage(raw);
      if (raw != null && !img && mode === "publish") issue("This picture can't be used. Pick one of your pictures, a drawing or an https picture.");
      if (f.required && !img && mode === "publish") issue(`${f.label} is missing.`);
      if (img && !img.alt && mode === "publish") issue("Say in a few words what the picture shows, for people who can't see it.");
      return img;
    }
    case "action": {
      if (raw == null) {
        if (f.required && mode === "publish") issue(`${f.label} is missing.`);
        return null;
      }
      if (!isObj(raw)) return null;
      const label = str(raw.label, 60);
      const href = cleanHref(raw.href);
      if (!label && !raw.href) return null;
      if (mode === "publish" && !label) issue("A button needs words on it.");
      if (mode === "publish" && !href) issue("A button needs a page or address to go to.");
      return { label, href: href ?? (typeof raw.href === "string" ? raw.href.slice(0, 300) : "") };
    }
    case "select":
      return oneOf(raw, f.options.map((o) => o.value)) ?? f.options[0]!.value;
    case "toggle":
      return raw === true;
    case "icon":
      return oneOf(raw, ICONS) ?? "check";
    case "product":
    case "collection":
    case "person":
      return typeof raw === "string" && (raw === "" || ID.test(raw)) ? raw : "";
    case "products":
    case "services":
    case "people":
      return Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === "string" && ID.test(x)))].slice(0, f.maxItems) : [];
    case "list": {
      const items = Array.isArray(raw) ? raw.slice(0, f.maxItems) : [];
      if (Array.isArray(raw) && raw.length > f.maxItems) issue(`At most ${f.maxItems} ${f.itemLabel.toLowerCase()}s.`);
      if (mode === "publish" && f.minItems && items.length < f.minItems) issue(`Add at least ${f.minItems} ${f.itemLabel.toLowerCase()}.`);
      return items.map((item, i) => {
        const obj = isObj(item) ? item : {};
        const out: Record<string, unknown> = {};
        for (const sub of f.fields) out[sub.key] = cleanField(sub, obj[sub.key], mode, `${path}[${i}].${sub.key}`, issues, sectionId);
        return out;
      });
    }
  }
}

/** A section's content, cleaned: only its own fields, each of its own kind. */
export function cleanProps(type: SectionType, raw: unknown, mode: ValidationMode, path: string, issues: CmsIssue[], sectionId: string): Record<string, unknown> {
  const obj = isObj(raw) ? raw : {};
  const out: Record<string, unknown> = {};
  for (const f of sectionDef(type).fields) out[f.key] = cleanField(f, obj[f.key], mode, `${path}.${f.key}`, issues, sectionId);
  return out;
}

function cleanResponsive(raw: unknown): ResponsiveStyle {
  const o = isObj(raw) ? raw : {};
  const out: ResponsiveStyle = {};
  const padTop = oneOf(o.padTop, SPACES);
  const padBottom = oneOf(o.padBottom, SPACES);
  const align = oneOf(o.align, ALIGNS);
  const headingSize = oneOf(o.headingSize, HEADING_SIZES);
  if (padTop) out.padTop = padTop;
  if (padBottom) out.padBottom = padBottom;
  if (align) out.align = align;
  if (headingSize) out.headingSize = headingSize;
  return out;
}

/** A section's own colour as kept: a hex colour in lower case, or a slot of the site's own colours. */
function ownColour(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const v = raw.trim().toLowerCase();
  return HEX.test(v) || COLOUR_REF.test(v) ? v : undefined;
}

export function cleanStyle(type: SectionType, raw: unknown): SectionStyle {
  const o = isObj(raw) ? raw : {};
  const out: SectionStyle = cleanResponsive(o);
  const tone = oneOf(o.tone, TONES);
  const width = oneOf(o.width, WIDTHS);
  const layout = oneOf(o.layout, sectionDef(type).layouts.map((l) => l.value));
  const headingFont = oneOf(o.headingFont, FONT_KEYS);
  if (tone) out.tone = tone;
  const bg = ownColour(o.bg);
  const fg = ownColour(o.fg);
  if (bg) out.bg = bg;
  if (fg) out.fg = fg;
  if (width) out.width = width;
  if (layout) out.layout = layout;
  if (headingFont) out.headingFont = headingFont;
  const bgImage = cleanImage(o.bgImage);
  const overlay = oneOf(o.overlay, OVERLAYS);
  if (bgImage) out.bgImage = { ...bgImage, alt: "" };
  if ((bgImage || str(o.bgVideo, 300)) && overlay) out.overlay = overlay;
  const bg2 = ownColour(o.bg2);
  if (bg2) out.bg2 = bg2;
  const gradient = oneOf(o.gradient, GRADIENTS);
  if (out.bg2 && gradient && gradient !== "down") out.gradient = gradient;
  // Kept as typed while it is a draft; publishing asks for a YouTube or Vimeo address (checkSiteDoc).
  const bgVideo = str(o.bgVideo, 300);
  if (bgVideo) out.bgVideo = bgVideo;
  const shapeTop = oneOf(o.shapeTop, SHAPES);
  const shapeBottom = oneOf(o.shapeBottom, SHAPES);
  const shapeTone = oneOf(o.shapeTone, TONES);
  if (shapeTop) out.shapeTop = shapeTop;
  if (shapeBottom) out.shapeBottom = shapeBottom;
  if ((shapeTop || shapeBottom) && shapeTone && shapeTone !== "base") out.shapeTone = shapeTone;
  const motion = oneOf(o.motion, MOTIONS);
  if (motion) out.motion = motion;
  if (o.parallax === true && bgImage) out.parallax = true;
  const slides = bgImage && Array.isArray(o.bgSlides) ? o.bgSlides.map(cleanImage).filter((x): x is ImageRef => !!x).slice(0, MAX_BG_SLIDES).map((x) => ({ ...x, alt: "" })) : [];
  if (slides.length) out.bgSlides = slides;
  const sticky = oneOf(o.sticky, STICKY);
  if (sticky) out.sticky = sticky;
  const tablet = cleanResponsive(o.tablet);
  const mobile = cleanResponsive(o.mobile);
  if (Object.keys(tablet).length) out.tablet = tablet;
  if (Object.keys(mobile).length) out.mobile = mobile;
  return out;
}

export function cleanTokens(raw: unknown, issues: CmsIssue[]): Tokens {
  const o = isObj(raw) ? raw : {};
  const c = isObj(o.colors) ? o.colors : {};
  const colors = {} as Record<ColorKey, string>;
  for (const k of COLOR_KEYS) {
    const v = typeof c[k] === "string" ? (c[k] as string).trim().toLowerCase() : "";
    if (!HEX.test(v)) issues.push({ path: `tokens.colors.${k}`, message: `Pick a colour for ${COLOR_LABELS[k].toLowerCase()}.` });
    colors[k] = HEX.test(v) ? v : "#000000";
  }
  const f = isObj(o.fonts) ? o.fonts : {};
  const customFonts = cleanCustomFonts(o.customFonts);
  const own = (v: unknown) => (customFonts.some((x) => x.id === v) ? (v as CustomFontId) : undefined);
  const headingOwn = own(f.headingOwn);
  const bodyOwn = own(f.bodyOwn);
  const palette = cleanPalette(o.palette, issues);
  const cardShadow = oneOf(o.cardShadow, CARD_SHADOWS);
  return {
    colors,
    fonts: { heading: oneOf(f.heading, FONT_KEYS) ?? "system", body: oneOf(f.body, FONT_KEYS) ?? "system", ...(headingOwn ? { headingOwn } : {}), ...(bodyOwn ? { bodyOwn } : {}) },
    radius: oneOf(o.radius, ["none", "soft", "round"] as const) ?? "soft",
    buttons: oneOf(o.buttons, ["solid", "outline", "pill"] as const) ?? "solid",
    scale: oneOf(o.scale, ["s", "m", "l"] as const) ?? "m",
    eyebrowCase: oneOf(o.eyebrowCase, ["upper", "normal"] as const) ?? "upper",
    ...(palette.length ? { palette } : {}),
    ...(o.cardBorder === true ? { cardBorder: true as const } : {}),
    ...(cardShadow ? { cardShadow } : {}),
    ...(customFonts.length ? { customFonts } : {}),
  };
}

/** The site's own colours: each slot once, a name (or "Colour N") and a hex colour; one without a colour is asked for. */
function cleanPalette(raw: unknown, issues: CmsIssue[]): PaletteColour[] {
  if (!Array.isArray(raw)) return [];
  const out: PaletteColour[] = [];
  raw.slice(0, MAX_PALETTE).forEach((item, i) => {
    if (!isObj(item)) return;
    const id = oneOf(item.id, PALETTE_IDS) ?? PALETTE_IDS.find((x) => !out.some((c) => c.id === x) && !raw.some((r) => isObj(r) && r.id === x));
    if (!id || out.some((c) => c.id === id)) return;
    const hex = typeof item.hex === "string" ? item.hex.trim().toLowerCase() : "";
    if (!HEX.test(hex)) issues.push({ path: `tokens.palette.${i}.hex`, message: "Pick a colour for each of your own colours, or take it away." });
    out.push({ id, name: str(item.name, 40) || `Colour ${PALETTE_IDS.indexOf(id) + 1}`, hex: HEX.test(hex) ? hex : "#000000" });
  });
  return out;
}

/** Uploaded fonts: each slot once, its file an id in the pictures library, a name, a weight. */
function cleanCustomFonts(raw: unknown): CustomFont[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomFont[] = [];
  for (const item of raw.slice(0, CUSTOM_FONT_IDS.length)) {
    if (!isObj(item) || typeof item.media !== "string" || !PICTURE_ID.test(item.media)) continue;
    const id = oneOf(item.id, CUSTOM_FONT_IDS) ?? CUSTOM_FONT_IDS.find((x) => !out.some((c) => c.id === x));
    if (!id || out.some((c) => c.id === id)) continue;
    out.push({ id, name: str(item.name, 60) || "My font", media: item.media, weight: oneOf(item.weight, CUSTOM_FONT_WEIGHTS) ?? "400" });
  }
  return out;
}

function cleanChrome(raw: unknown, vertical: Vertical, mode: ValidationMode, issues: CmsIssue[]): SiteChrome {
  const o = isObj(raw) ? raw : {};
  const h = isObj(o.header) ? o.header : {};
  const ft = isObj(o.footer) ? o.footer : {};
  const action = isObj(h.action) && str(h.action.label, 40) && cleanHref(h.action.href) ? { label: str(h.action.label, 40), href: cleanHref(h.action.href)! } : null;
  const fallback: HeaderStyle = vertical === "store" ? "editorial" : vertical === "clinic" ? "clinic" : "bakery";
  const logo = logoImage(h.logo);
  const logoSize = oneOf(h.logoSize, LOGO_SIZES);
  const social = cleanSocial(ft.social, mode, issues);
  const chat = cleanChat(o.chat, mode, issues);
  return {
    header: {
      style: oneOf(h.style, ["editorial", "clinic", "bakery"] as const) ?? fallback,
      announcement: str(h.announcement, 140),
      showAnnouncement: h.showAnnouncement === true,
      action,
      sticky: h.sticky !== false,
      ...(logo ? { logo } : {}),
      ...(logo && logoSize && logoSize !== "m" ? { logoSize } : {}),
      ...(logo && h.showName === false ? { showName: false } : {}),
    },
    footer: {
      blurb: str(ft.blurb, 300),
      note: str(ft.note, 200),
      showHours: ft.showHours !== false,
      ...(logo && ft.showLogo === true ? { showLogo: true } : {}),
      ...(social.length ? { social } : {}),
    },
    ...(chat ? { chat } : {}),
  };
}

/** The footer's social links: each a network and an address, kept as typed in a draft, checked on publishing. */
function cleanSocial(raw: unknown, mode: ValidationMode, issues: CmsIssue[]): SocialLink[] {
  const out: SocialLink[] = [];
  (Array.isArray(raw) ? raw : []).slice(0, MAX_FOOTER_SOCIAL).forEach((r, i) => {
    const o = isObj(r) ? r : {};
    const network = oneOf(o.network, SOCIAL_NETWORKS) ?? "website";
    const href = str(o.href, 300);
    if (mode === "publish" && !cleanHref(href)) issues.push({ path: `chrome.footer.social.${i}.href`, message: `The footer's ${SOCIAL_LABELS[network]} link can't be used. Give a full address, like https://…, mailto: or tel:.` });
    out.push({ network, href });
  });
  return out;
}

function cleanChat(raw: unknown, mode: ValidationMode, issues: CmsIssue[]): ChatButton | null {
  if (!isObj(raw)) return null;
  const kind = oneOf(raw.kind, CHAT_KINDS);
  if (!kind) return null;
  const number = str(raw.number, 24);
  if (mode === "publish" && !phoneDigits(number)) issues.push({ path: "chrome.chat.number", message: "The chat button needs a phone number with its country code, like +91 98000 00000." });
  return { kind, number, message: kind === "whatsapp" ? str(raw.message, 200) : "" };
}

/** A logo or site icon: never cropped (no focus), and its words are the site's name wherever it is drawn. */
function logoImage(raw: unknown): ImageRef | null {
  const img = cleanImage(raw);
  // A drawing is a picture of a thing, not a business's mark: a logo is an uploaded picture or one at an https address.
  return img && !img.art ? { ...(img.media ? { media: img.media } : { src: img.src }), alt: "" } : null;
}

/** A page's address problem, or null. As version 1's, plus "products" style prefixes for product pages. */
export function slugProblem(slug: string): string | null {
  if (slug === "home") return null;
  if (!slug) return "Give the page an address.";
  if (slug.length > PAGE_SLUG_MAX_LENGTH) return `An address is at most ${PAGE_SLUG_MAX_LENGTH} characters.`;
  if (!PAGE_SLUG.test(slug)) return "Use lower-case letters, numbers and hyphens, with / between levels.";
  if (slug.split("/").length > PAGE_SLUG_MAX_DEPTH) return `An address has at most ${PAGE_SLUG_MAX_DEPTH} levels.`;
  if (["media", "preview", "api", "_next"].includes(slug.split("/")[0]!)) return "This address is used by the site itself.";
  return null;
}

export type DocChecked = { ok: true; value: SiteDoc; issues: CmsIssue[] } | { ok: false; value: SiteDoc; issues: CmsIssue[] };

/**
 * Checks a whole version-2 site. "draft" lets half-written content through (autosave); "publish" asks for what a live
 * site needs. Unknown fields and section types are dropped, ids kept, text cleaned. `value` is always the cleaned
 * site, so the editor can keep working on it while it shows the issues.
 */
export function checkSiteDoc(input: unknown, mode: ValidationMode): DocChecked {
  const issues: CmsIssue[] = [];
  const o = isObj(input) ? input : {};
  if (o.v !== DOC_VERSION) issues.push({ path: "v", message: "This website was saved by a different editor." });
  const name = str(o.name, 120);
  if (!name && mode === "publish") issues.push({ path: "name", message: "Give the site a name." });
  const vertical = oneOf(o.vertical, VERTICALS) ?? "store";
  const tokens = cleanTokens(o.tokens, issues);
  const chrome = cleanChrome(o.chrome, vertical, mode, issues);
  // The site icon is one of the business's own pictures: a drawing or another site's file would be a stranger's icon.
  const iconRaw = logoImage(o.icon);
  const icon = iconRaw?.media ? iconRaw : null;

  const rawPages = Array.isArray(o.pages) ? o.pages : [];
  if (rawPages.length > MAX_PAGES) issues.push({ path: "pages", message: `A site has at most ${MAX_PAGES} pages.` });
  const pages: DocPage[] = [];
  const slugs = new Set<string>();
  const pageIds = new Set<string>();
  const sectionIds = new Set<string>();
  rawPages.slice(0, MAX_PAGES).forEach((raw, i) => {
    const p = isObj(raw) ? raw : {};
    const path = `pages[${i}]`;
    let id = typeof p.id === "string" && ID.test(p.id) ? p.id : `page-${i + 1}`;
    while (pageIds.has(id)) id = `${id}-x`;
    pageIds.add(id);
    const slug = typeof p.slug === "string" ? p.slug.trim().toLowerCase() : "";
    const problem = slugProblem(slug);
    if (problem) issues.push({ path: `${path}.slug`, message: problem });
    else if (slugs.has(slug)) issues.push({ path: `${path}.slug`, message: "Two pages have this address." });
    slugs.add(slug);
    const kind: PageKind = p.kind === "product" ? "product" : "standard";
    if (kind === "product" && slug === "home") issues.push({ path: `${path}.slug`, message: "The product page can't be the front page." });
    const title = str(p.title, 80);
    if (!title && mode === "publish") issues.push({ path: `${path}.title`, message: "Give the page a title." });
    const seoRaw = isObj(p.seo) ? p.seo : {};
    const rawSections = Array.isArray(p.sections) ? p.sections : [];
    if (rawSections.length > MAX_SECTIONS) issues.push({ path: `${path}.sections`, message: `A page has at most ${MAX_SECTIONS} sections.` });
    const sections: Section[] = [];
    const singles = new Set<string>();
    rawSections.slice(0, MAX_SECTIONS).forEach((rs, j) => {
      const s = isObj(rs) ? rs : {};
      const spath = `${path}.sections[${j}]`;
      if (!isSectionType(s.type)) {
        issues.push({ path: spath, message: "A kind of section this site can't show was left out." });
        return;
      }
      let sid = typeof s.id === "string" && ID.test(s.id) ? s.id : `s-${i + 1}-${j + 1}`;
      while (sectionIds.has(sid)) sid = `${sid}-x`;
      sectionIds.add(sid);
      const def = sectionDef(s.type);
      if (def.only && def.only !== kind) issues.push({ path: spath, message: `${def.label} only goes on the product page.`, blockId: sid });
      if (def.single) {
        if (singles.has(s.type)) issues.push({ path: spath, message: `A page has one ${def.label.toLowerCase()} at most.`, blockId: sid });
        singles.add(s.type);
      }
      const hideOn = Array.isArray(s.hideOn) ? [...new Set(s.hideOn.filter((d): d is Device => oneOf(d, DEVICES) !== undefined))] : [];
      const style = cleanStyle(s.type, s.style);
      if (mode === "publish" && style.bgVideo && !videoEmbed(style.bgVideo)) issues.push({ path: `${spath}.style.bgVideo`, message: "The background video isn't a YouTube or Vimeo video address. Copy it from the video's page.", blockId: sid });
      sections.push({ id: sid, type: s.type, props: cleanProps(s.type, s.props, mode, `${spath}.props`, issues, sid), style, ...(s.hidden === true ? { hidden: true } : {}), ...(hideOn.length ? { hideOn } : {}) });
    });
    if (kind === "product" && !sections.some((s) => s.type === "productDetail")) issues.push({ path: `${path}.sections`, message: "The product page needs its product details section." });
    pages.push({ id, slug, title, inNav: p.inNav === true, kind, seo: { title: str(seoRaw.title, 70), description: str(seoRaw.description, 200) }, sections });
  });
  if (!slugs.has("home")) issues.push({ path: "pages", message: "A website needs a front page (home)." });
  if (pages.filter((p) => p.kind === "product").length > 1) issues.push({ path: "pages", message: "A site has one product page design." });

  const cookies = cleanCookies(o.cookies, mode, issues);
  const notFound = cleanNotFound(o.notFound);
  const popups = cleanPopups(o.popups, pages, mode, issues);
  const value: SiteDoc = { v: DOC_VERSION, name, vertical, tokens, chrome, ...(icon ? { icon } : {}), ...(cookies ? { cookies } : {}), ...(notFound ? { notFound } : {}), ...(popups.length ? { popups } : {}), pages };
  return issues.length ? { ok: false, value, issues } : { ok: true, value, issues };
}

function cleanCookies(raw: unknown, mode: ValidationMode, issues: CmsIssue[]): CookieNotice | null {
  if (!isObj(raw)) return null;
  const policy = str(raw.policy, 300);
  if (mode === "publish" && policy && !cleanHref(policy)) issues.push({ path: "cookies.policy", message: "The cookie notice's link can't be used. Give a page of this site, like /privacy, or a full address." });
  return { text: str(raw.text, 300), policy };
}

function cleanNotFound(raw: unknown): NotFoundPage | null {
  if (!isObj(raw)) return null;
  const heading = str(raw.heading, 100);
  const text = str(raw.text, 300);
  return heading || text ? { heading, text } : null;
}

function cleanPopups(raw: unknown, pages: DocPage[], mode: ValidationMode, issues: CmsIssue[]): Popup[] {
  const list = Array.isArray(raw) ? raw : [];
  if (list.length > MAX_POPUPS) issues.push({ path: "popups", message: `A site has at most ${MAX_POPUPS} popups.` });
  const ids = new Set<string>();
  return list.slice(0, MAX_POPUPS).map((r, i) => {
    const o = isObj(r) ? r : {};
    let id = typeof o.id === "string" && ID.test(o.id) ? o.id : `popup-${i + 1}`;
    while (ids.has(id)) id = `${id}-x`;
    ids.add(id);
    const on = o.on !== false;
    const heading = str(o.heading, 100);
    const where = typeof o.where === "string" && (o.where === "all" || o.where === "home" || pages.some((p) => p.id === o.where)) ? o.where : "all";
    const action = isObj(o.action) && str(o.action.label, 40) && cleanHref(o.action.href) ? { label: str(o.action.label, 40), href: cleanHref(o.action.href)! } : null;
    const image = cleanImage(o.image);
    if (mode === "publish" && on && !heading) issues.push({ path: `popups.${i}.heading`, message: `Popup ${i + 1} needs a heading, or switch it off.` });
    return {
      id,
      on,
      heading,
      text: str(o.text, 400),
      image: image ? { ...image, alt: image.alt || "" } : null,
      action,
      when: oneOf(o.when, POPUP_WHEN) ?? "delay",
      delay: oneOf(typeof o.delay === "number" ? String(o.delay) : o.delay, POPUP_DELAYS) ?? "5",
      where,
      repeat: oneOf(o.repeat, POPUP_REPEAT) ?? "once",
      look: oneOf(o.look, POPUP_LOOKS) ?? "centre",
    };
  });
}

// ─── Reading ───────────────────────────────────────────────────────────────────────────────────────────────

/** The page a path shows, and the product it is for when it is under the product page ("/products/serum"). */
export function resolvePath(doc: SiteDoc, path: string): { page: DocPage; productSlug: string | null } | null {
  const want = path.replace(/^\/+|\/+$/g, "").toLowerCase() || "home";
  const exact = doc.pages.find((p) => p.slug === want && p.kind === "standard");
  if (exact) return { page: exact, productSlug: null };
  const product = doc.pages.find((p) => p.kind === "product");
  if (product && want.startsWith(`${product.slug}/`)) {
    const rest = want.slice(product.slug.length + 1);
    if (/^[a-z0-9-]{1,60}$/.test(rest)) return { page: product, productSlug: rest };
  }
  return null;
}

/** The kind of the section with this id, wherever it is in the site. */
export function findSectionType(doc: SiteDoc, id: string): SectionType | null {
  for (const p of doc.pages) for (const s of p.sections) if (s.id === id) return s.type;
  return null;
}

/** Where a page is: "/" for the front page. */
export const pageHref = (page: Pick<DocPage, "slug">) => (page.slug === "home" ? "/" : `/${page.slug}`);

/** The header menu: pages marked for it, the front page first. */
export function docNav(doc: SiteDoc): { label: string; href: string; slug: string }[] {
  const pages = doc.pages.filter((p) => p.inNav && p.kind === "standard");
  pages.sort((a, b) => (a.slug === "home" ? -1 : b.slug === "home" ? 1 : 0));
  return pages.map((p) => ({ label: p.title, href: pageHref(p), slug: p.slug }));
}

/** A short, safe id for a new section or page. */
export function newId(prefix = "s"): string {
  const bytes = typeof crypto !== "undefined" && "getRandomValues" in crypto ? crypto.getRandomValues(new Uint8Array(5)) : Uint8Array.from({ length: 5 }, () => Math.floor(Math.random() * 256));
  return `${prefix}-${Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 8)}`;
}

/** A new section of `type`, with what the library gives it. */
export function freshSection(type: SectionType): Section {
  const def = sectionDef(type);
  return { id: newId(), type, props: def.fresh(), style: {} };
}

/** The heading a section is known by in the editor's layers: its own heading, or its kind. */
export function sectionTitle(s: Section): string {
  const p = s.props;
  const own = typeof p.heading === "string" && p.heading.trim() ? p.heading.trim() : typeof p.text === "string" && p.text.trim() ? p.text.trim() : "";
  return own ? own.slice(0, 60) : sectionDef(s.type).label;
}
