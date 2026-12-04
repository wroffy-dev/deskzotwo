/**
 * The integrations marketplace (owner, 4 Dec 2026 — "a marketplace from where people can switch on and off the
 * integrations they want, like Knowlarity, CallerDesk, MSG91, IndiaMART, JustDial, 99acres"): every outside service
 * Deskzo connects to, in one catalogue, for Settings › Integrations.
 *
 * Plain data, client-safe, versioned with the code. Each entry says where it is set up (its own settings page, as before
 * — the marketplace links there rather than repeating it) and which module it works inside: that module's place in
 * the plan is the integration's, so an integration outside the plan shows "Not in your plan" exactly as Settings ›
 * Modules does.
 *
 * The company's switch is src/lib/integrations/switches.ts. Absent means on, so nothing a workspace already used
 * stopped when the marketplace arrived; switching one off stops it at its narrowest chokepoint — the place every use of
 * it loads its connection — not merely on this page.
 *
 * A "soon" entry is on the way and has no switch yet: it is listed so a company can see it coming.
 */

export type IntegrationCategoryKey =
  | "calling"
  | "messaging"
  | "lead-sources"
  | "enrichment"
  | "payments"
  | "accounting"
  | "mail-calendar"
  | "attendance"
  | "compliance"
  | "apps";

export const INTEGRATION_CATEGORIES: { key: IntegrationCategoryKey; label: string }[] = [
  { key: "calling", label: "Calling" },
  { key: "messaging", label: "SMS and WhatsApp" },
  { key: "lead-sources", label: "Lead sources" },
  { key: "enrichment", label: "Data enrichment" },
  { key: "payments", label: "Payments" },
  { key: "accounting", label: "Accounting" },
  { key: "mail-calendar", label: "Mail and calendar" },
  { key: "attendance", label: "Attendance" },
  { key: "compliance", label: "Tax and compliance" },
  { key: "apps", label: "Apps and automation" },
];

/** The tile's colour: the app's own chart colours, which hold in light and dark. */
export type IntegrationTone = 1 | 2 | 3 | 4 | 5 | 6;

export type Integration = {
  key: string;
  name: string;
  /** One line, for the card. */
  summary: string;
  category: IntegrationCategoryKey;
  /** The module it works inside: its plan gate. Null: in every plan. */
  module: string | null;
  /** Where it is set up — its own settings page. Null: nothing to set up here. */
  settingsHref: string | null;
  /** live: built, and switchable. soon: on the way — listed, no switch. */
  status: "live" | "soon";
  /** Only for workspaces in these countries (ISO codes). Absent: everywhere. */
  countries?: string[];
  /** Two letters on the tile — never the maker's logo. */
  mark: string;
  tone: IntegrationTone;
  /** Words that find it beyond its name and summary. */
  keywords: string[];
  /** What stops when it is switched off, for the question asked first. Empty for a "soon" one. */
  offEffect: string;
};

export const INTEGRATIONS: readonly Integration[] = [
  // ─── Calling ────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "callerdesk",
    name: "CallerDesk",
    summary: "Cloud calling: Call buttons ring through your business number, and every call — answered or missed — is logged, with its recording.",
    category: "calling",
    module: "calls",
    settingsHref: "/settings/telephony",
    status: "live",
    countries: ["IN"],
    mark: "CD",
    tone: 1,
    keywords: ["telephony", "ivr", "click to call", "virtual number", "recording"],
    offEffect: "Call buttons stop dialling through CallerDesk, and its calls stop being logged here — calls already logged stay.",
  },
  {
    key: "knowlarity",
    name: "Knowlarity",
    summary: "Cloud calling through Knowlarity's SuperReceptionist: Call buttons ring through your business number, and every call is logged, with its recording — instead of CallerDesk.",
    category: "calling",
    module: "calls",
    settingsHref: "/settings/telephony",
    status: "live",
    countries: ["IN"],
    mark: "KN",
    tone: 2,
    keywords: ["telephony", "ivr", "superreceptionist", "sr", "click to call", "virtual number", "recording"],
    offEffect: "Call buttons stop dialling through Knowlarity, and its calls stop being logged here — calls already logged stay.",
  },

  // ─── SMS and WhatsApp ───────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "msg91",
    name: "MSG91",
    summary: "SMS on your DLT-registered templates — renewal, payment and appointment reminders to customers, beside their email.",
    category: "messaging",
    module: null,
    settingsHref: "/settings/sms-messages",
    status: "live",
    countries: ["IN"],
    mark: "M9",
    tone: 3,
    keywords: ["sms", "text message", "dlt", "templates", "reminders", "sender id"],
    offEffect: "No SMS goes from Deskzo — renewal, payment or appointment reminders. Their emails and WhatsApps still go, and the MSG91 key is kept.",
  },
  {
    key: "twilio",
    name: "Twilio",
    summary: "SMS through your own Twilio account instead of MSG91 — renewal, payment and appointment reminders from your Twilio number, with delivery reports.",
    category: "messaging",
    module: null,
    settingsHref: "/settings/twilio",
    status: "live",
    countries: ["IN"],
    mark: "TW",
    tone: 5,
    keywords: ["sms", "text message", "messaging service", "delivery report", "reminders", "sender"],
    offEffect: "No SMS goes through Twilio — while Twilio is the one chosen for SMS, no reminder goes by SMS — and Twilio's delivery reports aren't kept. Their emails and WhatsApps still go, and the account is kept.",
  },

  {
    key: "whatsapp",
    name: "WhatsApp Business (Cloud API)",
    summary: "Your WhatsApp Business numbers through Meta's Cloud API: replies from the inbox, approved templates, campaigns, and documents and reminders sent on WhatsApp.",
    category: "messaging",
    module: null,
    settingsHref: "/settings/whatsapp-messages",
    status: "live",
    mark: "WA",
    tone: 4,
    keywords: ["meta", "cloud api", "templates", "inbox", "campaigns", "business"],
    offEffect: "Nothing is sent on WhatsApp from Deskzo — replies, templates, campaigns, documents or reminders. Messages customers send still arrive in the inbox.",
  },

  // ─── Lead sources ───────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "lead-capture",
    name: "Website forms and lead API",
    summary: "Leads from your website's forms, Elementor, or any tool that can send a webhook — straight into Leads, credited to who you choose.",
    category: "lead-sources",
    module: "leads",
    settingsHref: "/settings/lead-capture",
    status: "live",
    mark: "WF",
    tone: 4,
    keywords: ["webhook", "elementor", "wordpress", "form", "api", "website"],
    offEffect: "Website forms and the lead API are refused: anything sent to a lead-capture key is turned away until it's back on. Leads already captured stay.",
  },
  {
    key: "indiamart",
    name: "IndiaMART",
    summary: "Every buyer enquiry from your IndiaMART Lead Manager, brought into Leads on its own — with the product and the buyer's details.",
    category: "lead-sources",
    module: "leads",
    settingsHref: "/settings/indiamart",
    status: "live",
    countries: ["IN"],
    mark: "IM",
    tone: 5,
    keywords: ["b2b", "marketplace", "buyleads", "enquiry", "lead manager"],
    offEffect: "No new IndiaMART enquiries come into Leads, read or pushed. When it's switched back on, the enquiries from the time it was off are read in.",
  },
  {
    key: "justdial",
    name: "JustDial",
    summary: "Enquiries from your JustDial listing, as leads in Deskzo the moment JustDial sends them.",
    category: "lead-sources",
    module: "leads",
    settingsHref: "/settings/justdial",
    status: "live",
    countries: ["IN"],
    mark: "JD",
    tone: 6,
    keywords: ["listing", "local", "enquiry", "lead api", "directory"],
    offEffect: "Enquiries JustDial sends stop coming into Leads, and JustDial can't send them again later. Leads already brought in stay, and so does the address.",
  },
  {
    key: "99acres",
    name: "99acres",
    summary: "Every enquiry on your 99acres listings and projects, brought into Leads on its own — with the property and the buyer's details. For brokers and developers.",
    category: "lead-sources",
    module: "leads",
    settingsHref: "/settings/99acres",
    status: "live",
    countries: ["IN"],
    mark: "99",
    tone: 1,
    keywords: ["real estate", "property", "broker", "builder", "developer", "portal", "enquiry", "responses"],
    offEffect: "No new 99acres enquiries come into Leads. When it's switched back on, the enquiries from the time it was off are read in — up to 30 days back, as far as 99acres keeps them.",
  },
  {
    key: "magicbricks",
    name: "MagicBricks",
    summary: "Every enquiry on your MagicBricks listings and projects, brought into Leads on its own — read with MagicBricks' Pull API key, or pushed the moment it arrives. For brokers and developers.",
    category: "lead-sources",
    module: "leads",
    settingsHref: "/settings/magicbricks",
    status: "live",
    countries: ["IN"],
    mark: "MB",
    tone: 2,
    keywords: ["real estate", "property", "broker", "builder", "developer", "portal", "enquiry", "responses", "push", "pull api"],
    offEffect: "No new MagicBricks enquiries come into Leads, and what MagicBricks pushes meanwhile isn't kept. When it's switched back on, the enquiries from the time it was off are read in with the Pull API key — up to a week back.",
  },
  {
    key: "housing",
    name: "Housing.com",
    summary: "Every enquiry on your Housing.com projects and listings, brought into Leads on its own — read with Housing.com's lead API every fifteen minutes, or pushed the moment it arrives. For builders and brokers.",
    category: "lead-sources",
    module: "leads",
    settingsHref: "/settings/housing",
    status: "live",
    countries: ["IN"],
    mark: "HC",
    tone: 3,
    keywords: ["real estate", "property", "broker", "builder", "developer", "portal", "enquiry", "push", "api"],
    offEffect: "No new Housing.com enquiries come into Leads, and what Housing.com pushes meanwhile isn't kept. When it's switched back on, the enquiries from the time it was off are read in with the API key — up to a week back.",
  },

  // ─── Data enrichment ────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "apollo",
    name: "Apollo",
    summary: "Your Apollo.io account fills a company's industry, size and social links, a contact's email and mobile, and finds people at a company.",
    category: "enrichment",
    module: "companies",
    settingsHref: "/settings/apollo",
    status: "live",
    mark: "AP",
    tone: 4,
    keywords: ["apollo.io", "enrich", "contacts", "emails", "prospecting"],
    offEffect: "Apollo lookups stop — company details, contacts, mobiles and lookalikes. What Apollo already filled in stays.",
  },
  {
    key: "lusha",
    name: "Lusha",
    summary: "Your Lusha account fills a company's details and a contact's email and phone, and finds people at a company.",
    category: "enrichment",
    module: "companies",
    settingsHref: "/settings/lusha",
    status: "live",
    mark: "LU",
    tone: 5,
    keywords: ["enrich", "contacts", "emails", "phone numbers", "prospecting"],
    offEffect: "Lusha lookups stop — company details and contacts' emails and phones. What Lusha already filled in stays.",
  },

  // ─── Payments ───────────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "razorpay",
    name: "Razorpay",
    summary: "Pay-now links on invoices through your own Razorpay account — UPI, cards and netbanking — with each payment recorded against its invoice.",
    category: "payments",
    module: "receivables",
    settingsHref: "/settings/payment-collection",
    status: "live",
    countries: ["IN"],
    mark: "RZ",
    tone: 5,
    keywords: ["upi", "pay now", "payment link", "gateway", "cards", "netbanking"],
    offEffect: "No new pay-now links are made through Razorpay. A customer paying a link already sent is still recorded against the invoice.",
  },
  {
    key: "cashfree",
    name: "Cashfree",
    summary: "Pay-now links on invoices through your own Cashfree account, with each payment recorded against its invoice.",
    category: "payments",
    module: "receivables",
    settingsHref: "/settings/payment-collection",
    status: "live",
    countries: ["IN"],
    mark: "CF",
    tone: 6,
    keywords: ["upi", "pay now", "payment link", "gateway", "cards", "netbanking"],
    offEffect: "No new pay-now links are made through Cashfree. A customer paying a link already sent is still recorded against the invoice.",
  },
  {
    // Owner, 4 Dec 2026: the business's own Stripe account (src/lib/collect/stripe.ts) — not Deskzo's platform billing.
    key: "stripe",
    name: "Stripe",
    summary: "Pay-now links on invoices through your own Stripe account — cards, wallets and the methods your account offers — with each payment recorded against its invoice.",
    category: "payments",
    module: "receivables",
    settingsHref: "/settings/payment-collection",
    status: "live",
    mark: "ST",
    tone: 4,
    keywords: ["pay now", "payment link", "gateway", "cards", "international", "apple pay", "google pay"],
    offEffect: "No new pay-now links are made through Stripe. A customer paying a link already sent is still recorded against the invoice.",
  },

  // ─── Accounting ─────────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "tally",
    name: "Tally",
    summary: "Keep the books in Tally: each period's invoices, credit notes and receipts go across as a file your accountant imports, ledgers and all.",
    category: "accounting",
    module: "accounting",
    settingsHref: "/settings/tally",
    status: "live",
    countries: ["IN"],
    mark: "TA",
    tone: 6,
    keywords: ["tallyprime", "vouchers", "ledger", "books", "export"],
    offEffect: "No new Tally export files can be made. Exports already made stay downloadable, and records already sent to Tally stay locked.",
  },

  // ─── Mail and calendar ──────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "microsoft-365",
    name: "Microsoft 365",
    summary: "Each person's Outlook mailbox and calendar in Deskzo: mail sent from their own address, replies matched to records, meetings in both places.",
    category: "mail-calendar",
    module: null,
    settingsHref: "/settings/security",
    status: "live",
    mark: "MS",
    tone: 1,
    keywords: ["outlook", "exchange", "office 365", "mailbox", "calendar", "email"],
    offEffect: "Outlook mailboxes and calendars stop syncing and sending from Deskzo. Signing in with Microsoft is unaffected — that's under Security.",
  },
  {
    key: "google-workspace",
    name: "Google Workspace",
    summary: "Each person's Gmail and Google Calendar in Deskzo: mail sent from their own address, replies matched to records, meetings in both places.",
    category: "mail-calendar",
    module: null,
    settingsHref: "/settings/security",
    status: "live",
    mark: "GW",
    tone: 2,
    keywords: ["gmail", "g suite", "google calendar", "mailbox", "calendar", "email"],
    offEffect: "Gmail mailboxes and Google calendars stop syncing and sending from Deskzo. Signing in with Google is unaffected — that's under Security.",
  },
  {
    key: "zoho-workplace",
    name: "Zoho Workplace",
    summary: "Each person's Zoho Mail and Zoho Calendar in Deskzo: mail sent from their own address, replies matched to records, meetings in both places.",
    category: "mail-calendar",
    module: null,
    settingsHref: "/settings/security",
    status: "live",
    mark: "ZW",
    tone: 3,
    keywords: ["zoho mail", "zoho calendar", "mailbox", "calendar", "email"],
    offEffect: "Zoho mailboxes and calendars stop syncing and sending from Deskzo. Signing in with Zoho is unaffected — that's under Security.",
  },

  // ─── Attendance ─────────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "biometric",
    name: "Biometric terminals",
    summary: "eSSL and ZKTeco attendance machines send every punch to Deskzo over the internet — no software on a PC in between.",
    category: "attendance",
    module: "hr",
    settingsHref: "/people/devices",
    status: "live",
    mark: "BT",
    tone: 1,
    keywords: ["essl", "zkteco", "iclock", "punch", "fingerprint", "face", "attendance machine"],
    offEffect: "Deskzo stops taking punches from attendance terminals — they hold them, and send them once it's back on. Punches already received stay.",
  },

  // ─── Tax and compliance ─────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "nic-einvoice",
    name: "e-Invoicing (NIC IRP)",
    summary: "Generate the IRN and signed QR for a GST invoice from Deskzo, through the government's invoice registration portal.",
    category: "compliance",
    module: "sales_documents",
    settingsHref: "/settings/einvoicing",
    status: "live",
    countries: ["IN"],
    mark: "EI",
    tone: 2,
    keywords: ["irn", "gst", "irp", "e-invoice", "qr"],
    offEffect: "No new IRNs or cancellations through the IRP from Deskzo. Invoices already registered keep their IRN and QR.",
  },
  {
    key: "nic-eway",
    name: "e-Way bills (NIC)",
    summary: "Generate, extend and cancel e-way bills for goods on the move, through NIC's e-way bill system.",
    category: "compliance",
    module: "sales_documents",
    settingsHref: "/settings/eway",
    status: "live",
    countries: ["IN"],
    mark: "EW",
    tone: 3,
    keywords: ["gst", "transport", "consignment", "e-way"],
    offEffect: "No new, extended or cancelled e-way bills from Deskzo. Bills already generated stay on their invoices.",
  },

  // ─── Apps and automation ────────────────────────────────────────────────────────────────────────────────────────
  {
    // Owner, 4 Dec 2026: Zapier's instant triggers are REST hooks on the public API (src/lib/api/hooks); its actions and
    // searches are the API itself, with a key from Settings › Developers & API. The Zapier app is zapier/.
    key: "zapier",
    name: "Zapier",
    summary: "Connect Deskzo to thousands of apps: new leads, won deals, contacts, companies, tickets and paid invoices go to Zapier the moment they happen, and Zaps add leads, contacts, tasks and tickets here.",
    category: "apps",
    module: null,
    settingsHref: "/settings/developers",
    status: "live",
    mark: "ZP",
    tone: 4,
    keywords: ["webhooks", "rest hooks", "instant triggers", "zaps", "automation", "make", "n8n", "api"],
    offEffect: "Nothing is posted to Zapier or any other webhook subscription, and no new ones can be made. Zaps that add or change records with an API key still work — revoke the key to stop those.",
  },
];

export function integrationOf(key: unknown): Integration | null {
  return INTEGRATIONS.find((i) => i.key === key) ?? null;
}

/** The ones a workspace in this country sees at all. */
export function integrationsFor(country: string): Integration[] {
  return INTEGRATIONS.filter((i) => !i.countries || i.countries.includes(country));
}
