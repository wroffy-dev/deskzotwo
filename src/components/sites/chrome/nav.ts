import type { NavItem, SiteLink } from "@/components/site/blocks/types";
import { industryHref, SITES_INDUSTRIES } from "@/lib/sites/industries";

/**
 * Deskzo Sites' own menus (owner, 6 Dec 2026: "we can use different Header menus and footer menu for /sites as its a
 * separate and vast product"), from a mock the owner approved. Every page under deskzo.com/sites wears them instead of
 * the main site's (src/components/sites/chrome/switch.tsx); the main site's are the CMS's, these are written here.
 *
 * Each link goes somewhere real: an industry without a page of its own opens the gallery filtered to it, and the
 * features open their part of /sites (`id`s on its "Make it yours" list) until they have pages of their own. Guides
 * join the menus with the first guide.
 */

/** The product beside Deskzo's wordmark in the header: "Deskzo | Sites". */
export const SITES_PRODUCT = { name: "Sites", href: "/sites" } as const;

/** The header's button and every menu's foot. */
export const SITES_CTA: SiteLink = { label: "Browse designs", href: "/sites/templates" };

/** Back to the rest of Deskzo, beside "Sign in". */
export const SITES_BACK: SiteLink = { label: "Deskzo CRM", href: "/" };

const FEATURES = {
  builder: { label: "Page builder", href: "/sites#page-builder", description: "Change words, photos, colours and sections, and check it on a phone" },
  ai: { label: "Deskzo AI", href: "/sites#deskzo-ai", description: "Ask for a change in plain words and see it before and after" },
  enquiries: { label: "Enquiries into your workspace", href: "/sites#enquiries", description: "Add an enquiry form; each enquiry reaches your Deskzo workspace" },
  search: { label: "Google and AI search", href: "/sites#search", description: "A sitemap, search data and an llms.txt file, made from your content" },
  domain: { label: "Your web address", href: "/sites#domain", description: "Live on your Deskzo address at once, HTTPS included" },
  hosting: { label: "Hosted in India", href: "/sites#hosting", description: "Served close to the people who visit it" },
} as const;

export const SITES_NAV: NavItem[] = [
  {
    label: "Templates",
    columns: [
      {
        title: "Websites for",
        items: [...SITES_INDUSTRIES.map((i) => ({ label: i.name, href: industryHref(i), description: i.line })), { label: "Every kind of business", href: "/sites/for", description: "Doctors, hotels, garages, shops and more" }],
      },
      {
        title: "Browse",
        items: [
          { label: "All templates", href: "/sites/templates", description: "Every design, to search and filter" },
          { label: "Free designs", href: "/sites/templates?tier=free", description: "Make it yours and publish it, at no charge for the design" },
          { label: "Premium designs", href: "/sites/templates?tier=premium", description: "More pages, with booking, shop and order screens" },
        ],
      },
    ],
    footer: { label: "Don't see your business? Talk to us", href: "/contact?topic=sales" },
  },
  {
    label: "Features",
    columns: [
      { title: "Build it", items: [FEATURES.builder, FEATURES.ai] },
      { title: "Get customers", items: [FEATURES.enquiries, FEATURES.search] },
      { title: "Go live", items: [FEATURES.domain, FEATURES.hosting] },
    ],
    footer: { label: "How it works", href: "/sites#how" },
  },
  { label: "Pricing", href: "/sites/plans" },
];

/** The Sites footer's columns. A link to a page switched off for now is left out there (`linkShown`). */
export const SITES_FOOTER_COLUMNS: { title: string; links: SiteLink[] }[] = [
  { title: "Websites for", links: [...SITES_INDUSTRIES.map((i) => ({ label: i.name, href: industryHref(i) })), { label: "Every kind of business", href: "/sites/for" }, { label: "All templates", href: "/sites/templates" }] },
  { title: "Features", links: [FEATURES.builder, FEATURES.ai, FEATURES.enquiries, FEATURES.search, { label: "Domains and hosting", href: "/sites#domain" }].map(({ label, href }) => ({ label, href })) },
  {
    title: "Plans and help",
    links: [
      { label: "Pricing", href: "/sites/plans" },
      { label: "How it works", href: "/sites#how" },
      { label: "Talk to us", href: "/contact?topic=sales" },
    ],
  },
  {
    title: "Deskzo",
    links: [
      { label: "Deskzo CRM", href: "/" },
      { label: "Partners", href: "/partners" },
      { label: "Security", href: "/security" },
      { label: "Blog", href: "/blog" },
    ],
  },
];
