/**
 * The shape of Deskzo Sites' pages for one kind of business, at deskzo.com/sites/for/<slug>
 * (src/app/platform-site/sites/for/[industry]/page.tsx). Two kinds (owner, 6 Dec 2026: "profession wise pages… for all
 * now", where no design fits saying so):
 *
 *   · "designed": shown on real designs' own pages. Either designs made for it, or — `borrowed` — the design closest
 *     to it, made for another business, and the page says which and what to change.
 *   · "planned": no design made for it yet, and the page says so. What its website needs, each with what a Deskzo
 *     website does for it today, and the closest designs to start from.
 *
 * Every claim is what the product does today (the facts these pages may use: src/lib/sites/industry-pages/facts.md).
 */

export type ShowcaseIcon = "price" | "team" | "map" | "calendar" | "inbox" | "bag" | "menu" | "gift" | "clock" | "sparkles";

/** One part of what a designed page shows: a page of a named design, drawn live, or the workspace's enquiries (a picture). */
export type IndustryShowcase =
  | { kind: "page"; design: string; page: string; icon: ShowcaseIcon; heading: string; text: string; points: string[]; note?: string; label: string }
  | { kind: "enquiries"; icon: ShowcaseIcon; heading: string; text: string; points: string[] };

/** A sample enquiry for the picture of Website › Enquiries: a first name and initial, the page it came from, and what they wrote. */
export type SampleEnquiry = { name: string; page: string; when: string; text: string };

export type NeedIcon =
  | "gallery"
  | "price"
  | "team"
  | "map"
  | "calendar"
  | "inbox"
  | "menu"
  | "star"
  | "video"
  | "faq"
  | "phone"
  | "bed"
  | "wrench"
  | "building"
  | "chart"
  | "school"
  | "dumbbell"
  | "scissors"
  | "home"
  | "file"
  | "shield"
  | "rocket";

type PageBase = {
  slug: string;
  /** For the breadcrumb, the index and other pages' links: "Hotels", "Cloud kitchens". */
  name: string;
  /** One line under its name on the index and in other pages' links. */
  line: string;
  /** The <title>, about 60 characters. */
  title: string;
  /** The meta description, up to about 155 characters. */
  description: string;
  eyebrow: string;
  heading: string;
  intro: string;
  /** The page's colour, for its top: a design's accent, or one chosen for the business. */
  accent: string;
  /** Sample enquiries for the picture of the workspace's enquiries: three, written as that business's customers write. */
  enquiries: [SampleEnquiry, SampleEnquiry, SampleEnquiry];
  faqHeading: string;
  faq: { q: string; a: string }[];
  cta: { heading: string; text: string };
  /** Other pages to suggest at the bottom, by slug: two to four, close to this one. */
  related: string[];
};

export type DesignedPage = PageBase & {
  kind: "designed";
  /** The designs it shows, by key, in order; those not on sale are left out, and the page is "not found" with none. */
  designs: string[];
  /** The design the top of the page shows and its live demo opens, when on sale (else the first that is). */
  lead: string;
  /**
   * Its designs were made for another business. Said at the top and above the designs: what they were made for, and
   * why they fit this one ("Its pages fit a doctor's clinic: …").
   */
  borrowed?: { madeFor: string; fit: string };
  showcaseHeading: string;
  showcaseIntro: string;
  showcase: IndustryShowcase[];
  /** Two designs side by side, shown while both are on sale. */
  compare?: { a: string; b: string; rows: { label: string; a: string; b: string }[] };
  stepsHeading: string;
  steps: [string, string][];
};

export type PlannedPage = PageBase & {
  kind: "planned";
  /** What its website needs: four to six, each with what a Deskzo website does for it today, in one or two sentences. */
  needsHeading: string;
  needs: { icon: NeedIcon; heading: string; text: string; today: string }[];
  /** The closest designs to start from today, by key, each with why; shown while on sale. Empty: any design will do. */
  closest: { design: string; why: string }[];
  stepsHeading: string;
  steps: [string, string][];
};

export type IndustryPage = DesignedPage | PlannedPage;
