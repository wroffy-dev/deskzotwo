import { MODULE_REGISTRY } from "@/lib/modules";
import { INDUSTRY_TEMPLATES } from "@/lib/industry-templates/catalogue";

/**
 * Settings › Marketplace (owner, 5 Dec 2026 — "a marketplace of modules for different industry types, free or paid"):
 * every module Deskzo has, found by the kind of business it serves, installed or taken away in one place. Plain data,
 * client-safe, versioned with the code.
 *
 * The industries are Deskzo Sites' thirteen (the owner's "Industry and Template Reference", Dec 2026), so a business
 * meets the same words choosing a website and choosing modules. Each lists the modules that business starts with, the
 * industry templates written for it (src/lib/industry-templates/catalogue.ts), and the modules on the way for it.
 *
 * A "soon" module is on the way and can't be installed: it is listed so a company can see it coming, as the integrations
 * marketplace lists its "soon" entries (src/lib/integrations/catalogue.ts). Never describe one as live. When one is
 * built it joins MODULE_REGISTRY with `offUntilInstalled`, and leaves `SOON_MODULES` — `check:marketplace` refuses a key
 * that is in both.
 *
 * Whether a module is free, in the plan or paid isn't written here: the plan decides that (src/lib/entitlements.ts,
 * src/lib/products.ts), and src/actions/marketplace.ts reads it for each workspace.
 */

export type MarketplaceIndustryKey =
  | "healthcare"
  | "beauty_wellness"
  | "food_hospitality"
  | "retail"
  | "home_services"
  | "auto_services"
  | "property_community"
  | "education"
  | "professional"
  | "events_creative"
  | "wholesale"
  | "travel"
  | "other_services";

export type SoonModuleKey =
  | "service_bookings"
  | "reservations"
  | "packages"
  | "loyalty"
  | "menu_ordering"
  | "online_store"
  | "counter_sale"
  | "service_requests"
  | "rooms"
  | "courses";

export type MarketplaceIndustry = {
  key: MarketplaceIndustryKey;
  label: string;
  /** The businesses it covers, for the card and the search. */
  examples: string;
  /** What a customer of theirs comes to do — the one thing their setup should make easy. */
  conversion: string;
  /** Modules (MODULE_REGISTRY keys) this business starts with, besides its templates' own. */
  modules: readonly string[];
  /** Industry templates written for it (INDUSTRY_TEMPLATES keys): their modules are recommended too. */
  templates: readonly string[];
  /** Modules on the way for it (SOON_MODULES keys). */
  soon: readonly SoonModuleKey[];
};

export type SoonModule = {
  key: SoonModuleKey;
  label: string;
  description: string;
  /** Where it will sit in the sidebar (NAV_GROUP_ORDER), so it files under the same category it will live in. */
  group: string;
};

export const SOON_MODULES: readonly SoonModule[] = [
  {
    key: "service_bookings",
    label: "Service bookings",
    description: "Services with durations and prices, booked with a chosen person or whoever is free first, on chairs or rooms that are never double-booked, with deposits and reminders.",
    group: "Front desk",
  },
  {
    key: "reservations",
    label: "Reservations",
    description: "Tables, courts and venues booked by time slot, with party sizes, deposits, reminders, a waitlist and no-shows.",
    group: "Front desk",
  },
  {
    key: "packages",
    label: "Packages & memberships",
    description: "Sessions or a membership sold up front and used visit by visit, with what is left, when it ends, and renewals.",
    group: "Front desk",
  },
  {
    key: "loyalty",
    label: "Loyalty & offers",
    description: "Points on paid bills, rewards to redeem, coupon codes and birthday offers for regular customers.",
    group: "Marketing",
  },
  {
    key: "menu_ordering",
    label: "Menu & ordering",
    description: "A menu with options and add-ons, ordered for pickup, delivery or at the table by QR code, with tickets for the kitchen.",
    group: "Front desk",
  },
  {
    key: "online_store",
    label: "Online store",
    description: "A cart and checkout on the website, with variants, stock, shipping and promotions.",
    group: "Marketing",
  },
  {
    key: "counter_sale",
    label: "Counter sale",
    description: "A quick bill for a walk-in customer — cash, UPI or card, a printed receipt, and the day's close.",
    group: "Accounts",
  },
  {
    key: "service_requests",
    label: "Service requests",
    description: "The pincodes you cover, a request form for work at the customer's place, and visit slots for your technicians.",
    group: "Support",
  },
  {
    key: "rooms",
    label: "Rooms & stays",
    description: "Room types, rates by date, bookings by the night, and check-in and check-out — for homestays and small hotels.",
    group: "Front desk",
  },
  {
    key: "courses",
    label: "Courses & batches",
    description: "Programmes, batches and timetables, attendance, and fees in instalments with reminders.",
    group: "Front desk",
  },
];

export const MARKETPLACE_INDUSTRIES: readonly MarketplaceIndustry[] = [
  {
    key: "healthcare",
    label: "Healthcare",
    examples: "Dental clinics, physiotherapy, optometry, skin clinics, diagnostic centres",
    conversion: "Book or request an appointment",
    modules: ["booking", "inbox", "marketing", "forms", "feedback", "site", "sales_documents", "payments", "hr"],
    templates: [],
    soon: ["service_bookings"],
  },
  {
    key: "beauty_wellness",
    label: "Beauty & wellness",
    examples: "Salons, spas, barbers, nail studios, gyms, yoga studios",
    conversion: "Choose a service and reserve a slot",
    modules: ["booking", "inbox", "marketing", "feedback", "site", "items", "sales_documents", "payments", "renewals", "hr", "payroll"],
    templates: [],
    soon: ["service_bookings", "packages", "loyalty", "counter_sale"],
  },
  {
    key: "food_hospitality",
    label: "Food & hospitality",
    examples: "Bakeries, cloud kitchens, cafés, restaurants, caterers, homestays, boutique hotels",
    conversion: "Order, reserve a table, request a room or a catering quote",
    modules: ["inbox", "marketing", "feedback", "site", "forms", "items", "digital_menu", "sales_documents", "purchase_documents", "vendors", "payments", "hr", "payroll"],
    templates: [],
    soon: ["menu_ordering", "reservations", "counter_sale", "loyalty", "rooms"],
  },
  {
    key: "retail",
    label: "Retail & D2C",
    examples: "Skincare, fashion, jewellery, florists, gifts, furniture, pet shops, kirana stores",
    conversion: "Add to bag and check out",
    modules: ["items", "sales_documents", "purchase_documents", "vendors", "payments", "receivables", "accounting", "marketing", "inbox", "site", "hr"],
    templates: [],
    soon: ["online_store", "counter_sale", "loyalty"],
  },
  {
    key: "home_services",
    label: "Home & field services",
    examples: "AC repair, electricians, plumbers, pest control, cleaners, appliance repair, movers",
    conversion: "Request a service or a quote",
    modules: ["leads", "inbox", "marketing", "forms", "site", "visits", "sales_documents", "payments", "renewals", "helpdesk", "hr", "expenses"],
    templates: [],
    soon: ["service_requests", "service_bookings"],
  },
  {
    key: "auto_services",
    label: "Auto services",
    examples: "Garages, detailing studios, tyre shops, car washes, accessory shops",
    conversion: "Book a service or request an estimate",
    modules: ["booking", "inbox", "marketing", "site", "items", "sales_documents", "payments", "renewals", "feedback", "hr"],
    templates: [],
    soon: ["service_bookings", "loyalty", "counter_sale"],
  },
  {
    key: "property_community",
    label: "Property & community",
    examples: "Brokers, developers, property managers, coworking spaces, RWAs",
    conversion: "Book a visit or raise an enquiry",
    modules: ["leads", "booking", "inbox", "marketing", "site", "helpdesk", "commission_parties"],
    templates: ["real_estate", "real_estate_brokers"],
    soon: ["packages"],
  },
  {
    key: "education",
    label: "Education & training",
    examples: "Coaching institutes, preschools, schools, music academies, vocational and corporate training",
    conversion: "Book a demo or ask about admissions",
    modules: ["leads", "booking", "inbox", "marketing", "forms", "site", "sales_documents", "payments", "receivables", "hr", "payroll"],
    templates: ["training_education"],
    soon: ["courses", "packages"],
  },
  {
    key: "professional",
    label: "Professional services",
    examples: "CAs, law firms, consultants, architects, interior designers, agencies, IT services, staffing",
    conversion: "Book a consultation or request a proposal",
    modules: ["leads", "booking", "projects", "sales_documents", "payments", "receivables", "inbox", "site", "forms", "helpdesk"],
    templates: ["professional_services", "marketing_agencies", "it_services", "staffing", "certification_bodies"],
    soon: [],
  },
  {
    key: "events_creative",
    label: "Events & creative",
    examples: "Event agencies, venues, wedding planners, photographers, studios",
    conversion: "Request a date, a venue or a quote",
    modules: ["leads", "booking", "projects", "sales_documents", "payments", "inbox", "marketing", "site", "forms"],
    templates: [],
    soon: ["reservations"],
  },
  {
    key: "wholesale",
    label: "Wholesale & B2B",
    examples: "Distributors, IT resellers, system integrators, industrial suppliers, manufacturers, equipment dealers, logistics",
    conversion: "Send an RFQ or a dealer enquiry",
    modules: ["leads", "items", "orders", "sales_documents", "purchase_documents", "vendors", "resellers", "renewals", "receivables", "accounting", "visits"],
    templates: ["manufacturing", "distribution_trading", "software_resellers", "system_integrators", "medical_equipment", "solar_epc", "logistics"],
    soon: [],
  },
  {
    key: "travel",
    label: "Travel & experiences",
    examples: "Tour operators, activity providers, travel agents, resorts",
    conversion: "Request dates or book an activity",
    modules: ["leads", "booking", "inbox", "marketing", "site", "forms", "sales_documents", "payments"],
    templates: [],
    soon: ["reservations", "rooms"],
  },
  {
    key: "other_services",
    label: "Other services",
    examples: "Vets, pet grooming, dry cleaning, print shops, equipment rental, associations",
    conversion: "Book, request a pickup or a quote, or renew",
    modules: ["booking", "inbox", "marketing", "site", "sales_documents", "payments", "renewals"],
    templates: [],
    soon: ["service_bookings", "packages", "reservations"],
  },
];

export function marketplaceIndustry(key: string): MarketplaceIndustry | null {
  return MARKETPLACE_INDUSTRIES.find((i) => i.key === key) ?? null;
}

export function soonModule(key: string): SoonModule | null {
  return SOON_MODULES.find((m) => m.key === key) ?? null;
}

/** The modules an industry starts with: its own list and its templates', each once, in the registry's order. */
export function recommendedModules(industry: MarketplaceIndustry): string[] {
  const wanted = new Set([...industry.modules, ...industry.templates.flatMap((t) => INDUSTRY_TEMPLATES.find((x) => x.key === t)?.modules ?? [])]);
  return MODULE_REGISTRY.filter((m) => wanted.has(m.key)).map((m) => m.key);
}

/** The industries a module is recommended for — its own lists and its templates'. */
export function industriesOfModule(moduleKey: string): MarketplaceIndustryKey[] {
  return MARKETPLACE_INDUSTRIES.filter((i) => recommendedModules(i).includes(moduleKey)).map((i) => i.key);
}
