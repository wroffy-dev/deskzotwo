/**
 * Deskzo Sites' pages for one kind of business, at deskzo.com/sites/for/<page> (owner, 6 Dec 2026: "create as many pages
 * for better reach and seo… every website design category page", from a mock the owner approved). Each is written for
 * its industry, not filled in from a template: the words, the pages of a design it shows, the questions. A page for an
 * industry with no design on sale is never shown (the route answers "not found"), and none is written for one without
 * a design, so no page promises a website that isn't there.
 *
 * Every claim here is what the product does today. Where a design's screens are only a preview on a published website
 * (booking in a version-2 design, src/components/sites/studio/demo/booking.tsx), the words say so.
 *
 * Plain data, client-safe: the Sites header's menu reads `SITES_INDUSTRIES` too (src/components/sites/chrome/nav.ts).
 */

/** The industries the Sites menus list, in the catalogue's order. `page`: its page under /sites/for, once written. */
export type SitesIndustry = { category: string; name: string; line: string; page?: string };

export const SITES_INDUSTRIES: readonly SitesIndustry[] = [
  { category: "dental", name: "Dental clinics", line: "Treatments with prices, dentists and clinic hours", page: "dental-clinics" },
  { category: "beauty", name: "Beauty and skincare", line: "Product pages, routines and a bag" },
  { category: "bakery", name: "Bakeries and cafés", line: "A visual menu and celebration-cake options" },
];

/**
 * Where an industry's link goes: its own page, or the template gallery filtered to it until it has one (the address
 * src/lib/sites/template-hub.ts `hubHref` makes, written out here: that module reads the catalogue, and this one is
 * client-safe).
 */
export function industryHref(i: SitesIndustry): string {
  return i.page ? `/sites/for/${i.page}` : `/sites/templates?category=${encodeURIComponent(i.category)}`;
}

export type ShowcaseIcon = "price" | "team" | "map" | "calendar" | "inbox";

/** One part of what the page shows: a page of a named design, drawn live, or the workspace's enquiries (a picture of them). */
export type IndustryShowcase =
  | { kind: "page"; design: string; page: string; icon: ShowcaseIcon; heading: string; text: string; points: string[]; note?: string; label: string }
  | { kind: "enquiries"; icon: ShowcaseIcon; heading: string; text: string; points: string[] };

export type IndustryPage = {
  slug: string;
  category: string;
  /** For the breadcrumb and the other industries' links. */
  name: string;
  title: string;
  description: string;
  eyebrow: string;
  heading: string;
  intro: string;
  /** The industry's colour, for the top of the page: the leading design's. */
  accent: string;
  /** The design the top of the page shows and its live demo opens, when it is on sale (else the first that is). */
  lead: string;
  showcaseHeading: string;
  showcaseIntro: string;
  showcase: IndustryShowcase[];
  /** Two designs side by side, shown while both are on sale. */
  compare?: { a: string; b: string; rows: { label: string; a: string; b: string }[] };
  stepsHeading: string;
  steps: [string, string][];
  faqHeading: string;
  faq: { q: string; a: string }[];
  cta: { heading: string; text: string };
};

const DENTAL: IndustryPage = {
  slug: "dental-clinics",
  category: "dental",
  name: "Dental clinics",
  title: "Dental clinic websites: designs made for clinics in India",
  description: "Dental clinic website designs with treatments and starting prices, dentist profiles, clinic hours and directions. Build it for free, publish it on your own domain, hosted in India.",
  eyebrow: "Dental clinic websites",
  heading: "A dental clinic website, made for how patients choose a dentist",
  intro: "Treatments with starting prices, your dentists, clinic hours and directions, all on the page before you change a word.",
  accent: "#0d6b61",
  lead: "clarity-dental",
  showcaseHeading: "What patients check, already on the page",
  showcaseIntro: "People compare clinics on price, the dentist and how easy it is to get there. These are Clarity's own pages, with its sample clinic.",
  showcase: [
    {
      kind: "page",
      design: "clarity-dental",
      page: "treatments",
      icon: "price",
      heading: "Treatments and starting prices",
      text: "Patients want to know what a visit involves, and roughly what it costs, before they call.",
      points: ["Grouped the way patients look: general, restorative, orthodontics, children", "How long each visit takes, and the price it starts at", "Leave a price out where it depends on an assessment, as for aligners"],
      label: "Clarity's treatments page, with each treatment's length and starting price",
    },
    {
      kind: "page",
      design: "clarity-dental",
      page: "dentists",
      icon: "team",
      heading: "The dentists patients will see",
      text: "Patients choose a clinic for the person. Give each dentist a profile of their own.",
      points: ["What each one treats, and the days they're in", "The languages they speak"],
      label: "Clarity's dentists page, with a dentist's profile",
    },
    {
      kind: "page",
      design: "clarity-dental",
      page: "visit",
      icon: "map",
      heading: "How to find the clinic, and when it's open",
      text: "The things people check before they leave home, on a page of their own.",
      points: ["Your address with a landmark, and a link to the map", "Opening hours, parking and step-free access"],
      label: "Clarity's clinic and hours page, with the address, directions and opening hours",
    },
    {
      kind: "enquiries",
      icon: "inbox",
      heading: "Enquiries reach your front desk",
      text: "Add an enquiry form, and each enquiry goes straight to your Deskzo workspace with the page it came from, so your team answers it next to your other patients.",
      points: ["A lead if your plan has Leads, a contact if it doesn't", "No separate inbox or spreadsheet to keep"],
    },
    {
      kind: "page",
      design: "clarity-dental",
      page: "book",
      icon: "calendar",
      heading: "Appointment booking",
      text: "Clarity comes with the booking screens: treatment, dentist, day and time, then the patient's details. Try them in the preview.",
      note: "On a published website, online booking opens later; until then the page asks patients to call you. Nova Dental Studio can link to your workspace's reservation page today.",
      points: [],
      label: "Clarity's booking page: choose a treatment, a dentist, a day and a time",
    },
  ],
  compare: {
    a: "clarity-dental",
    b: "nova-dental",
    rows: [
      { label: "Treatments", a: "Grouped, with how long each takes and its starting price", b: "A list of what you offer" },
      { label: "Dentists", a: "A profile for each dentist", b: "A section about your dentist" },
      { label: "Finding the clinic", a: "Address, map link, hours, parking and access", b: "Address and opening hours" },
      { label: "Appointments", a: "Booking screens to try in the preview; on a live website they open later", b: "A button to your workspace's reservation page" },
      { label: "Publishing", a: "Choose a plan; see an estimate before you pay", b: "No charge for the design" },
    ],
  },
  stepsHeading: "Your clinic's website in three steps",
  steps: [
    ["Pick a design", "Open one and click through it with its sample clinic."],
    ["Add your treatments, dentists and hours", "Type over the sample clinic, or ask Deskzo AI. See it on a phone as you go."],
    ["Publish", "Live on your Deskzo address at once. Connect your clinic's own domain when you like."],
  ],
  faqHeading: "Questions clinics ask",
  faq: [
    { q: "How much does a dental clinic website cost?", a: "Building one is free. Nova Dental Studio is free to publish. Clarity is a premium design: you choose a plan when you publish it, and see an estimate before you pay. The plans page has the details." },
    { q: "Can patients book appointments online?", a: "Nova Dental Studio can add a button that opens your workspace's reservation page, and each booking lands in Deskzo. Clarity's own booking screens can be tried in the preview; on a published website they open later and ask patients to call you." },
    { q: "Can I show treatment prices?", a: "Yes, as starting prices with how long each visit takes. Leave a price out where it depends on an assessment, as Clarity does for clear aligners." },
    { q: "Can I add every dentist in my clinic?", a: "In Clarity, yes: each dentist gets a profile with what they treat, the languages they speak and the days they're in. Nova Dental Studio has a section to introduce your dentist." },
    { q: "Where do enquiries from the website go?", a: "Into your Deskzo workspace: as a lead if your plan has Leads, otherwise as a contact." },
    { q: "Will my clinic show up on Google?", a: "Every website gets a sitemap, search data for its pages and an llms.txt file for AI search, made from your content. Pages that still have sample content are kept out of search until you replace it." },
    { q: "Can I use my clinic's own domain?", a: "Yes. Your website is live on your Deskzo address as soon as you publish, and you can connect your own domain when you like. HTTPS is included, and it is hosted in India." },
  ],
  cta: { heading: "Open the dental designs and make one yours", text: "Building is free, and nothing goes live until you publish." },
};

export const INDUSTRY_PAGES: readonly IndustryPage[] = [DENTAL];

export function industryPage(slug: string): IndustryPage | null {
  return INDUSTRY_PAGES.find((p) => p.slug === slug) ?? null;
}
