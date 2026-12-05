import {
  BadgeCheck,
  BarChart3,
  BookOpen,
  Calculator,
  Building2,
  CreditCard,
  FileText,
  Grid3x3,
  HelpCircle,
  Image as ImageIcon,
  LayoutGrid,
  LayoutTemplate,
  LifeBuoy,
  Link2,
  LogIn,
  Mail,
  Megaphone,
  MonitorSmartphone,
  PanelTop,
  PenLine,
  Quote,
  Scale,
  ShieldCheck,
  UserPlus,
  type LucideIcon,
  MessagesSquare,
  Route,
  Bot,
  UsersRound,
  CalendarCheck,
  UtensilsCrossed,
} from "lucide-react";
import { BLOCK_TYPES, type BlockPropsMap, type BlockType, type SiteBlock } from "@/components/site/blocks/types";
import { DEFAULT_SITE_PAGES } from "@/components/site/defaults";
import { plainInline } from "@/components/cms/editor/inline-markup";
import { newBlockId } from "@/components/cms/editor/doc-utils";
import { indiaClock } from "@/lib/time/zone";

/**
 * What the editor knows about each block type besides its shape (src/components/site/blocks/types.ts):
 * its name and one-line description for the "Add block" menu, an icon, the group it is listed under,
 * the content a new one starts with, and the one-line summary its collapsed card shows.
 *
 * New blocks start with neutral starter words, so the live preview shows the block at once — every
 * one of them is obviously a placeholder, and nothing is published until someone publishes it. The
 * form blocks (pricing, contact, sign-in, signup) start as the site's own default copy of them.
 */

export type BlockGroup = "Top of page" | "Sections" | "Text" | "Live data and forms";

export type BlockInfo = {
  label: string;
  description: string;
  icon: LucideIcon;
  group: BlockGroup;
  /** The page's h1 — a page should have one. */
  pageTop?: boolean;
};

export const BLOCK_INFO: Record<BlockType, BlockInfo> = {
  hero: { label: "Hero", description: "The page's big opening: headline, buttons and a picture. Its heading is the page's main title.", icon: LayoutTemplate, group: "Top of page", pageTop: true },
  pageHeader: { label: "Page header", description: "The top of an inner page: its main title, an introduction and an optional notice.", icon: PanelTop, group: "Top of page", pageTop: true },
  featureGrid: { label: "Feature grid", description: "Cards in two to four columns, each with an icon, a title, words and a link.", icon: Grid3x3, group: "Sections" },
  moduleGrid: { label: "Module groups", description: "The product's modules, grouped. Modules sold in one country are badged automatically.", icon: Building2, group: "Sections" },
  richText: { label: "Text", description: "Headings, paragraphs, lists, tables and notes — for policies, articles and long reads.", icon: FileText, group: "Text" },
  imageText: { label: "Image and text", description: "Words on one side, an image or a product preview on the other.", icon: ImageIcon, group: "Sections" },
  stats: { label: "Figures", description: "A row of big numbers with a label under each.", icon: BarChart3, group: "Sections" },
  faq: { label: "Questions and answers", description: "Questions that open to show their answers.", icon: HelpCircle, group: "Sections" },
  cta: { label: "Call to action", description: "A closing band or panel with a heading and one or two buttons.", icon: Megaphone, group: "Sections" },
  pricingTable: { label: "Pricing table", description: "The plans on sale, read live for the visitor's country. You write the words around them.", icon: CreditCard, group: "Live data and forms" },
  securityHighlights: { label: "Security highlights", description: "Short promises, each with an icon, and a link to read more.", icon: ShieldCheck, group: "Sections" },
  contactForm: { label: "Contact form", description: "The form that fills the leads inbox, with other ways to get in touch beside it.", icon: Mail, group: "Live data and forms" },
  logoCloud: { label: "Customer logos", description: "A row of logos from the media library. Use only real customers who agreed to it.", icon: BadgeCheck, group: "Sections" },
  testimonial: { label: "Quote", description: "A customer's words, with their name and role. Use only real quotes.", icon: Quote, group: "Sections" },
  productPreviews: { label: "Product previews", description: "The drawn product screens (sample data), each with a title and words.", icon: MonitorSmartphone, group: "Sections" },
  workspaceSignin: { label: "Workspace sign-in", description: "Go to a workspace by its name, or find one's workspaces by email.", icon: LogIn, group: "Live data and forms" },
  signupForm: { label: "Signup form", description: "Setting up a new workspace — the signup itself, with words beside it.", icon: UserPlus, group: "Live data and forms" },
  comparisonTable: {
    label: "Comparison table",
    description: "This product beside another, feature by feature, with each claim's source on the other product's own site and the date it was read.",
    icon: Scale,
    group: "Sections",
  },
  stackSavings: {
    label: "Separate tools vs Deskzo One",
    description: "What a company pays for separate tools beside Deskzo One: visitors tick the tools they use, set their headcount and may change any price. Each tool's list price links its source; Deskzo One's price is read live.",
    icon: Calculator,
    group: "Live data and forms",
  },
  relatedLinks: { label: "Related links", description: "Cards linking to other pages on this site, each with a line on what is there.", icon: Link2, group: "Sections" },
  productVsSuite: {
    label: "Product and Deskzo One",
    description: "A product beside Deskzo One: both with their live prices, monthly or yearly, and their own trials — then every module compared. Built from the product list; you write the words around it.",
    icon: Scale,
    group: "Live data and forms",
  },
  signatureGenerator: {
    label: "Email signature generator",
    description: "The free generator: visitors build a signature and copy it into their email. Built in the browser; nothing is sent anywhere.",
    icon: PenLine,
    group: "Live data and forms",
  },
  moduleHighlights: { label: "Page map", description: "For a hub page: groups of links to the pages under it, each with what it covers.", icon: LayoutGrid, group: "Sections" },
  helpGuide: {
    label: "Module guide",
    description: "A Help Center guide to one module, on the outline every guide follows. Its heading is the page's main title; which products include the module is added from the product list. For pages under help/.",
    icon: BookOpen,
    group: "Top of page",
    pageTop: true,
  },
  helpIndex: { label: "Help Center index", description: "Every published guide, grouped by product, with a search box. For the Help Center page.", icon: LifeBuoy, group: "Live data and forms" },
  trustStrip: {
    label: "Trust strip",
    description: "A row of short reasons to trust the product, each with an icon — under the hero. Only facts you can stand behind: they are read as claims.",
    icon: ShieldCheck,
    group: "Sections",
  },
  workflow: {
    label: "Workflow steps",
    description: "Steps along a line that take turns — lead, quote, order, invoice, payment, books — each with a heading, a sentence and a few sample lines.",
    icon: Route,
    group: "Sections",
  },
  aiShowcase: {
    label: "AI questions",
    description: "Questions as chips and the answer typed out in a chat, on a dark band. Sample answers: write ones the product really gives.",
    icon: Bot,
    group: "Sections",
  },
  liveDemo: {
    label: "Live demo on their website",
    description: "A box for the visitor's website: Ved reads it, Deskzo sets itself up for their trade, finds three prospects in the news, and Tara and Arjun draft an email and a quote — then the sign-up link, carrying what it read.",
    icon: Bot,
    group: "Sections",
  },
  aiTeamDemo: {
    label: "AI team at work (replay)",
    description: "Deskzo AI, Ved, Tara, Kabir, Mira, Arjun and Priya at work on Deskzo's own screens with a sample company, played back step by step — no AI runs and nothing is saved.",
    icon: Bot,
    group: "Sections",
  },
  aiTeam: {
    label: "AI teammates",
    description: "The AI teammates as characters — each one's face, name, role and job from the product itself, then a dark Deskzo AI band with one link. You write the words around them.",
    icon: UsersRound,
    group: "Sections",
  },
  contactOptions: {
    label: "Contact options",
    description: "The ways to talk to you as cards — book a demo, talk to sales, move from another system — each card one link.",
    icon: MessagesSquare,
    group: "Sections",
  },
  productStrip: {
    label: "Product strip",
    description: "Every product by its 3D icon, name and line, each linking to its page. Built from the product list, so a new product is in it on its own; you write the words around it.",
    icon: Grid3x3,
    group: "Sections",
  },
  // A business's own website only (SITE_ONLY_BLOCK_TYPES): never offered on deskzo.com — listed because every type is.
  booking: { label: "Booking", description: "A business's reservation page, as a button or on the page. Deskzo Sites only.", icon: CalendarCheck, group: "Live data and forms" },
  menu: { label: "Menu", description: "A business's Digital menu, by category, with prices. Deskzo Sites only.", icon: UtensilsCrossed, group: "Live data and forms" },
  plans: { label: "Plans", description: "Memberships, packages or courses with their prices. Deskzo Sites only.", icon: CreditCard, group: "Sections" },
  enquiryForm: { label: "Enquiry form", description: "One of a business's own forms, whose answers make leads. Deskzo Sites only.", icon: Mail, group: "Live data and forms" },
};

export const BLOCK_GROUPS: BlockGroup[] = ["Top of page", "Sections", "Text", "Live data and forms"];

/** The site's own copy of a block, where a default page has one — the form blocks start from it. */
function siteDefault<K extends BlockType>(type: K): BlockPropsMap[K] | null {
  for (const page of DEFAULT_SITE_PAGES) {
    const found = page.blocks.find((b) => b.type === type);
    if (found) return structuredClone(found.props) as BlockPropsMap[K];
  }
  return null;
}

const STARTERS: { [K in BlockType]: () => BlockPropsMap[K] } = {
  hero: () => ({
    heading: "A clear promise in one line",
    subheading: "Say who it is for and what changes for them once they use it.",
    primary: { kind: "signup" },
    secondary: { kind: "link", label: "Talk to sales", href: "/contact?topic=sales" },
    media: { kind: "preview", preview: "pipeline" },
  }),
  pageHeader: () => ({ heading: "Page heading", intro: "One or two sentences on what this page covers." }),
  featureGrid: () => ({
    heading: "Section heading",
    intro: "A sentence that sets up the cards below.",
    columns: 3,
    items: [
      { icon: "sparkles", title: "First point", body: "What it does for the reader, in a sentence or two." },
      { icon: "shield", title: "Second point", body: "What it does for the reader, in a sentence or two." },
      { icon: "chart", title: "Third point", body: "What it does for the reader, in a sentence or two." },
    ],
  }),
  moduleGrid: () => ({
    heading: "Section heading",
    groups: [{ icon: "layers", title: "Group name", summary: "What this group covers.", modules: [{ label: "Module name", blurb: "What the module does." }] }],
  }),
  richText: () => ({ content: [{ type: "paragraph", text: "Start writing here." }] }),
  imageText: () => ({
    heading: "A point worth a picture",
    body: ["Explain it in a short paragraph."],
    media: { kind: "preview", preview: "invoice" },
    mediaSide: "right",
  }),
  stats: () => ({ items: [{ value: "123", label: "Replace with a real figure" }] }),
  faq: () => ({ heading: "Questions and answers", items: [{ question: "A question people ask?", answer: ["The answer, in plain words."] }] }),
  cta: () => ({ heading: "Ready to start?", primary: { kind: "signup" }, secondary: { kind: "link", label: "Contact sales", href: "/contact?topic=sales" }, variant: "band" }),
  pricingTable: () =>
    siteDefault("pricingTable") ?? { countryLabel: "Prices for", editionsHeading: "Plans", extrasHeading: "Add-ons", emptyHeading: "No plans on sale here yet", emptyBody: "Get in touch and we will help." },
  securityHighlights: () => ({ heading: "Section heading", items: [{ icon: "shield", title: "A promise", body: "What it means, in plain words." }] }),
  contactForm: () =>
    siteDefault("contactForm") ?? {
      heading: "Send us a message",
      topics: { demo: "Book a demo", sales: "Sales", support: "Support", other: "Something else" },
      submitLabel: "Send",
      successHeading: "Thank you",
      successBody: "We will be in touch.",
    },
  logoCloud: () => ({ heading: "Customers", items: [{ name: "Customer name" }] }),
  testimonial: () => ({ quote: "What a customer said, in their own words.", name: "Their name", role: "Their role" }),
  productPreviews: () => ({ heading: "Section heading", items: [{ preview: "pipeline", title: "Sales pipeline", body: "What the screen shows." }] }),
  workspaceSignin: () =>
    siteDefault("workspaceSignin") ?? {
      goHeading: "Go to your workspace",
      findHeading: "Find your workspaces",
      confirmationHeading: "Check your email",
      confirmationBody: "If that address has workspaces, we have sent it their links.",
    },
  signupForm: () => siteDefault("signupForm") ?? { heading: "Set up your workspace" },
  comparisonTable: () => ({
    heading: "How {siteName} compares",
    intro: "What each product offers, point by point, from each one's own public information.",
    competitor: "Other product's name",
    // Today in India: the day the other product's website is read, which the page states — the public
    // site's dates are India's, whatever zone the console keeps.
    asOf: indiaClock.today(),
    rows: [{ feature: "First feature compared", us: "yes", them: "partial", note: "What differs, in a line." }],
    disclaimer: "Information about other products is from their public websites as of the date above and may have changed since. Product names and trademarks belong to their owners.",
  }),
  stackSavings: () => ({
    heading: "What you pay today, and with {siteName} One",
    intro: "Tick the tools your company pays for and how many people use them. Change any price to what you really pay.",
    people: 10,
    // Today in India: the day the other tools' prices were read, which the page states.
    asOf: indiaClock.today(),
    tools: [{ name: "Other tool", replaces: "CRM", price: 0, per: "user", source: "https://vendor.example/pricing", selected: true }],
    disclaimer: "Prices change and differ by plan, region and billing; check each vendor's site. Product names and trademarks belong to their owners.",
  }),
  relatedLinks: () => ({
    heading: "Related pages",
    links: [
      { label: "Plans and pricing", href: "/pricing", description: "What each plan includes, in your country's currency." },
      { label: "Security", href: "/security", description: "How each company's data is kept apart and protected." },
    ],
  }),
  productVsSuite: () => ({
    product: "crm",
    anchor: "plans",
    heading: "Deskzo CRM on its own, or every product with Deskzo One",
    intro: "Start with the one you need. Deskzo One is every product in one workspace, on one set of records.",
  }),
  signatureGenerator: () => ({
    upsellHeading: "Signatures for your whole team",
    upsellBody: "One design for everybody, filled in from each person's record and kept in step.",
    upsellAction: { kind: "link", label: "Talk to us", href: "/contact?topic=sales" },
    privacyNote: "Nothing you type here leaves your browser.",
  }),
  moduleHighlights: () => ({
    heading: "Section heading",
    groups: [{ title: "Group name", items: [{ label: "Page name", href: "/pricing", description: "What the page covers, in a line." }] }],
  }),
  // The outline, with a line in each section saying what goes there — every one obviously a placeholder.
  helpGuide: () => ({
    module: "",
    heading: "Module name",
    summary: "One or two sentences on what the module does, for the Help Center and the app's Help panel.",
    purpose: [{ type: "paragraph", text: "What the module is for, and the problem it solves." }],
    access: [{ type: "paragraph", text: "Who can use it, in plain words." }],
    permissions: [],
    setup: [{ type: "paragraph", text: "What is done once, and by whom." }],
    tasks: [{ title: "An everyday task", body: [{ type: "list", ordered: true, items: ["The first step.", "The next step."] }] }],
    settings: [],
    faq: [{ question: "A question people ask?", answer: [{ type: "paragraph", text: "The answer, in plain words." }] }],
    related: [],
  }),
  helpIndex: () => siteDefault("helpIndex") ?? { searchLabel: "Search the guides", everyProductHeading: "In every product", emptyText: "The guides are on their way." },
  productStrip: () => siteDefault("productStrip") ?? { heading: "Every product", intro: "A sentence that sets up the products below." },
  trustStrip: () => siteDefault("trustStrip") ?? { items: [{ icon: "database", text: "A database of its own for every company" }] },
  workflow: () =>
    siteDefault("workflow") ?? {
      heading: "From the first call to closed books",
      steps: [
        { icon: "chart", title: "Lead", heading: "A lead comes in", body: "From the website, a call or an import.", lines: [] },
        { icon: "file-text", title: "Quote", heading: "A quote in two clicks", body: "Prices from the catalogue, tax worked out.", lines: [] },
      ],
    },
  aiShowcase: () =>
    siteDefault("aiShowcase") ?? { heading: "Ask your business anything", questions: [{ question: "Who owes us more than 60 days?", answer: "7 customers, ₹18.4 L. The largest is 74 days overdue." }] },
  aiTeam: () => siteDefault("aiTeam") ?? { heading: "Meet your AI teammates" },
  liveDemo: () => siteDefault("liveDemo") ?? { heading: "See {siteName} run your business", placeholder: "acmepumps.in" },
  aiTeamDemo: () =>
    siteDefault("aiTeamDemo") ?? {
      eyebrow: "Your AI team",
      heading: "Watch your AI team at work",
      intro: "Six teammates, each with one job — and a person decides before anything goes out. Pick one to see a day's work.",
    },
  contactOptions: () =>
    siteDefault("contactOptions") ?? {
      heading: "Talk to us",
      items: [{ icon: "calendar", title: "Book a demo", body: "Twenty minutes, on your own data questions.", action: { kind: "link", label: "Pick a time", href: "/contact?topic=demo" } }],
    },
  // A business's own website only (src/components/sites/site-editor.tsx starts its own); here because every type has one.
  booking: () => ({ heading: "Book a table", display: "button", label: "Book a table" }),
  menu: () => ({ heading: "Our menu", categories: [], hidePrices: false, hideSoldOut: false }),
  plans: () => ({ heading: "Plans", items: [{ name: "Monthly", price: "₹1,500", period: "a month", features: [""] }] }),
  enquiryForm: () => ({ heading: "Send us an enquiry", form: "", display: "embed" }),
};

/** A new block of `type`, with a fresh id. Call from an event handler (the id is random). */
export function newBlock<K extends BlockType>(type: K): SiteBlock {
  return { id: newBlockId(), type, props: STARTERS[type]() } as SiteBlock;
}

export function isBlockType(value: unknown): value is BlockType {
  return typeof value === "string" && (BLOCK_TYPES as readonly string[]).includes(value);
}

const clip = (text: string, max = 90) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** The one line a collapsed block card shows: its heading, or the first words it has. */
export function blockSummary(block: SiteBlock): string {
  const p = block.props as Record<string, unknown>;
  const first = (...keys: string[]) => {
    for (const key of keys) {
      const value = p[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
  };
  switch (block.type) {
    case "richText": {
      if (block.props.heading?.trim()) return clip(block.props.heading.trim());
      for (const node of block.props.content ?? []) {
        const text = node.type === "heading" ? node.text : node.type === "list" ? plainInline(node.items[0]) : node.type === "table" ? node.columns.join(" · ") : plainInline(node.text);
        if (text.trim()) return clip(text.trim());
      }
      return "";
    }
    case "stats":
      return clip((block.props.items ?? []).map((i) => [i.value, i.label].filter(Boolean).join(" ")).join(" · "));
    case "testimonial":
      return clip(first("quote", "name"));
    case "workspaceSignin":
      return clip(first("goHeading", "findHeading"));
    case "pricingTable":
      return clip(first("editionsHeading", "extrasHeading"));
    case "logoCloud":
      return clip(first("heading") || (block.props.items ?? []).map((i) => i.name).join(", "));
    case "comparisonTable":
      return clip(first("heading") || (block.props.competitor ? `Compared with ${block.props.competitor}` : ""));
    case "stackSavings":
      return clip(first("heading") || (block.props.tools ?? []).map((t) => t.name).join(", "));
    case "relatedLinks":
      return clip(first("heading") || (block.props.links ?? []).map((l) => l.label).join(", "));
    case "moduleHighlights":
      return clip(first("heading") || (block.props.groups ?? []).map((g) => g.title).join(", "));
    case "signatureGenerator":
      return clip(first("heading", "upsellHeading"));
    case "helpGuide":
      return clip([first("heading"), block.props.module ? `(${block.props.module})` : ""].filter(Boolean).join(" "));
    case "helpIndex":
      return clip(first("searchLabel"));
    default:
      return clip(first("heading", "eyebrow", "intro"));
  }
}
