import type { FieldDef, SectionDef } from "@/lib/sites/studio/schema";

/**
 * Elementor Pro's elements, as sections of a version-2 site (owner, 6 Dec 2026: "build the remaining elementor
 * features"), in the library's More group. Their drawing is src/components/sites/studio/more-elements.tsx.
 *
 *   · countdown        → Countdown: days, hours, minutes and seconds to a date and time in India, then a message.
 *   · flipBoxes        → Flip box: cards that turn over on hover or keyboard focus; both sides stacked on touch screens.
 *   · animatedHeadline → Animated headline: a heading whose last words change every few seconds.
 *   · hotspots         → Hotspot: numbered points on a picture, each opening a label, and listed under it too.
 *   · shareButtons     → Share buttons: WhatsApp, Facebook, X, LinkedIn, email and Copy link, for the page shown.
 *   · toc              → Table of contents: links to this page's sections, from their headings.
 *   · priceList        → Price list: a menu's names, lines and prices with dots between (priceTable is plan cards).
 *   · videoPlaylist    → Video playlist: up to 12 YouTube or Vimeo videos in one player.
 *
 * Not here, as the studio has them already: Call to action with a picture (`cta`, whose split layout is beside a
 * picture, and any section can have a picture behind it), Blockquote (`quote`), Reviews and Media carousel
 * (testimonials' scrolling row and the slideshow).
 *
 * Kept apart from schema.ts, whose `SECTIONS` spreads these in. Pure, and only types from schema.ts, so no cycle runs.
 */

const L = (...pairs: [string, string][]) => pairs.map(([value, label]) => ({ value, label }));
const eyebrow: FieldDef = { key: "eyebrow", label: "Small label above", kind: "text", max: 60 };
const heading: FieldDef = { key: "heading", label: "Heading", kind: "text", max: 140 };
const intro: FieldDef = { key: "intro", label: "Introduction", kind: "text", max: 400, multiline: true };

// ─── Countdown ─────────────────────────────────────────────────────────────────────────────────────────────

/** A countdown's date and time as it is typed: "2026-12-31T18:00" (a space instead of the T is understood too). */
export const COUNTDOWN_AT = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/;

/** India Standard Time, five and a half hours ahead of UTC all year: Deskzo's businesses are in India, which keeps no summer time. */
const IST_MS = 330 * 60_000;

/** A countdown's date and time, in parts, when it is a real one ("2026-02-30T10:00" isn't). */
export function countdownParts(raw: unknown): { year: number; month: number; day: number; hour: number; minute: number } | null {
  const m = typeof raw === "string" ? COUNTDOWN_AT.exec(raw.trim()) : null;
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1, 6).map(Number) as [number, number, number, number, number];
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59) return null;
  if (new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== day) return null;
  return { year, month, day, hour, minute };
}

/** When a countdown ends, in milliseconds since 1970, reading what was typed as India time. Null when it isn't a date and time. */
export function countdownEnd(raw: unknown): number | null {
  const p = countdownParts(raw);
  return p ? Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - IST_MS : null;
}

/** Two weeks from today, at 10 in the morning, India time: where a new countdown starts. */
function inTwoWeeks(): string {
  return `${new Date(Date.now() + 14 * 86_400_000 + IST_MS).toISOString().slice(0, 10)}T10:00`;
}

// ─── Animated headline ─────────────────────────────────────────────────────────────────────────────────────

const trimmed = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** An animated heading's changing words, those with something in them. */
export const headlineWords = (props: Record<string, unknown>): string[] => (Array.isArray(props.words) ? props.words : []).map(trimmed).filter(Boolean);

/** Words in a row as a sentence has them: "every day, every occasion and you". */
export const joinWords = (words: readonly string[]): string => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : (words[0] ?? ""));

/** An animated heading as one sentence, every changing word in it: "Made for every day, every occasion and you". */
export function headlineSentence(props: Record<string, unknown>): string {
  return [trimmed(props.heading), joinWords(headlineWords(props)), trimmed(props.after)].filter(Boolean).join(" ");
}

// ─── Hotspots ──────────────────────────────────────────────────────────────────────────────────────────────

/** Where a point sits, in fives from 0 to 100 per cent. The middle is first: where a new point starts, and where one out of range goes. */
const position = (start: string, end: string) => [
  { value: "50", label: "In the middle (50%)" },
  ...Array.from({ length: 21 }, (_, i) => String(i * 5))
    .filter((v) => v !== "50")
    .map((v) => ({ value: v, label: v === "0" ? `0% (${start})` : v === "100" ? `100% (${end})` : `${v}%` })),
];

export const MORE_SECTIONS = {
  countdown: {
    type: "countdown",
    label: "Countdown",
    description: "Days, hours, minutes and seconds to a date: an opening, the end of an offer, an event. Then a message once the time has come.",
    group: "More",
    fields: [
      eyebrow,
      heading,
      intro,
      { key: "endsAt", label: "Counts down to", kind: "text", max: 16, required: true, help: "The date and time in India, written like 2026-12-31T18:00: year, month, day, a T, then the time on the 24-hour clock." },
      { key: "over", label: "Once the time has come", kind: "text", max: 240, multiline: true, help: "Shown instead of the numbers. Leave it empty to keep the numbers at zero." },
      { key: "action", label: "Button", kind: "action" },
    ],
    layouts: L(["boxes", "Numbers on cards"], ["plain", "Large numbers"]),
    fresh: () => ({ eyebrow: "", heading: "Not long now", intro: "", endsAt: inTwoWeeks(), over: "The wait is over. Come and see us.", action: null }),
  },
  flipBoxes: {
    type: "flipBoxes",
    label: "Flip boxes",
    description: "Cards that turn over when pointed at or reached by keyboard: a title on the front, a few words and a button on the back. On touch screens both sides show.",
    group: "More",
    fields: [
      eyebrow,
      heading,
      intro,
      {
        key: "boxes",
        label: "Boxes",
        kind: "list",
        itemLabel: "Box",
        maxItems: 6,
        minItems: 1,
        fields: [
          { key: "icon", label: "Icon on the front", kind: "icon" },
          { key: "image", label: "Picture on the front (instead of the icon)", kind: "image" },
          { key: "title", label: "Title", kind: "text", max: 60, required: true },
          { key: "text", label: "Text on the back", kind: "text", max: 280, multiline: true },
          { key: "action", label: "Button on the back", kind: "action" },
        ],
      },
    ],
    layouts: L(["turn", "Turn over"], ["fade", "Fade to the back"]),
    fresh: () => ({ eyebrow: "", heading: "", intro: "", boxes: [{ icon: "sparkles", image: null, title: "A title", text: "A few words that show when the box turns over.", action: null }] }),
  },
  animatedHeadline: {
    type: "animatedHeadline",
    label: "Animated heading",
    description: "A heading whose last words change every few seconds: “Fresh bread every morning”, “…for every occasion”. Screen readers hear it as one sentence.",
    group: "More",
    fields: [
      eyebrow,
      { key: "heading", label: "Words before", kind: "text", max: 80, required: true },
      { key: "words", label: "Words that change", kind: "lines", itemLabel: "phrase", max: 60, maxItems: 6, help: "Shown one at a time, after the words before." },
      { key: "after", label: "Words after (optional)", kind: "text", max: 80 },
      { key: "effect", label: "How they change", kind: "select", options: L(["fade", "Fading in"], ["type", "Typed out"]) },
    ],
    layouts: L(["accent", "Changing words in the brand colour"], ["underline", "Changing words underlined"]),
    fresh: () => ({ eyebrow: "", heading: "Made for", words: ["every day", "every occasion", "you"], after: "", effect: "fade" }),
  },
  hotspots: {
    type: "hotspots",
    label: "Picture with points",
    description: "A picture with numbered points on it, each opening a label and a few words: what's in the window, the parts of a room. The points are listed under it too.",
    group: "More",
    fields: [
      eyebrow,
      heading,
      intro,
      { key: "image", label: "Picture", kind: "image" },
      {
        key: "spots",
        label: "Points",
        kind: "list",
        itemLabel: "Point",
        maxItems: 12,
        minItems: 1,
        fields: [
          { key: "label", label: "Label", kind: "text", max: 60, required: true },
          { key: "text", label: "Text", kind: "text", max: 280, multiline: true },
          { key: "x", label: "From the left", kind: "select", options: position("left edge", "right edge") },
          { key: "y", label: "From the top", kind: "select", options: position("top edge", "bottom edge") },
        ],
      },
    ],
    layouts: L(["below", "Points listed under the picture"], ["side", "Points listed beside the picture"]),
    fresh: () => ({ eyebrow: "", heading: "", intro: "", image: null, spots: [{ label: "A point", text: "", x: "50", y: "50" }] }),
  },
  shareButtons: {
    type: "shareButtons",
    label: "Share buttons",
    description: "Buttons that share the page a visitor is on: on WhatsApp, Facebook, X or LinkedIn, by email, or by copying its link.",
    group: "More",
    fields: [
      { key: "heading", label: "Heading (optional)", kind: "text", max: 80 },
      { key: "whatsapp", label: "WhatsApp", kind: "toggle" },
      { key: "facebook", label: "Facebook", kind: "toggle" },
      { key: "x", label: "X", kind: "toggle" },
      { key: "linkedin", label: "LinkedIn", kind: "toggle" },
      { key: "email", label: "Email", kind: "toggle" },
      { key: "copyLink", label: "Copy link", kind: "toggle" },
    ],
    layouts: L(["icons", "Round icons"], ["names", "Icons with names"]),
    fresh: () => ({ heading: "Share this page", whatsapp: true, facebook: true, x: true, linkedin: true, email: true, copyLink: true }),
  },
  toc: {
    type: "toc",
    label: "Table of contents",
    description: "Links to the sections on this page, by their headings, so visitors can go straight to the part they want.",
    group: "More",
    fields: [
      { key: "heading", label: "Heading (optional)", kind: "text", max: 80 },
      { key: "numbered", label: "Number them", kind: "toggle" },
    ],
    layouts: L(["list", "A list"], ["box", "A list in a box"], ["row", "In a row"]),
    fresh: () => ({ heading: "On this page", numbered: false }),
  },
  priceList: {
    type: "priceList",
    label: "Price list",
    description: "A menu-style list: each item's name and price with dots between, a line about it and a picture if you like. In one column or two.",
    group: "More",
    fields: [
      eyebrow,
      heading,
      intro,
      {
        key: "entries",
        label: "Items",
        kind: "list",
        itemLabel: "Item",
        maxItems: 40,
        minItems: 1,
        fields: [
          { key: "name", label: "Name", kind: "text", max: 80, required: true },
          { key: "price", label: "Price", kind: "text", max: 30, help: "As it should read: ₹250, ₹120 for 100 g, From ₹999." },
          { key: "detail", label: "A line about it", kind: "text", max: 200 },
          { key: "image", label: "Picture (optional)", kind: "image" },
          { key: "href", label: "Goes to (optional)", kind: "text", max: 300, check: "href" },
        ],
      },
      { key: "note", label: "Small print", kind: "text", max: 200 },
    ],
    layouts: L(["one", "One column"], ["two", "Two columns"]),
    fresh: () => ({ eyebrow: "", heading: "Prices", intro: "", entries: [{ name: "An item", price: "", detail: "", image: null, href: "" }], note: "" }),
  },
  videoPlaylist: {
    type: "videoPlaylist",
    label: "Video playlist",
    description: "Up to 12 YouTube or Vimeo videos in one player, with the list beside or under it to pick from. YouTube's privacy-enhanced player sets no cookies until it plays.",
    group: "More",
    fields: [
      eyebrow,
      heading,
      intro,
      {
        key: "videos",
        label: "Videos",
        kind: "list",
        itemLabel: "Video",
        maxItems: 12,
        fields: [
          { key: "title", label: "Title", kind: "text", max: 100, required: true },
          { key: "video", label: "Video address", kind: "text", max: 300, required: true, check: "video", help: "Copy it from YouTube or Vimeo: Share, then Copy link." },
        ],
      },
    ],
    layouts: L(["side", "List beside the player"], ["below", "List under the player"]),
    fresh: () => ({ eyebrow: "", heading: "Videos", intro: "", videos: [] }),
  },
} as const satisfies Record<string, SectionDef>;
